import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "./password.ts";

test("accepts the right password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    assert.equal(await verifyPassword("correct horse battery staple", stored), true);
});

test("rejects a wrong password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    assert.equal(await verifyPassword("correct horse battery stapler", stored), false);
    assert.equal(await verifyPassword("Correct horse battery staple", stored), false);
});

test("hashes the same password differently each time", async () => {
    const a = await hashPassword("hunter2");
    const b = await hashPassword("hunter2");
    assert.notEqual(a, b);
    assert.equal(await verifyPassword("hunter2", a), true);
    assert.equal(await verifyPassword("hunter2", b), true);
});

test("stores the parameters, salt and key, but not the password", async () => {
    const stored = await hashPassword("hunter2");
    const parts = stored.split(":");
    assert.deepEqual(parts.slice(0, 4), ["scrypt", "131072", "8", "1"]);
    assert.equal(parts[4].length, 32);
    assert.equal(parts[5].length, 128);
    assert.ok(!stored.includes("hunter2"));
});

test("throws on a stored value that is not a scrypt hash", async () => {
    await assert.rejects(verifyPassword("hunter2", "not-a-hash"), /unrecognized password hash format/);
});