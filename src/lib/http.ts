import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class HttpError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(code: ErrorCode, message: string, retryAfter?: number) {
  const headers: Record<string, string> = {};
  if (retryAfter) headers["retry-after"] = String(retryAfter);
  return NextResponse.json({ ok: false, error: { code, message } }, { status: STATUS[code], headers });
}

/** Wrap a route handler: maps HttpError / ZodError / unknown errors to the envelope. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return fail(e.code, e.message, e.retryAfter);
      if (e instanceof ZodError) {
        const i = e.issues[0];
        return fail("BAD_REQUEST", `${i.path.join(".") || "input"}: ${i.message}`);
      }
      const id = Math.random().toString(36).slice(2, 10);
      console.error(`[error ${id}]`, e instanceof Error ? e.message : e);
      return fail("INTERNAL", `Something went wrong (error id ${id})`);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    const text = await req.text();
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError("BAD_REQUEST", "Body must be valid JSON");
  }
}

export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  return (xf?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "local").trim();
}
