import pg from "pg";
import { createApp } from "./app.ts";

const url = process.env.BACKEND_DATABASE_URL;
if (!url){
    throw new Error("BACKEND_DATABASE_URL is not set");
}
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32){
    throw new Error("JWT_SECRET must be set and at least 32 characters");
}
let PORT = 3000;
if (process.env.BACKEND_PORT){
    PORT = Number(process.env.BACKEND_PORT);
}
const pool = new pg.Pool({connectionString: url, max: 10});
const app = createApp(pool, jwtSecret);

app.listen(PORT, "127.0.0.1", (error) =>{
    if (error){
        throw error;
    }
    console.log(`backend listening on http://127.0.0.1:${PORT}`);
});
