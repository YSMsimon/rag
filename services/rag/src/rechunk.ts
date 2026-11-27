import pg from "pg";
import {replaceChunks} from "./store-chunks.ts";
const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}
const client = new pg.Client({ connectionString: url});
await client.connect();

try{
    await client.query("BEGIN");
    const docs = await client.query<{ id: string; title: string; content: string}>(
        "SELECT id, title, content FROM rag.documents ORDER BY id",
    );
    let total =0 
    for (const doc of docs.rows){
        total += await replaceChunks(client, doc.id, doc.title, doc.content);
    }
    await client.query("COMMIT");
    console.log(`rechunked ${docs.rows.length} documents into ${total} chunks`);

} catch(error){
    await client.query("ROLLBACK");
    throw error;
} finally {
    await client.end();
}