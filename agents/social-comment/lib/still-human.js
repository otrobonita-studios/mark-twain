"use strict";

const fs = require("fs");
const path = require("path");
const { stockholmParts } = require("./schedule");

function loadCollection(file) {
  const target = file || path.join(__dirname, "..", "references", "still-human.json");
  const data = JSON.parse(fs.readFileSync(target, "utf8"));
  if (!Array.isArray(data.quotes) || data.quotes.length === 0) {
    throw new Error("Still Human has no observations.");
  }
  return data;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function stockholmDate(now) {
  const parts = stockholmParts(now);
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    id: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
  };
}

function rowsFor(collection, date) {
  return (collection.calendar || []).filter((row) => {
    if (row.moves) {
      const listed = row.years && row.years[String(date.year)];
      return listed === date.id;
    }
    return row.month === date.month && row.day === date.day;
  });
}

function findQuote(collection, id) {
  return collection.quotes.find((item) => item.id === id)
    || (collection.calendar_quotes || []).find((item) => item.id === id)
    || null;
}

const POSTS_PER_WEEK = 4;

function blankCursor() {
  return { index: 0, lastDate: null, lastId: null, weekId: null, ordinaryDates: [] };
}

function civilDate(year, month, day) {
  return {
    year,
    month,
    day,
    id: `${year}-${pad(month)}-${pad(day)}`,
  };
}

function addCivilDays(date, delta) {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day));
  utc.setUTCDate(utc.getUTCDate() + delta);
  return civilDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

function mondayOf(date) {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const weekday = utc.getUTCDay();
  const back = weekday === 0 ? 6 : weekday - 1;
  return addCivilDays(date, -back);
}

function weekDays(monday) {
  return [0, 1, 2, 3, 4, 5, 6].map((offset) => addCivilDays(monday, offset));
}

function isSpecial(collection, date) {
  return rowsFor(collection, date).length > 0;
}

function shuffle(list, random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = copy[i];
    copy[i] = copy[j];
    copy[j] = swap;
  }
  return copy;
}

function planWeek(collection, state, date, random) {
  const monday = mondayOf(date);
  const sunday = addCivilDays(monday, 6);
  const prior = state?.stillHuman || blankCursor();
  if (prior.weekId === monday.id && Array.isArray(prior.ordinaryDates)) {
    return { weekId: prior.weekId, ordinaryDates: prior.ordinaryDates.slice() };
  }
  const days = weekDays(monday);
  const specialIds = new Set(days.filter((day) => isSpecial(collection, day)).map((day) => day.id));
  const postedOrdinary = (state?.posts || []).filter((post) => (
    !post.dryRun
    && !post.held
    && post.slotId
    && post.slotId >= monday.id
    && post.slotId <= sunday.id
    && !specialIds.has(post.slotId)
  )).length;
  const room = Math.max(0, POSTS_PER_WEEK - specialIds.size - postedOrdinary);
  const ahead = days
    .filter((day) => day.id >= date.id && !specialIds.has(day.id))
    .map((day) => day.id);
  const ordinaryDates = shuffle(ahead, random).slice(0, Math.min(room, ahead.length));
  return { weekId: monday.id, ordinaryDates };
}

/**
 * One observation for this Stockholm date.
 * A listed occasion wins and does not advance the rotation.
 * The returned `next` cursor is applied by the caller only after a live post.
 */
function chooseObservation(collection, state, now, random = Math.random) {
  const date = stockholmDate(now);
  const prior = state?.stillHuman || blankCursor();
  const week = planWeek(collection, state, date, random);
  const next = {
    index: prior.index || 0,
    lastDate: prior.lastDate || null,
    lastId: prior.lastId ?? null,
    weekId: week.weekId,
    ordinaryDates: week.ordinaryDates,
  };

  if (prior.lastDate === date.id) {
    const quote = prior.lastId == null ? null : findQuote(collection, prior.lastId);
    return {
      post: false,
      repeat: true,
      date: date.id,
      id: prior.lastId,
      title: quote ? quote.title : "",
      text: quote ? quote.quote : "",
      occasion: null,
      also: [],
      special: false,
      image: null,
      next,
    };
  }

  const rows = rowsFor(collection, date);
  if (rows.length) {
    const row = rows[0];
    const quote = findQuote(collection, row.quoteId);
    if (!quote) {
      throw new Error(`Calendar entry "${row.occasion}" points at missing id ${row.quoteId}.`);
    }
    next.lastDate = date.id;
    next.lastId = quote.id;
    return {
      post: true,
      repeat: false,
      date: date.id,
      id: quote.id,
      title: quote.title,
      text: quote.quote,
      occasion: row.occasion,
      also: rows.slice(1).map((item) => item.occasion),
      special: true,
      image: row.image || null,
      next,
    };
  }

  if (!week.ordinaryDates.includes(date.id)) {
    next.lastDate = date.id;
    next.lastId = null;
    return {
      post: false,
      repeat: false,
      date: date.id,
      id: null,
      title: "",
      text: "",
      occasion: null,
      also: [],
      special: false,
      image: null,
      reason: "not one of this week's posting days",
      next,
    };
  }

  const list = collection.quotes;
  const index = ((next.index % list.length) + list.length) % list.length;
  const quote = list[index];
  next.index = (index + 1) % list.length;
  next.lastDate = date.id;
  next.lastId = quote.id;
  return {
    post: true,
    repeat: false,
    date: date.id,
    id: quote.id,
    title: quote.title,
    text: quote.quote,
    occasion: null,
    also: [],
    special: false,
    image: null,
    next,
  };
}

module.exports = {
  POSTS_PER_WEEK,
  loadCollection,
  stockholmDate,
  chooseObservation,
};
