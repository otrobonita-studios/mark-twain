"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { emptyState } = require("../lib/state");
const {
  stockholmParts,
  slotForInstant,
  pickTarget,
  prepareScheduledRun,
  WINDOW_MINUTE_COUNT,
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

test("the chosen minute stays inside the window and is not re-rolled", () => {
  const slot = slotForInstant(new Date("2026-01-15T12:00:00.000Z"));
  assert.equal(slot.end.getTime() - slot.start.getTime(), (WINDOW_MINUTE_COUNT - 1) * 60 * 1000);

  const earliest = pickTarget(slot, () => 0);
  const latest = pickTarget(slot, () => 0.999999);
  assert.equal(earliest.toISOString(), slot.start.toISOString());
  assert.equal(latest.toISOString(), slot.end.toISOString());

  const state = emptyState();
  let rolls = 0;
  const random = () => {
    rolls += 1;
    return 0.5;
  };
  const first = prepareScheduledRun({
    state, now: slot.start, random, postsAlready: 0, cap: 1,
  });
  const second = prepareScheduledRun({
    state, now: slot.end, random, postsAlready: 0, cap: 1,
  });
  assert.equal(rolls, 1);
  assert.equal(first.target, second.target);
  assert.equal(first.proceed, false);
  assert.match(first.reason, /waiting/);
  assert.equal(second.proceed, true);
});

test("a repeated run after the cap is spent does not proceed", () => {
  const now = new Date("2026-01-15T18:00:00.000Z");
  const state = emptyState();
  const open = prepareScheduledRun({
    state, now, random: () => 0, postsAlready: 0, cap: 1,
  });
  assert.equal(open.proceed, true);
  const closed = prepareScheduledRun({
    state, now: new Date(now.getTime() + 60 * 60 * 1000), random: () => 0.9, postsAlready: 1, cap: 1,
  });
  assert.equal(closed.proceed, false);
  assert.match(closed.reason, /cap/);
  assert.equal(closed.slotId, open.slotId);
});

test("the gap before 07:12 stores the upcoming window and does not proceed", () => {
  const state = emptyState();
  const gate = prepareScheduledRun({
    state,
    now: new Date("2026-01-15T05:00:00.000Z"),
    random: () => 0.25,
    postsAlready: 0,
    cap: 1,
  });
  assert.equal(gate.proceed, false);
  assert.equal(gate.active, false);
  assert.equal(gate.slotId, "2026-01-15");
  assert.ok(state.schedule.target);
});
