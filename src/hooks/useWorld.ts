"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Snapshot } from "@/engine/snapshot";
import { api, ApiError, ensureWorld } from "./useApi";

const POLL_MS = 5000;
const BACKOFF = [5, 10, 20, 40];

export type WorldState = {
  snapshot: Snapshot | null;
  loading: boolean;
  waking: boolean;
  syncing: boolean;
  error: string | null;
  retryIn: number | null;
};

/**
 * Polls POST /api/tick every 5 s, pauses while the tab is hidden, and backs
 * off 5 → 10 → 20 → 40 s on errors while keeping the last data.
 */
export function useWorld() {
  const [s, setS] = useState<WorldState>({ snapshot: null, loading: true, waking: false, syncing: false, error: null, retryIn: null });
  const fails = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdown = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(false);

  const schedule = useCallback((ms: number, fn: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  }, []);

  const tick = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    const slow = setTimeout(() => setS((p) => ({ ...p, syncing: true })), 3000);
    try {
      const r = await api<{ snapshot: Snapshot }>("/api/tick", { method: "POST" });
      fails.current = 0;
      if (countdown.current) clearInterval(countdown.current);
      setS((p) => ({ ...p, snapshot: r.snapshot, loading: false, waking: false, syncing: false, error: null, retryIn: null }));
      schedule(POLL_MS, tick);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 404) {
        // sandbox expired: create a new one
        try {
          await ensureWorld();
          schedule(500, tick);
          return;
        } catch {
          /* fall through to backoff */
        }
      }
      if (err.status === 429) {
        schedule(POLL_MS, tick);
        setS((p) => ({ ...p, syncing: false }));
        return;
      }
      const wait = BACKOFF[Math.min(fails.current, BACKOFF.length - 1)];
      fails.current += 1;
      let left = wait;
      if (countdown.current) clearInterval(countdown.current);
      countdown.current = setInterval(() => {
        left -= 1;
        setS((p) => ({ ...p, retryIn: Math.max(0, left) }));
      }, 1000);
      setS((p) => ({ ...p, loading: false, syncing: false, error: "Connection lost", retryIn: wait }));
      schedule(wait * 1000, tick);
    } finally {
      clearTimeout(slow);
    }
  }, [schedule]);

  const start = useCallback(async () => {
    const wake = setTimeout(() => setS((p) => ({ ...p, waking: true })), 1500);
    try {
      const r = await ensureWorld<Snapshot>();
      setS((p) => ({ ...p, snapshot: r.snapshot, loading: false, waking: false }));
      schedule(800, tick);
    } catch (e) {
      setS((p) => ({ ...p, loading: false, waking: false, error: (e as Error).message, retryIn: 5 }));
      schedule(5000, start);
    } finally {
      clearTimeout(wake);
    }
  }, [schedule, tick]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
    const onVis = () => {
      if (document.visibilityState === "visible") schedule(200, tick);
      else if (timer.current) clearTimeout(timer.current);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (timer.current) clearTimeout(timer.current);
      if (countdown.current) clearInterval(countdown.current);
      started.current = false;
    };
  }, [start, tick, schedule]);

  const retry = useCallback(() => {
    fails.current = 0;
    schedule(0, tick);
  }, [schedule, tick]);

  const setSnapshot = useCallback((snapshot: Snapshot) => setS((p) => ({ ...p, snapshot })), []);

  return { ...s, retry, setSnapshot, refresh: () => schedule(0, tick) };
}
