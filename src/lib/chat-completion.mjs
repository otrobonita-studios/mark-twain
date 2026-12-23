/**
 * Persona chat completions for /api/chat only.
 * Does not touch /api/proxy (llm-router.js).
 * Never copies reasoning_content into the public Twain answer.
 */

export function personaContent(payload) {
  const raw = payload?.choices?.[0]?.message?.content;
  if (typeof raw !== "string") return "";
  return raw.trim();
}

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
  let lastText = "";
  for (let i = 0; i < attempts; i++) {
    const res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DeepSeek API error: ${res.status} - ${errText}`);
    }
    const data = await res.json();
    lastText = personaContent(data);
    if (lastText) return lastText;
  }
  return lastText;
}
