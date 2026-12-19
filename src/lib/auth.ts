import "server-only";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { env, sessionSecret } from "./env";
import { HttpError } from "./http";

export const ADMIN_COOKIE = "admin";
export const SID_COOKIE = "sid";
const ADMIN_TTL_S = 8 * 3600;

const secure = () => env().NODE_ENV === "production";

export async function signAdmin(email: string): Promise<string> {
  return new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(email)
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_TTL_S}s`)
    .sign(sessionSecret());
}

export async function verifyAdminToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    return payload.role === "admin";
  } catch {
    return false;
  }
}

export async function isAdmin(): Promise<boolean> {
  const c = await cookies();
  return verifyAdminToken(c.get(ADMIN_COOKIE)?.value);
}

export async function requireAdmin() {
  if (!(await isAdmin())) throw new HttpError("FORBIDDEN", "Admin only");
}

export async function setAdminCookie(token: string) {
  const c = await cookies();
  c.set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: "strict", secure: secure(), path: "/", maxAge: ADMIN_TTL_S });
}

export async function clearAdminCookie() {
  const c = await cookies();
  c.delete(ADMIN_COOKIE);
}

export async function checkPassword(email: string, password: string): Promise<boolean> {
  const e = env();
  if (!e.ADMIN_EMAIL || !e.ADMIN_PASSWORD_HASH_B64) return false;
  const hash = Buffer.from(e.ADMIN_PASSWORD_HASH_B64, "base64").toString("utf8");
  const okPw = await bcrypt.compare(password, hash);
  return okPw && email.toLowerCase() === e.ADMIN_EMAIL.toLowerCase();
}

/** Bearer CRON_SECRET check for scheduled routes. */
export function checkCron(req: Request) {
  const secret = env().CRON_SECRET;
  const got = req.headers.get("authorization");
  if (!secret || got !== `Bearer ${secret}`) throw new HttpError("UNAUTHORIZED", "Invalid cron secret");
}

export function sidCookieOptions() {
  return { httpOnly: true, sameSite: "lax" as const, secure: secure(), path: "/", maxAge: 7 * 24 * 3600 };
}
