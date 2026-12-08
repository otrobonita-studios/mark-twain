"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { completeText, selectLlm, DEFAULT_ANTHROPIC_MODEL } = require("../lib/llm");

test("Anthropic is the default remote matcher when its key is set", () => {
  assert.equal(selectLlm({}), "local");
  assert.equal(selectLlm({ ANTHROPIC_API_KEY: "present" }), "anthropic");
  assert.equal(selectLlm({
    ANTHROPIC_API_KEY: "present",
    DEEPSEEK_API_KEY: "also",
  }), "anthropic");
  assert.equal(selectLlm({
    ANTHROPIC_API_KEY: "present",
    LLM_PROVIDER: "deepseek",
  }), "deepseek");
  assert.equal(DEFAULT_ANTHROPIC_MODEL, "claude-haiku-5-5");
});

test("a matcher call uses Claude Haiku 5.5 at low effort and ignores thinking blocks", async () => {
  let body;
  let sentKey = false;
  const text = await completeText({
    system: "Follow the skill.",
    user: "A headline.",
    env: { ANTHROPIC_API_KEY: "dummy-key", ANTHROPIC_MODEL: "claude-haiku-5-5" },
    fetchImpl: async (url, opts) => {
      sentKey = opts.headers["x-api-key"] === "dummy-key";
      body = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          content: [
            { type: "thinking", thinking: "not the answer" },
            { type: "text", text: "SKIP\nReason: No corpus quote addresses this theme\n" },
          ],
        }),
        text: async () => "",
      };
    },
  });
  assert.equal(sentKey, true);
  assert.equal(body.model, "claude-haiku-5-5");
  assert.equal(body.temperature, undefined);
  assert.equal(body.output_config.effort, "low");
  assert.equal(text.startsWith("SKIP"), true);
  assert.equal(text.includes("not the answer"), false);
});

test("an Anthropic error reports status and type, not the response body", async () => {
  await assert.rejects(
    () => completeText({
      system: "s",
      user: "u",
      env: { ANTHROPIC_API_KEY: "dummy-key" },
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({
          error: { type: "authentication_error", message: "hidden" },
        }),
        json: async () => ({}),
      }),
    }),
    (err) => {
      assert.match(err.message, /LLM HTTP 401: authentication_error/);
      assert.equal(err.message.includes("hidden"), false);
      assert.equal(err.message.includes("dummy-key"), false);
      return true;
    },
  );
});
