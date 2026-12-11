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
        return {heading, content: chunk.content, tokens, startLine: chunk.startLine, endLine: chunk.endLine};
    });
    await client.query("DELETE FROM rag.chunks WHERE document_id = $1", [documentId]);
    const inserted = await client.query<{id: string, chunk_index: number}>(
        `INSERT INTO rag.chunks (document_id, chunk_index, heading, content, token_count, start_line, end_line)
        SELECT $1::bigint, t.chunk_index, t.heading, t.content, t.token_count, t.start_line, t.end_line
        FROM unnest($2::int[], $3::text[], $4::text[], $5::int[], $6::int[], $7::int[])
        AS t(chunk_index, heading, content, token_count, start_line, end_line)
        RETURNING id, chunk_index`,
        [
            documentId,
            chunks.map((_, i) =>i),
            chunks.map((c) => c.heading),
            chunks.map((c) => c.content),
            chunks.map((c) => c.tokens.length),
            chunks.map((c) => c.startLine),
            chunks.map((c) => c.endLine)
        ],
    );

    if (inserted.rows.length !== chunks.length){
        throw new Error(`inserted ${chunks.length} chunks but got ${inserted.rows.length} ids back`);
        }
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