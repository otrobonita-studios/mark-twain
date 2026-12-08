"use strict";

const { buildPrompt } = require("./prompt");
const { parseMatcherOutput } = require("./parse");
const { evaluateMatch } = require("./guard");
const {
  utcDay,
  quoteAlreadyPosted,
  storyAlreadySettled,
  postsToday,
} = require("./state");

function remember(state, storyId, disposition, at) {
  state.seen[storyId] = { disposition, at };
}

function reviewRecord({ item, verdict, parsed, at, reason }) {
  return {
    storyId: item.id,
    title: item.title,
    url: item.url || "",
    summary: String(item.summary || "").slice(0, 500),
    quoteId: verdict.quoteId,
    quote: verdict.quote,
    work: verdict.entry.work,
    year: verdict.entry.year,
    why: parsed.why || verdict.why || "",
    confidence: parsed.confidence,
    suggestedPost: verdict.heldPost || verdict.postText,
    safePost: verdict.quote,
    reason,
    createdAt: at,
    issueUrl: null,
  };
}

async function queueReview({ state, item, verdict, parsed, at, reason, openIssue, log }) {
  const review = reviewRecord({ item, verdict, parsed, at, reason });
  if (openIssue) {
    try {
      review.issueUrl = await openIssue(review);
    } catch (err) {
      log({
        disposition: "review_issue_failed",
        storyId: item.id,
        reason: err.message,
      });
    }
  }
  state.reviews.push(review);
  remember(state, item.id, "review", at);
  log({
    disposition: "review",
    storyId: item.id,
    quoteId: verdict.quoteId,
    reason,
    issueUrl: review.issueUrl,
  });
  return { disposition: "review", storyId: item.id, quoteId: verdict.quoteId, reason };
}

/**
 * One pass over a batch of news items.
 * Strong, authentic, unused matches are posted only when `live` is true
 * and the day's cap is not spent. Borderline matches are queued. SKIPs post nothing.
 */
async function runPipeline({
  items,
  corpus,
  blocklist,
  skillText,
  state,
  config,
  live,
  now,
  complete,
  postTweet,
  openIssue,
  save,
  log = () => {},
}) {
  const clock = now || new Date();
  const today = utcDay(clock);
  const at = clock.toISOString();
  const results = [];
  let postedToday = postsToday(state, today, live);

  for (const item of items) {
    if (state.capped[item.id] === today) {
      results.push({ disposition: "capped", storyId: item.id, reason: "Daily cap already applied to this story." });
      log({ disposition: "capped", storyId: item.id, reason: "already capped today" });
      continue;
    }
    if (storyAlreadySettled(state, item.id, live)) {
      results.push({ disposition: "deduped_story", storyId: item.id });
      log({ disposition: "deduped_story", storyId: item.id });
      continue;
    }

    let parsed;
    try {
      const prompt = buildPrompt({ skillText, corpus, blocklist, item });
      const text = await complete(prompt);
      parsed = parseMatcherOutput(text);
    } catch (err) {
      results.push({ disposition: "error", storyId: item.id, reason: err.message });
      log({ disposition: "error", storyId: item.id, reason: err.message });
      continue;
    }

    const verdict = evaluateMatch(parsed, {
      corpus,
      blocklist,
      item,
      limits: {
        maxPostLength: config.maxPostLength,
        maxFramingLength: config.maxFramingLength,
      },
    });

    if (verdict.disposition === "skip") {
      remember(state, item.id, "skip", at);
      results.push({ disposition: "skip", storyId: item.id, reason: verdict.reason });
      log({ disposition: "skip", storyId: item.id, reason: verdict.reason });
      continue;
    }

    if (verdict.disposition === "dropped") {
      remember(state, item.id, "dropped", at);
      results.push({
        disposition: "dropped",
        storyId: item.id,
        quoteId: verdict.quoteId || null,
        reason: verdict.reason,
      });
      log({
        disposition: "dropped",
        storyId: item.id,
        quoteId: verdict.quoteId || null,
        reason: verdict.reason,
        quote: verdict.quote || "",
      });
      continue;
    }

    if (quoteAlreadyPosted(state, verdict.quoteId)) {
      remember(state, item.id, "deduped_quote", at);
      results.push({
        disposition: "deduped_quote",
        storyId: item.id,
        quoteId: verdict.quoteId,
        reason: "This quote was already posted.",
      });
      log({ disposition: "deduped_quote", storyId: item.id, quoteId: verdict.quoteId });
      continue;
    }

    const hold = verdict.disposition === "review" || parsed.confidence !== "strong";
    if (hold) {
      const reason = parsed.confidence !== "strong"
        ? `Borderline match held for a human. ${verdict.disposition === "review" ? verdict.reason : ""}`.trim()
        : verdict.reason;
      results.push(await queueReview({
        state, item, verdict, parsed, at, reason, openIssue, log,
      }));
      if (save) await save();
      continue;
    }

    if (postedToday >= config.dailyPostCap) {
      state.capped[item.id] = today;
      results.push({
        disposition: "capped",
        storyId: item.id,
        quoteId: verdict.quoteId,
        reason: `Daily cap of ${config.dailyPostCap} is spent.`,
      });
      log({
        disposition: "capped",
        storyId: item.id,
        quoteId: verdict.quoteId,
        reason: `Daily cap of ${config.dailyPostCap} is spent.`,
      });
      continue;
    }

    if (!live) {
      state.posts.push({
        storyId: item.id,
        quoteId: verdict.quoteId,
        quote: verdict.quote,
        text: verdict.postText,
        tweetId: null,
        dryRun: true,
        createdAt: at,
      });
      remember(state, item.id, "dry_run", at);
      postedToday += 1;
      results.push({
        disposition: "dry_run",
        storyId: item.id,
        quoteId: verdict.quoteId,
        text: verdict.postText,
      });
      log({
        disposition: "dry_run",
        storyId: item.id,
        quoteId: verdict.quoteId,
        text: verdict.postText,
      });
      if (save) await save();
      continue;
    }

    const posted = await postTweet(verdict.postText);
    state.posts.push({
      storyId: item.id,
      quoteId: verdict.quoteId,
      quote: verdict.quote,
      text: verdict.postText,
      tweetId: posted.tweetId,
      dryRun: false,
      createdAt: at,
    });
    remember(state, item.id, "posted", at);
    postedToday += 1;
    results.push({
      disposition: "posted",
      storyId: item.id,
      quoteId: verdict.quoteId,
      text: verdict.postText,
      tweetId: posted.tweetId,
    });
    log({
      disposition: "posted",
      storyId: item.id,
      quoteId: verdict.quoteId,
      tweetId: posted.tweetId,
    });
    if (save) await save();
  }

  const errors = results.filter((result) => result.disposition === "error");
  if (items.length > 0 && errors.length === items.length) {
    const error = new Error(
      `Matcher failed for every item (${errors.length}). ${errors[0].reason}`,
    );
    error.results = results;
    throw error;
  }

  return results;
}

module.exports = { runPipeline };
