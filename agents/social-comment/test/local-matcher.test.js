"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadCorpus } = require("../lib/corpus");
const { matchLocally } = require("../lib/local-matcher");
const { parseMatcherOutput } = require("../lib/parse");
const { runPipeline } = require("../lib/pipeline");
const { loadBlocklist } = require("../lib/corpus");
const { emptyState } = require("../lib/state");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(path.join(root, "references", "quote-corpus.json"));
const blocklist = loadBlocklist(path.join(root, "references", "misattributions.md"));
const skillText = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");

test("the local matcher skips a story with no theme and never invents a line", () => {
  const skip = parseMatcherOutput(matchLocally({
    corpus,
    item: { title: "A bakery closes early", summary: "The ovens were cold." },
  }));
  assert.equal(skip.type, "skip");

  const themed = parseMatcherOutput(matchLocally({
    corpus,
    item: {
      title: "Congress and the election",
      summary: "Lawmakers returned for the campaign season.",
    },
  }));
  assert.equal(themed.type, "skip");
  assert.match(themed.reason, /will not publish the old line/);
});

test("one scheduled firing posts at most one line even when the window cap is 2", async () => {
  const quote = corpus.find((entry) => entry.id === "congress-idiot-repeat").quote;
  const other = corpus.find((entry) => entry.id === "death-report-exaggerated").quote;
  const posted = [];
  const results = await runPipeline({
    items: [
      { id: "a", title: "First", summary: "One", url: "https://example.com/a" },
      { id: "b", title: "Second", summary: "Two", url: "https://example.com/b" },
    ],
    corpus,
    blocklist,
    skillText,
    state: emptyState(),
    config: { dailyPostCap: 2, maxPostsThisRun: 1, maxPostLength: 280, maxFramingLength: 140 },
    live: true,
    now: new Date("2026-01-15T18:00:00.000Z"),
    replyPolicy: { standalone: true, tier: "self-serve", mode: "reply" },
    complete: async (prompt) => {
      const quoteText = prompt.item.id === "a" ? quote : other;
      const plain = "The hour changed and the habit did not. A reader can follow the point without a phrase book.";
      return `MATCH\nQuote: "${quoteText}"\nSource: A book, 1897 — note\nWhy it fits: It fits.\nConfidence: strong\nSuggested post: ${plain}\n`;
    },
    postTweet: async (text, meta = {}) => {
      posted.push({ text, meta });
      return { tweetId: `t${posted.length}` };
    },
    log: () => {},
  });
  assert.equal(results[0].disposition, "posted");
  assert.equal(results[1].disposition, "capped");
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0].meta, {});
  assert.equal(posted[0].text.includes("@"), false);
});
