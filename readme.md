# RAG

A search engine for documents, written in TypeScript. It has keyword search (BM25),
vector search, and hybrid search that combines the two. Answers with citations (the
"generation" in RAG) come next.

The project is **experiment-driven**. Every stage of the pipeline (chunking, embeddings,
retrieval, reranking) has several options, and an evaluation set scores each one, so
every design choice is backed by a number.

It includes tokenizing, indexing, BM25 ranking, embeddings (Gemini), vector search,
rank fusion and an evaluation harness, plus a backend service with authentication and
JWTs.

## Why hybrid?

Real queries against the test corpus (the Node.js API docs), keyword search only:

| Query | Expected | Got (BM25) | Why |
|---|---|---|---|
| `ERR_INVALID_ARG_TYPE` | the `ERR_INVALID_ARG_TYPE` error section | ✅ #1: the `ERR_INVALID_ARG_TYPE` section | keyword search is best at exact names |
| `unlink a file` | `fs.unlink` | ✅ #1: `fs.unlink(path, callback)` | the query uses the same word as the docs, "unlink" |
| `how do I delete a file` | `fs.unlink` or `fs.rm` | ❌ #1: `zipFile.deleteSync()`, which deletes something inside a zip file. `fs.unlink` and `fs.rm` aren't in the top 10 | the docs say "removes a file", never "delete" |

Keyword search only matches the words you typed. Semantic (vector) search compares
meaning, so "delete a file" can land near "removes a file", but it can blur exact
names like `ERR_INVALID_ARG_TYPE`. This project runs both and merges the rankings.

> Status (2026-12-05): search engine and search API done. Now: answers with citations
> (`POST /ask` with Gemini) for a working end-to-end demo, then experiments on search
> quality. Backend auth paused after refresh-token storage. Test corpus: the Node.js
> API docs, 70 Markdown files, 5,780 chunks.

## What works today

| Area | Status |
|---|---|
| Ingest a folder of Markdown files into Postgres | ✅ |
| Chunking | ✅ |
| Own tokenizer + inverted index + BM25 | ✅ |
| Embeddings (Gemini `gemini-embedding-2`) | ✅ code done; corpus partly embedded (free-tier daily limit) |
| Vector search (dot product in SQL) | ✅ |
| Hybrid search (Reciprocal Rank Fusion) | ✅ |
| Evaluation harness (recall@k, MRR) | ✅ |
| RAG search API: `POST /search` | ✅ |
| Backend: signup, login, password hashing, JWT access tokens, auth middleware, `GET /me` | ✅ |
| Experiments: TF-IDF and BM25 in Python on toy examples | 🚧 in progress |
| Answers with citations: `POST /ask` (Gemini) | ⏳ next |
| Groundedness eval | ⏳ planned |
| Bigger eval set + benchmark of every retrieval option | ⏳ after the demo |
| Rerankers | ⏳ planned |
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
- **Answer** gives the best few chunks to an LLM, which answers and cites them.
- **Groundedness check** tests that every claim in the answer is backed by a cited
  chunk.

## Experiments

