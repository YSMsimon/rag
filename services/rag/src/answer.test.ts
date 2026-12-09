import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, streamAnswer, type AnswerEvent } from "./answer.ts";
import type { GenerationProvider } from "./generator.ts";
import type { Prompt } from "./prompts.ts";

const sources = [
    { chunkId: "11", file: "fs.md", heading: "fs.unlink(path, callback)", content: "Removes a file." },
    { chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)", content: "Removes files and directories." },
];

function fakeGenerator(text: string, pieces: string[] = [text]) {
    const prompts: Prompt[] = [];
    const generator: GenerationProvider = {
        model: "fake-model",
        async generate(prompt) {
            prompts.push(prompt);
            return { text, finishReason: "STOP", model: "fake-model" };
        },
        async *stream(prompt) {
            prompts.push(prompt);
            for (const piece of pieces) {
                yield piece;
            }
        },
    };
    return { generator, prompts };
}

test("sends the built prompt and returns the answer with its cited sources", async () => {
    const fake = fakeGenerator("Use fs.rm to remove a directory [2].");
    const result = await answerQuestion(fake.generator, "How do I delete a directory?", sources);
    assert.equal(fake.prompts.length, 1);
    assert.equal(fake.prompts[0].user.endsWith("Question: How do I delete a directory?"), true);
    assert.deepEqual(result, {
        answer: "Use fs.rm to remove a directory [2].",
        sources: [{ n: 2, chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)" }],
        finishReason: "STOP",
        model: "fake-model",
    });
});
test("still asks the model when there are no sources", async () => {
    const fake = fakeGenerator("I could not find this in the documentation.");
    const result = await answerQuestion(fake.generator, "How do I delete a directory?", []);
    assert.equal(fake.prompts.length, 1);
    assert.equal(fake.prompts[0].user.startsWith("No sources were found"), true);
    assert.deepEqual(result, {
        answer: "I could not find this in the documentation.",
        sources: [],
        finishReason: "STOP",
        model: "fake-model",
    });
});

test("streams the answer piece by piece, then the cited sources", async () => {
    const fake = fakeGenerator("Use fs.rm to remove a directory [2].", [
        "Use fs.rm to remove",
        " a directory [",
        "2].",
    ]);
    const events: AnswerEvent[] = [];
    const signal = new AbortController().signal;
    for await (const event of streamAnswer(fake.generator, "How do I delete a directory?", sources, signal)) {
        events.push(event);
    }
    assert.deepEqual(events, [
        { type: "delta", text: "Use fs.rm to remove" },
        { type: "delta", text: " a directory [" },
        { type: "delta", text: "2]." },
        {
            type: "done",
            sources: [{ n: 2, chunkId: "12", file: "fs.md", heading: "fs.rm(path, options, callback)" }],
            model: "fake-model",
        },
    ]);
});