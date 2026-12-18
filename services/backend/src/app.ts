import express, {type NextFunction, type Request, type Response} from "express";
import pg from "pg";
import {z } from "zod";
import {hashPassword, verifyPassword} from "./password.ts";
import { ACCESS_TOKEN_SECONDS, signToken} from "./jwt.ts";
import {requireAuth} from "./auth-middleware.ts";
import {hashRefreshToken, newRefreshToken, readCookie, REFRESH_COOKIE, REFRESH_TOKEN_DAYS} from "./refresh-token.ts";

const Email = z.string().trim().toLowerCase().max(254).pipe(z.email());

const SignupBody = z.object({
    email: Email,
    password: z.string().min(15).max(256),
});

const LoginBody = z.object({
    email: Email,
    password: z.string().min(1).max(256),
});

const DUMMY_HASH = await hashPassword("dummy password");

export function createApp(pool: pg.Pool, jwtSecret: string){
    const app = express();
    app.use(express.json());

    async function issueRefreshToken(res: Response, userId: string){
        const token = newRefreshToken();
        await pool.query(
            `INSERT INTO backend.refresh_tokens (user_id, token_hash, expires_at)
            VALUES ($1, $2, now() + make_interval(days => $3)),
            `, [userId, hashRefreshToken(token), REFRESH_TOKEN_DAYS]
        );
        res.cookie(REFRESH_COOKIE, token, {
            httpOnly: true,
            sameSite: "strict",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
        });
    }




    app.get("/health", (_req, res) => {
        res.json({ ok: true});
    });

    app.post("/auth/signup", async(req, res)=>{
        const parsed = SignupBody.safeParse(req.body);
        if (!parsed.success){
            res.status(400).json({ error: z.prettifyError(parsed.error)});
            return;
        }
        const {email, password} = parsed.data;
        const passwordHash = await hashPassword(password);
        try{
            const result = await pool.query<{id: string; email: string; created_at: Date}>(
                `INSERT INTO backend.users(email, password_hash)
                VALUES ($1, $2)
                RETURNING id, email, created_at`,
                [email, passwordHash],
            );
            res.status(201).json({ user:result.rows[0]});
        }catch (error){
            if(error instanceof pg.DatabaseError && error.code === "23505") {
                res.status(409).json({ error: "email is already registered"});
                return;
            }
            throw error;
        }
    });
    app.post("/auth/login", async (req, res) => {
        const parsed = LoginBody.safeParse(req.body);
        if (!parsed.success){
            res.status(400).json({ error: z.prettifyError(parsed.error)});
            return;
        }
        const {email, password} = parsed.data;
        const result = await pool.query<{ id:string; email: string; password_hash: string}>(
            "SELECT id, email, password_hash FROM backend.users WHERE email = $1", [email],
        );
        const user = result.rows[0];
        let hashToCheck: string;
        if (user) {
            hashToCheck = user.password_hash;
        } else {
            hashToCheck = DUMMY_HASH;
        }
        const ok = await verifyPassword(password, hashToCheck);
        if (!user || !ok){
            res.status(401).json({error: "invalid email or password"});
            return;
        }
        const accessToken = signToken(user.id, jwtSecret)
        res.json({
            accessToken,
            tokenType: "Bearer",
            expiresIn: ACCESS_TOKEN_SECONDS,
            user: {id: user.id, email: user.email},
        });
    });
    
    app.get("/me", requireAuth(jwtSecret), async(_req, res) =>{
        const userId: string = res.locals.userId;
        const result = await pool.query<{id: string; email: string; created_at:Date}>(
            "SELECT id, email, created_at FROM backend.users WHERE id = $1",
            [userId],
        );
        const user = result.rows[0];
        if (!user){
            res.status(401).json({error: "invalid or missing token"});
            return;
        }
        res.json({ user});
    });

    app.use((_req, res)=> {
        res.status(404).json({error: "not found"});
    });
    app.use((error: Error, _req: Request, res: Response, _next: NextFunction) =>{
        if (error instanceof SyntaxError) {
            res.status(400).json({ error: "body must be valid JSON"});
            return;
        }
        console.error(error);
        res.status(500).json({error: "internal error"});
    });
    return app;
}