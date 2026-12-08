# Social comment — @TwainMkII

The account posts rarely, and only when a line I actually wrote sits down beside the day's news as if it had been waiting for it. Everything else is silence. Silence has never libeled anyone.

This folder is the unattended runner for that habit. It fetches a few news items, asks an LLM to follow `SKILL.md`, and then **checks the answer in code**. A quote is posted only when all of these are true:

- The run is live. Dry-run is the default.
- The matcher returned `Confidence: strong`. `borderline` is held for a person. `SKIP` posts nothing.
- The quote is an exact, character-for-character string in `references/quote-corpus.json`.
- The quote is not on the blocklist in `references/misattributions.md`.
- The same quote has not already been posted, and the same story has not already been posted.
- The day's cap is not spent. The default cap is **1**.
- The post is at most 280 characters, and the framing names no living person.

A failure of the verbatim check or the blocklist is dropped and written to the log. It is not queued, because a queue is where a tired human might post it anyway.

## Layout

| Path | What it is |
|---|---|
| `SKILL.md` | The matcher spec. The model is given this text. |
| `references/quote-corpus.json` | The only quotes that may be posted. |
| `references/misattributions.md` | The only blocklist. The shorter copy that used to sit at the folder root was merged in here and removed. |
| `twain-quote-matcher.skill` | The skill package. It carries the same three files. |
| `config.json` | Source, feeds, cap, length limits. |
| `run.js` | The runner. `node agents/social-comment/run.js` |
| `state/agent-state.json` | Posted-log, review queue, and memory of stories already judged. Created on the first run. Gitignored on `main`. |

## Secrets

Set these in the environment, or as GitHub Actions secrets. Nothing in this folder is a credential.

| Name | When it is required | What it is |
|---|---|---|
| `DEEPSEEK_API_KEY` | Every run that matches a story. `LLM_API_KEY` is accepted as an alias. | DeepSeek key. The same key the rest of this repo uses. |
| `SOCIAL_COMMENT_ENABLED` | Only to leave dry-run. The value must be the string `true`. | The enable flag. |
| `X_API_KEY` | Only when a run is live. | X API key (OAuth 1.0a consumer key) for @TwainMkII. |
| `X_API_SECRET` | Only when a run is live. | X API secret. |
| `X_ACCESS_TOKEN` | Only when a run is live. | User access token for @TwainMkII. |
| `X_ACCESS_TOKEN_SECRET` | Only when a run is live. | User access token secret. |
| `NEWS_API_KEY` | Only if `source` is `newsapi`. | NewsAPI.org key. The default source does not use it. |
| `DEEPSEEK_MODEL` | Optional. | Overrides the model. Default is `deepseek-v4-flash`. |

`GITHUB_TOKEN` is provided by Actions. The workflow uses it to open a review issue and to publish the state branch. It is not a secret you create.

Local LM Studio works the same way the rest of the repo does: set `LLM_PROVIDER=lmstudio`. Leave that unset in Actions.

A missing `DEEPSEEK_API_KEY` is an error. The runner will not invent a plausible quote to fill the silence.

## Configure the news source

The default is RSS, which costs nothing and needs no key. `config.json` lists two feeds: BBC World and NPR News. The run keeps the newest `maxItems` (default 5) across those feeds.

To point it somewhere else, edit `feeds` in `config.json`. Any RSS or Atom URL will do.

Two other sources are already wired:

- `file` — a JSON array of `{ "title", "summary", "url", "publishedAt" }`. Set `"source": "file"` and `"itemsFile": "path/to/items.json"`, or set `SOCIAL_COMMENT_SOURCE=file` and `SOCIAL_COMMENT_ITEMS_FILE`.
- `newsapi` — NewsAPI top headlines. Set `"source": "newsapi"` and `NEWS_API_KEY`.

`SOCIAL_COMMENT_SOURCE`, `SOCIAL_COMMENT_DAILY_CAP`, and `SOCIAL_COMMENT_MAX_ITEMS` override the file when they are set. A new source is a function added to `SOURCES` in `lib/sources.js`.

## Run it

From the repository root:

```bash
node agents/social-comment/run.js
```

That is a dry-run. It writes `state/agent-state.json` and prints one JSON line per decision. It does not call X.

```bash
node agents/social-comment/run.js --live
```

