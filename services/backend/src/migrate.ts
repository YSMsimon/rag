import { readdir, readFile} from "node:fs/promises";
import pg from "pg";

const url = process.env.BACKEND_DATABASE_URL;
if (!url){
    throw new Error("BACKEND_DATABASE_URL is not set");
}

const migrationsDir = new URL("../migrations/", import.meta.url);
const client = new pg.Client({connectionString: url});
await client.connect();

try{
    await client.query(
        `CREATE TABLE IF NOT EXISTS backend.schema_migrations (
            name    TEXT PRIMARY KEY,
            applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
    );
    const applied = await client.query<{name:string}>(
        "SELECT name FROM backend.schema_migrations",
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
                "INSERT INTO backend.schema_migrations (name) VALUES ($1)",
                [file],
            );
            await client.query("COMMIT");
            console.log(`applied ${file}`);
        }catch(error){
            await client.query("ROLLBACK");
            throw new Error(`migration ${file} failed`, {cause: error});
        }
    }
    console.log("migrations up to date")
} finally{
    await client.end();
}