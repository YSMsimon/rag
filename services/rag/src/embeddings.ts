import { setTimeout as sleep} from "node:timers/promises";

export type Doc = {title: string; text: string};

export interface EmbeddingProvider{
    readonly model: string;
    readonly dimensions: number;
    embedDocuments(docs: Doc[]): Promise<number[][]>;
    embedQuery(query: string): Promise<number[]>;
}
export const normalize = (v: number[]): number[] => {
    const length = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
    return v.map((x) => x / length);
};

export function geminiProvider(apiKey: string, dimensions = 3072): EmbeddingProvider{
    const model = "gemini-embedding-2";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`;
    const maxBatch = 100;
    const call = async (texts: string[]): Promise<number[][]> => {
        for (let attempt = 1; ; attempt ++){
            const response = await fetch(url, {
                method: "POST",
                headers: {"Content-Type": "application/json", "x-goog-api-key" : apiKey},
                body: JSON.stringify({
                    requests: texts.map((text) => ({
                        model: `models/${model}`,
                        content: { parts: [{text}]},
                        outputDimensionality: dimensions,
                    })),
                }),
            });
            if (response.ok){
                const data = (await response.json()) as { embeddings: { values: number[] }[] };
                return data.embeddings.map((e) => normalize(e.values));
            }
            const body = await response.text();
            if (response.status === 429 && attempt < 6) {
                const match = body.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
                const seconds = match ? Math.ceil(Number(match[1])) + 1 : 60;
                if (seconds > 120) {
                    throw new Error(`Gemini quota reached, retry in ${seconds}s. Progress is saved; run again later.`);
                }
                console.log(`rate limited, waiting ${seconds}s`);
                await sleep(seconds * 1000);
                continue;
            }
            throw new Error(`Gemini API ${response.status}: ${body}`);
        }
    };
    return{
        model,
        dimensions,
        async embedDocuments(docs){
            const vectors: number[][] = [];
            for (let i = 0; i < docs.length; i += maxBatch) {
                const texts = docs.slice(i, i+ maxBatch).map((d) => `title: ${d.title} | text: ${d.text}`);
                vectors.push(...(await call(texts)));
            }
            return vectors;
        },
        async embedQuery(query) {
            const [vector] = await call([`task: search result | query: ${query}`]);
            return vector;
        },
    };
}

export function llamaCppProvider(baseUrl: string, model = "qwen3-embedding-0.6b-q8_0", dimensions = 1024): EmbeddingProvider{
    const maxBatch = 32;
    const instruction = "Instruct: Given a question, retrieve passages from research papers that answer it\nQuery: ";
    const call = async (texts: string[]): Promise<number[][]> => {
        const response = await fetch(`${baseUrl}/v1/embeddings`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({input: texts}),
        });
        if (!response.ok){
            throw new Error(`llama-server ${response.status}: ${await response.text()}`);
        }
        const data = (await response.json()) as { data: { index: number; embedding: number[] }[] };
        const vectors: number[][] = [];
        for (const item of data.data){
            if (item.embedding.length !== dimensions){
                throw new Error(`expected ${dimensions} dimensions, got ${item.embedding.length}: is the right model loaded?`);
            }
            vectors[item.index] = normalize(item.embedding);
        }
        return vectors;
    };
    return {
        model,
        dimensions,
        async embedDocuments(docs){
            const vectors: number[][] = [];
            for (let i = 0; i < docs.length; i += maxBatch){
                const texts = docs.slice(i, i + maxBatch).map((d) => `${d.title}\n\n${d.text}`);
                vectors.push(...(await call(texts)));
            }
            return vectors;
        },
        async embedQuery(query){
            const [vector] = await call([instruction + query]);
            return vector;
        },
    };
}

export function providerFromEnv(): EmbeddingProvider{
    const name = process.env.EMBEDDING_PROVIDER;
    if (name === "llama"){
        const url = process.env.LLAMA_EMBED_URL;
        if (!url){
            throw new Error("LLAMA_EMBED_URL is not set");
        }
        return llamaCppProvider(url);
    }
    if (name === "gemini"){
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey){
            throw new Error("GEMINI_API_KEY is not set");
        }
        return geminiProvider(apiKey);
    }
    throw new Error(`EMBEDDING_PROVIDER must be "llama" or "gemini", got ${name}`);
}