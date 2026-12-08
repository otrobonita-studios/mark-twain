#!/usr/bin/env node
"use strict";

const http = require("http");
const readline = require("readline");
const {
  DEFAULT_REDIRECT,
  SCOPES,
  createPkce,
  authorizeUrl,
  codeFromRedirect,
  exchangeAuthCode,
  fetchAuthenticatedUser,
} = require("./lib/x-oauth2");

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? "" : (process.argv[index + 1] || "");
}

function waitForRedirect(redirectUri) {
  const target = new URL(redirectUri);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, redirectUri);
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("Authorization received. You can close this tab.");
      server.close();
      resolve(url.toString());
    });
    server.listen(Number(target.port || 80), target.hostname, () => {});
    server.on("error", reject);
    setTimeout(() => {
      server.close();
      reject(new Error("Timed out waiting for the redirect."));
    }, 5 * 60 * 1000);
  });
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const clientId = String(process.env.X_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.X_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    console.error("Set X_CLIENT_ID and X_CLIENT_SECRET in the environment. Do not paste them into the repo.");
    process.exit(1);
  }
  const listen = process.argv.includes("--listen");
  const redirectUri = argValue("--redirect")
    || (listen ? "http://127.0.0.1:8787/callback" : DEFAULT_REDIRECT);
  const pkce = createPkce();
  const url = authorizeUrl({
    clientId,
    redirectUri,
    challenge: pkce.challenge,
    state: pkce.state,
  });

  console.log("Log into x.com as @TwainMkII in this browser. Not @Otrobonita.");
  console.log(`Scopes: ${SCOPES.join(" ")}`);
  console.log(`Callback: ${redirectUri}`);
  console.log("If that page is empty, the code is still in the address bar.\n");
  console.log(url);
  console.log("");
  let pasted;
  if (listen) {
    console.log(`Waiting on ${redirectUri} for the redirect.`);
    pasted = await waitForRedirect(redirectUri);
  } else {
    pasted = await ask("Paste the full redirect URL: ");
  }
  const code = codeFromRedirect(pasted, pkce.state);
  const tokens = await exchangeAuthCode(
    { X_CLIENT_ID: clientId, X_CLIENT_SECRET: clientSecret },
    { code, verifier: pkce.verifier, redirectUri, fetchImpl: globalThis.fetch },
  );
  const user = await fetchAuthenticatedUser(tokens.access_token, globalThis.fetch);
  console.log(`\nThis token belongs to @${user.username}.`);
  if (user.username.toLowerCase() !== "twainmkii") {
    console.error("Do not save it. Log in as @TwainMkII and run this again.");
    process.exit(1);
  }
  console.log("\nPut this single line in the Actions secret X_REFRESH_TOKEN:\n");
  console.log(tokens.refresh_token);
  console.log("\nAlso set X_TOKEN_KEY to 32 random bytes (openssl rand -base64 32).");
  console.log("After the first Actions run, the secret is stale. The rotated token lives encrypted in the state branch.");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : "Authorization failed.");
    process.exit(1);
  });
}

module.exports = { main };
