"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadCorpus, loadBlocklist } = require("../lib/corpus");
const { evaluateMatch, matchesBlocklist } = require("../lib/guard");
const { parseMatcherOutput } = require("../lib/parse");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(path.join(root, "references", "quote-corpus.json"));
const blocklist = loadBlocklist(path.join(root, "references", "misattributions.md"));
const death = corpus.find((entry) => entry.id === "death-report-exaggerated");
const blush = corpus.find((entry) => entry.id === "following-equator-blushes");
const yankee = corpus.find((entry) => entry.id === "connecticut-yankee-loyalty");

const UNION = [
  "A lie can travel halfway around the world while the truth is putting on its shoes.",
  "History doesn't repeat itself, but it does rhyme.",
  "It is easier to fool people than to convince them that they have been fooled.",
  "Whenever you find yourself on the side of the majority, it is time to pause and reflect.",
  "The coldest winter I ever spent was a summer in San Francisco.",
  "Golf is a good walk spoiled.",
  "Twenty years from now you will be more disappointed by the things that you didn't do than by the ones you did do.",
  "Kindness is the language which the deaf can hear and the blind can see.",
  "If you tell the truth, you don't have to remember anything.",
  "Clothes make the man. Naked people have little or no influence on society.",
  "Never let schooling interfere with your education.",
  "The reports of my death have been greatly exaggerated.",
  "A banker is a fellow who lends you his umbrella when the sun is shining and wants it back the minute it begins to rain.",
  "Politicians and diapers must be changed often, and for the same reason.",
  "I've had a lot of worries in my life, most of which never happened.",
  "Do the thing you fear most and the death of fear is certain.",
  "To succeed in life, you need two things: ignorance and confidence.",
];

const PLAIN = "The hour changed and the habit did not. A reader can follow the point without a phrase book.";

function match(quote, { confidence = "strong", post = PLAIN, why = "It fits the hour." } = {}) {
  return parseMatcherOutput(`MATCH
Quote: "${quote}"
Source: Somewhere, 1897 — a note
Why it fits: ${why}
Confidence: ${confidence}
Suggested post: ${post}
`);
}

const limits = { maxPostLength: 280, maxFramingLength: 140 };
const item = { id: "s1", title: "A rumor outruns the correction", summary: "Papers printed a death that had not happened." };

test("corpus quotes pass the verbatim guard and fail a one-word trim", () => {
  const ok = evaluateMatch(match(death.quote), { corpus, blocklist, item, limits });
  assert.equal(ok.disposition, "post");
  assert.equal(ok.postText, PLAIN);
  assert.equal(ok.postText.includes(death.quote), false);
  assert.equal(ok.quoteId, death.id);

  const bare = evaluateMatch(match(death.quote, { post: death.quote }), { corpus, blocklist, item, limits });
  assert.equal(bare.disposition, "dropped");
  assert.match(bare.reason, /corpus line/);
  assert.equal(bare.postText, "");

  const trimmed = blush.quote.replace(" Or needs to.", "");
  const bad = evaluateMatch(match(trimmed), { corpus, blocklist, item, limits });
  assert.equal(bad.disposition, "dropped");
  assert.match(bad.reason, /exact string/);
});

test("blocklist is the union of both former copies, and it beats the corpus", () => {
  assert.equal(fs.existsSync(path.join(root, "misattributions.md")), false);
  for (const line of UNION) {
    assert.ok(blocklist.includes(line), `missing blocklist line: ${line}`);
  }
  assert.equal(blocklist.length, UNION.length);

  for (const entry of corpus) {
    assert.equal(matchesBlocklist(entry.quote, blocklist), false, entry.id);
  }

  const exaggerated = "The reports of my death have been greatly exaggerated.";
  const dropped = evaluateMatch(match(exaggerated), { corpus, blocklist, item, limits });
  assert.equal(dropped.disposition, "dropped");
  assert.match(dropped.reason, /blocklist/);

  const curly = "History doesn\u2019t repeat itself, but it does rhyme.";
  const stillBlocked = evaluateMatch(match(curly), { corpus, blocklist, item, limits });
  assert.equal(stillBlocked.disposition, "dropped");
  assert.match(stillBlocked.reason, /blocklist/);

  const poisoned = [{
    id: "should-never-ship",
    quote: exaggerated,
    work: "Nowhere",
    year: 1900,
    source_note: "added by mistake",
    themes: ["rumor"],
  }];
  const evenIfListed = evaluateMatch(match(exaggerated), {
    corpus: poisoned,
    blocklist,
    item,
    limits,
  });
  assert.equal(evenIfListed.disposition, "dropped");
  assert.match(evenIfListed.reason, /blocklist/);
});

test("a living name, a handle, or a hashtag is held instead of posted", () => {
  const named = evaluateMatch(match(death.quote, {
    post: "Jane Doe will read this in the morning, and the correction will still be late.",
  }), { corpus, blocklist, item, limits });
  assert.equal(named.disposition, "review");
  assert.match(named.reason, /Jane Doe/);
  assert.equal(named.postText, "");

  const handle = evaluateMatch(match(death.quote, {
    post: "The correction arrived late, and @someone had already printed the rumor as fact.",
  }), { corpus, blocklist, item, limits });
  assert.equal(handle.disposition, "review");
  assert.match(handle.reason, /handle/);

  const tagged = evaluateMatch(match(death.quote, {
    post: "The correction arrived late, and the afternoon edition still wanted a #news stamp.",
  }), { corpus, blocklist, item, limits });
  assert.equal(tagged.disposition, "review");
  assert.match(tagged.reason, /hashtag/);
});

test("a plain post may stand, and a corpus line is not published in its place", () => {
  const aside = evaluateMatch(match(death.quote, {
    post: "Some things don't take a hundred years to confirm. The afternoon edition was simply early.",
  }), { corpus, blocklist, item, limits });
  assert.equal(aside.disposition, "post");
  assert.match(aside.postText, /Some things don't take a hundred years to confirm\./);
  assert.equal(aside.postText.includes(death.quote), false);

  const antique = evaluateMatch(match(death.quote, {
    post: "Thou hath heard the rumor, whilst the correction still sought its shoes and a reader.",
  }), { corpus, blocklist, item, limits });
  assert.equal(antique.disposition, "dropped");
  assert.match(antique.reason, /antique English/);

  const long = evaluateMatch(match(yankee.quote, { post: yankee.quote }), { corpus, blocklist, item, limits });
  assert.equal(long.disposition, "dropped");
  assert.match(long.reason, /corpus line/);
  assert.equal(long.postText, "");
  assert.ok([...yankee.quote].length > 280);
});

test("SKIP and a weak confidence produce no match", () => {
  const skip = parseMatcherOutput("SKIP\nReason: Only weak/topical matches available\n");
  assert.equal(skip.type, "skip");
  assert.match(skip.reason, /weak/);
  const judged = evaluateMatch(skip, { corpus, blocklist, item, limits });
  assert.equal(judged.disposition, "skip");

  const weak = parseMatcherOutput(`MATCH
Quote: "${death.quote}"
Source: Cable, 1897 — note
Why it fits: It is merely on the topic.
Confidence: weak
Suggested post: ${death.quote}
`);
  assert.equal(weak.type, "skip");
});
