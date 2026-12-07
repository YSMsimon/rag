import { test } from "node:test";
import assert from "node:assert/strict";
import { findCitations } from "./citations.ts";

const sources = [
    { chunkId: "11", file: "fs.md", heading: "fs.unlink(path, callback)", content: "Removes a file." },
    { chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)", content: "Removes files and directories." },
];

test("maps each id to its source, in order of first use, without repeats", () => {
    const answer = "Use fs.rm [2]. For one file, fs.unlink works [1]. fs.rm can be recursive [2].";
    assert.deepEqual(findCitations(answer, sources), [
        { n: 2, chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)" },
        { n: 1, chunkId: "11", file: "fs.md", heading: "fs.unlink(path, callback)" },
    ]);
});

test("reads citations written next to each other", () => {
    const answer = "Both remove files [1][2].";
    assert.deepEqual(findCitations(answer, sources), [
        { n: 1, chunkId: "11", file: "fs.md", heading: "fs.unlink(path, callback)" },
        { n: 2, chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)" },
    ]);
});

test("ignores ids that match no source", () => {
    assert.deepEqual(findCitations("Wrong ids [0] [3] [7].", sources), []);
});

test("returns no citations when the answer has none", () => {
    assert.deepEqual(findCitations("I don't know based on the provided sources.", sources), []);
});