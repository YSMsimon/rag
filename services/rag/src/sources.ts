import pg from "pg";
import type { Source} from "./prompts.ts";

export async function getSources(client: pg.ClientBase, chunkIds: string[]):
Promise<Source[]> {
    const result = await client.query<Source>(
        `SELECT c.id AS "chunkId", d.external_id AS file, c.heading, c.content
        FROM unnest($1::bigint[]) WITH ORDINALITY AS ids(id, position)
        JOIN rag.chunks c ON c.id = ids.id
        JOIN rag.documents d ON d.id = c.document_id
        ORDER BY ids.position
        `, [chunkIds],
    );
    return result.rows
}