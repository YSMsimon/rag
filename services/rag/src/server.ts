import pg from "pg";
import {createApp} from "./app.ts";
import {geminiProvider} from "./embeddings.ts";
import {geminiGenerator} from "./generator.ts";
import {providerFromEnv} from "./embeddings.ts";
import {RERANK_CANDIDATES, rerankerFromEnv} from "./reranker.ts";

const url = process.env.DATABASE_URL;
if (!url) {
    throw new Error("DATABASE_URL is not set");
}
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
}

const PORT = Number(process.env.RAG_PORT ?? 3001);
const pool = new pg.Pool({ connectionString: url, max: 5});
const reranker = rerankerFromEnv();
const app = createApp(pool, providerFromEnv(), geminiGenerator(apiKey), reranker);

app.listen(PORT, "127.0.0.1", (error)=> {
    if (error){
        throw error;
    }
    console.log(`RAG API listening on http://127.0.0.1:${PORT}`);
    if (reranker === null){
        console.log("reranker: off (SAGEMAKER_RERANKER_ENDPOINT is not set)");
    }else{
        console.log(`reranker: ${reranker.name}, top ${RERANK_CANDIDATES} candidates`);
    }
})