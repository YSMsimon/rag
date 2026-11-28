import pg from "pg";
import {searchBm25} from "./bm25.ts";

const query = process.argv.slice(2).join(" ");
if (!query){
    throw new Error ('pnpm search "your question');
}

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({connectionString: url});
await client.connect();
try{
    const results = await searchBm25(client, query);
    if (results.length === 0){
        console.log("no results");
    }
    for (const [i, r] of results.entries()){
        console.log(`${i + 1}. ${r.score.toFixed(2)}  ${r.file} | ${r.heading}`);
        console.log(`   ${r.preview.replaceAll("\n", " ")}\n`);
    }
} finally {
    await client.end();
}
