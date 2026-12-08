# Social comment — @TwainMkII

The account does not start conversations. It answers them. A line I actually wrote is attached, as a reply, to someone else's post, and only when the line fits. Everything else is silence.

This folder is that runner. It reads posts from the accounts @TwainMkII follows, asks an LLM to follow `SKILL.md`, and then **checks the answer in code**. A reply is sent only when all of these are true:

- The run is live. Dry-run is the default.
- The matcher returned `Confidence: strong`. `borderline` is held for a person. `SKIP` sends nothing.
- The quote is an exact, character-for-character string in `references/quote-corpus.json`.
- The quote is not on the blocklist in `references/misattributions.md`.
- This post and this conversation have not already been answered.
- The day's cap is not spent. The default cap is **1** reply per Stockholm window.
- The reply is at most 280 characters. The text names no living person and contains no @mention. The reply is attached with `in_reply_to_tweet_id`, which is the mechanic. The words do not repeat the name.
- X will actually accept the write. On a self-serve plan that means the other author mentioned @TwainMkII or quoted one of its posts. See below.

A failure of the verbatim check or the blocklist is dropped and written to the log. It is not queued.

## What it replies to

The watch list is whoever @TwainMkII follows. The runner reads that list with the account's own user token and caches it in the state file for 24 hours (`followingMaxAgeHours`). Follow or unfollow in the X app and the next day's run steers itself. Protected accounts are skipped.

If the follow list is empty, or the read fails and there is no cache, it uses the seed in `config.json`:

- `@elonmusk`
- `@sama`
- `@peterthiel`
- `@PalantirTech`

Alex Karp has no verified personal X account. He is not in the seed. `@PalantirTech` is the company account.

`searches` in `config.json` is an optional list of recent-search queries. It is empty. Leave it empty unless you want the extra read cost.

`source` can still be `rss`, `newsapi`, or `file`. Those do not produce X replies. The default is `x`.

Posts from protected accounts, and posts whose reply setting is not "everyone", are skipped before the model is called. Retweets and replies are not candidates. Original posts and quote-posts are.

## X API: what is allowed, and what it costs

Checked against X's developer changelog and the public pay-per-use rate card as described in December 2026. X says prices can change. The Developer Console is the final word. `docs.x.com` refused an automated fetch, so the figures below are the ones repeated by the rate card and the 23 February 2026 changelog, not a live scrape of the console.

**Plan that can read the follow list and the timelines:** pay-per-use (self-serve). There is no monthly subscription. You buy credits. The same four OAuth 1.0a user secrets sign the reads and the writes. No bearer token is required.

| Action | Price |
|---|---|
| User read (`/2/users/me`, `/2/users/by`) | $0.010 each |
| Following read | $0.010 per account returned |
| Post read (a timeline post or a search hit) | $0.005 each |
| Reply that the author summoned | $0.010 |
| Any other post create | $0.015 |
| Post create that contains a URL | $0.200 (this runner does not do that) |

Reads of the same resource are deduplicated inside a UTC day. The hourly job does not read anything until the chosen minute, so the bill is one pass per window, not 24.

