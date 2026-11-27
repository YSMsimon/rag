import pg from "pg";
import { chunkMarkdown } from "./chunker.ts";

export async function replaceChunks(
    client: pg.Client,
    documentId: string,
    title: string,
    content: string,
): Promise<number> {
    const chunks = chunkMarkdown(content);
    await client.query("DELETE FROM rag.chunks WHERE document_id = $1", [documentId]);
    await client.query(
        `INSERT INTO rag.chunks (document_id, chunk_index, heading, content)
        SELECT $1::bigint, t.chunk_index, t.heading, t.content
        FROM unnest($2::int[], $3::text[], $4::text[]) AS t(chunk_index, heading, content)`,
        [
            documentId,
            chunks.map((_, i) =>i),
            chunks.map((c) => c.heading || title),
            chunks.map((c) => c.content),
        ],
    );
    return chunks.length;
}