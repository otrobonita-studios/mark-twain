"use strict";

const DEEPSEEK_URL = "https://api.deepseek.com/v1/chat/completions";
const DEFAULT_DEEPSEEK_MODEL = "deepseek-v4-flash";
const DEFAULT_LM_STUDIO_URL = "http://127.0.0.1:1234/v1";

function resolveModel(model) {
  const name = (model || "").trim();
  if (!name) return DEFAULT_DEEPSEEK_MODEL;
  if (
    name === "deepseek-chat" ||
    name === "deepseek-reasoner" ||
    name.startsWith("DeepSeek-") ||
    name.includes("/")
  ) {
    return DEFAULT_DEEPSEEK_MODEL;
  }
  return name;
}

async function chat({ url, apiKey, model, system, user, fetchImpl }) {
  const body = {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0,
    max_tokens: 800,
    thinking: { type: "disabled" },
  };

  const send = (payload) => fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });

  let res = await send(body);
  if (res.status === 400 && body.thinking) {
    delete body.thinking;
    res = await send(body);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const message = data?.choices?.[0]?.message || {};
  const text = (message.content || message.reasoning_content || "").trim();
  if (!text) throw new Error("LLM returned empty content.");
  return text;
}

/**
 * Optional paid override. The runner does not call this unless a key or
 * provider is set. GitHub Models was retired on 30 July 2026, so it is not
 * a provider here.
 */
async function completeText({ system, user, env, fetchImpl }) {
  const fetchFn = fetchImpl || globalThis.fetch;
  const provider = String(env.LLM_PROVIDER || "").trim().toLowerCase();

  if (provider === "lmstudio") {
    const base = (env.LM_STUDIO_BASE_URL || DEFAULT_LM_STUDIO_URL).replace(/\/$/, "");
    const model = (env.LM_STUDIO_MODEL || "").trim() || "local-model";
    return chat({
      url: `${base}/chat/completions`,
      apiKey: "lm-studio",
      model,
      system,
      user,
      fetchImpl: fetchFn,
    });
  }

  const genericKey = (env.LLM_API_KEY || "").trim();
  const genericBase = (env.LLM_BASE_URL || "").trim();
  if (provider === "openai" || (genericBase && genericKey)) {
    if (!genericKey) {
      throw new Error("LLM_API_KEY is not set. Refusing to invent a match.");
    }
    const base = (genericBase || "https://api.openai.com/v1").replace(/\/$/, "");
    const model = (env.LLM_MODEL || "gpt-4o-mini").trim();
    return chat({
      url: `${base}/chat/completions`,
      apiKey: genericKey,
      model,
      system,
      user,
      fetchImpl: fetchFn,
    });
  }

  const apiKey = (env.DEEPSEEK_API_KEY || genericKey).trim();
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is not set. Refusing to invent a match.");
  }
  return chat({
    url: DEEPSEEK_URL,
    apiKey,
    model: resolveModel(env.DEEPSEEK_MODEL),
    system,
    user,
    fetchImpl: fetchFn,
  });
}

module.exports = { completeText, resolveModel };
