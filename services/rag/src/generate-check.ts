const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey){
    throw new Error("GEMINI_API_KEY is not set");
}

const model = "gemini-3.5-flash-lite";

type GenerateResponse = {
    candidates: {
        content: {
            parts: { text: string; thoughtSignature: string | undefined }[];
            role: string;
        };
        finishReason: string;
        index: number;
    }[];
    usageMetadata: {
        promptTokenCount: number;
        candidatesTokenCount: number;
        thoughtsTokenCount: number | undefined;
        totalTokenCount: number;
        promptTokensDetails: { modality: string; tokenCount: number }[];
        serviceTier: string;
    };
    modelVersion: string;
    responseId: string;
};

const generate = async(prompt: string): Promise<GenerateResponse> =>{
    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
            method: "POST",
            headers: {"Content-Type": "application/json", "x-goog-api-key": apiKey},
            body: JSON.stringify({
                contents: [{role: "user", parts: [{ text: prompt}]}],
            }),
        },
    );
    if (!response.ok){
        throw new Error(`Gemini API ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as GenerateResponse;
};

const start = Date.now();
const data = await generate("In one sentence: what does fs.unlink do in Node.js?");
const seconds = (Date.now() -start) / 1000;

const candidate = data.candidates[0];
let text = "";
for (const part of candidate.content.parts){
    text = text + part.text;
}

console.log("model:        ", data.modelVersion);
console.log("answer:       ", text);
console.log("finish reason:", candidate.finishReason);
console.log("tokens:       ", data.usageMetadata);
console.log("seconds:      ", seconds.toFixed(1));