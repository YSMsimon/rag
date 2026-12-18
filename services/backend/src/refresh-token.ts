import {createHash, randomBytes} from "node:crypto";

export const REFRESH_TOKEN_DAYS = 30;
export const REFRESH_COOKIE = "refresh_token";

export function newRefreshToken(): string{
    return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string{
    return createHash("sha256").update(token).digest("hex");
}

export function readCookie(header: string | undefined, name: string): string | null{
    if (header === undefined){
        return null;
    }
    for (const part of header.split(";")){
        const [key, ...rest] = part.trim().split("=");
        if (key === name) {
            return decodeURIComponent(rest.join("="))
        }
    }
    return null;
}