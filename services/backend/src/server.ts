import pg from "pg";
import { createApp } from "./app.ts";

const url = process.env.BACKEND_DATABASE_URL;
if (!url){
    throw new Error("BACKEND_DATABASE_URL is not set");
}
const PORT = Number(process.env.BACKEND_PORT ?? 3000);
const pool = new pg.Pool({connectionString: url, max: 10});
const app = createApp(pool);

app.listen(PORT, "127.0.0.1", (error) =>{
    if (error){
        throw error;
    }
    console.log(`backend listeningt on http://127.0.0.1:${PORT}`);
});
