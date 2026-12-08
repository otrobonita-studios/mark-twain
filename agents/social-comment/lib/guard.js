"use strict";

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
 * Decide whether a parsed MATCH may be posted.
 * Verbatim corpus membership and the blocklist are hard drops.
 * Unsafe framing is held for a person; the quote itself is not rewritten.
 */
function evaluateMatch(parsed, { corpus, blocklist, item, limits }) {
  const maxPostLength = limits?.maxPostLength || 280;
  const maxFramingLength = limits?.maxFramingLength || 140;

  if (!parsed || parsed.type === "skip") {
    return { disposition: "skip", reason: parsed?.reason || "No match" };
  }
  if (parsed.type !== "match") {
    return { disposition: "skip", reason: "Matcher output was not a MATCH" };
  }

  const suggested = stripWrappingQuotes(parsed.suggestedPost || "");
  const entry = exactCorpusMatch(parsed.quote, corpus);
  if (matchesBlocklist(parsed.quote, blocklist) || (suggested && matchesBlocklist(suggested, blocklist))) {
    return {
      disposition: "dropped",
      reason: "Quote matches the misattribution blocklist",
      quote: String(entry?.quote || parsed.quote || "").slice(0, 240),
      quoteId: entry?.id,
    };
  }
  if (!entry) {
    return {
      disposition: "dropped",
      reason: "Quote is not an exact string from quote-corpus.json",
      quote: typeof parsed.quote === "string" ? parsed.quote.slice(0, 240) : "",
    };
  }

  const candidate = suggested.includes(entry.quote) ? suggested : entry.quote;
  const framing = framingOf(candidate, entry.quote);
  const problems = [];
  if (framing.length > maxFramingLength) problems.push("framing is too long");
  if (/#/.test(candidate)) problems.push("post contains a hashtag");
  if (/@\w/.test(framing)) problems.push("framing contains a handle");
  const named = individualInFraming(framing, item);
  if (named) problems.push(`framing names an individual (${named})`);

  const tooLong = codePointLength(candidate) > maxPostLength;
  const base = {
    entry,
    quote: entry.quote,
    quoteId: entry.id,
    why: parsed.why || "",
    confidence: parsed.confidence,
    source: formatSource(entry),
  };

  if (tooLong) {
    return {
      ...base,
      disposition: "review",
      reason: `Post is ${codePointLength(candidate)} characters. Refusing to shorten a verbatim quote.`,
      postText: entry.quote,
      heldPost: candidate,
    };
  }
  if (problems.length) {
    return {
      ...base,
      disposition: "review",
      reason: problems.join("; "),
      postText: entry.quote,
      heldPost: candidate,
    };
  }

  return {
    ...base,
    disposition: "post",
    postText: framing ? candidate : entry.quote,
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
