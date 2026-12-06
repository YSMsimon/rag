export type Source = {
    file: string;
    heading: string;
    content: string;
};

export type Prompt = {
    system: string;
    user: string;
};

export const NO_ANSWER = "I don't know based on the provided sources.";

const SYSTEM = [
    "You answer questions about technical documentation.",
    "Use only the sources in the user message. Do not use outside knowledge.",
    "After each sentence that uses a source, cite its id in square brackets, like [1] or [1][3].",
    "When a sentence uses more than one source, put each id in its own brackets, like [1][3], never [1, 3].",
    `If the sources do not contain the answer, reply something like: ${NO_ANSWER}`,
].join("\n");

export function buildPrompt(question: string, sources: Source[]): Prompt{
    if (sources.length ===0){
        throw new Error("buildPrompt needs at least one source");
    }
    const blocks: string[] = [];
    for (const [i, source] of sources.entries()){
        const id = i + 1;
        blocks.push(
            `<source id="${id}" file="${source.file}" heading="${source.heading}">\n${source.content}\n</source>`,
        );
    }
    const user = `${blocks.join("\n\n")}\n\nQuestion: ${question}`;
    return {system: SYSTEM, user}
}