#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { loadCorpus, loadBlocklist } = require("./lib/corpus");
const { loadConfig, liveEnabled } = require("./lib/config");
const { loadState, saveState } = require("./lib/state");
const { fetchItems } = require("./lib/sources");
const { completeText } = require("./lib/llm");
const { postTweet } = require("./lib/x-post");
const { readXCredentials } = require("./lib/oauth");
const { openReviewIssue } = require("./lib/issues");
const { runPipeline } = require("./lib/pipeline");
const { replyPolicyFromEnv } = require("./lib/reply-policy");
const { prepareScheduledRun, postsInSlot, slotForInstant } = require("./lib/schedule");

const ROOT = __dirname;

function countResults(results) {
  const counts = {};
  for (const result of results || []) {
    counts[result.disposition] = (counts[result.disposition] || 0) + 1;
  }
  return counts;
}

async function main(argv = process.argv.slice(2), env = process.env) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(`Usage: node agents/social-comment/run.js [--dry-run | --live] [--scheduled]

Dry-run is the default. Nothing is posted unless you pass --live or set
SOCIAL_COMMENT_ENABLED=true. --dry-run wins over both.

--scheduled is what the hourly job passes. It waits for the minute chosen
for this Stockholm window and does not read X or call the model before then.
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
  const replyPolicy = replyPolicyFromEnv(env);

  if (argv.includes("--scheduled")) {
    const slot = slotForInstant(now);
    const gate = prepareScheduledRun({
      state,
      now,
      random: Math.random,
      postsAlready: postsInSlot(state, slot.id, live),
      cap: config.dailyPostCap,
    });
    saveState(statePath, state);
    console.log(JSON.stringify({ event: "schedule", live, ...gate }));
    if (!gate.proceed) return 0;
  }

  if (String(env.LLM_PROVIDER || "").trim().toLowerCase() !== "lmstudio") {
    const key = String(env.DEEPSEEK_API_KEY || env.LLM_API_KEY || "").trim();
    if (!key) {
      throw new Error("DEEPSEEK_API_KEY is not set. Refusing to read sources or invent a match.");
    }
  }
  if (config.source === "x") readXCredentials(env);

  console.log(JSON.stringify({
    event: "start",
    live,
    source: config.source,
    dailyPostCap: config.dailyPostCap,
    maxItems: config.maxItems,
    corpus: corpus.length,
    blocklist: blocklist.length,
  }));

  const items = await fetchItems(config, { env, fetchImpl: globalThis.fetch, state, now });
  let results = [];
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
      complete: (prompt) => completeText({ ...prompt, env, fetchImpl: globalThis.fetch }),
      postTweet: (text, meta = {}) => postTweet(text, { ...meta, env, fetchImpl: globalThis.fetch }),
      openIssue: (review) => openReviewIssue({ env, review, fetchImpl: globalThis.fetch }),
      save: () => saveState(statePath, state),
      log: (event) => console.log(JSON.stringify({ event: "decision", ...event })),
    });
  } finally {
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
