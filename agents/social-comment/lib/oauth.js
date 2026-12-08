"use strict";

const crypto = require("crypto");

function encodeRfc3986(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function parameterString(params) {
  return Object.keys(params)
    .sort()
    .map((key) => `${encodeRfc3986(key)}=${encodeRfc3986(params[key])}`)
    .join("&");
}

function queryParams(url) {
  const parsed = new URL(url);
  const params = {};
  for (const [key, value] of parsed.searchParams) {
    params[key] = value;
  }
  return { baseUrl: `${parsed.origin}${parsed.pathname}`, params };
}

/**
 * OAuth 1.0a HMAC-SHA1, which is what posting as a user on X still requires.
 * JSON request bodies are not part of the signature; pass query or form
 * fields through `extraParams` when a call has them.
 */
function signRequest({
  method,
  url,
  consumerKey,
  consumerSecret,
  token,
  tokenSecret,
  nonce,
  timestamp,
  extraParams,
}) {
  const oauth = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(timestamp),
    oauth_token: token,
    oauth_version: "1.0",
  };
  const { baseUrl, params } = queryParams(url);
  const signed = { ...params, ...(extraParams || {}), ...oauth };
  const base = [
    method.toUpperCase(),
    encodeRfc3986(baseUrl),
    encodeRfc3986(parameterString(signed)),
  ].join("&");
  const key = `${encodeRfc3986(consumerSecret)}&${encodeRfc3986(tokenSecret)}`;
  const signature = crypto.createHmac("sha1", key).update(base).digest("base64");
  const headerParams = { ...oauth, oauth_signature: signature };
  const header = Object.keys(headerParams)
    .sort()
    .map((name) => `${encodeRfc3986(name)}="${encodeRfc3986(headerParams[name])}"`)
    .join(", ");
  return {
    signature,
    base,
    authorization: `OAuth ${header}`,
  };
}

function readXCredentials(env) {
  const credentials = {
    consumerKey: String(env.X_API_KEY || "").trim(),
    consumerSecret: String(env.X_API_SECRET || "").trim(),
    token: String(env.X_ACCESS_TOKEN || "").trim(),
    tokenSecret: String(env.X_ACCESS_TOKEN_SECRET || "").trim(),
  };
  const missing = [
    ["X_API_KEY", credentials.consumerKey],
    ["X_API_SECRET", credentials.consumerSecret],
    ["X_ACCESS_TOKEN", credentials.token],
    ["X_ACCESS_TOKEN_SECRET", credentials.tokenSecret],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw new Error(`X API credentials missing: ${missing.join(", ")}. Refusing to post.`);
  }
  return credentials;
}

module.exports = { encodeRfc3986, signRequest, readXCredentials };
