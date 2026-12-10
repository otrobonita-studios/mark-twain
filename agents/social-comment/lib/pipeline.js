"use strict";

const { buildPrompt } = require("./prompt");
const { parseMatcherOutput } = require("./parse");
const { evaluateMatch } = require("./guard");
const {
  quoteAlreadyPosted,
  textAlreadyPosted,
  storyAlreadySettled,
} = require("./state");
const { slotForInstant, postsInSlot } = require("./schedule");
const {
  replyAllowed,
  holdReason,
  replyMeta,
  intentReplyUrl,
  conversationUsed,
} = require("./reply-policy");

function remember(state, storyId, disposition, at) {
  state.seen[storyId] = { disposition, at };
}

function reviewRecord({ item, verdict, parsed, at, reason }) {
  return {
    storyId: item.id,
    title: item.title,
    url: item.url || "",
    summary: String(item.summary || "").slice(0, 500),
    authorUsername: item.authorUsername || "",
    conversationId: item.conversationId || null,
    intentUrl: item.source === "x" && verdict.quote
      ? intentReplyUrl(item.id, verdict.quote)
      : null,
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
  replyPolicy,
}) {
  const policy = replyPolicy || { tier: "self-serve", mode: "reply", allowAny: false };
  const clock = now || new Date();
  const today = policy.capKey || slotForInstant(clock).id;
  const at = clock.toISOString();
  const results = [];
  let postedToday = postsInSlot(state, today, live);
  let postedThisRun = 0;
  let newReviews = 0;
  const capSpent = () => {
    if (postedToday >= config.dailyPostCap) return true;
    return Number.isInteger(config.maxPostsThisRun) && postedThisRun >= config.maxPostsThisRun;
  };
  const ordered = [...items].sort((a, b) => Number(Boolean(b.summoned)) - Number(Boolean(a.summoned)));

  for (const item of ordered) {
    if (state.capped[item.id] === today) {
      results.push({ disposition: "capped", storyId: item.id, reason: "Daily cap already applied to this story." });
      log({ disposition: "capped", storyId: item.id, reason: "already capped today" });
      break;
    }
    if (item.protected || item.replyLimited) {
      remember(state, item.id, "ineligible", at);
      const reason = item.protected
        ? "Protected account or protected post."
        : "Replies on this post are limited.";
      results.push({ disposition: "ineligible", storyId: item.id, reason });
      log({ disposition: "ineligible", storyId: item.id, reason });
      continue;
    }
    if (storyAlreadySettled(state, item.id, live)) {
      results.push({ disposition: "deduped_story", storyId: item.id });
      log({ disposition: "deduped_story", storyId: item.id });
      continue;
    }
    if (conversationUsed(state, item.conversationId)) {
      remember(state, item.id, "deduped_conversation", at);
      results.push({
        disposition: "deduped_conversation",
        storyId: item.id,
        reason: "This conversation already has a reply.",
      });
      log({ disposition: "deduped_conversation", storyId: item.id });
      continue;
    }
    if (capSpent()) {
      state.capped[item.id] = today;
      results.push({
        disposition: "capped",
        storyId: item.id,
        reason: `Daily cap of ${config.dailyPostCap} is spent.`,
      });
      log({ disposition: "capped", storyId: item.id, reason: "daily cap already spent" });
      break;
    }

    let parsed;
    try {
      const prompt = buildPrompt({ skillText, corpus, blocklist, item });
      const text = await complete({ ...prompt, item });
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

    if ((verdict.quoteId && quoteAlreadyPosted(state, verdict.quoteId)) || textAlreadyPosted(state, verdict.postText)) {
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

    if (policy.standalone && parsed.confidence !== "strong" && verdict.disposition === "post") {
      remember(state, item.id, "skip", at);
      results.push({
        disposition: "skip",
        storyId: item.id,
        reason: "Not strong enough. Looking further down the feed.",
      });
      log({ disposition: "skip", storyId: item.id, reason: "not strong" });
      continue;
    }

    const hold = verdict.disposition === "review" || parsed.confidence !== "strong";
    if (hold) {
      const reason = parsed.confidence !== "strong"
        ? `Borderline match held for a human. ${verdict.disposition === "review" ? verdict.reason : ""}`.trim()
        : verdict.reason;
      const issueForBorderline = policy.weekly ? undefined : openIssue;
      results.push(await queueReview({
        state, item, verdict, parsed, at, reason, openIssue: issueForBorderline, log,
      }));
      if (save) await save();
      continue;
    }

    if (capSpent()) {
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

    if (!replyAllowed(item, policy)) {
      if (Number.isInteger(config.maxNewReviews) && newReviews >= config.maxNewReviews) {
        results.push({
          disposition: "capped",
          storyId: item.id,
          quoteId: verdict.quoteId,
          reason: `Weekly review cap of ${config.maxNewReviews} is spent.`,
        });
        log({ disposition: "capped", storyId: item.id, reason: "weekly review cap" });
        break;
      }
      const reason = holdReason(item, policy);
      results.push(await queueReview({
        state, item, verdict, parsed, at, reason, openIssue, log,
      }));
      newReviews += 1;
      state.posts.push({
        storyId: item.id,
        quoteId: verdict.quoteId,
        quote: verdict.quote,
        text: verdict.postText,
        tweetId: null,
        dryRun: true,
        held: true,
        slotId: today,
        conversationId: item.conversationId || null,
        targetUrl: item.url || "",
        createdAt: at,
      });
      if (save) await save();
      continue;
    }

    const meta = replyMeta(item, policy);
    if (!live) {
      state.posts.push({
        storyId: item.id,
        quoteId: verdict.quoteId,
        quote: verdict.quote,
        text: verdict.postText,
        tweetId: null,
        dryRun: true,
        held: false,
        slotId: today,
        conversationId: item.conversationId || null,
        targetUrl: item.url || "",
        createdAt: at,
      });
      remember(state, item.id, "dry_run", at);
      postedToday += 1;
      postedThisRun += 1;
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
      if (policy.standalone) break;
      continue;
    }

    const posted = await postTweet(verdict.postText, meta);
    state.posts.push({
      storyId: item.id,
      quoteId: verdict.quoteId,
      quote: verdict.quote,
      text: verdict.postText,
      tweetId: posted.tweetId,
      dryRun: false,
      held: false,
      slotId: today,
      conversationId: item.conversationId || null,
      targetUrl: item.url || "",
      createdAt: at,
    });
    remember(state, item.id, "posted", at);
    postedToday += 1;
    postedThisRun += 1;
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
    if (policy.standalone) break;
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
