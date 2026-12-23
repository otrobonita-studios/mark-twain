import { test } from "node:test";
import assert from "node:assert/strict";
import { completeChatWithEmptyRetry, personaContent } from "./chat-completion.mjs";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

test("personaContent reads message.content and ignores reasoning_content", () => {
  assert.equal(
    personaContent({
      choices: [{ message: { content: "", reasoning_content: "I am thinking about Twain." } }],
    }),
    "",
  );
  assert.equal(
    personaContent({
      choices: [{ message: { content: "  Yes, I delayed it.  " } }],
    }),
    "Yes, I delayed it.",
  );
});

test("retries once when the first completion has empty content", async () => {
  const fetchImpl = async () => {
    fetchImpl.calls += 1;
    if (fetchImpl.calls === 1) {
      return jsonResponse({ choices: [{ message: { content: "" } }] });
    }
    return jsonResponse({
      choices: [{ message: { content: "I guarded that manuscript a hundred years." } }],
    });
  };
  fetchImpl.calls = 0;

  const text = await completeChatWithEmptyRetry({
    url: "https://api.deepseek.com/chat/completions",
    apiKey: "test-key",
    body: { model: "deepseek-v4-flash", messages: [] },
    fetchImpl,
  });

  assert.equal(text, "I guarded that manuscript a hundred years.");
  assert.equal(fetchImpl.calls, 2);
});

test("returns an empty string after two empty completions instead of throwing", async () => {
  const fetchImpl = async () => {
    fetchImpl.calls += 1;
    return jsonResponse({
      choices: [{ message: { content: "   ", reasoning_content: "hidden thoughts" } }],
    });
  };
  fetchImpl.calls = 0;

  const text = await completeChatWithEmptyRetry({
    url: "https://api.deepseek.com/chat/completions",
    apiKey: "test-key",
    body: { model: "deepseek-v4-flash", messages: [] },
    fetchImpl,
  });

  assert.equal(text, "");
  assert.equal(fetchImpl.calls, 2);
});

test("does not retry when the first completion has content", async () => {
  const fetchImpl = async () => {
    fetchImpl.calls += 1;
    return jsonResponse({ choices: [{ message: { content: "A short reply." } }] });
  };
  fetchImpl.calls = 0;

  const text = await completeChatWithEmptyRetry({
    url: "https://api.deepseek.com/chat/completions",
    apiKey: "test-key",
    body: { model: "deepseek-v4-flash", messages: [] },
    fetchImpl,
  });

  assert.equal(text, "A short reply.");
  assert.equal(fetchImpl.calls, 1);
});

test("throws on a non-OK completion instead of mapping it to an empty answer", async () => {
  const fetchImpl = async () => jsonResponse({ error: "busy" }, 503);

  await assert.rejects(
    () =>
      completeChatWithEmptyRetry({
        url: "https://api.deepseek.com/chat/completions",
        apiKey: "test-key",
        body: { model: "deepseek-v4-flash", messages: [] },
        fetchImpl,
      }),
    /DeepSeek API error: 503/,
  );
});
