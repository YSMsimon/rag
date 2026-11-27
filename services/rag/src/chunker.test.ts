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
        {heading: "File system", content: "Intro text."},
        {heading: "File system > Promises API > readFile", content: "Reads a file."},

    ]);
});

test("removes HTML comments", () => {
  const md = "# A\n<!-- YAML\nadded: v1.0.0\n-->\nText.";

  assert.deepEqual(chunkMarkdown(md), [{ heading: "A", content: "Text." }]);
});

test("splits a long section at paragraph breaks", () => {
  const para = "x".repeat(30);
  const md = `# Long\n${para}\n\n${para}\n\n${para}`;
  const chunks = chunkMarkdown(md, 70);

  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].content, `${para}\n\n${para}`);
  assert.equal(chunks[1].content, para);
});

test("keeps a code block with blank lines in one piece", () => {
  const code = "```js\nconst a = 1;\n\nconst b = 2;\n```";

  assert.deepEqual(chunkMarkdown(`# Code\n${code}`, 10), [
    { heading: "Code", content: code },
  ]);
});

test("ignores # lines inside code blocks", () => {
  const md = ["# Shell", "```bash", "# not a heading", "ls", "```"].join("\n");

  assert.deepEqual(chunkMarkdown(md), [
    { heading: "Shell", content: "```bash\n# not a heading\nls\n```" },
  ]);
});
