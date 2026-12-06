import {findCitations, type Citation} from "./citations.ts";
import type {GenerationProvider} from "./generator.ts";
import {buildPrompt, type Source} from "./prompts.ts";

export type Answer = {
    answer:string;
    sources: Citation[];
    finishReason: string;
    model: string;
};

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