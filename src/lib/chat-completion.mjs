/**
 * Persona chat completions for /api/chat only.
 * /api/proxy does not use this file; it goes through llm-router.js.
 * Never copies reasoning_content into the public Twain answer.
 */

export function personaContent(payload) {
  const raw = payload?.choices?.[0]?.message?.content;
  if (typeof raw !== "string") return "";
  return raw.trim();
}

/** Runs `complete` again when it returns empty text. Errors are not retried here. */
export async function withEmptyRetry(complete, attempts = 2) {
  let text = "";
  for (let i = 0; i < attempts && !text; i++) text = await complete();
  return text;
}

/** OpenAI-compatible path: local LM Studio (LLM_BASE_URL) or LLM_PROVIDER=deepseek. */
export async function completeChatWithEmptyRetry({
  url,
  apiKey,
  body,
  fetchImpl = fetch,
  attempts = 2,
}) {
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  return withEmptyRetry(async () => {
    const res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`LLM API error: ${res.status} - ${errText}`);
    }
    return personaContent(await res.json());
  }, attempts);
}
