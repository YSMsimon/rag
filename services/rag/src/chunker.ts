export type Chunk = {
    heading: string;
    content: string;
};

type Section = {
    heading: string;
    body: string;
};

export function chunkMarkdown(markdown: string, maxChars = 4000): Chunk[] {
    const text = markdown.replace(/<!--[\s\S]*?-->/g, "");
    const chunks: Chunk[] = []
    for (const section of splitSections(text)){
        for (const piece of packBlocks(splitBlocks(section.body), maxChars)){
            chunks.push({ heading: section.heading, content: piece});
        }
    }
    return chunks;
}
function isFence(line: string): boolean {
    return line.trimStart().startsWith("```");
}

function splitSections(text: string): Section[] {
    const sections: Section[] = [];
    const path: string[] = [];
    let heading = "";
    let lines: string[] = [];
    let inFence = false;

    const flush = () => {
        const body = lines.join("\n").trim();
        if (body){
            sections.push({ heading, body});
        }
        lines = [];
    };

    for (const line of text.split("\n")) {
        if (isFence(line)){
            inFence = !inFence;
        }
        const match = inFence ? null : line.match(/^(#{1,6})\s+(.+)$/);
        if (match){
            flush();
            const level = match[1].length;
            path.length = level - 1;
            path[level - 1] = match[2].replaceAll("`", "").trim();
            heading = path.filter(Boolean).join(" > ");
        } else{
            lines.push(line);
        }
    }
    flush();
    return sections;
}

function splitBlocks(body: string): string[] {
    const blocks: string[] = [];
    let lines: string[] = [];
    let inFence = false;

    for (const line of body.split("\n")) {
        if (isFence(line)) {
            inFence = ! inFence;
        }
        if (!inFence && line.trim() === "") {
            if (lines.length > 0 ){
                blocks.push(lines.join("\n"));
            }
            lines = []
        } else {
            lines.push(line);
        }
    }
    if (lines.length > 0 ){
            blocks.push(lines.join("\n"));
    }
    return blocks;
}

function packBlocks(blocks: string[], maxChars: number): string[] {
    const pieces: string[] = [];
    let current = "";
    for (const block of blocks){
        if (current && current.length + 2 + block.length > maxChars){
            pieces.push(current);
            current = block;
        }else{
            current = current ? `${current}\n\n${block}` : block;
        }
    }
    if (current){
        pieces.push(current);
    }
    return pieces;
}

