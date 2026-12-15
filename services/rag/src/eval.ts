import {readFile} from "node:fs/promises";
import pg from "pg";
import {searchBm25, type SearchResult} from "./bm25.ts";
import {providerFromEnv} from "./embeddings.ts";
import {searchVector} from "./vector-search.ts";
import { searchHybrid} from "./hybrid.ts";

type Expected = { file: string; heading: string};
type Question = { question: string; expected: Expected[]};

const K = 10;
const method = process.argv[2] ?? "bm25";
if(method !== "bm25" && method !== "vector" && method !== "hybrid" ) {
    throw new Error("usage: pnpm eval [bm25|vector|hybrid] <questions.json>");
}
const file = process.argv[3];
if (file === undefined){
    throw new Error("usage: pnpm eval [bm25|vector|hybrid] <questions.json>");
}
const questions: Question[] = JSON.parse(await readFile(file, "utf8"));
let source: string | null = null;
if (process.argv[4] !== undefined) {
    source = process.argv[4];
}


const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({ connectionString: url });
let search: (question: string) => Promise<SearchResult[]>;
if (method === "bm25"){
    search = (question) => searchBm25(client, question, K, source);
} else{
    const provider = providerFromEnv(); 
    if (method === "vector") {
        search = (question) => searchVector(client, provider, question, K, source);
    } else {
        search = (question) => searchHybrid(client, provider, question, K, source);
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

console.log(`\n${method}: ${ranks.length} questions, source ${source}`);
console.log(`recall@1  ${recallAt(1).toFixed(2)}`);
console.log(`recall@5  ${recallAt(5).toFixed(2)}`);
console.log(`recall@10 ${recallAt(10).toFixed(2)}`);
console.log(`MRR       ${mrr.toFixed(2)}`);