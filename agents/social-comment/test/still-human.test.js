"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

test("Still Human is one numbered collection with no missing ids", () => {
  const file = path.join(__dirname, "..", "references", "still-human.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.collection, "Still Human, Unfortunately");
  assert.equal(data.quotes.length, data.count);
  const ids = data.quotes.map((item) => item.id);
  assert.deepEqual(ids, Array.from({ length: ids.length }, (_, index) => index + 1));
  for (const item of data.quotes) {
    assert.ok(item.topic);
    assert.ok(item.title);
    assert.ok(item.quote.trim());
  }
  assert.equal(data.quotes[0].id, 1);
  assert.equal(data.quotes.at(-1).id, ids.length);
  assert.ok(data.editorial.rules.length >= 6);
});
