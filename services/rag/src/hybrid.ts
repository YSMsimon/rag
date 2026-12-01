import pg from "pg";
import { searchBm25, type SearchResult } from "./bm25.ts";
import type { EmbeddingProvider } from "./embeddings.ts";
import { searchVector } from "./vector-search.ts";


const RRF_K =60;
const CANDIDATES = 50;

export async function searchHybrid(
    client: pg.ClientBase,
    provider: EmbeddingProvider,
    query: string,
    limit = 10,
): Promise<SearchResult[]> {
    const [bm25, vector] = await Promise.all([
        searchBm25(client, query, CANDIDATES),
        searchVector(client, provider, query, CANDIDATES),
    ]);
    const fused = new Map<string, {result: SearchResult; score: number}>();
    for (const list of [bm25, vector]){
        for (const [i, result] of list.entries()) {
            const rank = i + 1;
            const entry = fused.get(result.chunk_id) ?? { result, score: 0};
            entry.score += 1 / (RRF_K + rank);
            fused.set(result.chunk_id, entry);
        }
    }
    return [...fused.values()]
    .sort((a,b) => b.score - a.score)
    .slice(0, limit)
    .map(({result, score}) => ({ ...result, score}))
}