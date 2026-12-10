"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadCorpus, loadBlocklist } = require("../lib/corpus");
const { emptyState } = require("../lib/state");
const { runPipeline } = require("../lib/pipeline");
const { buildPrompt } = require("../lib/prompt");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(path.join(root, "references", "retired-quotes.json"));
const blocklist = loadBlocklist(path.join(root, "references", "misattributions.md"));
const skillText = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");
const death = corpus.find((entry) => entry.id === "death-report-exaggerated");
const congress = corpus.find((entry) => entry.id === "congress-idiot-repeat");
const science = corpus.find((entry) => entry.id === "life-on-mississippi-science-conjecture");

const PLAIN = "The hour changed and the habit did not. A reader can follow the point without a phrase book.";

function block(quote, confidence, post) {
  const text = post === undefined ? PLAIN : post;
  return `MATCH
Why it fits: The irony lands without a lecture.
Confidence: ${confidence}
Suggested post: ${text}
`;
}

function story(id, title) {
  return {
    id,
    title,
    summary: "A public foolishness, told without naming the actors in the framing.",
    url: `https://example.com/${id}`,
    publishedAt: "2026-12-08T12:00:00Z",
  };
}

async function run({
  items,
  replies,
  live = false,
  state = emptyState(),
  cap = 1,
  now = new Date("2026-12-08T15:00:00.000Z"),
  standalone = false,
}) {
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
    now,
    replyPolicy: { tier: "enterprise", mode: "reply", allowAny: true, standalone },
    complete: async () => {
      if (calls >= replies.length) throw new Error("matcher called more times than the test prepared");
      const reply = replies[calls];
      calls += 1;
      if (reply instanceof Error) throw reply;
      return reply;
    },
    postTweet: async (text) => {
      posted.push(text);
      return { tweetId: `tweet-${posted.length}` };
    },
    log: () => {},
  });
  return { results, posted, state, calls };
}

test("SKIP posts nothing and queues nothing", async () => {
  const { results, posted, state } = await run({
    items: [story("skip-1", "A committee adjourns")],
    replies: ["SKIP\nReason: No corpus quote addresses this theme\n"],
    live: true,
  });
  assert.equal(results[0].disposition, "skip");
  assert.deepEqual(posted, []);
  assert.equal(state.posts.length, 0);
  assert.equal(state.reviews.length, 0);
});

test("a borderline match is queued and not posted", async () => {
  const { results, posted, state } = await run({
    items: [story("border-1", "The market explains itself")],
    replies: [block(death.quote, "borderline")],
    live: true,
  });
  assert.equal(results[0].disposition, "review");
  assert.match(results[0].reason, /Borderline/);
  assert.deepEqual(posted, []);
  assert.equal(state.reviews.length, 1);
  assert.equal(state.reviews[0].quote, PLAIN);
  assert.equal(state.posts.length, 0);
});

test("dry-run is the default path and does not call X", async () => {
  const { results, posted, state } = await run({
    items: [story("dry-1", "Another confident forecast")],
    replies: [block(science.quote, "strong")],
    live: false,
  });
  assert.equal(results[0].disposition, "dry_run");
  assert.equal(results[0].text, PLAIN);
  assert.deepEqual(posted, []);
  assert.equal(state.posts[0].dryRun, true);
  assert.equal(state.posts[0].tweetId, null);
});

test("a strong live match posts the verbatim line once", async () => {
  const { results, posted, state } = await run({
    items: [story("live-1", "The afternoon papers buried the correction")],
    replies: [block(death.quote, "strong", "Some things don't take a hundred years to confirm. The afternoon edition was simply early.")],
    live: true,
  });
  assert.equal(results[0].disposition, "posted");
  assert.equal(posted.length, 1);
  assert.equal(posted[0].includes(death.quote), false);
  assert.equal(posted[0].includes("Jane"), false);
  assert.equal(state.posts[0].dryRun, false);
  assert.equal(state.posts[0].tweetId, "tweet-1");
});

test("the same quote and the same story are not posted twice", async () => {
  const first = await run({
    items: [story("dup-story", "Congress meets")],
    replies: [block(congress.quote, "strong")],
    live: true,
  });
  assert.equal(first.posted.length, 1);

  const sameStory = await run({
    items: [story("dup-story", "Congress meets")],
    replies: [block(congress.quote, "strong")],
    live: true,
    state: first.state,
  });
  assert.equal(sameStory.results[0].disposition, "deduped_story");
  assert.equal(sameStory.calls, 0);
  assert.equal(sameStory.posted.length, 0);

  const sameQuote = await run({
    items: [story("other-story", "The capitol is loud")],
    replies: [block(congress.quote, "strong")],
    live: true,
    cap: 2,
    state: first.state,
  });
  assert.equal(sameQuote.results[0].disposition, "deduped_quote");
  assert.equal(sameQuote.posted.length, 0);
  assert.equal(first.state.posts.filter((post) => post.dryRun === false).length, 1);
});

