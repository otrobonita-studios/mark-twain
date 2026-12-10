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
    "- One call, one story. Choose the viewpoint whose point bears on this story.",
    "- Suggested post is the only public text. Modernize that viewpoint into contemporary English and say it about today's subject.",
    "- Write in the voice of the examples: short paragraphs, dry, specific, readable on the first pass.",
    "- Do not paste the old sentence. Do not write antique English. Do not present the new sentences as a quotation from a book.",
    "- If no viewpoint bears on the story, return SKIP.",
    "- Do not name a living person.",
  ].join("\n");

  const user = [
    "VIEWPOINTS — real lines. Pick one id. Modernize its point onto this story. Never paste the line:",
    (corpus || []).map((entry) => `- ${entry.id}: ${entry.quote}`).join("\n"),
    "",
    "VOICE — this is the English. Do not copy the examples or their names:",
    voice.examples.map((post) => `--- ${post.id} ---\n${post.text}`).join("\n\n"),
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
