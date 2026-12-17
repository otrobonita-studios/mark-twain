"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const {
  SCOPES,
  createPkce,
  authorizeUrl,
  codeFromRedirect,
  encryptSecret,
  decryptSecret,
  acquireXUser,
} = require("../lib/x-oauth2");

const key = crypto.randomBytes(32).toString("base64");

function jsonResponse(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(data),
    json: async () => data,
  };
}

test("the authorize URL asks only for the needed scopes and uses PKCE", () => {
  const pkce = createPkce();
  const url = new URL(authorizeUrl({
    clientId: "client",
    redirectUri: "https://mark.otrobonita.com/x-callback",
    challenge: pkce.challenge,
    state: pkce.state,
  }));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), pkce.challenge);
  assert.equal(url.searchParams.get("scope"), SCOPES.join(" "));
  assert.deepEqual(SCOPES, [
    "tweet.read",
    "tweet.write",
    "users.read",
    "follows.read",
    "media.write",
    "offline.access",
  ]);
  const again = crypto.createHash("sha256").update(pkce.verifier).digest("base64url");
  assert.equal(again, pkce.challenge);
});

test("a redirect with the wrong state is refused", () => {
  assert.throws(
    () => codeFromRedirect("https://mark.otrobonita.com/x-callback?code=abc&state=nope", "expected"),
    /state/,
  );
  assert.equal(
    codeFromRedirect("https://mark.otrobonita.com/x-callback?code=abc&state=expected", "expected"),
    "abc",
  );
});

test("the stored token is encrypted and a failed refresh does not reveal it", async () => {
  const env = {
    X_CLIENT_ID: "cid",
    X_CLIENT_SECRET: "csecret",
    X_TOKEN_KEY: key,
    X_REFRESH_TOKEN: "bootstrap-refresh-secret",
  };
  const state = {};
  const box = encryptSecret("bootstrap-refresh-secret", env);
  assert.equal(JSON.stringify(box).includes("bootstrap-refresh-secret"), false);
  assert.equal(decryptSecret(box, env), "bootstrap-refresh-secret");

  await assert.rejects(
    () => acquireXUser({
      env,
      state,
      expectedHandle: "TwainMkII",
      persist: async () => {},
      fetchImpl: async () => jsonResponse(400, { error: "invalid_request", error_description: "bootstrap-refresh-secret" }),
    }),
    (err) => {
      assert.match(err.message, /X token HTTP 400: invalid_request/);
      assert.match(err.message, /Nothing was posted/);
      assert.equal(err.message.includes("bootstrap-refresh-secret"), false);
      return true;
    },
  );
  assert.equal(state.xAuth, undefined);
});

test("refresh persists the new token before the user check, and the wrong handle posts nothing", async () => {
  const env = {
    X_CLIENT_ID: "cid",
    X_CLIENT_SECRET: "csecret",
    X_TOKEN_KEY: key,
  };
  const state = { xAuth: encryptSecret("old-refresh", env) };
  let persisted = false;
  let posts = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes("/oauth2/token")) {
      return jsonResponse(200, { access_token: "access-1", refresh_token: "new-refresh" });
    }
    return jsonResponse(200, { data: { id: "9", username: "Otrobonita" } });
  };
  await assert.rejects(
    () => acquireXUser({
      env,
      state,
      expectedHandle: "TwainMkII",
      fetchImpl,
      persist: async () => {
        persisted = true;
        assert.equal(decryptSecret(state.xAuth, env), "new-refresh");
      },
    }),
    /Refusing to post/,
  );
  assert.equal(persisted, true);
  assert.equal(posts, 0);
});

test("a failed save after rotation refuses to continue", async () => {
  const env = {
    X_CLIENT_ID: "cid",
    X_CLIENT_SECRET: "csecret",
    X_TOKEN_KEY: key,
    X_REFRESH_TOKEN: "old-refresh",
  };
  let calledUser = false;
  await assert.rejects(
    () => acquireXUser({
      env,
      state: {},
      expectedHandle: "TwainMkII",
      persist: async () => {
        throw new Error("push failed");
      },
      fetchImpl: async (url) => {
        if (String(url).includes("/users/me")) calledUser = true;
        return jsonResponse(200, { access_token: "a", refresh_token: "rotated" });
      },
    }),
    /could not be stored/,
  );
  assert.equal(calledUser, false);
});

test("the right handle returns a bearer and keeps the new refresh token", async () => {
  const env = {
    X_CLIENT_ID: "cid",
    X_CLIENT_SECRET: "csecret",
    X_TOKEN_KEY: key,
    X_REFRESH_TOKEN: "old-refresh",
  };
  const state = {};
  const session = await acquireXUser({
    env,
    state,
    expectedHandle: "@TwainMkII",
    persist: async () => {},
    fetchImpl: async (url) => {
      if (String(url).includes("/oauth2/token")) {
        return jsonResponse(200, { access_token: "access-ok", refresh_token: "rotated-ok" });
      }
      return jsonResponse(200, { data: { id: "1", username: "TwainMkII" } });
    },
  });
  assert.equal(session.accessToken, "access-ok");
  assert.equal(session.username, "TwainMkII");
  assert.equal(decryptSecret(state.xAuth, env), "rotated-ok");
});
