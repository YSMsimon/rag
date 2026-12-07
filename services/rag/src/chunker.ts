export type Chunk = {
    heading: string;
    content: string;
    startLine: number;
    endLine: number;
};

type Section = {
    heading: string;
    body: string;
    startLine: number
};

type Block = {
    text: string;
    start: number;
    end: number;
}

export function chunkMarkdown(markdown: string, maxChars = 4000): Chunk[] {
    const text = markdown.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ""))
    const chunks: Chunk[] = []
    for (const section of splitSections(text)){
        for (const piece of packBlocks(splitBlocks(section.body), maxChars)){
            chunks.push({
                heading: section.heading,
                content: piece.text,
                startLine: section.startLine + piece.start,
                endLine: section.startLine + piece.end,
            });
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
    let startLine = 0;
    let inFence = false;

    const flush = () => {
        const body = lines.join("\n").trim();
        if (body){
            sections.push({ heading, body, startLine});
        }
        lines = [];
        startLine = 0;
    };

    for (const [i, line] of text.split("\n").entries()) {
        if (isFence(line)){
            inFence = !inFence;
        }
        let match: RegExpMatchArray | null = null;
        if (!inFence){
            match = line.match(/^(#{1,6})\s+(.+)$/);
        }
        if (match){
            flush();
            const level = match[1].length;
            path.length = level - 1;
            path[level - 1] = match[2].replaceAll("`", "").trim();
            heading = path.filter(Boolean).join(" > ");
        } else{
            if (startLine === 0 && line.trim() !== ""){
                startLine = i + 1;
            }
            lines.push(line);
        }
    }
    flush();
    return sections;
}

function splitBlocks(body: string): Block[]{
    const blocks: Block[] = [];
    let lines: string[] = [];
    let start = 0;
    let inFence = false;

    for (const [i, line] of body.split("\n").entries()) {
        if (isFence(line)) {
            inFence = ! inFence;
        }
        if (!inFence && line.trim() === "") {
            if (lines.length > 0 ){
                blocks.push({ text: lines.join("\n"), start, end: i - 1 });
            }
            lines = []
        } else {
            if (lines.length === 0){
                start = i;
            }
            lines.push(line);
        }
    }
    if (lines.length > 0 ){
            blocks.push({ text: lines.join("\n"), start, end: start + lines.length - 1 });
    }
    return blocks;
}

function packBlocks(blocks: Block[], maxChars: number): Block[]{
    const pieces: Block[] = [];
    let current: Block | null =null;
    for (const block of blocks){
        if (current === null) {
            current = { text: block.text, start: block.start, end: block.end };
        } else if (current.text.length + 2 + block.text.length > maxChars){
            pieces.push(current);
            current = { text: block.text, start: block.start, end: block.end }; 
        } else{
            current.text = `${current.text}\n\n${block.text}`;
            current.end = block.end;
        }
    }
    if (current !== null){
        pieces.push(current);
    }
    return pieces;
}

