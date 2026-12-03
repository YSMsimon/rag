# RAG

A search engine for documents, written in TypeScript. It has keyword search (BM25),
vector search, and hybrid search that combines the two.

It includes tokenizing, indexing, BM25 ranking, embeddings (Gemini), vector search,
rank fusion and an evaluation harness, plus a backend service with authentication and
JWTs. Answers with citations (the "generation" in RAG) are planned.

## Why hybrid?

Real queries against the test corpus (the Node.js API docs), keyword search only:

| Query                    | Expected                                 | Got (BM25)                                                                                                                                             | Why                                                |
| ------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| `ERR_INVALID_ARG_TYPE`   | the `ERR_INVALID_ARG_TYPE` error section | ✅ #1: the `ERR_INVALID_ARG_TYPE` section                                                                                                               | keyword search is best at exact names              |
| `unlink a file`          | `fs.unlink`                              | ✅ #1: `fs.unlink(path, callback)`                                                                                                                      | the query uses the same word as the docs, "unlink" |
| `how do I delete a file` | `fs.unlink` or `fs.rm`                   | ❌ #1: `zipFile.deleteSync()`, which deletes something inside a zip file. `fs.unlink` and `fs.rm` that the user is trying to query aren't in the top 10 | the docs say "removes a file", never "delete"      |

Keyword search only matches the words you typed. Semantic (vector) search compares
meaning, so "delete a file" can land near "removes a file", but it can blur exact
names like `ERR_INVALID_ARG_TYPE`. This project runs both and merges the rankings.

> Status (2016-12-03): search engine and search API are done, backend auth ion progress.
> Answer generation planned. Test corpus: the Node.js API docs with 70 Markdown files, total 5780 chunks.
## What works today

| Area                                                        | Status    |
| ----------------------------------------------------------- | --------- |
| Ingest a folder of Markdown files into Postgres             | ✅         |
| Chunking                                                    | ✅         |
| Own tokenizer + inverted index + BM25                       | ✅         |
| Embeddings (Using Gemini `gemini-embedding-2`, 3072 dims)   | ✅         |
| Vector search (dot product in SQL)                          | ✅         |
| Hybrid search (Reciprocal Rank Fusion)                      | ✅         |
| Evaluation harness (recall@k, MRR)                          | ✅         |
| RAG search API: `POST /search`                              | ✅         |
| Backend: signup, login, password hashing, JWT access tokens | ✅         |
| Backend: auth middleware, refresh tokens, logout            | 🚧 next   |
| Answers with citations: `POST /ask`                         | ⏳ planned |
## Architecture
### Now

```text
client ──HTTP──▶ backend :3000      auth (signup, login, JWT)
                     └──▶ Postgres, schema "backend"

client ──HTTP──▶ RAG service :3001  search (BM25, vector, hybrid)
                     ├──▶ Postgres, schema "rag"
                     └──▶ Gemini embeddings (query embedding)
```

One postgres server, **one schema and one database role per service**. The backend role cannot read the `rag` schema.

### Planned

![Architecture Diagram](docs/architecture.jpg)

## How the search works

1. **Ingest:** read files, hash their content, upsert into `rag.documents`
   (unchanged files are skipped, deleted files are removed), all in one transaction.
2.  **Chunk:** split by headings (keeping the heading path), never inside a code fence, strip HTML comments, pack paragraphs up to 4,000 characters.
3. **Tokenize + index:** lowercase, split on Unicode letters/numbers, index camelCase
   parts *and* the whole word, small stop list. Store `(term, chunk, tf)`
   postings in `rag.chunk_terms`.
4.  **BM25:** ranks chunks for the query in one SQL query. Rare words count more than common ones, repeating a word helps less and less, and long chunks are discounted so they don't win just by containing more words..
5. **Embed:** each chunk as `title: {heading} | text: {content}`, normalized to length 1, queries are embedded with a search-query prefix.
6.  **Vector search:** dot product against every vector (brute force currently).
7. **Hybrid:** merge the two rankings with Reciprocal Rank Fusion:

$$
\text{score}(c) = \sum_{\text{ranking } r} \frac{1}{60 + \text{rank}_r(c)}
$$
## Evaluation

`services/rag/eval/questions.json`: 10 questions, each with the file and section that
answers it.

## Backend auth

| Endpoint            | Body                  | Success                                             | Errors                           |
| ------------------- | --------------------- | --------------------------------------------------- | -------------------------------- |
| `POST /auth/signup` | `{ email, password }` | `201` user                                          | `400` invalid, `409` email taken |
| `POST /auth/login`  | `{ email, password }` | `200` `{ accessToken, tokenType, expiresIn, user }` | `400`, `401`                     |

- **Passwords:** scrypt (), user, constant-time comparison. Minimum 15 characters, maximum 256, never trimmed.
- **Login errors are generic** ("invalid email or password"), and an unknown email
  still runs a dummy hash so response time doesn't reveal which emails exist.
- **JWT:** HS256 via `node:crypto`, 15-minute expiry. The signature is
  checked before anything is parsed.

## Roadmap

**Search and answers**
- [ ] Finish embedding the corpus; vector + hybrid eval numbers
- [ ] Grow the eval 
- [ ] `POST /ask`: one LLM call over the hybrid results, answer with citations
- [ ] Stream answers: gRPC server streaming (RAG → backend), SSE (backend → browser)
- [ ] IVF index (own k-means), measured as speed vs recall against exact search
- [ ] Upload endpoint + background worker + job queue; PDF support; more connectors
- [ ] Maybe MCP server? so AI agents can call the search and answer tools directly

**Backend**
- [ ] `requireAuth` middleware + `GET /me`
- [ ] Refresh tokens (stored hashed) + logout
- [ ] Search through the backend + per-user search history (ownership checks)
- [ ] Admin role (401 vs 403)
- [ ] gRPC to the RAG service
- [ ] Per-user rate limiting
- [ ] Sign in with Google (OAuth 2.0 / OpenID Connect)
- [ ] Optional: TOTP two-factor codes, API keys

**Infrastructure and frontend**
- [ ] CI: typecheck + tests on every push
- [ ] Redis, Kafka
- [ ] Kubernetes (kind locally, then Helm, then a cloud cluster), GitOps with Argo CD
- [ ] Monitoring: metrics, logs, traces
- [ ] Web frontend: search box, results with sources, streamed answers
## Getting started

Requirements: Node.js 26+, pnpm 10, Docker.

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
pnpm db:embed               # free tier: 1,000 chunks per day, safe to re-run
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
    migrations/                  users
    src/                         password, jwt, app (API)
```


## License

MIT