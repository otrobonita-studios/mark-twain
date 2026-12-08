"use strict";

const crypto = require("crypto");
const { signRequest, readXCredentials } = require("./oauth");
const { oauth2Ready } = require("./x-oauth2");
const { accountHandle } = require("./reply-policy");

const API = "https://api.x.com/2";
const FOLLOWING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function apiBase(env) {
  return String(env.X_API_BASE || API).replace(/\/$/, "");
}

function readAuthorization(url, deps) {
  if (deps.accessToken) return `Bearer ${deps.accessToken}`;
  if (oauth2Ready(deps.env, deps.state)) {
    throw new Error("OAuth 2.0 is configured, but this read had no user access token. Refusing to use OAuth 1.0a.");
  }
  const credentials = readXCredentials(deps.env || {});
  const timestamp = Math.floor((deps.now || new Date()).getTime() / 1000);
  const nonce = crypto.randomBytes(16).toString("hex");
  return signRequest({
    method: "GET",
    url,
    consumerKey: credentials.consumerKey,
    consumerSecret: credentials.consumerSecret,
    token: credentials.token,
    tokenSecret: credentials.tokenSecret,
    nonce,
    timestamp,
  }).authorization;
}

async function xGet(url, deps) {
  const { fetchImpl } = deps;
  const authorization = readAuthorization(url, deps);
  const fetchFn = fetchImpl || globalThis.fetch;
  const res = await fetchFn(url, {
    method: "GET",
    headers: { Authorization: authorization, "User-Agent": "TwainMkII-social-comment/1.0" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`X API HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }
  return res.json();
}

function normalizeHandle(value) {
  return String(value || "").replace(/^@/, "").trim();
}

function seedHandles(config) {
  return (config.seedAccounts || [])
    .map(normalizeHandle)
    .filter(Boolean);
}

function cacheFresh(cache, now, maxAgeMs) {
  if (!cache?.fetchedAt || !Array.isArray(cache.accounts)) return false;
  const then = new Date(cache.fetchedAt).getTime();
  if (Number.isNaN(then)) return false;
  return now.getTime() - then < maxAgeMs;
}

async function fetchFollowing(env, deps) {
  const base = apiBase(env);
  const maxAccounts = deps.maxAccounts;
  const me = await xGet(`${base}/users/me?user.fields=username,protected`, deps);
  const userId = me?.data?.id;
  if (!userId) throw new Error("X API did not return the authenticated user.");
  const url = new URL(`${base}/users/${userId}/following`);
  url.searchParams.set("max_results", String(Math.max(1, Math.min(maxAccounts, 1000))));
  url.searchParams.set("user.fields", "username,name,protected,verified_type");
  const page = await xGet(url.toString(), deps);
  const accounts = (page.data || [])
    .filter((user) => user?.id && user?.username)
    .map((user) => ({
      id: user.id,
      username: user.username,
      protected: Boolean(user.protected),
    }));
  return {
    fetchedAt: (deps.now || new Date()).toISOString(),
    userId,
    username: me.data.username,
    accounts,
  };
}

async function resolveSeed(env, handles, deps) {
  if (!handles.length) return [];
  const base = apiBase(env);
  const url = new URL(`${base}/users/by`);
  url.searchParams.set("usernames", handles.join(","));
  url.searchParams.set("user.fields", "username,name,protected,verified_type");
  const page = await xGet(url.toString(), deps);
  return (page.data || [])
    .filter((user) => user?.id && user?.username)
    .map((user) => ({
      id: user.id,
      username: user.username,
      protected: Boolean(user.protected),
    }));
}

/**
 * The accounts @TwainMkII follows, cached for a day. An empty follow list
 * falls back to the seed handles in config.
 */
async function watchAccounts(config, { env, fetchImpl, state, now, accessToken }) {
  const clock = now || new Date();
  const maxAgeHours = Number(config.followingMaxAgeHours);
  const maxAgeMs = (Number.isFinite(maxAgeHours) && maxAgeHours > 0 ? maxAgeHours : 24) * 60 * 60 * 1000;
  const maxAccounts = Number.isInteger(config.maxAccounts) && config.maxAccounts > 0
    ? config.maxAccounts
    : 12;
  const deps = { env, fetchImpl, state, now: clock, maxAccounts, accessToken };
  const alreadyFresh = cacheFresh(state.following, clock, maxAgeMs);
  let error = null;
  if (!alreadyFresh) {
    try {
      state.following = await fetchFollowing(env, deps);
    } catch (err) {
      error = err;
      if (cacheFresh(state.following, clock, maxAgeMs * 7) && state.following.accounts.length) {
        const stale = state.following.accounts.filter((account) => !account.protected);
        return { accounts: stale.slice(0, maxAccounts), source: "stale-cache" };
      }
    }
  }

  const fresh = (state.following?.accounts || []).filter((account) => !account.protected);
  if (fresh.length) {
    return {
      accounts: fresh.slice(0, maxAccounts),
      source: alreadyFresh ? "cache" : "following",
    };
  }

  const seeds = await resolveSeed(env, seedHandles(config), deps);
  const usable = seeds.filter((account) => !account.protected);
  if (!usable.length) {
    throw error || new Error("The following list is empty and the seed accounts could not be resolved.");
  }
  return { accounts: usable.slice(0, maxAccounts), source: "seed" };
}

function indexById(rows) {
  const map = {};
  for (const row of rows || []) {
    if (row?.id) map[row.id] = row;
  }
  return map;
}

function postMentionsUs(tweet, handle) {
  const wanted = handle.toLowerCase();
  const mentions = tweet?.entities?.mentions || [];
  return mentions.some((mention) => String(mention.username || "").toLowerCase() === wanted);
}

function quotesUs(tweet, tweetsById, usersById, handle) {
  const wanted = handle.toLowerCase();
  return (tweet?.referenced_tweets || []).some((ref) => {
    if (ref.type !== "quoted") return false;
    const quoted = tweetsById[ref.id];
    const author = usersById[quoted?.author_id];
    return String(author?.username || "").toLowerCase() === wanted;
  });
}

function toCandidate(tweet, { usersById, tweetsById, handle }) {
  const author = usersById[tweet.author_id] || {};
  const username = author.username || "unknown";
  if (username.toLowerCase() === handle.toLowerCase()) return null;
  const replySettings = tweet.reply_settings || "everyone";
  const summoned = postMentionsUs(tweet, handle) || quotesUs(tweet, tweetsById, usersById, handle);
  return {
    id: tweet.id,
    conversationId: tweet.conversation_id || tweet.id,
    title: "A public post",
    summary: String(tweet.text || "").trim(),
    url: `https://x.com/${username}/status/${tweet.id}`,
    publishedAt: tweet.created_at || "",
    authorUsername: username,
    authorId: tweet.author_id,
    protected: Boolean(author.protected),
    replyLimited: replySettings !== "everyone",
    summoned,
    source: "x",
  };
}

async function fetchUserPosts(account, config, deps) {
  const base = apiBase(deps.env);
  const perAccount = Math.max(5, Math.min(Number(config.maxPostsPerAccount) || 5, 100));
  const url = new URL(`${base}/users/${account.id}/tweets`);
  url.searchParams.set("max_results", String(perAccount));
  url.searchParams.set("exclude", "retweets,replies");
  url.searchParams.set("tweet.fields", "created_at,conversation_id,reply_settings,entities,referenced_tweets,author_id");
  url.searchParams.set("expansions", "author_id,referenced_tweets.id,referenced_tweets.id.author_id");
  url.searchParams.set("user.fields", "username,name,protected");
  const page = await xGet(url.toString(), deps);
  const usersById = indexById(page.includes?.users);
  if (!usersById[account.id]) {
    usersById[account.id] = { id: account.id, username: account.username, protected: account.protected };
  }
  const tweetsById = indexById(page.includes?.tweets);
  const handle = accountHandle(config);
  return (page.data || [])
    .map((tweet) => toCandidate(tweet, { usersById, tweetsById, handle }))
    .filter((item) => item && item.summary);
}

async function fetchSearch(query, config, deps) {
  const base = apiBase(deps.env);
  const url = new URL(`${base}/tweets/search/recent`);
  url.searchParams.set("query", query);
  url.searchParams.set("max_results", "10");
  url.searchParams.set("tweet.fields", "created_at,conversation_id,reply_settings,entities,referenced_tweets,author_id");
  url.searchParams.set("expansions", "author_id,referenced_tweets.id,referenced_tweets.id.author_id");
  url.searchParams.set("user.fields", "username,name,protected");
  const page = await xGet(url.toString(), deps);
  const usersById = indexById(page.includes?.users);
  const tweetsById = indexById(page.includes?.tweets);
  const handle = accountHandle(config);
  return (page.data || [])
    .map((tweet) => toCandidate(tweet, { usersById, tweetsById, handle }))
    .filter((item) => item && item.summary);
}

async function fetchXItems(config, { env, fetchImpl, state, now, accessToken }) {
  const clock = now || new Date();
  const { accounts } = await watchAccounts(config, { env, fetchImpl, state, now: clock, accessToken });
  const deps = { env, fetchImpl, state, now: clock, accessToken };
  const items = [];
  const errors = [];
  for (const account of accounts) {
    if (account.protected) continue;
    try {
      items.push(...await fetchUserPosts(account, config, deps));
    } catch (err) {
      errors.push(`${account.username}: ${err.message}`);
    }
  }
  for (const query of config.searches || []) {
    const text = String(query || "").trim();
    if (!text) continue;
    try {
      items.push(...await fetchSearch(text, config, deps));
    } catch (err) {
      errors.push(`search: ${err.message}`);
    }
  }
  if (!items.length && errors.length) {
    throw new Error(`Could not read posts from the watch list. ${errors.join("; ")}`);
  }
  if (errors.length) {
    console.error(`social-comment: some X reads failed: ${errors.join("; ")}`);
  }
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  unique.sort((a, b) => {
    if (a.summoned !== b.summoned) return a.summoned ? -1 : 1;
    return (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0);
  });
  return unique.slice(0, config.maxItems);
}

module.exports = {
  FOLLOWING_MAX_AGE_MS,
  xGet,
  fetchFollowing,
  resolveSeed,
  watchAccounts,
  toCandidate,
  fetchXItems,
  postMentionsUs,
};
