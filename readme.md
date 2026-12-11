# RAG

A retrieval-augmented generation system written in TypeScript. It has keyword search
(BM25), vector search, and hybrid search that combines the two, plus answers with
citations that stream into a chat UI. Embeddings come from either a **local model
served by llama.cpp** or the **Gemini API**, chosen in `.env`.

The project is **experiment-driven**. Every stage of the pipeline (chunking, embeddings,
retrieval, reranking) has several options, and an evaluation set scores each one, so
every design choice is backed by a number.

It includes tokenizing, indexing, BM25 ranking, embeddings, vector search, rank fusion,
cited and streamed answers, a chat frontend and an evaluation harness, plus a backend
service with authentication and JWTs.

> Status (2026-12-11): corpus switched to **QASPER** (NLP research papers with
> human-written questions). BM25 baseline measured on the full test split. Local
> embeddings with llama.cpp in progress; vector and hybrid scores come next, then the
> reranker ladder. Backend auth paused.

## Why hybrid?

Keyword search only matches the words you typed. It is best at exact names (a dataset,
a model, an error code) and misses a passage that says the same thing in other words.
Vector search compares meaning, so a question can land near a passage with no word in
common, but it can blur exact names. This project runs both and merges the rankings,
and the eval measures whether the merge beats each one alone.

## What works today

| Area | Status |
|---|---|
| Ingest a folder of Markdown files into Postgres | ✅ |
| Chunking by headings, with line ranges | ✅ |
| Own tokenizer + inverted index + BM25 | ✅ |
| Embeddings, local: llama.cpp `llama-server` with Qwen3-Embedding-0.6B | ✅ code done; corpus embedding in progress |
| Embeddings, hosted: Gemini API `gemini-embedding-2` | ✅ code done; free tier has a daily cap |
| Vector search (dot product in SQL) | ✅ |
| Hybrid search (Reciprocal Rank Fusion) | ✅ |
| Answers with citations: `POST /ask` (Gemini) | ✅ |
| Streamed answers: `POST /ask/stream` (server-sent events) | ✅ |
| Chat UI: streamed answers, citation chips, source viewer with the cited lines highlighted | ✅ |
| QASPER converter (Python): papers to Markdown, questions to an eval file | ✅ |
| Evaluation harness (recall@k, MRR) on any questions file | ✅ |
| BM25 baseline on QASPER | ✅ |
| Vector and hybrid scores on QASPER | 🚧 waiting on the embedding run |
| Reranker ladder | ⏳ next |
| Answer eval + groundedness check | ⏳ planned |
| Local answer generation with llama.cpp | ⏳ planned |
| Backend: signup, login, password hashing, JWT access tokens, auth middleware, `GET /me` | ✅ (not wired to the chat yet) |
| Backend: refresh tokens, logout | ⏸ paused |

## The pipeline

![Search pipeline](docs/pipeline.jpg)

```text
question → retrieval → reranker → answer with citations → groundedness check
```

- **Retrieval** scores every chunk, so it has to be fast. It counts words (BM25) or
  compares vectors that were computed ahead of time.
- **Reranker** reads only the top candidates, more carefully, and puts the best ones
  first.
- **Answer** gives the best few chunks to an LLM, which answers and cites them. The
  answer streams to the browser as it is written.
- **Groundedness check** tests that every claim in the answer is backed by a cited
  chunk.

## Two embedding providers

The embedding model is picked in one place, `providerFromEnv()`, from
`EMBEDDING_PROVIDER` in `.env`. The API server, the eval and `db:embed` all call it, so
queries are always embedded by the same model as the stored chunks.

| | `EMBEDDING_PROVIDER=llama` | `EMBEDDING_PROVIDER=gemini` |
|---|---|---|
| Runs on | this machine: `llama-server` from llama.cpp (`infra/llama/`) | Google's hosted Gemini API |
| Model | Qwen3-Embedding-0.6B, GGUF, 8-bit (Q8_0) | `gemini-embedding-2` |
| Needs | `LLAMA_EMBED_URL` and the server running | `GEMINI_API_KEY` |
| Limits | only the hardware | free tier caps requests per day |
| Query text | `Instruct: … Query: <question>` | `task: search result \| query: <question>` |
| Chunk text | heading path, blank line, content | `title: <heading path> \| text: <content>` |

