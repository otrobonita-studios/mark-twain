"use strict";

/**
 * One posting window per Stockholm day: 07:12 through 01:13 the next morning.
 * The window crosses midnight. Europe/Stockholm is CET (UTC+1) or CEST (UTC+2);
 * the conversion below uses the zone, so the clock change is not hardcoded.
 * The DST jump itself is at 02:00, outside this window, so a window never
 * contains a missing or repeated hour.
 */

const TIME_ZONE = "Europe/Stockholm";
const START_MINUTES = 7 * 60 + 12;
const END_MINUTES = 1 * 60 + 13;
const WINDOW_MINUTE_COUNT = (24 * 60 - START_MINUTES) + END_MINUTES + 1;

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function addDays(year, month, day, delta) {
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + delta);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function dateId(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function stockholmParts(date) {
  const map = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let year = Number(map.year);
  let month = Number(map.month);
  let day = Number(map.day);
  let hour = Number(map.hour);
  if (hour === 24) {
    hour = 0;
    const next = addDays(year, month, day, 1);
    year = next.year;
    month = next.month;
    day = next.day;
  }
  return {
    year,
    month,
    day,
    hour,
    minute: Number(map.minute),
    second: Number(map.second || 0),
  };
}

function zonedTimeToUtc(year, month, day, hour, minute) {
  let utc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = stockholmParts(utc);
    const got = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const want = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = got - want;
    if (diff === 0) return utc;
    utc = new Date(utc.getTime() - diff);
  }
  throw new Error(`Could not place ${dateId(year, month, day)} ${pad(hour)}:${pad(minute)} in ${TIME_ZONE}.`);
}

/**
 * The slot that owns this instant.
 * Active from 07:12 through 01:13 next morning. In the gap, `active` is false
 * and the id is the window that opens at 07:12 later that Stockholm date.
 */
function slotForInstant(date) {
  const parts = stockholmParts(date);
  const minute = parts.hour * 60 + parts.minute;
  let start = { year: parts.year, month: parts.month, day: parts.day };
  let active = false;
  if (minute >= START_MINUTES) {
    active = true;
  } else if (minute <= END_MINUTES) {
    active = true;
    start = addDays(parts.year, parts.month, parts.day, -1);
  }
  const end = addDays(start.year, start.month, start.day, 1);
  const startUtc = zonedTimeToUtc(start.year, start.month, start.day, 7, 12);
  const endUtc = zonedTimeToUtc(end.year, end.month, end.day, 1, 13);
  return {
    id: dateId(start.year, start.month, start.day),
    active,
    start: startUtc,
    end: endUtc,
  };
}

function pickTarget(slot, random) {
  const roll = random();
  const offset = Math.min(WINDOW_MINUTE_COUNT - 1, Math.floor(roll * WINDOW_MINUTE_COUNT));
  return new Date(slot.start.getTime() + offset * 60 * 1000);
}

function ensureSchedule(state, now, random) {
  const slot = slotForInstant(now);
  if (!state.schedule || state.schedule.slotId !== slot.id || !state.schedule.target) {
    const target = pickTarget(slot, random);
    state.schedule = { slotId: slot.id, target: target.toISOString() };
  }
  return slot;
}

function slotKeyForPost(post) {
  if (post.slotId) return post.slotId;
  const when = new Date(post.createdAt);
  if (Number.isNaN(when.getTime())) return "";
  return slotForInstant(when).id;
}

function postsInSlot(state, slotId, live) {
  return (state.posts || []).filter((post) => {
    return post.dryRun === !live && slotKeyForPost(post) === slotId;
  }).length;
}

/**
 * Hourly cron calls this. It does not fetch or call the model.
 * A target is chosen once per window and reused. The cap is the window, so a
 * run after midnight cannot spend the cap a second time.
 */
function prepareScheduledRun({ state, now, random, postsAlready, cap }) {
  const slot = ensureSchedule(state, now, random);
  const target = state.schedule.target;
  const base = { slotId: slot.id, target, active: slot.active };
  if (!slot.active) {
    return { ...base, proceed: false, reason: "outside the Stockholm window" };
  }
  if (now.getTime() < new Date(target).getTime()) {
    return { ...base, proceed: false, reason: "waiting for the chosen minute" };
  }
  if (postsAlready >= cap) {
    return { ...base, proceed: false, reason: "daily cap already spent for this window" };
  }
  return { ...base, proceed: true, reason: "the chosen minute has passed" };
}

module.exports = {
  TIME_ZONE,
  START_MINUTES,
  END_MINUTES,
  WINDOW_MINUTE_COUNT,
  stockholmParts,
  zonedTimeToUtc,
  slotForInstant,
  pickTarget,
  ensureSchedule,
  postsInSlot,
  prepareScheduledRun,
};
