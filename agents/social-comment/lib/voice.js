"use strict";

const fs = require("fs");
const path = require("path");

const ARCHAIC = [
  "thou", "thee", "thy", "thine", "hath", "doth", "dost", "hast",
  "whilst", "wherefore", "prithee", "forsooth", "methinks",
  "peradventure", "betwixt", "anon", "verily", "unto", "thereof",
  "herein", "therein", "nay",
];

function normalize(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function loadApprovedPosts(file) {
  const target = file || path.join(__dirname, "..", "references", "approved-posts.json");
  const data = JSON.parse(fs.readFileSync(target, "utf8"));
  if (!Array.isArray(data.posts) || data.posts.length === 0) {
    throw new Error("Approved-post file has no posts.");
  }
  return data;
}

function containsCorpusQuote(text, corpus) {
  const hay = normalize(text);
  if (!hay) return null;
  return (corpus || []).find((entry) => {
    const quote = normalize(entry.quote);
    return quote.length >= 12 && hay.includes(quote);
  }) || null;
}

function archaicTokens(text) {
  const hay = ` ${normalize(text)} `;
  const found = ARCHAIC.filter((word) => hay.includes(` ${word} `));
  if (/(^|[^a-z])'tis([^a-z]|$)/.test(hay) || /(^|[^a-z])tis([^a-z]|$)/.test(hay)) found.push("'tis");
  return found;
}

/**
 * The public post has to read like the approved posts. A corpus line,
 * alone or pasted in, is the failure this check exists to stop.
 */
function judgeVoice(text, corpus) {
  const raw = String(text || "").trim();
  if (!raw) return { ok: false, reason: "No plain-English post was written." };
  const quoted = containsCorpusQuote(raw, corpus);
  if (quoted) {
    return { ok: false, reason: `Public text repeats a corpus line (${quoted.id}). The old sentence stays off the post.` };
  }
  const antique = archaicTokens(raw);
  if (antique.length) {
    return { ok: false, reason: `Public text uses antique English (${antique.join(", ")}).` };
  }
  const words = raw.split(/\s+/);
  if (words.length < 8 || !/[.?!]/.test(raw)) {
    return { ok: false, reason: "Public text is too slight to stand in for the post." };
  }
  return { ok: true };
}

module.exports = {
  loadApprovedPosts,
  judgeVoice,
  containsCorpusQuote,
  archaicTokens,
  normalize,
};
