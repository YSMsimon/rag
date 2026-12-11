import pg from "pg";
import { providerFromEnv} from "./embeddings.ts";

const url = process.env.DATABASE_URL;
if (!url) {
    throw new Error("DATABASE_URL is not set");
}

const BATCH = 100;
const provider = providerFromEnv();
const client = new pg.Client({ connectionString: url });
await client.connect();
console.log(`embedding with ${provider.model} (${provider.dimensions} dimensions)`);
const started = Date.now();

try{
    let total = 0;
    while (true){
        const missing = await client.query<{ id:string; heading: string; content: string}>(
            `SELECT c.id, c.heading, c.content
            FROM rag.chunks c
            WHERE NOT EXISTS(
                SELECT 1 FROM rag.chunk_embeddings e
                WHERE e.chunk_id = c.id AND e.model = $1 AND e.dimensions = $2
            )
            ORDER BY c.id
            LIMIT $3
            `, [provider.model, provider.dimensions, BATCH]
        );
        if (missing.rows.length == 0) {
            break;
        }
        const vectors = await provider.embedDocuments(
            missing.rows.map((row) => ({ title: row.heading, text: row.content})),
        );
        await client.query("BEGIN");
        for (const [i, row] of missing.rows.entries()){
            await client.query(
                `INSERT INTO rag.chunk_embeddings (chunk_id, model, dimensions, embedding)
                VALUES ($1, $2, $3, $4::real[])
                ON CONFLICT DO NOTHING`, [row.id, provider.model, provider.dimensions, vectors[i]],
            );
        }
        await client.query("COMMIT");
        total += missing.rows.length;
        console.log(`embedded ${total} chunks`);
    }
    const seconds = (Date.now() - started) / 1000;
    console.log(`done: ${total} chunks embedded this run in ${seconds.toFixed(1)} s`);
} finally {
    await client.end();
}