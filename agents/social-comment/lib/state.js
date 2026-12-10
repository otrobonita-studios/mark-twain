"use strict";

const fs = require("fs");
const path = require("path");

function emptyState() {
  return {
    version: 1,
    posts: [],
    reviews: [],
    seen: {},
    capped: {},
    schedule: null,
    following: null,
  };
}

function loadState(file) {
  if (!fs.existsSync(file)) return emptyState();
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`Posted-log at ${file} is not valid JSON. Refusing to reset it, because that could post a line twice. ${err.message}`);
  }
  if (!data || data.version !== 1 || !Array.isArray(data.posts) || !Array.isArray(data.reviews)) {
    throw new Error(`Posted-log at ${file} has an unexpected shape. Refusing to reset it.`);
  }
  data.seen = data.seen || {};
  data.capped = data.capped || {};
  return data;
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function quoteAlreadyPosted(state, quoteId) {
  return state.posts.some((post) => post.quoteId === quoteId && post.dryRun === false && !post.held);
}

function textAlreadyPosted(state, text) {
  const norm = String(text || "").trim();
  if (!norm) return false;
  return state.posts.some((post) => post.text === norm && post.dryRun === false && !post.held);
}

function storyAlreadySettled(state, storyId, live) {
  const prior = state.seen[storyId];
  if (!prior) return false;
  if (prior.disposition === "capped") return false;
  if (prior.disposition === "dry_run" && live) return false;
  return true;
}

module.exports = {
  emptyState,
  loadState,
  saveState,
  quoteAlreadyPosted,
  textAlreadyPosted,
  storyAlreadySettled,
};
