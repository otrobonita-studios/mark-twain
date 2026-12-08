# Social comment — @TwainMkII

Two jobs, both on GitHub Actions, and neither one starts a conversation it cannot finish.

The hourly job posts **twice** in a Stockholm day, from RSS, with a line taken from the corpus. It does not read X. The weekly job reads the accounts @TwainMkII follows and opens a few `twain-review` issues. The owner posts those replies by hand. A link in the issue opens the reply already filled in.

Dry-run is the default. A strong match is the only thing that can be sent automatically, and only after the verbatim and blocklist checks.

## Posts, twice a day

The window is **07:12 through 01:13** Europe/Stockholm, the next morning. It crosses midnight, and the clock is converted in the zone, so CET and CEST both come out right. The DST change at 02:00 sits outside the window.

The hourly job, at minute 13 UTC, picks **two** minutes in that window, at least four hours apart, and stores them. Until one of those minutes arrives it does not fetch RSS and does not match. Each arrival posts at most one line. The window's cap is **2**, so a run after midnight cannot make it three. A skip does not spend the cap. The next chosen minute can still post.

Candidates are the RSS feeds in `config.json`. There is no X read on this path. The write, when the run is live, is a plain post: $0.015, and it contains no URL.

## Replies, once a week

Monday 09:47 UTC the other workflow reads the watch list.

The list is whoever @TwainMkII follows, cached so a retry the same day does not buy it twice. If that list is empty, the seed is `@elonmusk`, `@sama`, `@peterthiel`, and `@PalantirTech`. Alex Karp has no verified personal X account, so he is not seeded. Protected accounts are skipped, and so are posts that limit replies. The same post and the same conversation are not offered twice.

A strong match becomes a GitHub issue labeled `twain-review`. The issue has the target post and a one-click reply:

`https://x.com/intent/tweet?in_reply_to=<id>&text=<url-encoded verbatim quote>`

The quote in that link is the corpus string, not a paraphrase. At most **3** such issues a week. Borderline matches stay in the state log and do not open an issue on this path.

If the post mentions @TwainMkII or quotes one of its posts, and the run is live, the job may send that one reply through the API. Self-serve allows a summoned reply, and the read was already paid for. The cap is one such reply a week, about $0.01. Set `SOCIAL_COMMENT_AUTO_REPLY=false` to keep the week to reads and issues only. Unsolicited API replies stay blocked. Quote-posts stay blocked on self-serve. Neither is attempted.

## The matcher

When `ANTHROPIC_API_KEY` is set, the matcher is Claude Haiku 5.5 (`claude-haiku-5-5`), at low effort. That is the current cheap model on Anthropic's docs: $0.10 per million input tokens and $0.50 per million output tokens while the prompt stays under 100,000 tokens. Override the id with `ANTHROPIC_MODEL`. The guard is unchanged: a line that is not an exact corpus string, or that hits the blocklist, is dropped.

With no key at all, matching stays local. It only returns a corpus quote or SKIP.

`LLM_PROVIDER=deepseek` or `openai`, or a `DEEPSEEK_API_KEY` / `LLM_API_KEY` without an Anthropic key, still selects those overrides. If both keys are present, Anthropic wins unless `LLM_PROVIDER` says otherwise.

A rough month, at two post runs a day and one weekly reply run, with a few thousand tokens in and a short answer out: about **$0.20 to $0.50**. The prompt is far under the 100,000-token step where Haiku 5.5 gets more expensive. Low effort is what keeps the thinking tokens small. This is separate from the X bill.

## X API cost

There is **no free tier for new developers**. On 6 February 2026 X made pay-per-use the default. The old free allowance is gone except for approved public-utility apps, which are a special case, not a plan to count on. A new account buys credits. There is no monthly minimum: a dry month that never calls X costs $0. Prices below are the public card (a post $0.015, a summoned reply $0.010, a post read $0.005, a user or following read $0.010). The console can change them.

**Posts.** Two a day, no reads, no URL in the text.

- 2 × $0.015 × 30 days = **$0.90 a month** if every slot finds a strong line.
- Dry-run posts cost **$0**. The hourly job does not call X at all until a minute arrives and the run is live.

**Weekly reads.** Eight accounts, five posts each, once a week. The timeline endpoint's smallest page is 5.

- `users/me` $0.010 + following $0.080 + 40 post reads $0.200 = **$0.29 a week**
- About **$1.25 a month**
- Plus at most one summoned reply, $0.010, about **$0.04 a month**

