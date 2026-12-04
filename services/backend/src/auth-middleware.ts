import type { NextFunction, Request, Response} from "express";
import {verifyToken} from "./jwt.ts";

const PREFIX = "Bearer ";

function reject(res: Response){
    res.set("WWW-Authenticate", "Bearer");
    res.status(401).json({ error: "invalid or missing token"});
}

export function requireAuth(jwtSecret: string){
    return (req: Request, res: Response, next: NextFunction) => {
        const header = req.headers.authorization;
        if (!header || !header.startsWith(PREFIX)){
            reject(res);
            return;
        }
        const token = header.slice(PREFIX.length);
        let userId: string;
        try{
            userId = verifyToken(token, jwtSecret).sub;
        } catch {
            reject(res);
            return;
        }
        res.locals.userId = userId;
        next();
    };
}