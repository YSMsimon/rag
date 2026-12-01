import express, { type NextFunction, type Request, type Response} from "express";
import pg from "pg";
import { z} from "zod";
import type {EmbeddingProvider} from "./embeddings.ts";
import { searchHybrid} from "./hybrid.ts";

const SearchBody = z.object({
    query: z.string().trim().min(1).max(1000),
    limit: z.number().int().min(1).max(50).default(10),
});

export function createApp(pool: pg.Pool, provider: EmbeddingProvider){
    const app = express();
    app.use(express.json());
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