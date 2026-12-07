import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkMarkdown } from "./chunker.ts";

test("splits on headings and keeps the heading path", () => {
    const md = [
    "# File system",
    "Intro text.",
    "## Promises API",
    "### readFile",
    "Reads a file.",
    ].join("\n");

    assert.deepEqual(chunkMarkdown(md), [
        {heading: "File system", content: "Intro text.", startLine: 2, endLine: 2},
        {heading: "File system > Promises API > readFile", content: "Reads a file.", startLine: 5, endLine: 5},
    ]);
});

test("removes HTML comments", () => {
  const md = "# A\n<!-- YAML\nadded: v1.0.0\n-->\nText.";

   assert.deepEqual(chunkMarkdown(md), [{ heading: "A", content: "Text.", startLine: 5, endLine: 5 }]);
});

test("splits a long section at paragraph breaks", () => {
  const para = "x".repeat(30);
  const md = `# Long\n${para}\n\n${para}\n\n${para}`;
  const chunks = chunkMarkdown(md, 70);

  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].content, `${para}\n\n${para}`);
  assert.equal(chunks[1].content, para);
  assert.equal(chunks[0].startLine, 2);
  assert.equal(chunks[0].endLine, 4);
  assert.equal(chunks[1].startLine, 6);
  assert.equal(chunks[1].endLine, 6);
});

test("keeps a code block with blank lines in one piece", () => {
  const code = "```js\nconst a = 1;\n\nconst b = 2;\n```";

  assert.deepEqual(chunkMarkdown(`# Code\n${code}`, 10), [
    { heading: "Code", content: code, startLine: 2, endLine: 6 },
  ]);
});

test("ignores # lines inside code blocks", () => {
  const md = ["# Shell", "```bash", "# not a heading", "ls", "```"].join("\n");

  assert.deepEqual(chunkMarkdown(md), [
    { heading: "Shell", content: "```bash\n# not a heading\nls\n```", startLine: 2, endLine: 5 },
  ]);
});
