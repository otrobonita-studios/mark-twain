"use strict";

function field(block, label) {
  const match = block.match(new RegExp(`^${label}:\\s*(.*)$`, "im"));
  if (!match) return "";
  return match[1].replace(/[*_`]/g, "").trim();
}

function unwrapQuote(value) {
  let text = value.trim();
  const pairs = [
    ['"', '"'],
    ["“", "”"],
  ];
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      return text.slice(open.length, -close.length);
    }
  }
  return text;
}

/**
 * Parse the MATCH / SKIP block defined in SKILL.md.
 * Anything that is not that block becomes a SKIP. Silence is the safe default.
 */
function parseMatcherOutput(text) {
  if (!text || !String(text).trim()) {
    return { type: "skip", reason: "Empty matcher output" };
  }

  let raw = String(text).trim().replace(/\r\n/g, "\n");
  raw = raw.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "").trim();

  const lines = raw.split("\n");
  const start = lines.findIndex((line) => /^(MATCH|SKIP)\s*$/i.test(line.trim()));
  if (start === -1) {
    return { type: "skip", reason: "Matcher output was neither MATCH nor SKIP" };
  }

  const kind = lines[start].trim().toUpperCase();
  const block = lines.slice(start).join("\n").trim();

  if (kind === "SKIP") {
    const reason = field(block, "Reason") || "No match";
    return { type: "skip", reason };
  }

  const quoteLine = field(block, "Quote");
  const confidence = field(block, "Confidence").toLowerCase();
  if (confidence !== "strong" && confidence !== "borderline") {
    return {
      type: "skip",
      reason: confidence
        ? `Confidence "${confidence}" is not strong or borderline`
        : "MATCH was missing Confidence",
    };
  }

  const suggestedMatch = block.match(/^Suggested post:\s*([\s\S]*)$/im);
  const suggestedPost = suggestedMatch ? suggestedMatch[1].trim() : "";
  if (!suggestedPost && !quoteLine) {
    return { type: "skip", reason: "MATCH was missing the post" };
  }

  return {
    type: "match",
    quote: unwrapQuote(quoteLine),
    viewpoint: field(block, "Viewpoint"),
    source: field(block, "Source"),
    why: field(block, "Why it fits"),
    confidence,
    suggestedPost,
  };
}

module.exports = { parseMatcherOutput };
