"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("the state-branch marker only turns off that branch's Vercel deploy", () => {
  const file = path.join(__dirname, "..", "state-branch-vercel.json");
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(config), ["git"]);
  assert.deepEqual(config.git, {
    deploymentEnabled: { "social-comment-state": false },
  });
});
