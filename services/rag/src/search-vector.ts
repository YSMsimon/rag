import pg from "pg";
import { geminiProvider } from "./embeddings.ts";
import { searchVector } from "./vector-search.ts";

const query = process.argv.slice(2).join(" ");
if (!query) {
    throw new Error('usage: pnpm search:vector "your question"');
}

const url = process.env.DATABASE_URL;
if (!url) {
    throw new Error("DATABASE_URL is not set");
}
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
}

const provider = geminiProvider(apiKey);
const client = new pg.Client({ connectionString: url });
await client.connect();
try{
    const results = await searchVector(client, provider, query);
    if (results.length == 0){
        console.log("no results");
    }
    for (const [i,r] of results.entries()){
        console.log(`${i + 1}. ${r.score.toFixed(3)}  ${r.file} | ${r.heading}`);
        console.log(`   ${r.preview.replaceAll("\n", " ")}\n`);
    }
} finally{
    await client.end();
}