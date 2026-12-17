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
  const state = { stillHuman: { index: 0, weekId: "2026-12-28", ordinaryDates: ["2027-01-02", "2027-01-03"] } };
  const first = chooseObservation(collection, state, at("2027-01-02T10:00:00.000Z"));
  assert.equal(first.post, true);
  assert.equal(first.special, false);
  assert.equal(first.next.index, 1);
  const second = chooseObservation(collection, { stillHuman: first.next }, at("2027-01-03T10:00:00.000Z"));
  assert.equal(second.post, true);
  assert.notEqual(second.id, first.id);
  assert.equal(second.next.index, 2);
});

test("a day that was not drawn is skipped, and a special day still posts", () => {
  const state = { stillHuman: { index: 4, weekId: "2026-12-28", ordinaryDates: ["2027-01-03"] } };
  const skipped = chooseObservation(collection, state, at("2027-01-02T10:00:00.000Z"));
  assert.equal(skipped.post, false);
  assert.equal(skipped.next.index, 4);
  const special = chooseObservation(collection, { stillHuman: skipped.next }, at("2027-01-01T10:00:00.000Z"));
  assert.equal(special.post, true);
  assert.equal(special.id, 360);
  assert.equal(special.next.index, 4);
});

test("four specials in a week leave no ordinary day", () => {
  const tiny = {
    quotes: [
      { id: 1, title: "One", quote: "One plain sentence is enough for this observation today." },
    ],
    calendar: [4, 5, 6, 7].map((day) => ({
      month: 1, day, occasion: `Day ${day}`, moves: false, quoteId: 1,
    })),
    calendar_quotes: [],
  };
  const pick = chooseObservation(tiny, {}, at("2027-01-08T10:00:00.000Z"), () => 0);
  assert.equal(pick.post, false);
  assert.equal(pick.next.index, 0);
  assert.deepEqual(pick.next.ordinaryDates, []);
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
