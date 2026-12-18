import pg from "pg";
import {chunkMarkdown} from "./chunker.ts";

const url = process.env.DATABASE_URL;
if(!url){
    throw new Error("DATABASE_URL is not set");
}
const client = new pg.Client({ connectionString: url});
await client.connect();

try{
    await client.query("BEGIN");
    const docs = await client.query<{id: string; content: string}>(
        "SELECT id, content FROM rag.documents ORDER BY id",
    );
    let updated = 0;
    for (const doc of docs.rows){
        const chunks = chunkMarkdown(doc.content);
        const result = await client.query(
            `UPDATE rag.chunks c
            SET start_line = t.start_line, end_line = t.end_line
            FROM unnest($2::int[], $3::text[], $4::int[], $5::int[])
            AS t(chunk_index,z content, start_line, end_line)
            WHERE c.document_id = $1
            AND c.chunk_index = t.chunk_index
            AND c.content = t.content
            `, 
            [
                doc.id,
                chunks.map((_, i) => i),
                chunks.map((c) => c.content),
                chunks.map((c) => c.startLine),
                chunks.map((c) => c.endLine)
            ],
        );
        if (result.rowCount !== null){
            updated = updated + result.rowCount;
        }
    }
    const missing = await client.query<{count: string}>(
        "SELECT count(*) FROM rag.chunks WHERE start_line IS NULL",
    );
    if (missing.rows[0].count !== "0"){
        throw new Error(`${missing.rows[0].count} chunks did not match, so nothing was saved`);
    }
    await client.query("COMMIT");
    console.log(`added line numbers to ${updated} chunks`);
}catch (error){
    await client.query("ROLLBACK");
    throw error;
}finally {
    await client.end();
}