Vectors are stored per model and dimension count, so both sets live side by side and
vector search only reads the set that matches the current provider. Answers come from
the Gemini API either way; a local answer model is on the roadmap.

## Experiments

Each experiment asks one question (for example, "does the instruction prefix help the
local model?"), changes one thing, and reports the score on the same test questions.
The Python side lives in `experiments/` (numpy, scikit-learn, Jupyter notebooks, the
dataset converter), separate from the TypeScript service.

### What gets compared

| Stage | Options | Built |
|---|---|---|
| Chunking | by heading (current), smaller sizes | by heading |
| Embeddings | llama.cpp (Qwen3-Embedding), Gemini | both |
| Retrieval | BM25, TF-IDF, vector, hybrid (RRF) | BM25, vector, hybrid |
| Reranker | none, or a step of the ladder below | none |

Running the combinations (a factorial experiment) also shows interactions, for example
whether a reranker helps more with one embedding model than the other.

### Method

- **Eval set: [QASPER](https://arxiv.org/abs/2105.03011).** Questions written by
  people about NLP research papers, with the paragraphs that hold the answer marked.
  The converter turns each paper into Markdown and labels each question with the
  section(s) those paragraphs are in. Questions whose only evidence is a table or
  figure are skipped. Each question names its paper, because QASPER questions are
  about one paper.
- **Dev / test split:** settings such as BM25's `k1` and `b` are tuned on QASPER's dev
  split only, and every option is reported on the test split, so a setting can't look
  good just because it was tuned on the questions it is scored on.
- **Metrics:** recall@1, recall@5, recall@10, MRR, and time per query. Answer quality
  and groundedness once those evals exist.
- **Noise:** with $N$ questions and a recall of $p$, the standard error is
  $\sqrt{p(1-p)/N}$. With the full test split that is under $0.015$, so small
  differences between options are measurable.

### Reranker ladder (planned)

Retrieval looks at every chunk, so it can't read closely. A reranker only looks at the
top candidates, so it can afford to be slower and more careful. Each step is trained on
QASPER's train split and reported on the test split.

| Step | Reranker | What it shows |
|---|---|---|
| 1 | none (hybrid only) | the baseline |
| 2 | own logistic regression on score features: BM25 score, vector score, ranks, heading match, chunk length | how far reweighting the existing signals goes; the weights show which signal matters |
| 3 | small neural network (PyTorch) on the same features | whether a non-linear model helps |
| 4 | off-the-shelf cross-encoder, served by llama.cpp | what reading the question and the chunk together adds |
| 5 | small BERT-style cross-encoder fine-tuned on QASPER pairs (PyTorch on the Apple GPU), with hard negatives from this project's own search | whether adapting it to the data beats step 4 |

## Architecture

### Now

```text
browser ──▶ web app :5173 (React + Vite) ──/api──▶ RAG service :3001
                                                    ├──▶ Postgres, schema "rag"
                                                    ├──▶ embeddings: llama-server :8081 (local)
                                                    │               or Gemini API
                                                    └──▶ Gemini API (answers)

backend :3000 (auth; not wired to the web app yet) ──▶ Postgres, schema "backend"
```

One Postgres server, **one schema and one database role per service**. The backend
role cannot read the `rag` schema.

### Services and what comes next

![Architecture Diagram](docs/architecture.jpg)

## How it works

1. **Ingest:** read files, hash their content, upsert into `rag.documents`
   (unchanged files are skipped, deleted files are removed), all in one transaction.
2. **Chunk:** split by headings (keeping the heading path), never inside a code fence,
   strip HTML comments, pack paragraphs into chunks, and store each chunk's line range.
3. **Tokenize + index:** lowercase, split on Unicode letters/numbers, index camelCase
   parts *and* the whole word, small stop list. Store `(term, chunk, tf)` postings in
   `rag.chunk_terms`.
4. **BM25:** ranks chunks for the query in one SQL query. Rare words count more than
   common ones, repeating a word helps less and less, and long chunks are discounted so
   they don't win just by containing more words.
5. **Embed:** each chunk with the provider from `.env` (see the table above),
   normalized to length 1. Queries get the provider's query prefix.
6. **Vector search:** dot product against every vector of the current model (exact,
   brute force).
7. **Hybrid:** merge the two rankings with Reciprocal Rank Fusion, where $k$ is a
   smoothing constant:

$$
\text{score}(c) = \sum_{\text{ranking } r} \frac{1}{k + \text{rank}_r(c)}
$$

8. **Answer:** the top chunks go into the prompt as numbered sources. The model answers
   and cites them as `[n]`; citations are parsed and checked against the sources.
9. **Stream:** `POST /ask/stream` sends server-sent events: `delta` for each piece of
   text, `done` with the cited sources, `error` if something fails mid-stream. Pressing
   Stop in the UI aborts the request to the model too.
10. **Source viewer:** `GET /chunks/:id/context` returns a cited chunk with the lines
    around it, and the UI highlights the chunk's lines.

## Backend auth (paused)

| Endpoint | Body | Success | Errors |
|---|---|---|---|
| `POST /auth/signup` | `{ email, password }` | `201` user | `400` invalid, `409` email taken |
| `POST /auth/login` | `{ email, password }` | `200` `{ accessToken, tokenType, expiresIn, user }` | `400`, `401` |
| `GET /me` | header `Authorization: Bearer <token>` | `200` user | `401` |

- **Passwords:** scrypt with a random salt per user, constant-time comparison, never
  trimmed.
- **Login errors are generic** ("invalid email or password"), and an unknown email
  still runs a dummy hash so response time doesn't reveal which emails exist.
- **JWT:** HS256 via `node:crypto`, short expiry. The signature is checked before
  anything is parsed.
- **Auth middleware:** every failure (missing, forged, expired) gets the same `401`.
  `GET /me` checks the database too, because a token stays valid after its user is
  deleted.
- **Next when resumed:** refresh tokens (the table is in place, tokens stored only as
  hashes) and logout.

## Roadmap

**Search quality (now)**
- [x] QASPER corpus: converter, papers as Markdown, test questions with section labels
- [x] BM25 baseline on the QASPER test split
- [x] Local embeddings with llama.cpp; provider chosen from `.env`
- [ ] Vector and hybrid scores, llama.cpp and Gemini
- [ ] Instruction prefix vs none for local query embeddings
- [ ] Save every eval run (metrics and per-question ranks) to a file
- [ ] QASPER dev split: tune BM25's `k1` and `b` with a grid search
- [ ] Reranker ladder: logistic regression → PyTorch network → cross-encoder → fine-tuned cross-encoder
- [ ] Chunking experiments
- [ ] TF-IDF in Python on the real corpus

**Answers**
- [x] `POST /ask`: one Gemini call over the best chunks, answer with citations
- [x] Stream answers over server-sent events; chat UI with citation chips and a source viewer
- [ ] Answer eval against QASPER's reference answers
- [ ] Groundedness eval: every claim backed by a cited chunk
- [ ] Local answer generation with llama.cpp, compared with Gemini on speed and quality

**Scale (later)**
- [ ] IVF index (own k-means), measured as speed vs recall against exact search;
      compare with pgvector
- [ ] Upload endpoint + background worker + job queue; PDF support; more connectors
- [ ] Maybe an MCP server, so AI agents can call the search and answer tools directly

**Backend (paused)**
- [x] `requireAuth` middleware + `GET /me`
- [ ] Refresh tokens (stored hashed) + logout
- [ ] Search through the backend + per-user search history (ownership checks)
- [ ] Admin role (401 vs 403)
- [ ] gRPC to the RAG service
- [ ] Per-user rate limiting
- [ ] Sign in with Google (OAuth 2.0 / OpenID Connect)

**Infrastructure (later)**
- [ ] CI: typecheck + tests on every push
- [ ] Redis, Kafka
- [ ] Kubernetes (kind locally, then Helm, then a cloud cluster), GitOps with Argo CD
- [ ] Monitoring: metrics, logs, traces

## Getting started

Requirements: Node.js 26+, pnpm 10, Docker, Python 3.12+ and uv. For local embeddings:
llama.cpp (`brew install llama.cpp`). For answers (and Gemini embeddings): a Gemini API
key.

```bash
git clone https://github.com/YSMsimon/rag.git
cd rag
pnpm install
cp .env.example .env        # then fill in the values
docker compose up -d
```

Generate the JWT secret for `.env`:

```bash
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'
```

Create the tables:

```bash
cd services/rag && pnpm db:migrate
cd ../backend && pnpm db:migrate
```

Get QASPER, convert it and index it:

```bash
mkdir -p services/rag/data/raw/qasper && cd services/rag/data/raw/qasper
curl -L -o qasper-test.tgz https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz
tar -xzf qasper-test.tgz
cd ../../../../../experiments
uv sync
uv run python convert/qasper.py ../services/rag/data/raw/qasper/qasper-test-v0.3.json ../services/rag/data/qasper ../services/rag/eval/qasper-test.json
cd ../services/rag
pnpm db:ingest qasper data/qasper
```

Embed the chunks. For the local model, follow `infra/llama/README.md` to download the
model, set `EMBEDDING_PROVIDER=llama` and `LLAMA_EMBED_URL` in `.env`, then:

```bash
../../infra/llama/embed.sh  # in its own terminal; keep it running
pnpm db:embed               # embeds only chunks that are missing; safe to re-run
```

For Gemini instead, set `EMBEDDING_PROVIDER=gemini` and run `pnpm db:embed` (the free
tier has a daily limit).

Search and evaluate from the command line:

```bash
pnpm search:bm25 how big is the AntiScam dataset
pnpm search:hybrid how big is the AntiScam dataset
pnpm eval bm25 eval/qasper-test.json | tail -5
pnpm eval hybrid eval/qasper-test.json | tail -5
```

Run the chat (one terminal each; the embedding server too, if the provider is `llama`):

```bash
cd services/rag && pnpm api       # http://127.0.0.1:3001
cd apps/web && pnpm dev           # http://localhost:5173
```

Or call the API directly:

```bash
curl -N -X POST http://127.0.0.1:3001/ask/stream \
  -H 'Content-Type: application/json' \
  -d '{"question": "In the paper \"End-to-End Trainable Non-Collaborative Dialog System\": How big is the ANTISCAM dataset?"}'
```

The backend runs separately (`cd services/backend && pnpm api`, http://127.0.0.1:3000)
and is not needed for the chat.

Run the notebooks: open one (for example `experiments/tfidf/tfidf.ipynb`) in VS Code
and choose the `experiments/.venv` kernel.

Tests: `pnpm test` inside each service, `pnpm typecheck` at the root.

## Project structure

```text
compose.yaml                     Postgres 18
infra/
  postgres/init/                 creates the backend role + schema on first start
  llama/                         llama-server script and setup for local embeddings
                                 (models/ is gitignored)
services/
  rag/
    migrations/                  documents, chunks, chunk_terms, chunk_embeddings
    eval/qasper-test.json        evaluation set (generated by the converter)
    src/                         ingest, chunker, tokenizer, bm25, embeddings,
                                 vector-search, hybrid, eval, prompts, citations,
                                 generator, answer, app (API)
  backend/
    migrations/                  users, refresh_tokens
    src/                         password, jwt, auth-middleware, app (API)
apps/
  web/                           chat UI: React, Vite, Tailwind, shadcn/ui, prompt-kit
experiments/                     Python, one shared environment
  pyproject.toml, uv.lock        dependencies
  convert/qasper.py              QASPER to Markdown + eval questions
  tfidf/tfidf.ipynb              TF-IDF on toy sentences
  bm25/bm25.ipynb                BM25 on toy sentences
docs/                            diagrams
```

## License

MIT
