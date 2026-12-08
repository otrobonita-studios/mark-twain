"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { emptyState } = require("../lib/state");
const { watchAccounts, fetchXItems, toCandidate } = require("../lib/x-read");

const env = {
  X_API_KEY: "k",
  X_API_SECRET: "s",
  X_ACCESS_TOKEN: "t",
  X_ACCESS_TOKEN_SECRET: "ts",
  X_API_BASE: "https://api.x.com/2",
};

const config = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf8"));

function json(data) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

function mockX(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    for (const [needle, body] of routes) {
      if (String(url).includes(needle)) return json(body);
    }
    throw new Error(`unexpected ${url}`);
  };
  return { calls, fetchImpl };
}

test("the seed list is the four named accounts and does not invent a Karp handle", () => {
  assert.deepEqual(config.seedAccounts, ["elonmusk", "sama", "peterthiel", "PalantirTech"]);
  assert.equal(config.seedAccounts.some((name) => /karp/i.test(name)), false);
  assert.match(config.seedNote, /Alex Karp/);
});

test("a protected author and a limited reply are marked, and a mention summons us", () => {
  const usersById = {
    1: { id: "1", username: "sama", protected: false },
    2: { id: "2", username: "quiet", protected: true },
  };
  const open = toCandidate({
    id: "10",
    text: "A model can be confident and wrong.",
    author_id: "1",
    conversation_id: "10",
    reply_settings: "everyone",
    entities: { mentions: [{ username: "TwainMkII" }] },
  }, { usersById, tweetsById: {}, handle: "TwainMkII" });
  assert.equal(open.summoned, true);
  assert.equal(open.replyLimited, false);
  assert.equal(open.url, "https://x.com/sama/status/10");

  const limited = toCandidate({
    id: "11",
    text: "Subscribers only.",
    author_id: "1",
    reply_settings: "mentionedUsers",
  }, { usersById, tweetsById: {}, handle: "TwainMkII" });
  assert.equal(limited.replyLimited, true);
  assert.equal(limited.summoned, false);

  const hidden = toCandidate({
    id: "12",
    text: "Private.",
    author_id: "2",
  }, { usersById, tweetsById: {}, handle: "TwainMkII" });
  assert.equal(hidden.protected, true);
});

test("the follow list is cached for a day, and an empty list uses the seed", async () => {
  const now = new Date("2026-01-15T12:00:00.000Z");
  const state = emptyState();
  const first = mockX([
    ["/following", { data: [
      { id: "1", username: "sama", protected: false },
      { id: "2", username: "quiet", protected: true },
    ] }],
    ["/users/me", { data: { id: "99", username: "TwainMkII" } }],
  ]);
  const watched = await watchAccounts(config, {
    env, fetchImpl: first.fetchImpl, state, now,
  });
  assert.deepEqual(watched.accounts.map((account) => account.username), ["sama"]);
  assert.equal(watched.source, "following");

  const second = mockX([
    ["/following", { data: [] }],
    ["/users/me", { data: { id: "99", username: "TwainMkII" } }],
  ]);
  const cached = await watchAccounts(config, {
    env, fetchImpl: second.fetchImpl, state, now: new Date(now.getTime() + 60 * 60 * 1000),
  });
  assert.equal(cached.source, "cache");
  assert.equal(second.calls.length, 0);

  state.following = {
    fetchedAt: now.toISOString(),
    userId: "me",
    username: "TwainMkII",
    accounts: [],
  };
  const seeded = mockX([
    ["/users/by", { data: [
      { id: "e", username: "elonmusk", protected: false },
      { id: "s", username: "sama", protected: false },
      { id: "p", username: "peterthiel", protected: false },
      { id: "t", username: "PalantirTech", protected: false },
    ] }],
  ]);
  const fallback = await watchAccounts(config, {
    env, fetchImpl: seeded.fetchImpl, state, now,
  });
  assert.equal(fallback.source, "seed");
  assert.deepEqual(fallback.accounts.map((account) => account.username), [
    "elonmusk", "sama", "peterthiel", "PalantirTech",
  ]);
  assert.equal(seeded.calls.some((url) => url.includes("/following")), false);
});

