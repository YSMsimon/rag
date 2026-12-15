import pg from "pg";
import { searchBm25, type SearchResult } from "./bm25.ts";
import type { EmbeddingProvider } from "./embeddings.ts";
import { searchVector } from "./vector-search.ts";


const RRF_K =60;
export const CANDIDATES = 50;

export async function searchHybrid(
    client: pg.ClientBase,
    provider: EmbeddingProvider,
    query: string,
    limit = 10,
    source: string | null = null,
): Promise<SearchResult[]> {
    const [bm25, vector] = await Promise.all([
        searchBm25(client, query, CANDIDATES, source),
        searchVector(client, provider, query, CANDIDATES, source),
    ]);
    return fuse([bm25, vector], limit);
}

export function fuse(lists: SearchResult[][], limit: number): SearchResult[] {
    const fused = new Map<string, {result: SearchResult; score: number}>();
    for (const list of lists){
        for (const [i, result] of list.entries()) {
            const rank = i + 1;
            let entry = fused.get(result.chunk_id);
            if (entry === undefined) {
                entry = { result, score: 0 };
                fused.set(result.chunk_id, entry);
            }
            entry.score += 1 / (RRF_K + rank);
        }
    }
    return [...fused.values()]
    .sort((a,b) => b.score - a.score)
    .slice(0, limit)
    .map(({result, score}) => ({ ...result, score}))
}