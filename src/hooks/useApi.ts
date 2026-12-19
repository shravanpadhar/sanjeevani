"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

/** fetch + envelope unwrap. Throws ApiError. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError("NETWORK", "Network error", 0);
  }
  let body: { ok: boolean; data?: T; error?: { code: string; message: string } } | null = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body?.ok) {
    const ra = Number(res.headers.get("retry-after") ?? "") || undefined;
    throw new ApiError(body?.error?.code ?? "HTTP", body?.error?.message ?? `HTTP ${res.status}`, res.status, ra);
  }
  return body.data as T;
}

/** Simple GET hook with loading/error/reload. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

let worldInflight: Promise<{ created: boolean; snapshot: unknown }> | null = null;

/**
 * Make sure the visitor has a sandbox (sets the sid cookie). Concurrent callers
 * share one request, so a fresh tab never creates two worlds at once.
 */
export function ensureWorld<S = unknown>(): Promise<{ created: boolean; snapshot: S }> {
  if (!worldInflight) {
    worldInflight = api<{ created: boolean; snapshot: unknown }>("/api/world", { method: "POST" }).finally(() => {
      worldInflight = null;
    });
  }
  return worldInflight as Promise<{ created: boolean; snapshot: S }>;
}