**Together, live, about $2.20 a month.** Reads and posts are separate bills on the same credit balance. Enterprise is not required for this design.

## Secrets

Nothing in the repo is a credential. Actions secrets:

| Name | Required | What it is |
|---|---|---|
| `X_API_KEY` | For a live post, and for the weekly read | OAuth 1.0a consumer key |
| `X_API_SECRET` | Same | Consumer secret |
| `X_ACCESS_TOKEN` | Same | User token for @TwainMkII. The follow list requires this, not an app-only bearer. |
| `X_ACCESS_TOKEN_SECRET` | Same | User token secret |
| `ANTHROPIC_API_KEY` | No, but it is the matcher when set. Already added to this repo. | Claude. Default model `claude-haiku-5-5`. |
| `SOCIAL_COMMENT_ENABLED` | To leave dry-run. The value must be `true`. | Enable flag. Weekly issues are opened either way. X writes wait for this. |
| `DEEPSEEK_API_KEY` | No | Optional. Used only when Anthropic is unset, or when `LLM_PROVIDER=deepseek`. |
| `LLM_API_KEY` | No | Optional OpenAI-compatible key. With `LLM_BASE_URL`, that host is used. |
| `LLM_BASE_URL` | No | Optional base URL |
| `LLM_MODEL` | No | Optional model name for the compatible host |
| `SOCIAL_COMMENT_AUTO_REPLY` | No | Set to `false` to skip even summoned API replies |

`GITHUB_TOKEN` is supplied by Actions. It opens issues and pushes `social-comment-state`. It is not a model key.

`SOCIAL_COMMENT_DAILY_CAP` as a repository variable overrides the post cap. Default 2.

## Schedule

`.github/workflows/social-comment.yml` runs at minute 13 of every hour. `.github/workflows/social-comment-replies.yml` runs Mondays at 09:47 UTC. They share a concurrency group so they do not publish the state branch at the same time.

The state file lives on `social-comment-state`, not on `main`. Both jobs have to be on the default branch before GitHub will cron them.

## What the log means

| Disposition | Meaning |
|---|---|
| `posted` | A strong, verified line was sent. A post, or a summoned reply. |
| `dry_run` | The same write would have been sent. |
| `review` | Held for a person. On the weekly job, a strong one is a GitHub issue with the reply link. |
| `skip` | Nothing in the corpus fits. |
| `dropped` | Not an exact corpus string, or on the blocklist. |
| `ineligible` | Protected, or replies are limited. The matcher was not called. |
| `deduped_story` | This item was already handled. |
| `deduped_conversation` | This conversation was already handled. |
| `deduped_quote` | This quote was already sent. |
| `capped` | The window cap, the one-post-per-firing limit, or the weekly issue cap. |

## Go live

1. At console.x.com, under @TwainMkII, create a pay-per-use app with user auth set to read and write. Generate the access token after write is on. Buy a few dollars of credits. There is nothing to "turn the free tier on."
2. Follow the accounts the weekly job should watch. If you follow nobody, the seed list is used.
3. Add the four X secrets. `ANTHROPIC_API_KEY` is already on the repo, so the matcher uses Claude. Leave `SOCIAL_COMMENT_ENABLED` unset.
4. Merge so both workflow files are on the default branch.
5. Run **Twain social comment** by hand. It dry-runs a post from RSS and does not call X. Read the log.
6. Run **Twain weekly replies** by hand once you are willing to spend about $0.29. It opens issues. It does not write to X while dry-run is on.
7. When the posts and the issues look right, set `SOCIAL_COMMENT_ENABLED` to `true`. The next chosen minute can post, up to twice in the window. A summoned mention, at most one a week, can be answered by the API.

Delete `agent-state.json` on `social-comment-state` only before the first real post, and only if the dry-run judgments should be forgotten.

## Judgment calls

- **Claude is the matcher when `ANTHROPIC_API_KEY` is set.** Otherwise the local theme matcher runs. GitHub Models was retired on 30 July 2026 and is not called.
- **Posts and replies do not share a cap.** Two posts per Stockholm window. Up to three hand-reply issues a week, and at most one summoned API reply.
- **RSS stays for posts.** The follow list is only for the weekly read.
- **A hand reply does not @mention anyone in the text we supply.** The intent link's `in_reply_to` is the mechanic. The text is the verbatim quote.
- **Names.** A two-word proper name in a post's framing is held, and so is a capitalized name taken from the item. A bare surname that appears in neither form can slip through.
