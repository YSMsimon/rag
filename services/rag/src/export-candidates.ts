import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import {searchBm25, type SearchResult} from "./bm25.ts";
import {providerFromEnv} from "./embeddings.ts";
import {CANDIDATES, fuse} from "./hybrid.ts";
import {searchVector} from "./vector-search.ts";

type Expected = {file: string; heading: string};
type Question = {id: string; question: string; expected: Expected[]; evidence: string[]};
type ChunkRow = {chunk_id: string; file: string; heading: string; content: string};
type Ranked = {rank: number; score: number};

const usage = "usage: pnpm export:candidates <questions.json> <source> <output-folder>";
const [questionsFile, source, outDir] = process.argv.slice(2);
if (questionsFile === undefined || source === undefined || outDir === undefined) {
    throw new Error(usage);
}
const questions: Question[] = JSON.parse(await readFile(questionsFile, "utf8"));

const url = process.env.DATABASE_URL;
if (!url) {
    throw new Error("DATABASE_URL is not set");
}
const provider = providerFromEnv();
const client = new pg.Client({connectionString: url});

function ranksOf(list: SearchResult[]): Map<string, Ranked> {
    const ranks = new Map<string, Ranked>();
    for (const [i, result] of list.entries()) {
        ranks.set(result.chunk_id, {rank: i + 1, score: result.score});
    }
    return ranks;
}
function containsEvidence(content: string, evidence: string[]): boolean {
    return evidence.some((paragraph) => content.includes(paragraph));
}
function isHit(row: ChunkRow, expected: Expected[]): boolean {
    return expected.some((e) => row.file === e.file && row.heading.includes(e.heading));
}

const chunkTexts = new Map<string, ChunkRow>();
const lines: string[] = [];
const start = Date.now();
await client.connect();

try {
    for (const [index, q] of questions.entries()) {
        const [bm25, vector] = await Promise.all([
            searchBm25(client, q.question, CANDIDATES, source),
            searchVector(client, provider, q.question, CANDIDATES, source),
        ]);
        const hybrid = fuse([bm25, vector], CANDIDATES);
        const bm25Ranks = ranksOf(bm25);
        const vectorRanks = ranksOf(vector);

        const files = [...new Set(q.expected.map((e) => e.file))];
        const rows = await client.query<ChunkRow>(
            `SELECT c.id::text AS chunk_id, d.external_id AS file, c.heading, c.content
             FROM rag.chunks c
             JOIN rag.documents d ON d.id = c.document_id
             JOIN rag.sources src ON src.id = d.source_id
             WHERE src.name = $1 AND (c.id = ANY($2::bigint[]) OR d.external_id = ANY($3::text[]))`,
            [source, hybrid.map((r) => r.chunk_id), files],
        );
        const byId = new Map<string, ChunkRow>();
        for (const row of rows.rows) {
            byId.set(row.chunk_id, row);
        }

        const positives: string[] = [];
        for (const row of rows.rows) {
            if (files.includes(row.file) && containsEvidence(row.content, q.evidence)) {
                positives.push(row.chunk_id);
                chunkTexts.set(row.chunk_id, row);
            }
        }

        const candidates = [];
        for (const [i, result] of hybrid.entries()) {
            const row = byId.get(result.chunk_id);
            if (row === undefined) {
                throw new Error(`chunk ${result.chunk_id} not found`);
            }
            chunkTexts.set(row.chunk_id, row);
            const hit = isHit(row, q.expected);
            let label: number | null = 0;
            if (containsEvidence(row.content, q.evidence)) {
                label = 1;
            } else if (hit) {
                label = null;
            }
            let bm25Rank: number | null = null;
            let bm25Score: number | null = null;
            const fromBm25 = bm25Ranks.get(result.chunk_id);
            if (fromBm25 !== undefined) {
                bm25Rank = fromBm25.rank;
                bm25Score = fromBm25.score;
            }
            let vectorRank: number | null = null;
            let vectorScore: number | null = null;
            const fromVector = vectorRanks.get(result.chunk_id);
            if (fromVector !== undefined) {
                vectorRank = fromVector.rank;
                vectorScore = fromVector.score;
            }
            candidates.push({
                chunk_id: result.chunk_id,
                rank: i + 1,
                rrf_score: result.score,
                bm25_rank: bm25Rank,
                bm25_score: bm25Score,
                vector_rank: vectorRank,
                vector_score: vectorScore,
                label,
                hit,
            });
        }

        lines.push(JSON.stringify({id: q.id, question: q.question, positives, candidates}));
        if ((index + 1) % 100 === 0) {
            console.log(`${index + 1} of ${questions.length} questions, ${((Date.now() - start) / 1000).toFixed(0)} s`);
        }
    }
} finally {
    await client.end();
}

await mkdir(outDir, {recursive: true});
await writeFile(path.join(outDir, "candidates.jsonl"), lines.join("\n") + "\n", "utf8");
const chunkLines: string[] = [];
for (const row of chunkTexts.values()) {
    chunkLines.push(JSON.stringify({chunk_id: row.chunk_id, file: row.file, heading: row.heading, text: row.content}));
}
await writeFile(path.join(outDir, "chunks.jsonl"), chunkLines.join("\n") + "\n", "utf8");
console.log(`wrote ${lines.length} questions and ${chunkLines.length} chunks to ${outDir} in ${((Date.now() - start) / 1000).toFixed(0)} s`);