import express, { type NextFunction, type Request, type Response} from "express";
import pg from "pg";
import { z} from "zod";
import type {EmbeddingProvider} from "./embeddings.ts";
import { searchHybrid} from "./hybrid.ts";
import {answerQuestion, streamAnswer} from "./answer.ts";
import type {GenerationProvider} from "./generator.ts";
import type {Source} from "./prompts.ts";
import {getSources} from "./sources.ts";
import {getChunkContext} from "./context.ts";
import {pickTop, RERANK_CANDIDATES, type RerankProvider} from "./reranker.ts";

const SearchBody = z.object({
    query: z.string().trim().min(1).max(1000),
    limit: z.number().int().min(1).max(50).default(10),
});

const AskBody = z.object({
    question: z.string().trim().min(1).max(1000),
    limit: z.number().int().min(1).max(20).default(5),
})

const ContextParams = z.object({
    id: z.string().regex(/^\d{1,18}$/),
});

const ContextQuery = z.object({
    around: z.coerce.number().int().min(0).max(10).default(2),
});

export function createApp(pool: pg.Pool, provider: EmbeddingProvider, generator: GenerationProvider, reranker: RerankProvider | null,){
    const app = express();
    app.use(express.json());
    
    async function searchSources(question: string, count: number): Promise<Source[]> {
        const client = await pool.connect();
        try{
            const results = await searchHybrid(client, provider, question, count);
            return await getSources(client, results.map((result) => result.chunk_id));
        }finally{
            client.release();
        }
    }

    async function findSources(question: string, limit: number): Promise<Source[]> {
        if (reranker === null){
            return searchSources(question, limit);
        }
        const candidates = await searchSources(question, RERANK_CANDIDATES);
        const start = Date.now();
        try{
            const scores = await reranker.score(question, candidates.map((source) => source.content));
            console.log(`reranked ${candidates.length} chunks in ${Date.now() - start} ms`);
            return pickTop(candidates, scores, limit);
        }catch(error){
            console.error("reranker failed, using the hybrid order:", error);
            return candidates.slice(0, limit);
        }
    }

    app.get("/health", (_req, res) => {
        res.json({ok: true});
    })
    app.post("/search", async(req, res) => {
        const parsed = SearchBody.safeParse(req.body);
        if(!parsed.success){
            res.status(400).json({error: z.prettifyError(parsed.error)});
            return;
        }
        const client = await pool.connect();
        try{
            const results = await searchHybrid(client, provider, parsed.data.query, parsed.data.limit);
            res.json({results});
        } finally {
            client.release();
        }
    });
    app.post("/ask", async(req, res) =>{
        const parsed = AskBody.safeParse(req.body);
        if(!parsed.success){
            res.status(400).json({error: z.prettifyError(parsed.error)});
            return;
        }
        const {question, limit} = parsed.data;
        const sources = await findSources(question, limit);
        const answer = await answerQuestion(generator, question, sources);
        res.json(answer);
    });
    app.post("/ask/stream", async(req, res) =>{
        const parsed = AskBody.safeParse(req.body);
        if (!parsed.success){
            res.status(400).json({error: z.prettifyError(parsed.error)});
            return;
        }
        const {question, limit} = parsed.data;
        const sources = await findSources(question, limit);
        const upstream = new AbortController();
        res.on("close", () => upstream.abort());
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.flushHeaders();
        function send(event: string, data: unknown){
            res.write(`event: ${event}\ndata:${JSON.stringify(data)}\n\n`);
        }
        try{
            for await (const event of streamAnswer(generator, question, sources, upstream.signal)){
                if (event.type === "delta"){
                    send("delta", {text: event.text});
                }else{
                    send("done", {sources: event.sources, model: event.model})
                }
            }
        }catch(error){
            if (!upstream.signal.aborted){
                console.error(error);
                send("error", {error: "internal error"});
            }
        }
        res.end();
    });
    app.get("/chunks/:id/context", async(req, res) => {
        const params = ContextParams.safeParse(req.params);
        if (!params.success){
            res.status(400).json({error: "chunk id must be a number"});
            return;
        }
        const query = ContextQuery.safeParse(req.query);
        if (!query.success){
            res.status(400).json({error: z.prettifyError(query.error)});
            return;
        }
        const client = await pool.connect();
        try{
            const context = await getChunkContext(client, params.data.id, query.data.around);
            if(context ===null){
                res.status(404).json({error: "chunk not found"});
                return;
            }
            res.json(context);
        } finally{
            client.release();
        }
    });

    app.use((_req, res) =>{
        res.status(404).json({error: "not found"})
    });

    app.use((error: Error, _req: Request, res:Response, _next: NextFunction) => {
        if (error instanceof SyntaxError){
            res.status(400).json({error : "body must be valid json"});
            return;
        }
        console.error(error);
        res.status(500).json({error: "internal error"});

    });
    return app;
}