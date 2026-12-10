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

function blankCursor() {
  return { index: 0, lastDate: null, lastId: null };
}

/**
 * One observation for this Stockholm date.
 * A listed occasion wins and does not advance the rotation.
 * The returned `next` cursor is applied by the caller only after a live post.
 */
function chooseObservation(collection, state, now) {
  const date = stockholmDate(now);
  const prior = state?.stillHuman || blankCursor();
  const next = { index: prior.index || 0, lastDate: prior.lastDate || null, lastId: prior.lastId ?? null };

  if (prior.lastDate === date.id && prior.lastId != null) {
    const quote = findQuote(collection, prior.lastId);
    return {
      repeat: true,
      date: date.id,
      id: prior.lastId,
      title: quote ? quote.title : "",
      text: quote ? quote.quote : "",
      occasion: null,
      also: [],
      special: false,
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
      repeat: false,
      date: date.id,
      id: quote.id,
      title: quote.title,
      text: quote.quote,
      occasion: row.occasion,
      also: rows.slice(1).map((item) => item.occasion),
      special: true,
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
    repeat: false,
    date: date.id,
    id: quote.id,
    title: quote.title,
    text: quote.quote,
    occasion: null,
    also: [],
    special: false,
    next,
  };
}

module.exports = {
  loadCollection,
  stockholmDate,
  chooseObservation,
};
