import {readFile} from "node:fs/promises";
import pg from "pg";
import {searchBm25, type SearchResult} from "./bm25.ts";
import {geminiProvider} from "./embeddings.ts";
import {searchVector} from "./vector-search.ts";
import { searchHybrid} from "./hybrid.ts";

type Expected = { file: string; heading: string};
type Question = { question: string; expected: Expected[]};

const K = 10;
const method = process.argv[2] ?? "bm25";
if(method !== "bm25" && method !== "vector" && method !== "hybrid" ) {
    throw new Error("usage: pnpm eval [bm25|vector|hybrid]");
}
const questions: Question[] = JSON.parse(
    await readFile(new URL("../eval/questions.json", import.meta.url), "utf8"),
);

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({ connectionString: url });
let search: (question: string) => Promise<SearchResult[]>;
if (method === "bm25"){
    search = (question) => searchBm25(client, question, K);
} else{
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not set");
    }
    const provider = geminiProvider(apiKey);
    if (method === "vector") {
        search = (question) => searchVector(client, provider, question, K);
    } else {
        search = (question) => searchHybrid(client, provider, question, K);
    }
}
await client.connect();

const ranks: number[] = [];

try{
    for (const q of questions){
        const results = await search(q.question);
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

console.log(`\n${method}: ${ranks.length} questions`);
console.log(`recall@1  ${recallAt(1).toFixed(2)}`);
console.log(`recall@5  ${recallAt(5).toFixed(2)}`);
console.log(`recall@10 ${recallAt(10).toFixed(2)}`);
console.log(`MRR       ${mrr.toFixed(2)}`);