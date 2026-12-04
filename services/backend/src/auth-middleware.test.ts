import assert from "node:assert/strict";
import {once} from "node:events";
import {after, test} from "node:test";
import express from "express";
import {requireAuth} from "./auth-middleware.ts";
import {nowInSeconds, signToken} from "./jwt.ts";

const SECRET = "test-secret-for-middleware";

const app = express();
app.get("/private", requireAuth(SECRET), (_req, res) =>{
    res.json({userId: res.locals.userId});
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
after(()=>{
    server.close();
});

const address = server.address();
if (address === null || typeof address === "string"){
    throw new Error("test server has no port");
}

const URL_PRIVATE = `http://127.0.0.1:${address.port}/private`;

async function callWith(authorization: string){
    const headers: Record<string, string> = {};
    if (authorization !== ""){
        headers.authorization = authorization;
    }
    const response = await fetch(URL_PRIVATE, {headers});
    return {status: response.status, wwwAuth: response.headers.get("www-authenticate"), body: await response.json()};
 } 

test("no Authorization header gives 401", async () => {
    const result = await callWith("");
    assert.equal(result.status, 401);
    assert.equal(result.wwwAuth, "Bearer");
    assert.deepEqual(result.body, { error: "invalid or missing token" });
});

test("a scheme other than Bearer gives 401", async () => {
    const result = await callWith("Basic dXNlcjpwYXNz");
    assert.equal(result.status, 401);
});

test("a forged token gives 401", async () => {
    const token = signToken("42", "some-other-secret");
    const result = await callWith(`Bearer ${token}`);
    assert.equal(result.status, 401);
});

test("an expired token gives 401", async () => {
    const token = signToken("42", SECRET, nowInSeconds() - 3600);
    const result = await callWith(`Bearer ${token}`);
    assert.equal(result.status, 401);
});

test("a valid token reaches the route with the user id", async () => {
    const token = signToken("42", SECRET);
    const result = await callWith(`Bearer ${token}`);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { userId: "42" });
});