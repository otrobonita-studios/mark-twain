"use strict";

const fs = require("fs");

/**
 * Load the verified corpus. Accepts the documented `{ _schema, quotes }`
 * document or a bare array, so an older file still loads.
 */
function loadCorpus(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const quotes = Array.isArray(data) ? data : data.quotes;
  if (!Array.isArray(quotes) || quotes.length === 0) {
    throw new Error(`Quote corpus at ${file} is empty.`);
  }
  const ids = new Set();
  for (const entry of quotes) {
    if (!entry || typeof entry.quote !== "string" || !entry.quote.trim()) {
      throw new Error("Corpus entry is missing a verbatim quote.");
    }
    if (!entry.id || typeof entry.id !== "string") {
      throw new Error(`Corpus quote is missing an id: ${entry.quote.slice(0, 48)}`);
    }
    if (ids.has(entry.id)) {
      throw new Error(`Duplicate corpus id: ${entry.id}`);
    }
    ids.add(entry.id);
  }
  return quotes;
}

/**
 * Pull the quoted lines out of the blocklist. The markdown is the human
 * source of truth; this is the list the guard compares against.
 */
function extractBlocklist(markdown) {
  const found = [];
  const re = /\*\*[“"]([^”"]+)[”"]\*\*/g;
  let match;
  while ((match = re.exec(markdown))) {
    const quote = match[1].trim();
    if (quote && !found.includes(quote)) found.push(quote);
  }
  if (found.length === 0) {
    throw new Error("Blocklist markdown contains no quoted lines.");
  }
  return found;
}

function loadBlocklist(file) {
  return extractBlocklist(fs.readFileSync(file, "utf8"));
}

module.exports = {
  loadCorpus,
  loadBlocklist,
  extractBlocklist,
};
