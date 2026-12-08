import pg from "pg";

export type ChunkContext = {
    chunkId: string;
    file: string;
    heading: string;
    startLine: number;
    endLine: number;
    windowStart: number;
    windowEnd: number;
    text: string;
};
type ContextRow = {
    chunkId: string;
    file: string;
    heading: string;
    startLine: number;
    endLine: number;
    windowStart: number;
    windowEnd: number;
    content: string;
};

export async function getChunkContext(
    client: pg.ClientBase,
    chunkId: string,
    around: number,
): Promise<ChunkContext | null > {
    const result = await client.query<ContextRow>(
        `
        SELECT c.id AS "chunkId", d.external_id AS file, c.heading,
            c.start_line AS "startLine", c.end_line AS "endLine",
            w.window_start AS "windowStart", w.window_end AS "windowEnd",
            d.content
        FROM rag.chunks c
        JOIN rag.documents d ON d.id = c.document_id
        CROSS JOIN LATERAL (
            SELECT min(n.start_line) AS window_start, max(n.end_line) AS window_end
            FROM rag.chunks n
            WHERE n.document_id = c.document_id
            AND n.chunk_index BETWEEN c.chunk_index - $2 AND c.chunk_index + $2
    
        ) w
        WHERE c.id = $1
        `, [chunkId, around]
    );
    if (result.rows.length === 0){
        return null;
    }
    const row = result.rows[0];
    const lines = row.content.split("\n");
    return {
        chunkId: row.chunkId,
        file: row.file,
        heading: row.heading,
        startLine: row.startLine,
        endLine: row.endLine,
        windowStart: row.windowStart,
        windowEnd: row.windowEnd,
        text: lines.slice(row.windowStart- 1, row.windowEnd).join("\n"),
    };
}