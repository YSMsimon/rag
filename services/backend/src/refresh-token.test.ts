import assert from "node:assert/strict";
import {test} from "node:test";
import {hashRefreshToken, newRefreshToken, readCookie} from "./refresh-token.ts";

test("newRefreshToken gives a different 43-character token each time", () => {
    const a = newRefreshToken();
    const b = newRefreshToken();
    assert.equal(a.length, 43);
    assert.notEqual(a, b);
});

test("hashRefreshToken is stable and does not contain the token", () => {
    const token = newRefreshToken();
    assert.equal(hashRefreshToken(token), hashRefreshToken(token));
    assert.equal(hashRefreshToken(token).length, 64);
    assert.ok(!hashRefreshToken(token).includes(token));
});

test("readCookie finds one cookie among several", () => {
    const header = "theme=dark; refresh_token=abc-123; lang=en";
    assert.equal(readCookie(header, "refresh_token"), "abc-123");
    assert.equal(readCookie(header, "missing"), null);
    assert.equal(readCookie(undefined, "refresh_token"), null);
});

