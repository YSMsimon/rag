import type {Source} from "./prompts.ts";
export type Citation ={
    n: number;
    chunkId: string;
    file: string;
    heading: string;
};

const CITATION = /\[(\d+)\]/g;

export function findCitations(answer: string, sources: Source[]): Citation[] {
    const citations: Citation[] =[]
    const seen = new Set<number>();
    for (const match of answer.matchAll(CITATION)){
        const n = Number(match[1]);
        if (n < 1 || n > sources.length){
            continue;
        }
        if (seen.has(n)){
            continue;
        }
        seen.add(n);
        const source = sources[n-1];
        citations.push({n, chunkId: source.chunkId, file: source.file, heading: source.heading});
    }
    return citations;
}