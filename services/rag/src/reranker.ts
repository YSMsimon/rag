import {InvokeEndpointCommand, SageMakerRuntimeClient} from "@aws-sdk/client-sagemaker-runtime";

export const RERANK_CANDIDATES = 50;
export interface RerankProvider{
    readonly name: String;
    score(query: string, texts: string[]): Promise<number[]>;
}

export function sagemakerReranker(endpointName: string): RerankProvider{
    const client = new SageMakerRuntimeClient({});
    return{
        name: `sagemaker:${endpointName}`,
        async score(query, texts){
            if (texts.length === 0){
                return [];
            }
            const response = await client.send(new InvokeEndpointCommand({
                EndpointName: endpointName,
                ContentType: "application/json",
                Accept: "application/json",
                Body: JSON.stringify({query, texts}),
            }));
            const data = JSON.parse(new TextDecoder().decode(response.Body)) as {scores: number[]};
            if (data.scores.length !== texts.length){
                throw new Error(`reranker returned ${data.scores.length} scores for ${texts.length} texts`);
            }
            return data.scores;
        },
    };
}

export function pickTop<T>(items: T[], scores: number[], limit: number): T[]{
    const order = items.map((_, i) => i);
    order.sort((a, b) => scores[b] - scores[a]);
    return order.slice(0, limit).map((i) => items[i]);
}

export function rerankerFromEnv(): RerankProvider | null{
    const endpoint = process.env.SAGEMAKER_RERANKER_ENDPOINT;
    if (!endpoint){
        return null;
    }
    return sagemakerReranker(endpoint);
}