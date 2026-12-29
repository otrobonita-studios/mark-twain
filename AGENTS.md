# Mark Twain — agent rules

## What this repo is

**Mark Twain Reappears** — Next.js site + Digital Twin chat/research APIs over the Twain corpus.  
**Specialist** in the RAG Mesh (`mark-twain`).

**Not** the mesh router. **Not** ragofrags. **Not** space-talks.

## Mesh role

| | |
|---|---|
| Catalog id | `mark-twain` |
| Prod URL | https://mark.otrobonita.com |
| Chat (mesh ask) | `POST /api/chat` `{ "message": "..." }` → `{ "response": "..." }` |
| Research | `POST /api/research` (see `RESEARCH_API.md`) |
| Protocol (mesh) | `mark_twain_chat` |
| Mesh research_path | `/api/research` |

Two further routes exist under `src/app/api/agents/**`. They are **not** part of the mesh contract
and the router does not call them:

| Route | Purpose | Notes |
|---|---|---|
| `POST /api/agents/agent-twain` | in-app agent | Morning Ritual briefing via `completeText` in `llm-router` (Anthropic / LM Studio). Off the mesh path. |
| `POST /api/agents/quote-collector` | quote list | `get` serves a static list; `collect` returns 501 since the Firestore store was removed. |

Router: `rag-mesh-router` → `https://router.otrobonita.com`.  
If the UI shows `mark-twain transport error`, the **router failed to reach this API** (HTTP transport). Test **this** app directly:

```bash
curl -s -X POST https://mark.otrobonita.com/api/chat \
  -H 'content-type: application/json' \
  -d '{"message":"hello","style":"brief","tone":"critical","simplify":true,"historyAware":true,"history":[]}'
```

## Dependencies / stack

| Concern | Tech / env |
|---------|------------|
| App | Next.js on **Vercel** |
| Vectors | **Qdrant** — `QDRANT_URL`, `QDRANT_API_KEY`, `QDRANT_COLLECTION`; production alias `twain_production` |
| Embeddings | `src/lib/embeddings` (see code; no ad-hoc provider swaps) |
| LLM answers | **Anthropic** — `ANTHROPIC_API_KEY` (team shared env on Vercel), default `claude-haiku-4-5`; override with `ANTHROPIC_MODEL_NAME` or `ANTHROPIC_MODEL` |
| LLM (local dev) | **LM Studio** via `src/lib/llm-router.js` — `LLM_PROVIDER`, `LM_STUDIO_BASE_URL`, `LM_STUDIO_MODEL` |
| Vision | **Anthropic** — same key and model setting as text |
| Agent route LLM | Same as `/api/proxy` — `llm-router` (Anthropic, or local LM Studio) |
| Optional API gate | `RESEARCH_API_KEY` / mesh `MARK_TWAIN_API_KEY` |
| DNS | Cloudflare → Vercel; not Squarespace hosting |

## Hosting rules

- Production is **Vercel** (`mark.otrobonita.com`).
- Do **not** “fix” API 500s by inventing Firebase/Cloud Run rewrites.
- Dynamic routes under `src/app/api/**` need Node server runtime on Vercel.
- `favicon.ico` 404 is cosmetic unless you add `public/favicon.ico`.

## Do / don’t

**Do**
- Keep chat + research contracts stable for the mesh catalog
- Use Anthropic for generation. DeepSeek runs only when `LLM_PROVIDER=deepseek` is set
- Document env in Vercel when adding keys

**Don’t**
- Put the Twain corpus into ragofrags or the mesh host
- Add Google Generative AI / Gemini anywhere (chat, research, proxy, agents). Generation is Anthropic
  (or LM Studio locally); vision is Anthropic only
- Treat this `AGENTS.md` as generic Next.js tips only — mesh contracts matter

## Related docs

- `RESEARCH_API.md` — research API shapes
- `ARCHITECTURE.md` — product/architecture
- `rag-mesh-router/catalog.yaml` — mesh registration
- `rag-mesh-router/AGENTS.md` — router rules

## Attribution in commits and pull requests

- Do not name an AI tool or agent as a contributor: no `Co-Authored-By:` line for one, and no
  "Generated with ..." line, in a commit message or a pull request description. The person who
  commits is responsible for the change. Do not strip another tool's own attribution from commits
  you did not write.
