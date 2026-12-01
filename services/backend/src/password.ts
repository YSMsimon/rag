import {randomBytes, scrypt, timingSafeEqual, type ScryptOptions} from "node:crypto";

const N = 2 ** 17;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const MAX_MEMORY = 256 * 1024 * 1024;

function deriveKey(password: string, salt: Buffer, options: ScryptOptions):
Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, KEY_LENGTH, {...options, maxmem: MAX_MEMORY},
        (error, key) => {
            if (error){
                reject(error);
            }else{
                resolve(key);
            }
        });
    });
}

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH);
    const key = await deriveKey(password, salt, {N, r: R, p: P});
    return `scrypt:${N}:${R}:${P}:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string):
Promise<boolean> {
    const parts = stored.split(":");
    if (parts.length !== 6 || parts[0] !== "scrypt"){
        throw new Error("unrecognized password hash format");
    }
    const [, n, r, p, saltHex, keyHex] = parts;
    const expected = Buffer.from(keyHex, "hex");
    const actual = await deriveKey(password, Buffer.from(saltHex, "hex"), {
        N: Number(n),
        r: Number(r),
        p: Number(p),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
}