`--live` posts, and it still requires the four X credentials. `--dry-run` forces a dry-run even if `SOCIAL_COMMENT_ENABLED=true`, which is the safe way to look at a live configuration.

```bash
node --test agents/social-comment/test
```

## What the log means

| Disposition | Meaning |
|---|---|
| `posted` | A strong, verified line was sent to X. |
| `dry_run` | The same line would have been sent. X was not called. |
| `review` | Borderline, or a strong line whose framing was not safe to post alone. |
| `skip` | The matcher declined. Nothing is queued. |
| `dropped` | The quote was not an exact corpus line, or it matched the blocklist. |
| `deduped_story` | This story was already posted, skipped, dropped, or held. |
| `deduped_quote` | This quote was already posted for real. |
| `capped` | The day's cap is spent. The story is tried again on a later UTC day. |

Review entries live in `state/agent-state.json` under `reviews`. On the scheduled workflow they also become a GitHub issue labeled `twain-review`. Closing the issue does not post. If you post one yourself, post the corpus line, not a repair of it.

Framing that names a person, carries a handle or a hashtag, or runs long is held the same way. The quote is not trimmed to fit 280 characters. A line that does not fit is held.

## Schedule

`.github/workflows/social-comment.yml` runs once a day at 15:17 UTC, and whenever you start it by hand.

- The scheduled run posts only when the secret `SOCIAL_COMMENT_ENABLED` is `true` **and** the X credentials and `DEEPSEEK_API_KEY` are set.
- A hand-started run dry-runs unless you uncheck **Dry-run** on the form. That checkbox wins over the enable flag.
- Until `DEEPSEEK_API_KEY` is set, the job fails on purpose and posts nothing.
- The posted-log is restored from the branch `social-comment-state` at the start and published back there at the end. An artifact named `social-comment-state` is kept on the run as well. The log is not committed to `main`.

The workflow has to be on the default branch before GitHub will run it on the cron.

## Go live

1. Create an app at the X developer portal under the @TwainMkII account, with user authentication set to read and write. Generate the access token **after** write permission is on, or the token will be born mute. Collect the API key, API secret, access token, and access token secret.
2. In this GitHub repo, add Actions secrets: `DEEPSEEK_API_KEY`, `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET`. Leave `SOCIAL_COMMENT_ENABLED` unset.
3. Merge this so the workflow file is on the default branch.
4. Run the workflow by hand. Read the log. Strong lines appear as `dry_run`. Borderline lines appear as `review` and, when the run is in Actions, as issues.
5. When the dry-runs are the posts you would have signed, create the secret `SOCIAL_COMMENT_ENABLED` with the value `true`.
6. The next scheduled run will post, up to the daily cap. A hand-started run stays a dry-run until you uncheck the box.

To raise the cap without a code change, set the Actions variable `SOCIAL_COMMENT_DAILY_CAP`. The default of 1 is the one the skill asked for.

A story that was only previewed in dry-run can still be posted later, if it is still in the feed. A story that was skipped, dropped, or held is not reconsidered. A quote that was actually posted is never posted again. Delete `agent-state.json` on the `social-comment-state` branch only before the first real post, and only if you want those judgments forgotten. After a real post exists, deleting the file can post a line twice.

## Judgment calls

- **RSS is the default wire.** BBC World and NPR are the feeds. Swap the URLs, or switch `source` to `newsapi` or `file`.
- **The skill package now matches `references/`.** The zip used to carry a smaller, differently worded corpus. The guard enforces the corpus in this folder, so the package carries that file. Lines that existed only in the old package were left out of the live corpus.
- **Unsafe framing is held for a person.** The verbatim quote is stored on the review as `safePost`. The runner does not invent a shorter post.
- **State sits on `social-comment-state`**, so a daily log does not rebuild the Next.js site on every cron. If the publish step is rejected, allow GitHub Actions to push that branch.
- **The day is UTC.** The cap resets at midnight UTC.
- **Blocklist matching folds case, whitespace, and curly quotes.** Corpus matching does not. A single changed character is a drop.
- **Names.** A two-word proper name in the framing is held, and so is a capitalized name taken from the story itself. A one-word name that appears in neither form can slip through. When that happens, add it to the story or hold the post by hand and, if it is a fake Twain line, add it to the blocklist.
