"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const zipPath = path.join(root, "twain-quote-matcher.skill");

function readZip(name) {
  const script = [
    "import zipfile, sys",
    "with zipfile.ZipFile(sys.argv[1]) as z:",
    "    sys.stdout.buffer.write(z.read(sys.argv[2]))",
  ].join("\n");
  return execFileSync("python3", ["-c", script, zipPath, name]);
}

test("the skill package carries the same spec, corpus, and blocklist as the folder", () => {
  const files = {
    "twain-quote-matcher/SKILL.md": path.join(root, "SKILL.md"),
    "twain-quote-matcher/references/quote-corpus.json": path.join(root, "references", "quote-corpus.json"),
    "twain-quote-matcher/references/misattributions.md": path.join(root, "references", "misattributions.md"),
  };
  for (const [entry, disk] of Object.entries(files)) {
    assert.deepEqual(readZip(entry), fs.readFileSync(disk));
  }
});
