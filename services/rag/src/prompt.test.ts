import {test} from "node:test";
import assert from "node:assert/strict";
import {buildPrompt, NO_ANSWER} from "./prompts.ts";

const sources = [
    {chunkId: "11", file: "fs.md", heading: "fs.unlink(path, callback)", content: "Removes a file."},
    {chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)", content: "Removes files and directories."},
];

test("numbers the sources from 1 and puts the question last", () => {
    const prompt = buildPrompt("How do I delete a file?", sources);
    assert.equal(
        prompt.user,
        '<source id="1" file="fs.md" heading="fs.unlink(path, callback)">\n' +
            "Removes a file.\n" +
            "</source>\n" +
            "\n" +
            '<source id="2" file="fs.md" heading="fs.rm(path, options, callback)">\n' +
            "Removes files and directories.\n" +
            "</source>\n" +
            "\n" +
            "Question: How do I delete a file?",
    );
});

test("puts the rules in system, not in user", () => {
    const prompt = buildPrompt("How do I delete a file?", sources);
    assert.equal(prompt.system.includes("[1]"), true);
    assert.equal(prompt.system.includes(NO_ANSWER), true);
    assert.equal(prompt.user.includes(NO_ANSWER), false);
});

test("says no sources were found when the list is empty", () => {
    const prompt = buildPrompt("How do I delete a file?", []);
    assert.equal(prompt.user, "No sources were found for this question.\n\nQuestion: How do I delete a file?");
});