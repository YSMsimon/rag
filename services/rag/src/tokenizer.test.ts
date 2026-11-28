import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "./tokenizer.ts";

test("lowercases and splits on punctuation and spaces", () => {
  assert.deepEqual(tokenize("Reads the FILE, quickly!"), ["reads", "file", "quickly"]);
});

test("drops stop words and single characters", () => {
  assert.deepEqual(tokenize("the path to a file"), ["path", "file"]);
});

test("keeps a camelCase word and adds its parts", () => {
  assert.deepEqual(tokenize("readFileSync"), ["readfilesync", "read", "file", "sync"]);
});

test("splits dotted names and calls", () => {
  assert.deepEqual(tokenize("fs.readFile()"), ["fs", "readfile", "read", "file"]);
});

test("splits an acronym from the next word", () => {
  assert.deepEqual(tokenize("URLSearchParams"), ["urlsearchparams", "url", "search", "params"]);
});