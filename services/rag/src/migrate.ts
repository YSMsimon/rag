import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE is not set");
}

const migrationsDir = new URL("../migrations/", import.meta.url)

const client = new pg.Client({ connectionString: url});
await client.connect();

try{
    await client.query(
        `
        CREATE SCHEMA IF NOT EXISTS rag;
        CREATE TABLE IF NOT EXISTS rag.schema_migrations (
            name    TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        `
    );
    const applied = await client.query<{ name: string}>(
        "SELECT name FROM rag.schema_migrations",
    );
    const appliedNames = new Set(applied.rows.map((row) => row.name));
    const files = (await readdir(migrationsDir))
        .filter((file) => file.endsWith(".sql"))
        .sort();
    for (const file of files) {
        if (appliedNames.has(file)){
            continue;
        }
        const sql = await readFile(new URL(file, migrationsDir), "utf8");
        await client.query("BEGIN");
        try{
            await client.query(sql);
            await client.query(
                "INSERT INTO rag.schema_migrations (name) VALUES ($1)",
                [file],
            );
            await client.query("COMMIT");
            console.log(`applied ${file}`);
        } catch (error){
            await client.query("ROLLBACK");
            throw new Error(`migration ${file} failed`, { cause: error});
        }
    }

    console.log("migrations up tp date");

} finally{
    await client.end();
}