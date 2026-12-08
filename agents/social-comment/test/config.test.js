"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { liveEnabled, loadConfig } = require("../lib/config");
const { completeText } = require("../lib/llm");
const { loadState, saveState } = require("../lib/state");

test("dry-run stays on until it is explicitly enabled, and --dry-run wins", () => {
  assert.equal(liveEnabled({}), false);
  assert.equal(liveEnabled({ SOCIAL_COMMENT_ENABLED: "false" }), false);
  assert.equal(liveEnabled({ SOCIAL_COMMENT_ENABLED: "yes" }), false);
  assert.equal(liveEnabled({ SOCIAL_COMMENT_ENABLED: "true" }), true);
  assert.equal(liveEnabled({}, ["--live"]), true);
  assert.equal(liveEnabled({ SOCIAL_COMMENT_ENABLED: "true" }, ["--dry-run"]), false);
  assert.equal(liveEnabled({}, ["--live", "--dry-run"]), false);
});

test("env overrides the config file, and an empty cap override is ignored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twain-config-"));
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, JSON.stringify({
    source: "rss",
    dailyPostCap: 1,
    maxItems: 5,
    feeds: [],
  }));
  const config = loadConfig({
    SOCIAL_COMMENT_CONFIG: file,
    SOCIAL_COMMENT_SOURCE: "file",
    SOCIAL_COMMENT_DAILY_CAP: "",
    SOCIAL_COMMENT_MAX_ITEMS: "3",
    SOCIAL_COMMENT_ITEMS_FILE: "/tmp/items.json",
  }, dir);
  assert.equal(config.source, "file");
  assert.equal(config.dailyPostCap, 1);
  assert.equal(config.maxItems, 3);
  assert.equal(config.itemsFile, "/tmp/items.json");
});

test("a missing LLM key refuses to invent a match", async () => {
  let called = false;
  await assert.rejects(
    () => completeText({
      system: "skill",
      user: "item",
      env: {},
      fetchImpl: () => {
        called = true;
        throw new Error("network");
      },
    }),
    /DEEPSEEK_API_KEY/,
  );
  assert.equal(called, false);
});

test("a corrupt posted-log is not reset", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twain-state-"));
  const file = path.join(dir, "agent-state.json");
  fs.writeFileSync(file, "{");
  assert.throws(() => loadState(file), /Refusing to reset/);

  const state = {
    version: 1,
    posts: [],
    reviews: [],
    seen: {},
    capped: {},
  };
  const dest = path.join(dir, "nested", "agent-state.json");
  saveState(dest, state);
  assert.deepEqual(loadState(dest), state);
});
