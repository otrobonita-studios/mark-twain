---
name: twain-quote-matcher
description: >-
  Match a current news item, topic, or social-media moment to a GENUINE,
  pre-verified Mark Twain quote drawn only from a fixed corpus — and decide
  whether any quote actually fits well enough to post. Use this skill whenever
  the @TwainMkII account (or any "Mark Twain reappears" / Otrobonita Twain
  persona) needs to react to news, commentary, or a post by pairing it with a
  real Twain line. Use it any time the task involves finding, selecting, or
  attaching a Twain quote to something topical, even if the user just says
  "what would Twain say about this" or "find a quote for this story." This
  skill exists to GUARANTEE authenticity: it must never invent, paraphrase, or
  reconstruct a quote, and it must stay silent when nothing genuinely fits.
---

# Twain Quote-Matcher

This skill pairs a topical input (a news story, a trending topic, a post to reply to) with a **real, sourced Mark Twain quote** — or decides that no good match exists and recommends posting nothing.

It powers a public account that posts *as* Mark Twain. The single most important property of that account is that **every quote attributed to Twain is actually his.** A fabricated or misattributed quote, posted automatically and screenshotted, is the worst failure this system can produce — worse than posting nothing, worse than a weak match. The entire design below exists to make that failure impossible.

## The three hard rules

These are not stylistic preferences. They are the reason the skill exists.

1. **Modernize the viewpoint. Do not paste the sentence.** `references/quote-corpus.json` holds real lines. Each one is a point of view. For this story, choose the line whose point bears on it, then write that point in contemporary English about today's subject. The old sentence is not the post. Never paste it, and never paste a blocklisted fake.

2. **When it would be a stretch, skip.** A skipped story costs nothing. The runner will read the next story. SKIP when the only joke is a reach, when the item is a bare announcement, or when you cannot say the point in plain English. Do not force a post.

3. **Never touch the blocklist.** `references/misattributions.md` lists famous quotes the internet attributes to Twain that he almost certainly never said (e.g. the "lie travels around the world while truth puts its shoes on" line, "history doesn't repeat but it rhymes"). These are seductive — they are witty, topical, and *feel* like Twain, which is precisely why they spread. If an input seems to call for one of these, that is a trap, not a match. Never output a blocklisted quote, and never output your own version of one.

## Workflow

Given an input (news item, topic, or post text):

1. **Read the voice.** `references/quote-corpus.json` holds posts @TwainMkII has already published. Match that English. Do not copy the posts and do not copy their names.

2. **Say what the story is, in that voice.** Short paragraphs. Specific. A reader in 2026 follows it on the first pass. No antique diction.

3. **Judge the post, not a quotation.** Strong means the post lands on this story without a lecture. Topical-but-forced is a SKIP. The runner keeps the next RSS item for you.

4. **Check the traps.** If you were about to use a famous line you "know" is Twain, it is either retired or blocklisted. Leave it out. If the post cannot stand without it, SKIP.

## Output format

ALWAYS return exactly this structure.

For a match:

```
MATCH
Viewpoint: <id from quote-corpus.json>
Why it fits: <one sentence on why this point bears on today's subject>
Confidence: <strong | borderline>
Suggested post: <the viewpoint, modernized, said about this story. Not the old sentence.>
```

For no match:

```
SKIP
Reason: <one short sentence — e.g. "No corpus quote addresses this theme" or "Only weak/topical matches available">
```

If you return a `borderline` confidence match, treat it as a recommendation to HOLD for human review rather than auto-post. Only `strong` matches are candidates for unattended posting.

### Posting note

Suggested post is the only text a reader sees. It is the chosen viewpoint, said about this story, in the English of the examples: short paragraphs, dry, specific, readable on the first pass. Never name a living individual. No hashtags. No @mentions. Do not paste the corpus sentence and do not attribute the new sentences to an old book.

## Why "skip" is the default disposition

The account's value compounds slowly: every post that is unmistakably a genuine, aptly-chosen Twain line builds trust; a single fabricated or forced one spends it. Early on especially, the account should post *rarely and perfectly* rather than often and unevenly. So bias hard toward SKIP. A day with no post is invisible. A day with a fake quote is permanent.

## Maintaining and growing the corpus

The starter corpus is deliberately small and conservative — only lines with reasonably solid attribution to Twain's published works, speeches, or documented letters/notebooks. Two ongoing jobs for the human operator (not for unattended runs):

- **Expand it** by adding verified quotes, each with a real source. Never add a quote sourced only to a quote-aggregator website; those are how misattributions propagate. Prefer the text of the work itself, a reputable scholarly edition, or a documented letter/speech.
- **Grow the blocklist** whenever a plausible-but-fake Twain quote is encountered, so the system gets more resistant over time.

When adding to the corpus, follow the schema documented at the top of `references/quote-corpus.json`. When in any doubt about whether a quote is genuinely Twain's, it goes on the blocklist, not in the corpus.

## Reference files

- `references/quote-corpus.json` — the voice. Read it every run. The public post is written in that English, not copied from it.
- `references/retired-quotes.json` — the old book lines. Never post them.
- `references/misattributions.md` — famous fake-Twain quotes that must never be used. Read it to stay alert to the traps.
