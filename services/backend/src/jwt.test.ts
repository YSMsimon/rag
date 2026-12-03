import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {test} from "node:test";
import {signToken, verifyToken} from "./jwt.ts";

const SECRET = "test-secret-for-hs256";
const NOW = 1800000000;

function part(value: object): string{
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}
function hmac(data: string, secret:string): string{
    return createHmac("sha256", secret).update(data).digest("base64url");
}

test("a fresh token verifies and carries the user id", () => {
    const token = signToken("42", SECRET, NOW);
    const payload = verifyToken(token, SECRET, NOW);
    assert.deepEqual(payload, { sub: "42", iat: NOW, exp: NOW + 900 });
});

test("a token has three parts and an HS256 header", () => {
    const token = signToken("42", SECRET, NOW);
    const parts = token.split(".");
    assert.equal(parts.length, 3);
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    assert.deepEqual(header, { alg: "HS256", typ: "JWT" });
});

test("changing the payload breaks the signature", () => {
    const parts = signToken("42", SECRET, NOW).split(".");
    const forgedPayload = part({ sub: "1", iat: NOW, exp: NOW + 900 });
    const forged = `${parts[0]}.${forgedPayload}.${parts[2]}`;
    assert.throws(() => verifyToken(forged, SECRET, NOW), /bad signature/);
});

test("a token signed with another secret is rejected", () => {
    const token = signToken("42", "some-other-secret", NOW);
    assert.throws(() => verifyToken(token, SECRET, NOW), /bad signature/);
});

test("a token is rejected once it expires", () => {
    const token = signToken("42", SECRET, NOW);
    assert.equal(verifyToken(token, SECRET, NOW + 899).sub, "42");
    assert.throws(() => verifyToken(token, SECRET, NOW + 900), /token expired/);
});

test("an unsigned alg none token is rejected", () => {
    const header = part({ alg: "none", typ: "JWT" });
    const payload = part({ sub: "42", iat: NOW, exp: NOW + 900 });
    assert.throws(() => verifyToken(`${header}.${payload}.`, SECRET, NOW), /bad signature/);
});

test("a correctly signed token with the wrong alg is rejected", () => {
    const header = part({ alg: "none", typ: "JWT" });
    const payload = part({ sub: "42", iat: NOW, exp: NOW + 900 });
    const signature = hmac(`${header}.${payload}`, SECRET);
    assert.throws(() => verifyToken(`${header}.${payload}.${signature}`, SECRET, NOW), /unsupported token header/);
});

test("garbage is rejected as malformed", () => {
    assert.throws(() => verifyToken("not-a-token", SECRET, NOW), /malformed token/);
    assert.throws(() => verifyToken("a.b.c.d", SECRET, NOW), /malformed token/);
});