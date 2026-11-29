const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey){
    throw new Error ("GEMINI_API_KEY is not set");
}

const model = "gemini-embedding-2";
const dimensions = 3072;
const embed = async (text: string): Promise<number[]> => {
    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`,
        {
            method: "POST",
            headers: {"Content-Type": "application/json", 'x-goog-api-key': apiKey},
            body: JSON.stringify({
                content: { parts: [{ text}]},
                outputDimensionality: dimensions,
            }),
        },
    );
    if (!response.ok){
        throw new Error (`Gemini API ${response.status}: ${await response.text()}`);
    }
    const data = (await response.json()) as { embedding: {values: number[]}};
    return data.embedding.values;
};

const normalize = (v: number[]): number[] => {
    let squares = 0;
    for (let i = 0; i< v.length; i++){
        squares = squares + v[i] * v[i];
    }
    const length = Math.sqrt(squares);
    const result: number[] = [];
    for (let i =0; i < v.length; i++){
        result.push(v[i] / length);
    }
    return result;
}

const cosine = (a: number[], b: number[]): number => {
    let sum = 0;
    for (let i =0; i < a.length; i++){
        sum = sum + a[i] * b[i];
    }
    return sum
};

const query = normalize(await embed("task: search result | query: delete a file"));
const unlink = normalize(await embed("title: fs.unlink | text: Asynchronously removes a file or symbolic link."));
const timer = normalize(await embed("title: setTimeout | text: Schedules execution of a one-time callback after delay milliseconds."));

console.log("dimensions:", query.length);
console.log("delete a file vs unlink:    ", cosine(query, unlink).toFixed(3));
console.log("delete a file vs setTimeout:", cosine(query, timer).toFixed(3));

