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

function loadVoice(file) {
  const target = file || path.join(__dirname, "..", "references", "quote-corpus.json");
  const data = JSON.parse(fs.readFileSync(target, "utf8"));
  if (!Array.isArray(data.examples) || data.examples.length === 0) {
    throw new Error("Voice corpus has no examples.");
  }
  return data;
}

function containsRetiredLine(text, retired) {
  const hay = normalize(text);
  if (!hay) return null;
  return (retired || []).find((entry) => {
    const quote = normalize(entry.quote);
    return quote.length >= 12 && hay.includes(quote);
  }) || null;
}

function archaicTokens(text) {
  const hay = ` ${normalize(text)} `;
  const found = ARCHAIC.filter((word) => hay.includes(` ${word} `));
  if (/(^|[^a-z])'tis([^a-z]|$)/.test(hay)) found.push("'tis");
  return found;
}

function judgeVoice(text, retired) {
  const raw = String(text || "").trim();
  if (!raw) return { ok: false, reason: "No post was written." };
  const old = containsRetiredLine(raw, retired);
  if (old) {
    return { ok: false, reason: `Public text repeats a retired quotation (${old.id}).` };
  }
  const antique = archaicTokens(raw);
  if (antique.length) {
    return { ok: false, reason: `Public text uses antique English (${antique.join(", ")}).` };
  }
  const words = raw.split(/\s+/);
  if (words.length < 8 || !/[.?!]/.test(raw)) {
    return { ok: false, reason: "Public text is too slight to stand as the post." };
  }
  return { ok: true };
}

module.exports = { loadVoice, judgeVoice, containsRetiredLine, archaicTokens };
