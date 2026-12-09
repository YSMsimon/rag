import {findCitations, type Citation} from "./citations.ts";
import type {GenerationProvider} from "./generator.ts";
import {buildPrompt, type Source} from "./prompts.ts";

export type Answer = {
    answer:string;
    sources: Citation[];
    finishReason: string;
    model: string;
};

export type AnswerEvent = 
    | {type: "delta"; text: string}
    | {type: "done"; sources: Citation[]; model: string}

export async function answerQuestion(
    generator: GenerationProvider,
    question: string,
    sources: Source[],
): Promise<Answer> {
    const prompt = buildPrompt(question, sources);
    const generation = await generator.generate(prompt);
    return {
        answer: generation.text,
        sources: findCitations(generation.text, sources),
        finishReason: generation.finishReason,
        model: generation.model,
    };
}

export async function* streamAnswer(
    generator: GenerationProvider,
    question: string,
    sources: Source[],
    signal: AbortSignal,
): AsyncGenerator<AnswerEvent>{
    const prompt = buildPrompt(question, sources);
    let answer = "";
    for await (const text of generator.stream(prompt, signal)){
        answer = answer + text;
        yield {type: "delta", text};
    }
    yield {type: "done", sources: findCitations(answer, sources), model: generator.model};
}