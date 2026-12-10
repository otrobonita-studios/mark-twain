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
  const sorted = [...ids].sort((a, b) => a - b);
  assert.deepEqual(sorted, Array.from({ length: ids.length }, (_, index) => index + 1));
  assert.equal(new Set(ids).size, ids.length);
  for (const item of data.quotes) {
    assert.ok(item.topic);
    assert.ok(item.title);
    assert.ok(item.quote.trim());
  }
  assert.ok(data.editorial.rules.length >= 6);

  const rotation = new Set(ids);
  const specials = new Set((data.calendar_quotes || []).map((item) => item.id));
  assert.equal(specials.size, (data.calendar_quotes || []).length);
  for (const id of specials) assert.equal(rotation.has(id), false);
  assert.ok(data.calendar.length >= 40);
  for (const row of data.calendar) {
    assert.ok(row.occasion);
    assert.ok(row.angle);
    assert.ok(rotation.has(row.quoteId) || specials.has(row.quoteId), row.occasion);
  }
});
