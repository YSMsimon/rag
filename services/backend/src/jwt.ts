import { createHmac, timingSafeEqual} from "node:crypto";
import {z} from "zod";

export const ACCESS_TOKEN_SECONDS = 15 * 60;

const Header = z.object({
    alg: z.literal("HS256"),
    typ: z.literal("JWT"),
});

const Payload = z.object({
    sub: z.string().min(1),
    iat: z.number().int(),
    exp: z.number().int(),
});
export type TokenPayload = z.infer<typeof Payload>;
function encodePart(value: object): string{
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodePart(part: string): unknown{
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

function sign(data: string, secret: string): string{
    return createHmac("sha256", secret).update(data).digest("base64url");
}

export function nowInSeconds(): number {
    return Math.floor(Date.now() / 1000);
}

export function signToken(userId: string, secret: string, now = nowInSeconds()): string{
    const header = encodePart({alg: "HS256", typ: "JWT"});
    const payload = encodePart({ sub:userId, iat: now, exp: now + ACCESS_TOKEN_SECONDS});
    const signature = sign(`${header}.${payload}`, secret);
    return `${header}.${payload}.${signature}`;
}

export function verifyToken(token: string, secret: string, now = nowInSeconds()): TokenPayload{
    const parts = token.split(".");
    if (parts.length !== 3){
        throw new Error("malformed token");
    }
    const [header, payload, signature] = parts;
    const expected = Buffer.from(sign(`${header}.${payload}`, secret));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)){
        throw new Error("bad signature");
    }
    let decodedHeader: unknown;
    let decodedPayload: unknown;
    try{
        decodedHeader = decodePart(header);
        decodedPayload = decodePart(payload);
    } catch {
        throw new Error ("malformed token");
    }
    const headerResult = Header.safeParse(decodedHeader);
    if (!headerResult.success){
        throw new Error("unsupported token header");
    }
    const payloadResult = Payload.safeParse(decodedPayload);
    if (!payloadResult.success){
        throw new Error("malformed token");
    }
    if (payloadResult.data.exp <=now){
        throw new Error ("token expired");
    }
    return payloadResult.data;
}