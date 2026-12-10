"use strict";

const { loadApprovedPosts } = require("./voice");

function clip(value, max) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * The system prompt is SKILL.md itself. The corpus and blocklist are attached
 * to the item so the model copies from the files the guard will check.
 */
function buildPrompt({ skillText, corpus, blocklist, item, approved }) {
  const voice = approved || loadApprovedPosts();
  const system = [
    skillText.trim(),
    "",
    "Operational rules for this unattended run:",
    "- Output only the MATCH or SKIP block defined above. No preamble and no code fence.",
    "- The Quote line must be copied character-for-character from the corpus JSON in the user message. It is provenance. It is not the tweet.",
    "- The Suggested post is the only public text. Write it in the voice of the approved posts below: contemporary English, short paragraphs, dry, specific, readable on the first pass.",
    "- Do not paste the corpus quote into the Suggested post. Do not write a nineteenth-century joke, and do not use antique diction.",
    "- If the point cannot be said in that plain voice, return SKIP.",
    "- A weak or merely topical fit is a SKIP.",
    "- Do not name a living person in the suggested post.",
  ].join("\n");

  const user = [
    "CORPUS JSON (the only permitted quotes):",
    JSON.stringify(corpus.map((entry) => ({
      id: entry.id,
      quote: entry.quote,
      work: entry.work,
      year: entry.year,
      source_note: entry.source_note,
      themes: entry.themes,
    })), null, 2),
    "",
    "APPROVED POSTS — match this English. Do not copy them. Do not copy their names:",
    voice.posts.map((post) => `--- ${post.id} ---\n${post.text}`).join("\n\n"),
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
