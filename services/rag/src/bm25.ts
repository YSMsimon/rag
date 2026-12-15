import pg from "pg";
import {tokenize} from "./tokenizer.ts";

const K1 = 1.2;
const B = 0.75;

export type SearchResult = {
    chunk_id: string;
    score: number;
    file: string;
    heading: string;
    preview: string;
}

export async function searchBm25(
    client: pg.ClientBase,
    query: string,
    limit = 10,
    source: string | null = null,
): Promise<SearchResult[]> {
    const terms = [...new Set(tokenize(query))];
    if (terms.length === 0){
        return [];
    }
    const result = await client.query<SearchResult>(
`WITH
      scope AS (
          SELECT c.id, c.token_count
          FROM rag.chunks c
          JOIN rag.documents d ON d.id = c.document_id
          JOIN rag.sources src ON src.id = d.source_id
          WHERE $5::text IS NULL OR src.name = $5::text
        ),
       stats AS (
         SELECT count(*)::float8 AS n_chunks, avg(token_count)::float8 AS avgdl
         FROM scope
       ),
       idf AS (
         SELECT ct.term, ln((stats.n_chunks - count(*) + 0.5) / (count(*) + 0.5) + 1) AS idf
         FROM rag.chunk_terms ct
         JOIN scope ON scope.id = ct.chunk_id
         CROSS JOIN stats
         WHERE ct.term = ANY($1::text[])
         GROUP BY ct.term, stats.n_chunks
       ),
       scores AS (
         SELECT ct.chunk_id,
                sum(
                  idf.idf * (ct.tf * ($2::float8 + 1))
                  / (ct.tf + $2::float8 * (1 - $3::float8 + $3::float8 * scope.token_count / stats.avgdl))
                ) AS score
         FROM rag.chunk_terms ct
         JOIN idf ON idf.term = ct.term
         JOIN scope ON scope.id = ct.chunk_id
         CROSS JOIN stats
         GROUP BY ct.chunk_id
         ORDER BY score DESC
         LIMIT $4
       )
     SELECT s.chunk_id, s.score, d.external_id AS file, c.heading, left(c.content, 160) AS preview
     FROM scores s
     JOIN rag.chunks c ON c.id = s.chunk_id
     JOIN rag.documents d ON d.id = c.document_id
     ORDER BY s.score DESC`,[terms, K1, B, limit, source],
    );
    return result.rows;
}