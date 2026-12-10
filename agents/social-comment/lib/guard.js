"use strict";

const { judgeVoice } = require("./voice");

const ALLOWED_PHRASES = [
  "mark twain",
  "united states",
  "new york",
  "san francisco",
  "wall street",
  "white house",
  "supreme court",
  "associated press",
  "school boards",
  "pudd'nhead wilson",
  "king arthur",
];

const STORY_NAME_STOP = new Set([
  "The", "This", "That", "When", "After", "Before", "With", "From", "Into",
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December",
  "President", "Senator", "Congress", "Court", "World", "News", "Today",
  "Markets", "Market", "Stocks", "Stock", "House", "Senate", "America",
  "American", "United", "States", "New", "York", "Report", "Reports",
  "Mark", "Twain",
]);

function normalizeForBlocklist(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function exactCorpusMatch(quote, corpus) {
  if (typeof quote !== "string" || !quote) return null;
  return corpus.find((entry) => entry.quote === quote) || null;
}

function matchesBlocklist(text, blocklist) {
  const normalized = normalizeForBlocklist(text);
  if (!normalized) return false;
  return blocklist.some((entry) => {
    const blocked = normalizeForBlocklist(entry);
    if (blocked.length < 12) return false;
    return normalized === blocked || normalized.includes(blocked);
  });
}

function stripWrappingQuotes(value) {
  let text = String(value || "").trim();
  const pairs = [
    ['"', '"'],
    ["“", "”"],
    ["«", "»"],
  ];
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      text = text.slice(open.length, -close.length).trim();
      break;
    }
  }
  return text;
}

function framingOf(post, quote) {
  return post.split(quote).join(" ").replace(/\s+/g, " ").trim();
}

function individualInFraming(framing, item) {
  const phrases = framing.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3}\b/g) || [];
  for (const phrase of phrases) {
    if (!ALLOWED_PHRASES.includes(phrase.toLowerCase())) return phrase;
  }
  const story = `${item?.title || ""} ${item?.summary || ""}`;
  const tokens = story.match(/\b[A-Z][a-z]{2,}\b/g) || [];
  for (const token of tokens) {
    if (STORY_NAME_STOP.has(token)) continue;
    if (new RegExp(`\\b${token}\\b`).test(framing)) return token;
  }
  return null;
}

function codePointLength(value) {
  return [...value].length;
}

/**
 * The public post is new prose in the account's voice.
 * A retired quotation, a blocklisted fake, or antique English is dropped.
 * A name, a handle, or a hashtag is held. Nothing falls back to an old line.
 */
function evaluateMatch(parsed, { corpus, blocklist, item, limits }) {
  const maxPostLength = limits?.maxPostLength || 280;

  if (!parsed || parsed.type === "skip") {
    return { disposition: "skip", reason: parsed?.reason || "No match" };
  }
  if (parsed.type !== "match") {
    return { disposition: "skip", reason: "Matcher output was not a MATCH" };
  }

  const suggested = stripWrappingQuotes(parsed.suggestedPost || "");
  const viewpoint = (corpus || []).find((entry) => entry.id === String(parsed.viewpoint || "").trim());
  const entry = viewpoint || {
    id: null,
    work: "@TwainMkII",
    year: 2026,
    source_note: "written for this story",
    quote: suggested,
  };
  if (matchesBlocklist(suggested, blocklist) || matchesBlocklist(parsed.quote, blocklist)) {
    return {
      disposition: "dropped",
      reason: "Post matches the misattribution blocklist",
      quote: suggested.slice(0, 240),
    };
  }
  const voice = judgeVoice(suggested, corpus);
  const base = {
    entry,
    quote: viewpoint ? viewpoint.quote : suggested,
    quoteId: viewpoint ? viewpoint.id : null,
    why: parsed.why || "",
    confidence: parsed.confidence,
    source: formatSource(entry),
    voiceOk: false,
  };
  if (!voice.ok) {
    return {
      ...base,
      disposition: "dropped",
      reason: voice.reason,
      postText: "",
      heldPost: suggested,
    };
  }

  const problems = [];
  if (/#/.test(suggested)) problems.push("post contains a hashtag");
  if (/@\w/.test(suggested)) problems.push("post contains a handle");
  const named = individualInFraming(suggested, item);
  if (named) problems.push(`post names an individual (${named})`);
  if (codePointLength(suggested) > maxPostLength) {
    return {
      ...base,
      disposition: "review",
      reason: `Post is ${codePointLength(suggested)} characters. Refusing to cut it.`,
      postText: "",
      heldPost: suggested,
    };
  }
  if (problems.length) {
    return {
      ...base,
      disposition: "review",
      reason: problems.join("; "),
      postText: "",
      heldPost: suggested,
    };
  }

  return {
    ...base,
    disposition: "post",
    postText: suggested,
    voiceOk: true,
  };
}

function formatSource(entry) {
  const year = entry.year == null ? "n.d." : String(entry.year);
  return `${entry.work}, ${year} — ${entry.source_note}`;
}

module.exports = {
  normalizeForBlocklist,
  exactCorpusMatch,
  matchesBlocklist,
  evaluateMatch,
  individualInFraming,
  formatSource,
  codePointLength,
};
