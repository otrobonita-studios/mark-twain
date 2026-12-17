#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { loadCorpus, loadBlocklist } = require("./lib/corpus");
const { loadConfig, liveEnabled } = require("./lib/config");
const { loadState, saveState } = require("./lib/state");
const { fetchItems } = require("./lib/sources");
const { completeText, selectLlm } = require("./lib/llm");
const { postTweet, uploadTweetImage } = require("./lib/x-post");
const { acquireXUser } = require("./lib/x-oauth2");
const { publishStateFile } = require("./lib/publish-state");
const { openReviewIssue } = require("./lib/issues");
const { runPipeline } = require("./lib/pipeline");
const { accountHandle, replyPolicyFromEnv } = require("./lib/reply-policy");
const { slotForInstant, utcWeekId } = require("./lib/schedule");
const { matchLocally } = require("./lib/local-matcher");
const { loadCollection, chooseObservation } = require("./lib/still-human");

const ROOT = __dirname;

function usesRemoteLlm(env) {
  return selectLlm(env) !== "local";
}

function countResults(results) {
  const counts = {};
  for (const result of results || []) {
    counts[result.disposition] = (counts[result.disposition] || 0) + 1;
  }
  return counts;
}

async function main(argv = process.argv.slice(2), env = process.env) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(`Usage: node agents/social-comment/run.js [--dry-run | --live] [--scheduled | --replies]

Dry-run is the default. Nothing is written to X unless you pass --live or set
SOCIAL_COMMENT_ENABLED=true. --dry-run wins over both.

--scheduled is the hourly post job. Inside the Stockholm window it posts
one Still Human observation for the date, then stops.
--replies is the weekly job. It reads the X watch list and opens review issues.
`);
    return 0;
  }

  const config = loadConfig(env, ROOT);
  const corpus = loadCorpus(path.join(ROOT, "references", "quote-corpus.json"));
  const blocklist = loadBlocklist(path.join(ROOT, "references", "misattributions.md"));
  const skillText = fs.readFileSync(path.join(ROOT, "SKILL.md"), "utf8");
  const statePath = (env.SOCIAL_COMMENT_STATE_PATH || "").trim()
    || path.join(ROOT, "state", "agent-state.json");
  const state = loadState(statePath);
  const live = liveEnabled(env, argv);
  const now = new Date();
  const replies = argv.includes("--replies");
  const scheduled = argv.includes("--scheduled");
  if (replies && scheduled) {
    throw new Error("Pass either --scheduled or --replies, not both.");
  }
  const postCap = config.dailyPostCap;
  if (replies) {
    config.source = "x";
    config.maxAccounts = config.replyMaxAccounts || 8;
    config.maxPostsPerAccount = config.replyMaxPostsPerAccount || 5;
    config.maxItems = config.replyMaxItems || 8;
    config.autoReplyCap = config.weeklyAutoReplyCap || 1;
    config.dailyPostCap = config.autoReplyCap;
    config.maxPostsThisRun = 1;
    config.maxNewReviews = config.weeklyReviewCap || 3;
  } else if (scheduled) {
    config.source = "rss";
    config.maxPostsThisRun = 1;
  }
  if (!replies) {
    const scan = Number(config.scanItems);
    config.maxItems = Number.isInteger(scan) && scan > 0 ? scan : 40;
  }

  const replyPolicy = {
    ...replyPolicyFromEnv(env),
    standalone: !replies,
    weekly: replies,
    capKey: replies ? utcWeekId(now) : undefined,
  };

  if (!replies) {
    if (scheduled && !slotForInstant(now).active) {
      console.log(JSON.stringify({ event: "observation", proceed: false, reason: "outside the Stockholm window" }));
      return 0;
    }
    const collection = loadCollection(path.join(ROOT, "references", "still-human.json"));
    const pick = chooseObservation(collection, state, now);
    const words = pick.text ? pick.text.split(/\s+/).filter(Boolean).length : 0;
    console.log(JSON.stringify({
      event: "observation",
      live,
      date: pick.date,
      id: pick.id,
      title: pick.title,
      occasion: pick.occasion,
      also: pick.also,
      special: pick.special,
      repeat: pick.repeat,
      words,
    }));
    if (!pick.post) {
      console.log(JSON.stringify({
        event: "observation",
        proceed: false,
        reason: pick.repeat ? "already chosen for this Stockholm date" : pick.reason,
      }));
      if (live && !pick.repeat) {
        state.stillHuman = pick.next;
        saveState(statePath, state);
      }
      return 0;
    }
    if (!live) {
      console.log("Dry-run. Nothing was posted. Set SOCIAL_COMMENT_ENABLED=true, or pass --live, when the log looks right.");
      return 0;
    }
    const oauth2 = String(env.X_CLIENT_ID || "").trim();
    const session = oauth2 ? await acquireXUser({
      env,
      state,
      fetchImpl: globalThis.fetch,
      expectedHandle: accountHandle(config),
      persist: async () => {
        saveState(statePath, state);
        publishStateFile(ROOT);
      },
    }) : null;
    let mediaIds;
    if (pick.image && session && session.accessToken) {
      const imagePath = path.resolve(ROOT, pick.image);
      if (!fs.existsSync(imagePath)) {
        console.log(JSON.stringify({ event: "image", attached: false, reason: "file missing" }));
      } else {
        try {
          mediaIds = [await uploadTweetImage(imagePath, {
            accessToken: session.accessToken,
            fetchImpl: globalThis.fetch,
          })];
        } catch (err) {
          console.log(JSON.stringify({ event: "image", attached: false, reason: err.message }));
        }
      }
    }
    const posted = await postTweet(pick.text, {
      env,
      fetchImpl: globalThis.fetch,
      accessToken: session ? session.accessToken : undefined,
      mediaIds,
    });
    state.stillHuman = pick.next;
    state.posts.push({
      storyId: `still-human-${pick.date}`,
      quoteId: String(pick.id),
      quote: pick.text,
      text: pick.text,
      tweetId: posted.tweetId,
      dryRun: false,
      held: false,
      slotId: pick.date,
      conversationId: null,
      targetUrl: "",
      createdAt: now.toISOString(),
    });
    saveState(statePath, state);
    console.log(JSON.stringify({ event: "posted", date: pick.date, id: pick.id, tweetId: posted.tweetId }));
    return 0;
  }

  if (replies) {
    const week = utcWeekId(now);
    if (state.weekly?.id === week && state.weekly.done && !argv.includes("--force-replies")) {
      console.log(JSON.stringify({ event: "weekly", proceed: false, week, reason: "this week's read already finished" }));
      return 0;
    }
  }

  const remoteLlm = usesRemoteLlm(env);
  let xSession = null;
  async function ensureX() {
    if (xSession) return xSession;
    xSession = await acquireXUser({
      env,
      state,
      fetchImpl: globalThis.fetch,
      expectedHandle: accountHandle(config),
      persist: async () => {
        saveState(statePath, state);
        publishStateFile(ROOT);
      },
    });
    return xSession;
  }
  const oauth2 = String(env.X_CLIENT_ID || "").trim();
  if (config.source === "x" && oauth2) await ensureX();

  console.log(JSON.stringify({
    event: "start",
    live,
    source: config.source,
    dailyPostCap: postCap,
    autoReplyCap: replies ? config.autoReplyCap : undefined,
    maxItems: config.maxItems,
    corpus: corpus.length,
    blocklist: blocklist.length,
    matcher: remoteLlm ? "remote" : "local",
    replies,
  }));

  const items = await fetchItems(config, {
    env,
    fetchImpl: globalThis.fetch,
    state,
    now,
    accessToken: xSession ? xSession.accessToken : undefined,
  });
  let results = [];
  let finished = false;
  try {
    results = await runPipeline({
      items,
      corpus,
      blocklist,
      skillText,
      state,
      config,
      live,
      now,
      replyPolicy,
      complete: (prompt) => (
        remoteLlm
          ? completeText({ ...prompt, env, fetchImpl: globalThis.fetch })
          : matchLocally({ corpus, item: prompt.item })
      ),
      postTweet: async (text, meta = {}) => {
        const session = oauth2 ? await ensureX() : null;
        return postTweet(text, {
          ...meta,
          env,
          fetchImpl: globalThis.fetch,
          accessToken: session ? session.accessToken : undefined,
        });
      },
      openIssue: (review) => openReviewIssue({ env, review, fetchImpl: globalThis.fetch }),
      save: () => saveState(statePath, state),
      log: (event) => console.log(JSON.stringify({ event: "decision", ...event })),
    });
    finished = true;
  } finally {
    if (replies && finished) {
      state.weekly = { id: utcWeekId(now), done: true, at: now.toISOString() };
    }
    saveState(statePath, state);
  }

  console.log(JSON.stringify({ event: "summary", live, counts: countResults(results), statePath }));
  if (!live) {
    console.log("Dry-run. Nothing was posted. Set SOCIAL_COMMENT_ENABLED=true, or pass --live, when the log looks right.");
  }
  return 0;
}

if (require.main === module) {
  main().then((code) => {
    process.exit(code);
  }).catch((err) => {
    console.error(err.message);
    if (err.results) {
      console.error(JSON.stringify({ event: "summary", counts: countResults(err.results) }));
    }
    process.exit(1);
  });
}

module.exports = { main, countResults };
