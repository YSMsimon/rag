import type {Prompt} from "./prompts.ts";

export type Generation = {
    text:string;
    finishReason: string;
    model: string;
};

export interface GenerationProvider {
    readonly model : string;
    generate(prompt: Prompt): Promise<Generation>;
}
type Candidate = {
    content: { parts: {text: string}[] | undefined} | undefined;
    finishReason: string;
};

type GenerateResponse = {
    candidates: Candidate[] | undefined;
    modelVersion: string;
}

export function geminiGenerator(apiKey: string, model="gemini-3.5-flash-lite"):
GenerationProvider{
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    return {
        model, 
        async generate(prompt) {
            const response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: prompt.system }] },
                    contents: [{ role: "user", parts: [{ text: prompt.user }] }],
                }),
            });
            if (!response.ok) {
                throw new Error(`Gemini API ${response.status}: ${await response.text()}`);
            }
            const data = (await response.json()) as GenerateResponse;
            if (data.candidates === undefined || data.candidates.length === 0) {
                throw new Error("Gemini returned no answer (the prompt may have been blocked)");
            }
            const candidate = data.candidates[0];
            let text = "";
            if (candidate.content !== undefined && candidate.content.parts !== undefined) {
                for (const part of candidate.content.parts) {
                    text = text + part.text;
                }
            }
            return { text, finishReason: candidate.finishReason, model: data.modelVersion };
        },
    };
}