Each experiment asks one question (for example, "does length normalization help on
this corpus?"), changes one thing, and reports the score on the same test questions.
The experiments live in `experiments/`, written in Python (numpy, scikit-learn,
Jupyter notebooks), separate from the TypeScript service.

### What gets compared

| Stage | Options | Built |
|---|---|---|
| Chunking | current size, smaller, much smaller | current size |
| Embeddings | Gemini, a local open-source model | Gemini |
| Retrieval | BM25, TF-IDF, vector, hybrid (RRF) | BM25, vector, hybrid |
| Reranker | none, or one of the options below | none |

Running the combinations (a factorial experiment) also shows interactions, for example
whether a reranker helps more with small chunks than with large ones.

### Method

- **Eval set:** questions with a known answer (the file and section that answers
  them). Growing from 10 to 30+ questions.
- **Train / test split:** settings such as BM25's `k1` and `b` are tuned on the train
  questions only. Every option is reported on the same test questions, so a setting
  can't look good just because it was tuned on the questions it is scored on.
- **Metrics:** recall@1, recall@5, recall@10, MRR, and time per query. Groundedness
  once answers exist.
- **Two rounds:** first change one stage at a time from the baseline, then run the full
  grid on the options that helped.
- **Quota:** query embeddings are saved, so repeat runs don't spend API quota.

### Results

| Chunking | Embeddings | Retrieval | Reranker | recall@1 | recall@5 | recall@10 | MRR |
|---|---|---|---|---|---|---|---|
| current | – | BM25 | none | 0.40 | 0.60 | 0.60 | 0.50 |
| current | – | TF-IDF | none | TBD | TBD | TBD | TBD |
| current | Gemini | vector | none | TBD | TBD | TBD | TBD |
| current | Gemini | hybrid | none | TBD | TBD | TBD | TBD |

Scored on 10 questions so far. Rows fill in as experiments finish.

### Reranking options (planned)

Retrieval looks at every chunk, so it can't read closely. A reranker only looks at the
top candidates, so it can afford to be slower and more careful.

| Option | How it works | Why try it |
|---|---|---|
| Own logistic regression | learns a weight for each feature: BM25 score, vector score, ranks, heading match, chunk length | ML from scratch; the weights show which signal matters most |
| LightGBM (`lambdarank`) | gradient-boosted trees trained to rank | the standard learning-to-rank tool |
| Open-source cross-encoder | a pre-trained model reads the question and the chunk together and scores the pair | usually the biggest gain; runs locally |
| Cohere Rerank | hosted reranking API | a strong commercial baseline |
| Gemini as reranker | the LLM ranks or scores the candidates | no training needed; costs quota |
| Logistic regression + cross-encoder score | the cross-encoder score becomes one more feature | combines both |
| Fine-tuned cross-encoder (PyTorch) | a small pre-trained model trained further on this corpus, using questions an LLM writes for each chunk | real model training |

## Architecture

### Now

```text
client ──HTTP──▶ backend :3000      auth (signup, login, JWT, GET /me)
                     └──▶ Postgres, schema "backend"

client ──HTTP──▶ RAG service :3001  search (BM25, vector, hybrid)
                     ├──▶ Postgres, schema "rag"
                     └──▶ Gemini embeddings (query embedding)
```

One Postgres server, **one schema and one database role per service**. The backend
role cannot read the `rag` schema.

### Planned

The pipeline image above shows how search works. This one shows the services and the
infrastructure around them.

![Architecture Diagram](docs/architecture.jpg)

## How the search works

1. **Ingest:** read files, hash their content, upsert into `rag.documents`
   (unchanged files are skipped, deleted files are removed), all in one transaction.
2. **Chunk:** split by headings (keeping the heading path), never inside a code fence,
   strip HTML comments, pack paragraphs into chunks.
3. **Tokenize + index:** lowercase, split on Unicode letters/numbers, index camelCase
   parts *and* the whole word, small stop list. Store `(term, chunk, tf)` postings in
   `rag.chunk_terms`.
4. **BM25:** ranks chunks for the query in one SQL query. Rare words count more than
   common ones, repeating a word helps less and less, and long chunks are discounted so
   they don't win just by containing more words.
5. **Embed:** each chunk as `title: {heading} | text: {content}`, normalized to length 1.
   Queries are embedded with a search-query prefix.
6. **Vector search:** dot product against every vector (exact, brute force).
7. **Hybrid:** merge the two rankings with Reciprocal Rank Fusion:

$$
\text{score}(c) = \sum_{\text{ranking } r} \frac{1}{60 + \text{rank}_r(c)}
$$

## Backend auth (paused)

| Endpoint | Body | Success | Errors |
|---|---|---|---|
| `POST /auth/signup` | `{ email, password }` | `201` user | `400` invalid, `409` email taken |
| `POST /auth/login` | `{ email, password }` | `200` `{ accessToken, tokenType, expiresIn, user }` | `400`, `401` |
| `GET /me` | header `Authorization: Bearer <token>` | `200` user | `401` |

- **Passwords:** scrypt with a random salt per user, constant-time comparison. Minimum
  15 characters, maximum 256, never trimmed.
- **Login errors are generic** ("invalid email or password"), and an unknown email
  still runs a dummy hash so response time doesn't reveal which emails exist.
- **JWT:** HS256 via `node:crypto`, 15-minute expiry. The signature is checked before
  anything is parsed.
- **Auth middleware:** every failure (missing, forged, expired) gets the same `401`.
  `GET /me` checks the database too, because a token stays valid after its user is
  deleted.
- **Next when resumed:** refresh tokens (the table is in place, tokens stored only as
  hashes) and logout.

## Roadmap

**Answers (now: the end-to-end demo)**
- [ ] `POST /ask`: one Gemini call over the best chunks, answer with citations
- [ ] Simple answer check on the eval questions: does the answer cite the right section?
- [ ] Groundedness eval: every claim backed by a cited chunk
- [ ] Stream answers: gRPC server streaming (RAG → backend), SSE (backend → browser)

**Search quality (after the demo)**
- [ ] TF-IDF and BM25 in Python, first on toy examples, then on the real corpus
- [ ] Finish embedding the corpus
- [ ] Grow the eval set to 30+ questions, with a train / test split
- [ ] Benchmark BM25, TF-IDF, vector and hybrid on the test split
- [ ] Tune BM25's `k1` and `b` with a grid search on the train split
- [ ] Chunking experiments
- [ ] A local open-source embedding model (SBERT) vs Gemini
- [ ] Rerankers: logistic regression, LightGBM, cross-encoder, Cohere, Gemini

**Scale**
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
- [ ] Optional: TOTP two-factor codes, API keys

**Infrastructure and frontend (after answers work)**
- [ ] CI: typecheck + tests on every push
- [ ] Redis, Kafka
- [ ] Kubernetes (kind locally, then Helm, then a cloud cluster), GitOps with Argo CD
- [ ] Monitoring: metrics, logs, traces
- [ ] Web frontend: search box, results with sources, streamed answers

## Getting started

Requirements: Node.js 26+, pnpm 10, Docker. For the experiments: Python 3.12+ and uv.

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

Get the test corpus (Node.js API docs) and index it:

```bash
git clone --depth 1 https://github.com/nodejs/node /tmp/node
mkdir -p services/rag/data/node-api
cp /tmp/node/doc/api/*.md services/rag/data/node-api/
cd services/rag
pnpm db:ingest node-api data/node-api
pnpm db:embed               # free tier has a daily limit; safe to re-run
```

Search from the command line:

```bash
pnpm search:bm25 how do I delete a file
pnpm search:hybrid how do I delete a file
pnpm eval hybrid
```

Run the APIs (one terminal each):

```bash
cd services/rag && pnpm api       # http://127.0.0.1:3001
cd services/backend && pnpm api   # http://127.0.0.1:3000
```

```bash
curl -X POST http://127.0.0.1:3001/search \
  -H 'Content-Type: application/json' \
  -d '{"query": "how do I delete a file", "limit": 5}'
```

Run the experiments:

```bash
cd experiments
uv sync                     # creates experiments/.venv from uv.lock
```

Then open a notebook (for example `experiments/tfidf/tfidf.ipynb`) in VS Code and
choose the `experiments/.venv` kernel.

Tests: `pnpm test` inside each service, `pnpm typecheck` at the root.

## Project structure

```text
compose.yaml                     Postgres 18
infra/postgres/init/             creates the backend role + schema on first start
services/
  rag/
    migrations/                  documents, chunks, chunk_terms, chunk_embeddings
    eval/questions.json          evaluation set
    src/                         ingest, chunker, tokenizer, bm25, embeddings,
                                 vector-search, hybrid, eval, app (API)
  backend/
    migrations/                  users, refresh_tokens
    src/                         password, jwt, auth-middleware, app (API)
experiments/                     Python experiments, one shared environment
  pyproject.toml, uv.lock        dependencies (numpy, scikit-learn)
  tfidf/tfidf.ipynb              TF-IDF on toy sentences
  bm25/bm25.ipynb                BM25 on toy sentences
docs/                            diagrams
```

## License

MIT