Default caps are 12 accounts and 5 posts each (the timeline endpoint's minimum page is 5). One such day:

- `users/me`: $0.010
- following page of 12: $0.120
- 12 timelines × 5 posts: $0.300

About **$0.43 a day, about $13 a month**, plus one write if a reply is actually sent. Follow fewer people and the following charge drops, because `max_results` is capped at `maxAccounts`. A seed-only day is four user reads plus four timelines: about $0.14 a day.

**Replies to strangers are blocked on that plan.** Since 23 February 2026, self-serve (pay-per-use, and the older Free, Basic, and Pro tiers) may call `POST /2/tweets` with `reply.in_reply_to_tweet_id` only when the author @mentioned the replier or quoted one of the replier's posts. Otherwise X returns 403. Enterprise is exempt. X staff have described this as expected, not an account flag you can lift.

**Quote-posts are not the fallback.** Since the April 2026 price change, `quote_tweet_id` is Enterprise-only. A self-serve quote is rejected. Putting the post's URL in the text would be a $0.200 write and is not a quote. This runner does not do it.

What the runner does instead:

- If the post summoned @TwainMkII, it replies. That write is allowed on pay-per-use.
- If `X_API_TIER=enterprise`, it replies to the watch list. Set `X_REPLY_MODE=quote` only in that case, if you would rather quote than reply.
- Otherwise a strong match is held: a `twain-review` issue with the target link and the verbatim line. Reply by hand in the X app. The app is not under the API rule. The hold spends the day's cap, so a later cron run does not queue another one.

Enterprise has no public monthly price. It is a sales conversation with X.

Rate limits are not the constraint at this volume. Recent search allows hundreds of requests per 15 minutes. One timeline request per followed account, once a day, is far under that.

## Layout

| Path | What it is |
|---|---|
| `SKILL.md` | The matcher spec. The model is given this text. |
| `references/quote-corpus.json` | The only quotes that may be used. |
| `references/misattributions.md` | The only blocklist. |
| `twain-quote-matcher.skill` | The skill package. It carries the same three files. |
| `config.json` | Watch-list caps, seed accounts, cap, length limits. |
| `run.js` | The runner. `node agents/social-comment/run.js` |
| `state/agent-state.json` | Posted-log, review queue, follow-list cache, and the chosen minute. Gitignored on `main`. |

## Secrets

Set these in the environment, or as GitHub Actions secrets. Nothing in this folder is a credential.

| Name | When it is required | What it is |
|---|---|---|
| `DEEPSEEK_API_KEY` | Every run that matches a post. `LLM_API_KEY` is accepted as an alias. | DeepSeek key. The same key the rest of this repo uses. |
| `X_API_KEY` | Every run that reads or writes X, including dry-run. | OAuth 1.0a consumer key for @TwainMkII. |
| `X_API_SECRET` | Same. | Consumer secret. |
| `X_ACCESS_TOKEN` | Same. | User access token. Reading "who I follow" requires this user token, not an app-only bearer. |
| `X_ACCESS_TOKEN_SECRET` | Same. | User access token secret. |
| `SOCIAL_COMMENT_ENABLED` | Only to leave dry-run. The value must be the string `true`. | The enable flag. |
| `X_API_TIER` | Optional. Set to `enterprise` only if the app is on an Enterprise contract. | Unlocks unsolicited replies. |
| `X_REPLY_MODE` | Optional. `reply` (default) or `quote`. `quote` is ignored unless the tier is enterprise. | Write shape. |
| `NEWS_API_KEY` | Only if `source` is `newsapi`. | Not used by the default source. |
| `DEEPSEEK_MODEL` | Optional. | Default `deepseek-v4-flash`. |

`GITHUB_TOKEN` is provided by Actions. It opens review issues and publishes the state branch.

Local LM Studio still works: `LLM_PROVIDER=lmstudio`. Leave that unset in Actions.

A missing `DEEPSEEK_API_KEY` is an error, and it is raised before any paid X read. The runner will not invent a quote.

## Schedule

The workflow runs every hour at minute 13 UTC. That minute is 13 in Stockholm as well, in both CET and CEST, because the offset is a whole hour either way.

Each window runs from **07:12** Stockholm time through **01:13** the next morning. The first time the job wakes in or just before that window, it stores one random minute inside it. Later hours do nothing until that minute, and they do not call X or the model. After the minute, one pass runs. A second hour in the same window finds the cap spent and returns. The cap is the window, not the UTC date, so a reply at 23:40 and another cron after midnight cannot both send.

A hand-started run does not wait. It dry-runs unless you uncheck **Dry-run**. That reads X, so it spends credits. The scheduled job posts only when `SOCIAL_COMMENT_ENABLED` is `true`.

Until `DEEPSEEK_API_KEY` and the four X secrets are set, a run that has reached its minute fails on purpose and replies to nobody. Hours spent waiting do not fail.

The posted-log is restored from the branch `social-comment-state` and published back there. The log is not committed to `main`. The workflow has to be on the default branch before GitHub will cron it.

## What the log means

| Disposition | Meaning |
|---|---|
| `posted` | A strong, verified line was sent as a reply. |
| `dry_run` | The same reply would have been sent. X was not written. |
| `review` | Borderline, unsafe framing, or a strong line X will not accept on this plan. The issue links to the target post. |
| `skip` | The matcher declined. |
| `dropped` | The quote was not an exact corpus line, or it matched the blocklist. |
| `ineligible` | Protected post, or replies are limited. The model was not called. |
| `deduped_story` | This post was already handled. |
| `deduped_conversation` | This conversation already has a reply. |
| `deduped_quote` | This quote was already sent. |
| `capped` | This window's cap is spent. |

## Go live

1. In the X developer portal, under @TwainMkII, create an app on **pay-per-use** with user auth set to read and write. Generate the access token after write permission is on. Buy a small credit balance. Collect the API key, API secret, access token, and access token secret.
2. Follow the accounts the agent should watch. If you follow nobody, the seed list is used.
3. Add `DEEPSEEK_API_KEY` and the four X secrets. Leave `SOCIAL_COMMENT_ENABLED` unset. Leave `X_API_TIER` unset unless you have an Enterprise contract.
4. Merge this so the workflow is on the default branch.
5. Run the workflow by hand and read the log. Strong lines that X would accept show up as `dry_run`. Anything else worth a human shows up as `review`, with the target URL.
6. When that is the behavior you want, set `SOCIAL_COMMENT_ENABLED` to `true`.

On pay-per-use, step 6 sends a reply only when someone has mentioned or quoted @TwainMkII. Other strong matches stay in the review issues for a hand reply. Unsolicited replies from the API require Enterprise (`X_API_TIER=enterprise`).

To raise the cap, set the Actions variable `SOCIAL_COMMENT_DAILY_CAP`.

A story that was only previewed can still be replied to later. A skip, a drop, a hold, or an ineligible post is not reconsidered. A quote that was actually sent is not sent again. Delete `agent-state.json` on `social-comment-state` only before the first real reply, and only if those judgments should be forgotten.

## Judgment calls

- **The follow list is the watch list.** The earlier preference for news organizations over private individuals does not apply. These are the accounts the owner follows, including the public figures in the seed.
- **RSS remains in the code** for a manual `source` swap. It is not how replies are chosen.
- **A strong match that the API would reject is held, not rewritten into a standalone post and not sent as a quote.**
- **The reply text never @mentions the author.** The in-reply-to id is the whole of the mechanics.
- **State sits on `social-comment-state`.** If that push is rejected, allow Actions to push the branch.
- **The day is one Stockholm window**, 07:12 through 01:13 the next morning, not a UTC date.
- **Blocklist matching folds case, whitespace, and curly quotes.** Corpus matching does not.
- **Names.** A two-word proper name in the reply text is held, and so is a capitalized name taken from the post. A one-word name that appears in neither form can slip through.
