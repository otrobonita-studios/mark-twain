"use strict";

/**
 * Default matcher when no paid model is configured.
 * It never writes a line. It only selects a corpus quote whose themes
 * the item's words actually touch, and it would rather SKIP.
 */

const THEME_WORDS = [
  ["stocks", ["stock", "stocks", "nasdaq", "shares", "equities"]],
  ["speculation", ["bubble", "speculate", "forecast"]],
  ["markets", ["market", "markets", "trading", "trader"]],
  ["finance", ["bank", "banks", "inflation"]],
  ["congress", ["congress", "senate", "lawmakers", "capitol"]],
  ["government", ["government", "governor", "minister", "parliament"]],
  ["politics", ["election", "campaign", "ballot"]],
  ["war", ["war", "invasion", "troops", "missile", "ceasefire"]],
  ["journalism", ["newspaper", "reporter", "headline"]],
  ["science", ["scientist", "scientists", "laboratory", "researchers"]],
  ["education", ["school", "schools", "university", "students", "curriculum"]],
  ["hypocrisy", ["hypocrisy", "scandal"]],
  ["wealth", ["billionaire", "fortune"]],
];

function detectedThemes(text) {
  const found = new Set();
  const hay = String(text || "");
  for (const [theme, words] of THEME_WORDS) {
    const hit = words.some((word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b${escaped}\\b`, "i").test(hay);
    });
    if (hit) found.add(theme);
  }
  return found;
}

function themeScore(entry, themes) {
  return (entry.themes || []).reduce((count, theme) => count + (themes.has(theme) ? 1 : 0), 0);
}

function matchLocally({ corpus, item }) {
  const themes = detectedThemes(`${item?.title || ""}\n${item?.summary || ""}`);
  let best = null;
  let bestScore = 0;
  for (const entry of corpus) {
    const value = themeScore(entry, themes);
    if (value > bestScore) {
      best = entry;
      bestScore = value;
    }
  }
  if (!best || bestScore < 1) {
    return "SKIP\nReason: No theme in this story is worth a post\n";
  }
  return "SKIP\nReason: A theme is in range, but this run has no model and will not publish a retired quotation.\n";
}

module.exports = { matchLocally, detectedThemes };
