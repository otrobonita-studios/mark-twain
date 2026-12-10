"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadCorpus, loadBlocklist } = require("../lib/corpus");
const { emptyState } = require("../lib/state");
const { runPipeline } = require("../lib/pipeline");
const { postTweet } = require("../lib/x-post");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(path.join(root, "references", "quote-corpus.json"));
const blocklist = loadBlocklist(path.join(root, "references", "misattributions.md"));
const skillText = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");
const death = corpus.find((entry) => entry.id === "death-report-exaggerated");
const science = corpus.find((entry) => entry.id === "life-on-mississippi-science-conjecture");

const PLAIN = "The hour changed and the habit did not. A reader can follow the point without a phrase book.";

function block(quote) {
  return `MATCH
Quote: "${quote}"
Source: A book, 1897 — a note
Why it fits: The irony lands without a lecture.
Confidence: strong
Suggested post: ${PLAIN}
`;
}

function postItem(id, extra = {}) {
  return {
    id,
    conversationId: extra.conversationId || id,
    title: "A public post",
    summary: "A public claim, stated as if it were finished.",
    url: `https://x.com/someone/status/${id}`,
    authorUsername: extra.authorUsername || "sama",
    source: "x",
    summoned: Boolean(extra.summoned),
    protected: Boolean(extra.protected),
    replyLimited: Boolean(extra.replyLimited),
    ...extra,
  };
}

async function run({ items, replies, policy, live = true, state = emptyState(), cap = 1, now }) {
  const posted = [];
  let calls = 0;
  const results = await runPipeline({
    items,
    corpus,
    blocklist,
    skillText,
    state,
    config: { dailyPostCap: cap, maxPostLength: 280, maxFramingLength: 140 },
    live,
    now: now || new Date("2026-01-15T18:00:00.000Z"),
    replyPolicy: policy,
    complete: async () => {
      if (calls >= replies.length) throw new Error("matcher called more times than the test prepared");
      const reply = replies[calls];
      calls += 1;
      if (reply instanceof Error) throw reply;
      return reply;
    },
    postTweet: async (text, meta = {}) => {
      posted.push({ text, ...meta });
      return { tweetId: `tweet-${posted.length}` };
    },
    log: () => {},
  });
  return { results, posted, state, calls };
}

test("a self-serve plan does not reply unless the author summoned us", async () => {
  const held = await run({
    items: [postItem("100")],
    replies: [block(death.quote)],
    policy: { tier: "self-serve", mode: "reply" },
  });
  assert.equal(held.results[0].disposition, "review");
  assert.match(held.results[0].reason, /self-serve/);
  assert.equal(held.posted.length, 0);
  assert.equal(held.state.reviews[0].url, "https://x.com/someone/status/100");
  assert.match(held.state.reviews[0].intentUrl, /^https:\/\/x\.com\/intent\/tweet\?in_reply_to=100&text=/);
  assert.match(decodeURIComponent(held.state.reviews[0].intentUrl), /The hour changed and the habit did not/);
  assert.equal(decodeURIComponent(held.state.reviews[0].intentUrl).includes(death.quote), false);
  assert.equal(held.state.posts[0].held, true);
  assert.equal(held.state.posts[0].text.includes("@"), false);

  const summoned = await run({
    items: [postItem("101", { summoned: true })],
    replies: [block(death.quote)],
    policy: { tier: "self-serve", mode: "reply" },
  });
  assert.equal(summoned.results[0].disposition, "posted");
  assert.equal(summoned.posted[0].text, PLAIN);
  assert.equal(summoned.posted[0].inReplyToTweetId, "101");
  assert.equal(summoned.posted[0].quoteTweetId, undefined);
  assert.equal(summoned.posted[0].text.includes("@sama"), false);
});

test("quote-posts are not sent on a self-serve plan", async () => {
  const { results, posted } = await run({
    items: [postItem("102", { summoned: true })],
    replies: [block(death.quote)],
    policy: { tier: "self-serve", mode: "quote" },
  });
  assert.equal(results[0].disposition, "review");
  assert.match(results[0].reason, /Quote-posts/);
  assert.equal(posted.length, 0);
});

test("enterprise may reply, and the same conversation is not answered twice", async () => {
  const { results, posted, calls } = await run({
    items: [
      postItem("200", { conversationId: "thread-1" }),
      postItem("201", { conversationId: "thread-1" }),
    ],
    replies: [block(science.quote)],
    policy: { tier: "enterprise", mode: "reply" },
  });
  assert.equal(results[0].disposition, "posted");
  assert.equal(results[1].disposition, "deduped_conversation");
  assert.equal(posted.length, 1);
  assert.equal(posted[0].inReplyToTweetId, "200");
  assert.equal(calls, 1);
});

test("a protected post and a limited reply never reach the model", async () => {
  const { results, calls } = await run({
    items: [
      postItem("300", { protected: true }),
      postItem("301", { replyLimited: true }),
    ],
    replies: [],
    policy: { tier: "enterprise", mode: "reply" },
  });
  assert.deepEqual(results.map((result) => result.disposition), ["ineligible", "ineligible"]);
  assert.equal(calls, 0);
});

test("one Stockholm window that crosses UTC midnight still spends the cap once", async () => {
  const evening = await run({
    items: [postItem("400", { summoned: true })],
    replies: [block(death.quote)],
    policy: { tier: "self-serve", mode: "reply" },
    now: new Date("2026-01-15T22:30:00.000Z"),
  });
  assert.equal(evening.results[0].disposition, "posted");

  const afterMidnight = await run({
    items: [postItem("401", { summoned: true })],
    replies: [block(science.quote)],
    policy: { tier: "self-serve", mode: "reply" },
    state: evening.state,
    now: new Date("2026-01-16T00:05:00.000Z"),
  });
  assert.equal(afterMidnight.results[0].disposition, "capped");
  assert.equal(afterMidnight.calls, 0);
  assert.equal(afterMidnight.posted.length, 0);

  const nextWindow = await run({
    items: [postItem("402", { summoned: true })],
    replies: [block(science.quote)],
    policy: { tier: "self-serve", mode: "reply" },
    state: evening.state,
    now: new Date("2026-01-16T08:00:00.000Z"),
  });
  assert.equal(nextWindow.results[0].disposition, "posted");
  assert.equal(nextWindow.posted[0].text, PLAIN);
});

test("the write sent to X is a reply and does not name the account", async () => {
  let body;
  const env = {
    X_API_KEY: "k",
    X_API_SECRET: "s",
    X_ACCESS_TOKEN: "t",
    X_ACCESS_TOKEN_SECRET: "ts",
    X_API_URL: "https://api.x.com/2/tweets",
  };
  const result = await postTweet(death.quote, {
    env,
    now: new Date("2026-01-15T12:00:00.000Z"),
    inReplyToTweetId: "555",
    fetchImpl: async (_url, opts) => {
      body = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ data: { id: "556" } }), text: async () => "" };
    },
  });
  assert.equal(result.tweetId, "556");
  assert.equal(body.reply.in_reply_to_tweet_id, "555");
  assert.equal(Object.hasOwn(body, "quote_tweet_id"), false);
  assert.equal(body.text.includes("@"), false);
  assert.equal(body.text, death.quote);
});