test("a dry-run preview does not spend the quote or the story for a later live post", async () => {
  const preview = await run({
    items: [story("preview-1", "A laboratory announces a certainty")],
    replies: [block(science.quote, "strong")],
    live: false,
  });
  assert.equal(preview.results[0].disposition, "dry_run");

  const live = await run({
    items: [story("preview-1", "A laboratory announces a certainty")],
    replies: [block(science.quote, "strong")],
    live: true,
    state: preview.state,
  });
  assert.equal(live.results[0].disposition, "posted");
  assert.equal(live.posted.length, 1);
  assert.equal(live.posted[0], PLAIN);
});

test("the daily cap stops a second strong post and lets it try the next day", async () => {
  const day = await run({
    items: [
      story("cap-1", "First folly"),
      story("cap-2", "Second folly"),
    ],
    replies: [
      block(death.quote, "strong", PLAIN),
      block(science.quote, "strong", "The second story can stand on its own. The first one already spent the day."),
    ],
    live: true,
    cap: 1,
  });
  assert.deepEqual(day.results.map((result) => result.disposition), ["posted", "capped"]);
  assert.equal(day.posted.length, 1);

  const sameDay = await run({
    items: [story("cap-2", "Second folly")],
    replies: [],
    live: true,
    cap: 1,
    state: day.state,
  });
  assert.equal(sameDay.results[0].disposition, "capped");
  assert.equal(sameDay.calls, 0);

  const nextDay = await run({
    items: [story("cap-2", "Second folly")],
    replies: [block(science.quote, "strong", "A new day can carry a new sentence. Yesterday's line stays where it was.")],
    live: true,
    cap: 1,
    state: day.state,
    now: new Date("2026-12-09T15:00:00.000Z"),
  });
  assert.equal(nextDay.results[0].disposition, "posted");
  assert.match(nextDay.posted[0], /A new day can carry a new sentence/);
});

test("a skip does not consume the cap, and a fake or blocklisted line is dropped", async () => {
  const { results, posted, state } = await run({
    items: [
      story("mix-skip", "Nothing apt"),
      story("mix-fake", "A fabricated epigram"),
      story("mix-block", "History, as the internet tells it"),
      story("mix-post", "The papers were early"),
    ],
    replies: [
      "SKIP\nReason: Only weak/topical matches available\n",
      block("blush", "strong", "Man is the only animal that blushes. Or needs to."),
      block("block", "strong", "The reports of my death have been greatly exaggerated. The afternoon edition prefers the longer lie."),
      block(death.quote, "strong", PLAIN),
    ],
    live: true,
    cap: 1,
  });
  assert.deepEqual(results.map((result) => result.disposition), ["skip", "dropped", "dropped", "posted"]);
  assert.match(results[1].reason, /retired quotation/);
  assert.match(results[2].reason, /blocklist/);
  assert.equal(posted.length, 1);
  assert.equal(posted[0], PLAIN);
  assert.equal(state.reviews.length, 0);
});

test("unsafe framing is held even when the match is strong", async () => {
  const { results, posted, state } = await run({
    items: [story("name-1", "Jane Doe opens a hearing")],
    replies: [block(death.quote, "strong", "Jane Doe has outdone the afternoon edition, and the correction is still in the hall.")],
    live: true,
  });
  assert.equal(results[0].disposition, "review");
  assert.match(results[0].reason, /Jane Doe|Jane/);
  assert.deepEqual(posted, []);
  assert.equal(state.reviews.length, 1);
  assert.match(state.reviews[0].suggestedPost, /Jane/);
});

test("a standalone run keeps reading until one strong post, then stops", async () => {
  const { results, posted, calls } = await run({
    items: [
      story("scan-1", "First noise"),
      story("scan-2", "Second noise"),
      story("scan-3", "The one that lands"),
      story("scan-4", "Should not be judged"),
    ],
    replies: [
      "SKIP\nReason: Only a stretch\n",
      "SKIP\nReason: Only a stretch\n",
      block("x", "strong", "The third story is the one that lands. The first two were only noise."),
      block("y", "strong", "This fourth story should never reach the model."),
    ],
    live: true,
    cap: 2,
    standalone: true,
  });
  assert.deepEqual(results.map((result) => result.disposition), ["skip", "skip", "posted"]);
  assert.equal(posted.length, 1);
  assert.equal(calls, 3);
});

test("the prompt handed to the model is the skill plus the corpus", () => {
  const prompt = buildPrompt({
    skillText,
    corpus,
    blocklist,
    item: story("p1", "School boards invent a new requirement"),
  });
  assert.match(prompt.system, /Modernize the viewpoint/);
  assert.match(prompt.system, /When it would be a stretch, skip/);
  assert.match(prompt.system, /Never touch the blocklist/);
  assert.match(prompt.user, /School boards invent a new requirement/);
  assert.match(prompt.user, /Cauliflower is nothing but cabbage with a college education\./);
  assert.match(prompt.user, /History doesn't repeat itself, but it does rhyme\./);
});
