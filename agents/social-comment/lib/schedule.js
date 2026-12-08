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
const MIN_GAP_MINUTES = 4 * 60;
const LAST_OFFSET = WINDOW_MINUTE_COUNT - 1;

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

function offsetToDate(slot, offset) {
  return new Date(slot.start.getTime() + offset * 60 * 1000);
}

/**
 * Two minutes inside the window, at least four hours apart.
 * The earlier minute is uniform over the times that still leave a legal later one.
 */
function pickPair(slot, random) {
  const firstMax = LAST_OFFSET - MIN_GAP_MINUTES;
  const first = Math.floor(random() * (firstMax + 1));
  const secondMin = first + MIN_GAP_MINUTES;
  const second = secondMin + Math.floor(random() * (LAST_OFFSET - secondMin + 1));
  return [offsetToDate(slot, first), offsetToDate(slot, second)];
}

function ensureSchedule(state, now, random) {
  const slot = slotForInstant(now);
  const targets = state.schedule?.targets;
  const valid = state.schedule
    && state.schedule.slotId === slot.id
    && Array.isArray(targets)
    && targets.length === 2
    && targets.every((entry) => entry && entry.at);
  if (!valid) {
    const [first, second] = pickPair(slot, random);
    state.schedule = {
      slotId: slot.id,
      targets: [
        { at: first.toISOString(), fired: false },
        { at: second.toISOString(), fired: false },
      ],
    };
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
    if (post.held) return false;
    return post.dryRun === !live && slotKeyForPost(post) === slotId;
  }).length;
}

function utcWeekId(date) {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Hourly cron calls this. It does not fetch or call the model.
 * Two minutes are chosen once per window. Each pass fires one of them.
 * The cap is the window, so a run after midnight cannot spend it again.
 */
function prepareScheduledRun({ state, now, random, postsAlready, cap }) {
  const slot = ensureSchedule(state, now, random);
  const targets = state.schedule.targets;
  const base = {
    slotId: slot.id,
    targets: targets.map((entry) => entry.at),
    active: slot.active,
  };
  if (!slot.active) {
    return { ...base, proceed: false, reason: "outside the Stockholm window" };
  }
  if (postsAlready >= cap) {
    return { ...base, proceed: false, reason: "daily cap already spent for this window" };
  }
  const due = targets
    .filter((entry) => !entry.fired && now.getTime() >= new Date(entry.at).getTime())
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  if (!due.length) {
    return { ...base, proceed: false, reason: "waiting for the next chosen minute" };
  }
  due[0].fired = true;
  return { ...base, proceed: true, reason: "a chosen minute has passed", firedAt: due[0].at };
}

module.exports = {
  TIME_ZONE,
  START_MINUTES,
  END_MINUTES,
  WINDOW_MINUTE_COUNT,
  stockholmParts,
  zonedTimeToUtc,
  MIN_GAP_MINUTES,
  slotForInstant,
  pickPair,
  ensureSchedule,
  postsInSlot,
  prepareScheduledRun,
  utcWeekId,
};
