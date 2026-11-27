import { createHash } from "node:crypto";
import { readdir, readFile} from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { replaceChunks} from "./store-chunks.ts";

const [sourceName, folder] = process.argv.slice(2);
if (!sourceName || !folder) {
    throw new Error("usage: pnpm ingest <source-name> <folder>");
}

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const root = path.resolve(folder);
const entries = await readdir(root, { recursive: true});
const files = entries.filter((entry) => entry.endsWith(".md") || entry.endsWith(".txt")).sort();

if (files.length == 0){
    throw new Error(`no .md or .txt files found`);
}
const client = new pg.Client({ connectionString: url});
await client.connect();

const counts = { inserted: 0, updated: 0, unchanged: 0, deleted: 0, chunks: 0};
try{
    await client.query("BEGIN");
    const source = await client.query<{ id: string }>(
        `INSERT INTO rag.sources (name, kind) VALUES ($1, 'folder')
        ON CONFLICT (name) DO UPDATE SET kind = EXCLUDED.kind
        RETURNING id
        `, [sourceName]
    );
    const sourceId = source.rows[0].id;
    for (const file of files){
        const content = await readFile(path.join(root, file), "utf8");
        const hash = createHash("sha256").update(content).digest("hex");
        const title = content.match(/^#\s+(.+)$/m)?.[1].trim() ?? path.basename(file);

        const result = await client.query<{ id: string; inserted: boolean}>(
            `INSERT INTO rag.documents (source_id, external_id, title, content, content_hash)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (source_id, external_id) DO UPDATE
            SET title = EXCLUDED.title,
            content = EXCLUDED.content,
            content_hash = EXCLUDED.content_hash,
            updated_at = now()
            WHERE rag.documents.content_hash != EXCLUDED.content_hash
            RETURNING id, (created_at = updated_at) AS inserted
            `, [sourceId, file, title, content, hash],
        );
        const row = result.rows[0];
        if (!row){
            counts.unchanged++;
        } else if (row.inserted) {
            counts.inserted++;
        } else {
            counts.updated ++;
        }
        if (row){
            counts.chunks += await replaceChunks(client, row.id, title, content);
        }
    }
    const deleted = await client.query(
        `DELETE FROM rag.documents
        WHERE source_id = $1 AND NOT (external_id = ANY($2::text[]))`,
        [sourceId, files],
    );
    counts.deleted = deleted.rowCount ?? 0;

    await client.query("COMMIT");
} catch(error){
    await client.query("ROLLBACK");
    throw error;
}finally {
    await client.end();
}

console.log(`${sourceName}: ${files.length} files`, counts)