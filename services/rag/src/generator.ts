import type {Prompt} from "./prompts.ts";

export type Generation = {
    text: string;
    finishReason: string;
    model: string;
};

export interface GenerationProvider{
    readonly model: string;
    generate(prompt: Prompt): Promise<Generation>;
    stream(prompt:Prompt, signal: AbortSignal): AsyncGenerator<string>;
}
type Candidate ={
    content: {parts: {text:string| undefined} [] | undefined} | undefined;
    finishReason: string;
}

type GenerateResponse = {
    candidates: Candidate[] | undefined;
    modelVersion: string;
}

function requestBody(prompt: Prompt): string{
    return JSON.stringify({
        systemInstruction: {parts: [{text: prompt.system}]},
        contents: [{role: "user", parts: [{text: prompt.user}]
    }],
    });
}
function firstCandidate(data: GenerateResponse): Candidate {
    if (data.candidates === undefined || data.candidates.length === 0){
        throw new Error("Gemini returned no answer (the prompt may have been blocked)");
    }
    return data.candidates[0];
}
function candidateText(candidate: Candidate): string{
    let text ="";
    if (candidate.content !== undefined && candidate.content.parts !== undefined){
        for (const part of candidate.content.parts){
            if (part.text !== undefined){
                text = text + part.text;
            }
        }
    }
    return text;
}
function eventText(event: string): string{
    let text = ""
    for (const line of event.split(/\r?\n/)){
        if (line.startsWith("data: ")){
            const data = JSON.parse(line.slice("data: ".length)) as GenerateResponse;
            text = text + candidateText(firstCandidate(data));
        }
    }
    return text;
}

export function geminiGenerator(apiKey: string, model="gemini-3.5-flash-lite"): GenerationProvider{
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}`;
    const headers = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
    return {
        model,
        async generate(prompt){
            const response = await fetch(`${url}:generateContent`, {
                method: "POST",
                headers,
                body: requestBody(prompt),
            });
            if (!response.ok){
                throw new Error(`Gemini API ${response.status}:${await response.text()}`);
            }
            const data = (await response.json()) as GenerateResponse;
            const candidate = firstCandidate(data);
            return {text: candidateText(candidate), finishReason: candidate.finishReason, model: data.modelVersion};
        },
        async *stream(prompt, signal){
            const response = await fetch(`${url}:streamGenerateContent?alt=sse`, {
                method: "POST",
                headers,
                body: requestBody(prompt),
                signal,
            });
            if (!response.ok){
                throw new Error(`Gemini API ${response.status}: ${await response.text()}`);
            }
            if (response.body === null){
                throw new Error("Gemini returned no stream");
            }
            const decoder = new TextDecoder();
            let buffer = "";
            for await (const bytes of response.body) {
                buffer = buffer + decoder.decode(bytes, {stream: true});
                const events = buffer.split(/\r?\n\r?\n/);
                buffer = events[events.length - 1];
                for (const event of events.slice(0, -1)){
                    const text = eventText(event);
                    if (text !== ""){
                        yield text;
                    }
                }
            }
        },
    };
}