"use strict";

const crypto = require("crypto");
const { signRequest, readXCredentials } = require("./oauth");

const DEFAULT_URL = "https://api.x.com/2/tweets";

async function postTweet(text, { env, fetchImpl, now }) {
  const credentials = readXCredentials(env);
  const url = (env.X_API_URL || DEFAULT_URL).trim();
  const timestamp = Math.floor((now || new Date()).getTime() / 1000);
  const nonce = crypto.randomBytes(16).toString("hex");
  const { authorization } = signRequest({
    method: "POST",
    url,
    consumerKey: credentials.consumerKey,
    consumerSecret: credentials.consumerSecret,
    token: credentials.token,
    tokenSecret: credentials.tokenSecret,
    nonce,
    timestamp,
  });
  const fetchFn = fetchImpl || globalThis.fetch;
  const res = await fetchFn(url, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`X API HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const tweetId = data?.data?.id || null;
  if (!tweetId) throw new Error("X API accepted the post but returned no tweet id.");
  return { tweetId };
}

module.exports = { postTweet };
