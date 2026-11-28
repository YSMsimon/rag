import {readFile} from "node:fs/promises";
import pg from "pg";
import {searchBm25} from "./bm25.ts";

type Expected = { file: string; heading: string};
type Question = { question: string; expected: Expected[]};

const K = 10;
const questions: Question[] = JSON.parse(
    await readFile(new URL("../eval/questions.json", import.meta.url), "utf8"),
);

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({ connectionString: url });
await client.connect();

const ranks: number[] = [];

try{
    for (const q of questions){
        const results = await searchBm25(client, q.question, K);
        const index = results.findIndex((r)=> 
            q.expected.some((e) => r.file === e.file && r.heading.includes(e.heading)),
    );
    const rank = index + 1;
    ranks.push(rank);
    console.log(`${rank === 0 ? "miss" : `#${rank}`}\t${q.question}`);
    }
} finally {
    await client.end();
}

const recallAt = (k: number) => 
    ranks.filter((rank) => rank > 0 && rank <= k).length / ranks.length;
const mrr = ranks.reduce((sum, rank) => sum + (rank > 0 ? 1 /rank : 0), 0) / ranks.length;

console.log(`\n${ranks.length} questions`);
console.log(`recall@1  ${recallAt(1).toFixed(2)}`);
console.log(`recall@5  ${recallAt(5).toFixed(2)}`);
console.log(`recall@10 ${recallAt(10).toFixed(2)}`);
console.log(`MRR       ${mrr.toFixed(2)}`);