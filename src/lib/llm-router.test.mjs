import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  completeText,
  completeVision,
  resolveProvider,
  resolveProviderAsync,
  unfenceJson,
} from "./llm-router.js";

// A local stand-in for api.anthropic.com, so the real SDK builds the requests.
const ENV = [
  "LLM_PROVIDER", "VERCEL", "VERCEL_ENV", "LLM_BASE_URL", "LLM_API_KEY", "DEEPSEEK_API_KEY",
  "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL_NAME", "ANTHROPIC_MODEL", "ANTHROPIC_BASE_URL",
  "LM_STUDIO_BASE_URL", "LM_STUDIO_MODEL",
];
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const requests = [];
let replies = [];
let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(raw) });
      const { status = 200, json } = replies.shift();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  for (const key of ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

beforeEach(() => {
  for (const key of ENV) delete process.env[key];
  requests.length = 0;
  replies = [];
  process.env.ANTHROPIC_BASE_URL = base;
  // Nothing listens on port 1, so LM Studio counts as not running.
  process.env.LM_STUDIO_BASE_URL = "http://127.0.0.1:1/v1";
});

const say = (text) => ({ json: { type: "message", role: "assistant", content: [{ type: "text", text }] } });

test("provider: Vercel uses Anthropic, DeepSeek only when asked for", async () => {
  process.env.DEEPSEEK_API_KEY = "d";
  process.env.VERCEL = "1";
  assert.equal(resolveProvider(), "anthropic");
  assert.equal(await resolveProviderAsync(), "anthropic");
  process.env.LLM_PROVIDER = "deepseek";
  assert.equal(await resolveProviderAsync(), "deepseek");
});

test("provider: locally without LM Studio, only an Anthropic key gives a fallback", async () => {
  process.env.DEEPSEEK_API_KEY = "d";
  assert.equal(await resolveProviderAsync(), "lmstudio");
  process.env.ANTHROPIC_API_KEY = "a";
  assert.equal(await resolveProviderAsync(), "anthropic");
});

test("text: sends model, temperature and schema, drops turns the API rejects, unfences JSON", async () => {
  process.env.VERCEL = "1";
  process.env.ANTHROPIC_API_KEY = "a";
  replies = [say('```json\n{"ok":true}\n```')];
  const text = await completeText({
    contents: [
      { role: "model", parts: [{ text: "Welcome!" }] },
      { role: "user", parts: [{ text: "Hi" }] },
    ],
    config: { responseMimeType: "application/json", responseSchema: { type: "OBJECT" } },
  });
  assert.equal(text, '{"ok":true}');
  const { url, headers, body } = requests[0];
  assert.equal(url, "/v1/messages");
  assert.equal(headers["x-api-key"], "a");
  assert.equal(body.model, "claude-haiku-4-5");
  assert.equal(body.temperature, 0.2);
  assert.equal(body.max_tokens, 4096);
  assert.match(body.system, /JSON/);
  assert.deepEqual(body.messages, [{ role: "user", content: "Hi" }]);
});

test("text: retries without temperature when the configured model rejects it", async () => {
  process.env.VERCEL = "1";
  process.env.ANTHROPIC_API_KEY = "a";
  process.env.ANTHROPIC_MODEL_NAME = "some-newer-model";
  const error = { type: "invalid_request_error", message: "temperature is not supported" };
  replies = [{ status: 400, json: { type: "error", error } }, say("fine")];
  assert.equal(await completeText({ contents: "Hi" }), "fine");
  assert.equal(requests[1].body.model, "some-newer-model");
  assert.equal("temperature" in requests[1].body, false);
});

test("text: a missing key and an empty answer are errors", async () => {
  process.env.VERCEL = "1";
  await assert.rejects(completeText({ contents: "Hi" }), /ANTHROPIC_API_KEY is not set/);
  process.env.ANTHROPIC_API_KEY = "a";
  replies = [say(" ")];
  await assert.rejects(completeText({ contents: "Hi" }), /empty content/);
});

test("vision: sends the image and leaves temperature unset", async () => {
  process.env.ANTHROPIC_API_KEY = "a";
  replies = [say("a drawing")];
  const contents = [{ role: "user", parts: [{ text: "What?" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }] }];
  assert.equal(await completeVision({ contents }), "a drawing");
  assert.equal(requests[0].body.messages[0].content[1].source.data, "AAAA");
  assert.equal("temperature" in requests[0].body, false);
});

test("unfenceJson leaves text without valid JSON alone", () => {
  assert.equal(unfenceJson("plain"), "plain");
  assert.equal(unfenceJson('{"code":"```x```"}'), '{"code":"```x```"}');
  assert.equal(unfenceJson('Here:\n```json\n[1]\n```\nDone.'), "[1]");
});
