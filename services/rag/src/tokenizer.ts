const STOP_WORDS = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "with",]);

export function tokenize(text: string): string[] {
    const tokens: string[] = [];
    for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []){
        addToken(tokens, word);
        const parts = word
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
        .split(" ");
        if (parts.length > 1){
            for (const part of parts){
                addToken(tokens, part);
            }
        }
    }
    return tokens;
}

function addToken(tokens: string[], word: string): void{
    const token = word.toLowerCase();
    if (token.length > 1 && !STOP_WORDS.has(token)){
        tokens.push(token);
    }
}