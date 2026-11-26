import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url){
    throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({
    connectionString: url
});

await client.connect();
try{
    const result = await client.query<{
        version: string
    }>("SELECT version()");
    console.log(result.rows[0]?.version);
} finally {
    await client.end();
}