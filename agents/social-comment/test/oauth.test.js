"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { signRequest, readXCredentials } = require("../lib/oauth");

test("OAuth 1.0a signature matches the published Twitter reference vector", () => {
  const signed = signRequest({
    method: "POST",
    url: "https://api.twitter.com/1.1/statuses/update.json?include_entities=true",
    consumerKey: "xvz1evFS4wEEPTGEFPHBog",
    consumerSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
    token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
    tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
    nonce: "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
    timestamp: "1318622958",
    extraParams: {
      status: "Hello Ladies + Gentlemen, a signed OAuth request!",
    },
  });
  assert.equal(signed.signature, "hCtSmYh+iHYCEqBWrE7C7hYmtUk=");
});

test("posting refuses to run without the four X credentials", () => {
  assert.throws(
    () => readXCredentials({ X_API_KEY: "only-one" }),
    /X_API_SECRET/,
  );
});
