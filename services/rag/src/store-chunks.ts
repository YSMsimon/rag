import pg from "pg";
import { chunkMarkdown } from "./chunker.ts";
import { tokenize } from "./tokenizer.ts";

export async function replaceChunks(
    client: pg.Client,
    documentId: string,
    title: string,
    content: string,
): Promise<number> {
    const chunks = chunkMarkdown(content).map((chunk) => {
        const heading = chunk.heading || title;
        const tokens = tokenize(`${heading}\n${chunk.content}`);
        return {heading, content: chunk.content, tokens};
    });
    await client.query("DELETE FROM rag.chunks WHERE document_id = $1", [documentId]);
    const inserted = await client.query<{id: string, chunk_index: number}>(
        `INSERT INTO rag.chunks (document_id, chunk_index, heading, content, token_count)
        SELECT $1::bigint, t.chunk_index, t.heading, t.content, t.token_count
        FROM unnest($2::int[], $3::text[], $4::text[], $5::int[])
        AS t(chunk_index, heading, content, token_count)
        RETURNING id, chunk_index`,
        [
            documentId,
            chunks.map((_, i) =>i),
            chunks.map((c) => c.heading),
            chunks.map((c) => c.content),
            chunks.map((c) => c.tokens.length),
        ],
    );
    const termList: string[] = [];
    const chunkIds: string[] = [];
    const tfs: number[] = [];

    for (const row of inserted.rows){
        const counts = new Map<string, number>();
        for (const token of chunks[row.chunk_index].tokens){
            counts.set(token, (counts.get(token) ?? 0) + 1);
        }
        for (const [term, tf] of counts){
            termList.push(term);
            chunkIds.push(row.id);
            tfs.push(tf);
        }
    }

    await client.query(
        `INSERT INTO rag.chunk_terms (term, chunk_id, tf)
        SELECT * FROM unnest($1::text[], $2::bigint[], $3::int[])
        `, [termList, chunkIds, tfs]
    );


    return chunks.length;
}