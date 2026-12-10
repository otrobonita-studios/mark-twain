"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { chooseObservation, loadCollection, stockholmDate } = require("../lib/still-human");

const collection = loadCollection();

function at(iso) {
  return new Date(iso);
}

test("1 January uses the New Year line and does not spend the rotation", () => {
  const state = {};
  const pick = chooseObservation(collection, state, at("2027-01-01T09:00:00.000Z"));
  assert.equal(stockholmDate(at("2027-01-01T09:00:00.000Z")).id, "2027-01-01");
  assert.equal(pick.special, true);
  assert.equal(pick.occasion, "New Year's Day");
  assert.equal(pick.id, 360);
  assert.equal(pick.next.index, 0);
  assert.equal(pick.text.includes("Mark Twain"), false);
});

test("a movable date uses the year entry", () => {
  const pick = chooseObservation(collection, {}, at("2027-02-08T10:00:00.000Z"));
  assert.equal(pick.date, "2027-02-08");
  assert.equal(pick.occasion, "Ramadan begins");
  assert.equal(pick.id, 100);
  assert.equal(pick.next.index, 0);
});

test("an ordinary day takes the next observation and the next day continues", () => {
  const first = chooseObservation(collection, {}, at("2027-01-02T10:00:00.000Z"));
  assert.equal(first.special, false);
  assert.equal(first.next.index, 1);
  const second = chooseObservation(collection, { stillHuman: first.next }, at("2027-01-03T10:00:00.000Z"));
  assert.equal(second.id === first.id, false);
  assert.equal(second.next.index, 2);
});

test("the same Stockholm date does not advance a second time", () => {
  const first = chooseObservation(collection, {}, at("2027-01-02T08:00:00.000Z"));
  const again = chooseObservation(collection, { stillHuman: first.next }, at("2027-01-02T20:00:00.000Z"));
  assert.equal(again.repeat, true);
  assert.equal(again.id, first.id);
  assert.equal(again.next.index, first.next.index);
});

test("19 November keeps the first listed occasion and names the other", () => {
  const pick = chooseObservation(collection, {}, at("2027-11-19T10:00:00.000Z"));
  assert.equal(pick.occasion, "International Men's Day");
  assert.deepEqual(pick.also, ["World Toilet Day"]);
});
