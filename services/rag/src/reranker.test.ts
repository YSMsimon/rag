import assert from "node:assert/strict";
import {test} from "node:test";
import {pickTop} from "./reranker.ts";

test("pickTop keeps the highest scores, best first", () => {
    const items = ["a", "b", "c", "d"];
    const scores = [0.1, 2.5, -3, 1.2];
    assert.deepEqual(pickTop(items, scores, 2), ["b", "d"]);
});

test("pickTop returns everything when the limit is larger", () => {
    assert.deepEqual(pickTop(["a", "b"], [1, 5], 10), ["b", "a"]);
});