"use strict";

const crypto = require("crypto");
const { signRequest, readXCredentials } = require("./oauth");
const { oauth2Ready } = require("./x-oauth2");

const DEFAULT_URL = "https://api.x.com/2/tweets";

function authorizationHeader(options, url) {
  if (options.accessToken) return `Bearer ${options.accessToken}`;
  if (oauth2Ready(options.env, options.state)) {
    throw new Error("OAuth 2.0 is configured, but this post had no user access token. Refusing to use OAuth 1.0a.");
  }
  const credentials = readXCredentials(options.env || {});
  const timestamp = Math.floor((options.now || new Date()).getTime() / 1000);
  const nonce = crypto.randomBytes(16).toString("hex");
  return signRequest({
    method: "POST",
    url,
    consumerKey: credentials.consumerKey,
    consumerSecret: credentials.consumerSecret,
    token: credentials.token,
    tokenSecret: credentials.tokenSecret,
    nonce,
    timestamp,
  }).authorization;
}

async function uploadTweetImage(filePath, options = {}) {
  const fs = require("fs");
  const path = require("path");
  const bytes = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const types = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp" };
  const mediaType = types[ext];
  if (!mediaType) throw new Error(`Unsupported image type ${ext}.`);
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const res = await fetchFn("https://api.x.com/2/media/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      media: bytes.toString("base64"),
      media_category: "tweet_image",
      media_type: mediaType,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`X media HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const mediaId = data?.data?.id || data?.media_id_string || null;
  if (!mediaId) throw new Error("X media upload returned no id.");
  return mediaId;
}

async function postTweet(text, options = {}) {
  const { fetchImpl, inReplyToTweetId, quoteTweetId, mediaIds } = options;
  const url = ((options.env && options.env.X_API_URL) || DEFAULT_URL).trim();
  const authorization = authorizationHeader(options, url);
  const body = { text };
  if (Array.isArray(mediaIds) && mediaIds.length) body.media = { media_ids: mediaIds.map(String) };
  if (quoteTweetId) body.quote_tweet_id = String(quoteTweetId);
  if (inReplyToTweetId) {
    body.reply = { in_reply_to_tweet_id: String(inReplyToTweetId) };
  }
  const fetchFn = fetchImpl || globalThis.fetch;
  const res = await fetchFn(url, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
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

module.exports = { postTweet, uploadTweetImage };
