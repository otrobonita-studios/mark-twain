"use strict";

const { loadVoice } = require("./voice");

function clip(value, max) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * The system prompt is SKILL.md itself. The corpus and blocklist are attached
 * to the item so the model copies from the files the guard will check.
 */
function buildPrompt({ skillText, corpus, blocklist, item }) {
  const voice = loadVoice();
  const system = [
    skillText.trim(),
    "",
    "Operational rules for this unattended run:",
    "- Output only the MATCH or SKIP block defined above. No preamble and no code fence.",
    "- Suggested post is the only public text. Write it for this story, in the voice of the examples.",
    "- Contemporary English, short paragraphs, dry, specific. A reader follows it on the first pass.",
    "- Do not paste a retired quotation. Do not write antique English. Do not present the post as a line from an old book.",
    "- A stretch, a lecture, or a mere topic match is a SKIP.",
    "- Do not name a living person.",
  ].join("\n");

  const user = [
    "VOICE — match this English. Do not copy the examples, and do not copy their names:",
    voice.examples.map((post) => `--- ${post.id} ---\n${post.text}`).join("\n\n"),
    "",
    "RETIRED QUOTATIONS — never put these in the post:",
    (corpus || []).map((entry) => `- ${entry.quote}`).join("\n"),
    "",
    "BLOCKLIST — never output these, verbatim or rewritten:",
    blocklist.map((line) => `- ${line}`).join("\n"),
    "",
    "INPUT:",
    `Title: ${clip(item.title, 300)}`,
    `Link: ${item.url || ""}`,
    `Published: ${item.publishedAt || ""}`,
    `Text: ${clip(item.summary, 1200)}`,
    "",
    "Return the skill output now.",
  ].join("\n");

  return { system, user };
}

module.exports = { buildPrompt };
