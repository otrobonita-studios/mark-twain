"use strict";

const crypto = require("crypto");

const SCOPES = ["tweet.read", "tweet.write", "users.read", "follows.read", "media.write", "offline.access"];
const AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
const TOKEN_URL = "https://api.x.com/2/oauth2/token";
const DEFAULT_REDIRECT = "https://mark.otrobonita.com/x-callback";

function createPkce() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(16).toString("base64url");
  return { verifier, challenge, state };
}

function authorizeUrl({ clientId, redirectUri, challenge, state }) {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri || DEFAULT_REDIRECT);
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

function codeFromRedirect(pasted, expectedState) {
  const raw = String(pasted || "").trim();
  let code = raw;
  let state = expectedState;
  if (raw.includes("://") || raw.startsWith("?")) {
    const url = new URL(raw.startsWith("?") ? `https://local.invalid/${raw}` : raw);
    code = url.searchParams.get("code") || "";
    state = url.searchParams.get("state") || "";
    const error = url.searchParams.get("error");
    if (error) {
      throw new Error(`X authorization was declined (${error}). Nothing was saved.`);
    }
  }
  if (!code) throw new Error("The redirect URL had no code.");
  if (expectedState && state !== expectedState) {
    throw new Error("The state parameter did not match. Refusing the code.");
  }
  return code;
}

function tokenKey(env) {
  const raw = String(env.X_TOKEN_KEY || "").trim();
  if (!raw) {
    throw new Error("X_TOKEN_KEY is not set. Refusing to refresh, because the new token could not be stored.");
  }
  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("X_TOKEN_KEY must be 32 bytes (base64 or 64 hex characters).");
  }
  return key;
}

function encryptSecret(plain, env) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", tokenKey(env), iv);
  const ct = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return {
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

function decryptSecret(box, env) {
  if (!box || box.v !== 1 || !box.iv || !box.tag || !box.ct) {
    throw new Error("Stored X token is unreadable. Re-run authorize.js.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    tokenKey(env),
    Buffer.from(box.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(box.ct, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function basicAuth(clientId, clientSecret) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

async function tokenRequest(env, fields, fetchImpl) {
  const clientId = String(env.X_CLIENT_ID || "").trim();
  const clientSecret = String(env.X_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    throw new Error("X_CLIENT_ID and X_CLIENT_SECRET are required. Refusing to call X.");
  }
  const body = new URLSearchParams({ ...fields, client_id: clientId });
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const kind = data.error || "unknown";
    throw new Error(`X token HTTP ${res.status}: ${kind}`);
  }
  if (!data.access_token || !data.refresh_token) {
    throw new Error("X token response had no access token or no rotated refresh token. Nothing was posted.");
  }
  return data;
}

async function refreshAccessToken(env, refreshToken, fetchImpl) {
  return tokenRequest(env, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  }, fetchImpl);
}

async function exchangeAuthCode(env, { code, verifier, redirectUri, fetchImpl }) {
  return tokenRequest(env, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri || DEFAULT_REDIRECT,
    code_verifier: verifier,
  }, fetchImpl);
}

async function fetchAuthenticatedUser(accessToken, fetchImpl) {
  const res = await fetchImpl("https://api.x.com/2/users/me?user.fields=username", {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`X user HTTP ${res.status}. Refusing to post.`);
  }
  const data = await res.json();
  const username = data?.data?.username || "";
  if (!username) throw new Error("X did not name the authenticated user. Refusing to post.");
  return { id: data.data.id, username };
}

function oauth2Ready(env, state) {
  const client = String(env?.X_CLIENT_ID || "").trim();
  const refresh = String(env?.X_REFRESH_TOKEN || "").trim();
  const stored = Boolean(state?.xAuth?.ct);
  return Boolean(client && (refresh || stored));
}

function storedRefreshToken(state, env) {
  if (state?.xAuth) return decryptSecret(state.xAuth, env);
  const bootstrap = String(env.X_REFRESH_TOKEN || "").trim();
  if (bootstrap) return bootstrap;
  throw new Error("No X refresh token. Set X_REFRESH_TOKEN once, from authorize.js, run as @TwainMkII.");
}

/**
 * Refresh, store the rotated token, then confirm the user.
 * Persist runs before any tweet. A failed refresh or a failed save posts nothing.
 */
async function acquireXUser({ env, state, fetchImpl, expectedHandle, persist }) {
  const refreshToken = storedRefreshToken(state, env);
  let refreshed;
  try {
    refreshed = await refreshAccessToken(env, refreshToken, fetchImpl);
  } catch (err) {
    const safe = err instanceof Error ? err.message : "X token refresh failed";
    throw new Error(`${safe} Nothing was posted.`);
  }
  state.xAuth = encryptSecret(refreshed.refresh_token, env);
  state.xAuth.updatedAt = new Date().toISOString();
  try {
    await persist();
  } catch (err) {
    const safe = err instanceof Error ? err.message : "persist failed";
    throw new Error(`The X refresh token rotated but could not be stored (${safe}). Re-run authorize.js. Nothing was posted.`);
  }
  const user = await fetchAuthenticatedUser(refreshed.access_token, fetchImpl);
  const expected = String(expectedHandle || "TwainMkII").replace(/^@/, "");
  if (user.username.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`Refusing to post. This token belongs to @${user.username}, not @${expected}. Authorize again while logged in as @${expected}.`);
  }
  return { accessToken: refreshed.access_token, username: user.username, userId: user.id };
}

module.exports = {
  SCOPES,
  DEFAULT_REDIRECT,
  oauth2Ready,
  createPkce,
  authorizeUrl,
  codeFromRedirect,
  encryptSecret,
  decryptSecret,
  refreshAccessToken,
  exchangeAuthCode,
  acquireXUser,
  fetchAuthenticatedUser,
};