test("timeline reads skip our own posts and keep the post text as the candidate", async () => {
  const state = emptyState();
  state.following = {
    fetchedAt: "2026-01-15T12:00:00.000Z",
    userId: "me",
    username: "TwainMkII",
    accounts: [{ id: "1", username: "sama", protected: false }],
  };
  const { fetchImpl } = mockX([
    ["/tweets", {
      data: [
        {
          id: "50",
          text: "The lab announced a certainty.",
          author_id: "1",
          conversation_id: "50",
          created_at: "2026-01-15T11:00:00.000Z",
          reply_settings: "everyone",
        },
        {
          id: "51",
          text: "My own aside.",
          author_id: "me",
          conversation_id: "51",
          created_at: "2026-01-15T11:05:00.000Z",
        },
      ],
      includes: {
        users: [
          { id: "1", username: "sama", protected: false },
          { id: "me", username: "TwainMkII", protected: false },
        ],
      },
    }],
  ]);
  const items = await fetchXItems(
    { ...config, maxItems: 5, maxPostsPerAccount: 5 },
    { env, fetchImpl, state, now: new Date("2026-01-15T12:30:00.000Z") },
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "50");
  assert.equal(items[0].summary, "The lab announced a certainty.");
  assert.equal(items[0].title, "A public post");
  assert.equal(items[0].source, "x");
});

test("an OAuth 2.0 bearer is sent on the read, with no OAuth 1.0a secrets", async () => {
  const now = new Date("2026-01-15T12:30:00.000Z");
  const state = emptyState();
  state.following = {
    fetchedAt: now.toISOString(),
    userId: "me",
    username: "TwainMkII",
    accounts: [{ id: "1", username: "sama", protected: false }],
  };
  let authorization = "";
  const fetchImpl = async (url, opts) => {
    authorization = opts.headers.Authorization;
    if (String(url).includes("/tweets")) {
      return json({
        data: [{
          id: "70",
          text: "A public claim.",
          author_id: "1",
          conversation_id: "70",
          created_at: "2026-01-15T12:00:00.000Z",
          reply_settings: "everyone",
        }],
        includes: { users: [{ id: "1", username: "sama", protected: false }] },
      });
    }
    throw new Error(`unexpected ${url}`);
  };
  const items = await fetchXItems(
    { ...config, maxItems: 5, maxPostsPerAccount: 5, account: "@TwainMkII" },
    { env: {}, fetchImpl, state, now, accessToken: "user-access-token" },
  );
  assert.equal(authorization, "Bearer user-access-token");
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "70");
});

test("partial OAuth 1.0a secrets do not override an OAuth 2.0 bearer", async () => {
  const now = new Date("2026-01-15T12:30:00.000Z");
  const state = emptyState();
  state.following = {
    fetchedAt: now.toISOString(),
    userId: "me",
    username: "TwainMkII",
    accounts: [{ id: "1", username: "sama", protected: false }],
  };
  state.xAuth = { v: 1, ct: "stored" };
  let authorization = "";
  const fetchImpl = async (url, opts) => {
    authorization = opts.headers.Authorization;
    return json({
      data: [{
        id: "71",
        text: "Still public.",
        author_id: "1",
        conversation_id: "71",
        created_at: "2026-01-15T12:00:00.000Z",
        reply_settings: "everyone",
      }],
      includes: { users: [{ id: "1", username: "sama", protected: false }] },
    });
  };
  const items = await fetchXItems(
    { ...config, maxItems: 5, maxPostsPerAccount: 5, account: "@TwainMkII" },
    {
      env: {
        X_CLIENT_ID: "client",
        X_REFRESH_TOKEN: "refresh",
        X_API_KEY: "legacy-key",
        X_API_SECRET: "legacy-secret",
        X_ACCESS_TOKEN: "legacy-token",
      },
      fetchImpl,
      state,
      now,
      accessToken: "user-access-token",
    },
  );
  assert.equal(authorization, "Bearer user-access-token");
  assert.equal(items[0].id, "71");
});

test("OAuth 2.0 without a bearer does not fall through to OAuth 1.0a", async () => {
  const now = new Date("2026-01-15T12:30:00.000Z");
  const state = emptyState();
  state.following = {
    fetchedAt: now.toISOString(),
    userId: "me",
    username: "TwainMkII",
    accounts: [{ id: "1", username: "sama", protected: false }],
  };
  await assert.rejects(
    () => fetchXItems(
      { ...config, maxItems: 5, account: "@TwainMkII" },
      {
        env: {
          X_CLIENT_ID: "client",
          X_REFRESH_TOKEN: "refresh",
          X_API_KEY: "legacy-key",
          X_API_SECRET: "legacy-secret",
          X_ACCESS_TOKEN: "legacy-token",
        },
        fetchImpl: async () => {
          throw new Error("should not call X");
        },
        state,
        now,
      },
    ),
    /OAuth 2\.0 is configured/,
  );
});
