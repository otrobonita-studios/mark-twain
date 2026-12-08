"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { emptyState } = require("../lib/state");
const {
  stockholmParts,
  slotForInstant,
  prepareScheduledRun,
  MIN_GAP_MINUTES,
} = require("../lib/schedule");

function wall(iso) {
  const parts = stockholmParts(new Date(iso));
  return { hour: parts.hour, minute: parts.minute, day: parts.day, month: parts.month };
}

test("07:12 and 01:13 are inside the window in both CET and CEST", () => {
  assert.deepEqual(wall("2026-01-15T06:12:00.000Z"), { hour: 7, minute: 12, day: 15, month: 1 });
  assert.equal(slotForInstant(new Date("2026-01-15T06:11:00.000Z")).active, false);
  assert.equal(slotForInstant(new Date("2026-01-15T06:12:00.000Z")).active, true);
  assert.equal(slotForInstant(new Date("2026-01-16T00:13:00.000Z")).active, true);
  assert.equal(slotForInstant(new Date("2026-01-16T00:14:00.000Z")).active, false);

  assert.deepEqual(wall("2026-07-15T05:12:00.000Z"), { hour: 7, minute: 12, day: 15, month: 7 });
  assert.equal(slotForInstant(new Date("2026-07-15T05:11:00.000Z")).active, false);
  assert.equal(slotForInstant(new Date("2026-07-15T05:12:00.000Z")).active, true);
  assert.equal(slotForInstant(new Date("2026-07-15T23:13:00.000Z")).active, true);
  assert.equal(slotForInstant(new Date("2026-07-15T23:14:00.000Z")).active, false);
});

test("a window that crosses midnight is one slot, including across UTC midnight", () => {
  const evening = slotForInstant(new Date("2026-01-15T22:30:00.000Z"));
  const afterMidnight = slotForInstant(new Date("2026-01-16T00:05:00.000Z"));
  const nextWindow = slotForInstant(new Date("2026-01-16T08:00:00.000Z"));
  assert.equal(evening.active, true);
  assert.equal(afterMidnight.active, true);
  assert.equal(evening.id, afterMidnight.id);
  assert.equal(evening.id, "2026-01-15");
  assert.notEqual(nextWindow.id, evening.id);
  assert.equal(nextWindow.id, "2026-01-16");
});

test("two chosen minutes sit inside the window and at least four hours apart", () => {
  const slot = slotForInstant(new Date("2026-01-15T12:00:00.000Z"));
  const state = emptyState();
  prepareScheduledRun({
    state,
    now: new Date("2026-01-15T05:00:00.000Z"),
    random: () => 0,
    postsAlready: 0,
    cap: 2,
  });
  const times = state.schedule.targets.map((entry) => new Date(entry.at).getTime());
  assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= MIN_GAP_MINUTES * 60 * 1000);
  assert.ok(times[0] >= slot.start.getTime());
  assert.ok(times[1] <= slot.end.getTime());
});

test("each due minute fires once, and the cap still stops a third send", () => {
  const state = emptyState();
  const early = new Date("2026-01-15T05:00:00.000Z");
  prepareScheduledRun({
    state, now: early, random: () => 0, postsAlready: 0, cap: 2,
  });
  const [first, second] = state.schedule.targets.map((entry) => new Date(entry.at));
  const opened = prepareScheduledRun({
    state, now: first, random: () => 0.9, postsAlready: 0, cap: 2,
  });
  assert.equal(opened.proceed, true);
  assert.equal(state.schedule.targets[0].fired, true);
  assert.equal(state.schedule.targets[1].fired, false);
  const later = prepareScheduledRun({
    state, now: second, random: () => 0.2, postsAlready: 1, cap: 2,
  });
  assert.equal(later.proceed, true);
  const stopped = prepareScheduledRun({
    state, now: second, random: () => 0.2, postsAlready: 2, cap: 2,
  });
  assert.equal(stopped.proceed, false);
  assert.match(stopped.reason, /cap/);
});

test("the gap before 07:12 stores the upcoming window and does not proceed", () => {
  const state = emptyState();
  const gate = prepareScheduledRun({
    state,
    now: new Date("2026-01-15T05:00:00.000Z"),
    random: () => 0.25,
    postsAlready: 0,
    cap: 2,
  });
  assert.equal(gate.proceed, false);
  assert.equal(gate.active, false);
  assert.equal(gate.slotId, "2026-01-15");
  assert.equal(state.schedule.targets.length, 2);
});
