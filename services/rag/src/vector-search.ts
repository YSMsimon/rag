import pg from "pg";
import type { SearchResult } from "./bm25.ts";
import type { EmbeddingProvider } from "./embeddings.ts";

export async function searchVector(
    client: pg.ClientBase,
    provider: EmbeddingProvider,
    query: string,
    limit = 10,
    source: string | null = null,
): Promise<SearchResult[]> {
    const queryVector = await provider.embedQuery(query);
    const result = await client.query<SearchResult>(
        `WITH scores AS (
        SELECT e.chunk_id, (SELECT sum( a*b) FROM unnest(e.embedding, $1::real[]) AS t(a, b))::float8 AS score
        FROM rag.chunk_embeddings e
        JOIN rag.chunks c ON c.id = e.chunk_id
        JOIN rag.documents d ON d.id = c.document_id
        JOIN rag.sources src ON src.id = d.source_id
        WHERE e.model = $2 AND e.dimensions = $3 AND ($5::text IS NULL OR src.name = $5::text)
        ORDER BY score DESC
        LIMIT $4
        )
        SELECT s.chunk_id, s.score, d.external_id AS file, c.heading, left(c.content, 160) AS preview
        FROM scores s
        JOIN rag.chunks c ON c.id = s.chunk_id
        JOIN rag.documents d ON d.id = c.document_id
        ORDER BY s.score DESC`, [queryVector, provider.model, provider.dimensions, limit, source],
    );
    return result.rows;
}