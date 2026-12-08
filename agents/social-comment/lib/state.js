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

function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

function quoteAlreadyPosted(state, quoteId) {
  return state.posts.some((post) => post.quoteId === quoteId && post.dryRun === false);
}

function storyAlreadySettled(state, storyId, live) {
  const prior = state.seen[storyId];
  if (!prior) return false;
  if (prior.disposition === "capped") return false;
  if (prior.disposition === "dry_run" && live) return false;
  return true;
}

function postsToday(state, today, live) {
  return state.posts.filter((post) => {
    return post.createdAt.slice(0, 10) === today && post.dryRun === !live;
  }).length;
}

module.exports = {
  emptyState,
  loadState,
  saveState,
  utcDay,
  quoteAlreadyPosted,
  storyAlreadySettled,
  postsToday,
};
