"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { loadCorpus } = require("../lib/corpus");
const { loadApprovedPosts, judgeVoice } = require("../lib/voice");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(path.join(root, "references", "quote-corpus.json"));
const approved = loadApprovedPosts(path.join(root, "references", "approved-posts.json"));

test("the approved posts are the voice, and a corpus line is not one of them", () => {
  assert.equal(approved.posts.length, 4);
  assert.match(approved.posts[0].text, /My condolences cannot be exaggerated\./);
  for (const post of approved.posts) {
    const verdict = judgeVoice(post.text, corpus);
    assert.equal(verdict.ok, true, `${post.id}: ${verdict.reason || ""}`);
  }
  const death = corpus.find((entry) => entry.id === "death-report-exaggerated");
  const bare = judgeVoice(death.quote, corpus);
  assert.equal(bare.ok, false);
  assert.match(bare.reason, /corpus line/);
  const antique = judgeVoice("Thou hath seen the rumor, whilst the correction looked for its shoes.", corpus);
  assert.equal(antique.ok, false);
  assert.match(antique.reason, /antique English/);
});
