"use strict";

async function openReviewIssue({ env, review, fetchImpl }) {
  if (String(env.SOCIAL_COMMENT_OPEN_ISSUES || "").trim() !== "true") return null;
  const token = String(env.GITHUB_TOKEN || "").trim();
  const repo = String(env.GITHUB_REPOSITORY || "").trim();
  if (!token || !repo) return null;

  const fetchFn = fetchImpl || globalThis.fetch;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "twain-social-comment",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  await fetchFn(`https://api.github.com/repos/${repo}/labels`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "twain-review",
      color: "d9a34a",
      description: "Borderline Twain match waiting on a human",
    }),
  }).catch(() => null);

  const title = `Reply: ${review.title}`.replace(/\s+/g, " ").trim().slice(0, 120);
  const body = [
    "A reply for @TwainMkII that was not sent automatically.",
    "Nothing has been posted. If you reply yourself, use the suggested post. It is plain English in the account's voice. Do not paste the corpus quote, and do not name a living person. The reply link is enough; do not add an @mention.",
    "",
    review.url ? `**Target post:** ${review.url}` : "**Target post:** missing",
    review.intentUrl ? `**Reply in one click:** ${review.intentUrl}` : "",
    review.authorUsername ? `**Account:** @${review.authorUsername}` : "",
    `**Story:** ${review.title}`,
    `**Reason held:** ${review.reason}`,
    `**Confidence:** ${review.confidence}`,
    "",
    "**Quote**",
    "",
    `> ${review.quote}`,
    "",
    `Source: ${review.work}${review.year ? `, ${review.year}` : ""}`,
    review.why ? `Why it fits: ${review.why}` : "",
    "",
    "**Suggested post**",
    "",
    "```",
    review.suggestedPost || review.safePost || review.quote,
    "```",
    "",
    `Quote id: \`${review.quoteId}\``,
    `Story id: \`${review.storyId}\``,
  ].filter((line) => line !== "").join("\n");

  const payload = { title, body, labels: ["twain-review"] };
  let res = await fetchFn(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (res.status === 422) {
    const errText = await res.text();
    if (/label/i.test(errText)) {
      res = await fetchFn(`https://api.github.com/repos/${repo}/issues`, {
        method: "POST",
        headers,
        body: JSON.stringify({ title, body }),
      });
    } else {
      throw new Error(`GitHub issue HTTP 422: ${errText.slice(0, 200)}`);
    }
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub issue HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.html_url || null;
}

module.exports = { openReviewIssue };
