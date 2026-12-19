"use client";
import { useEffect, useState, type ReactNode } from "react";
import { api, ensureWorld } from "@/hooks/useApi";
import type { Snapshot } from "@/engine/snapshot";
import { ErrorState, LoadingState } from "@/components/ui";

const CLOCK_MS = 5000;
export const TICK_EVENT = "sanjeevani:tick";

/**
 * Makes sure the visitor has a sandbox cookie before rendering children, then
 * keeps the sandbox clock running while the page is visible. The simulation
 * only advances when a page asks it to, so without this a supervised-mode
 * approval would never arrive while you sit on the Agent page.
 * Each successful tick is broadcast as a `sanjeevani:tick` window event.
 */
export function WorldGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    ensureWorld()
      .then(() => live && setState("ready"))
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [n]);

  useEffect(() => {
    if (state !== "ready") return;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await api<{ snapshot: Snapshot }>("/api/tick", { method: "POST" });
        window.dispatchEvent(new CustomEvent(TICK_EVENT, { detail: r.snapshot }));
      } catch {
        /* the next interval retries; pages keep showing their last data */
      } finally {
        busy = false;
      }
    }, CLOCK_MS);
    return () => clearInterval(timer);
  }, [state]);

  if (state === "loading") return <LoadingState label="Starting your sandbox…" />;
  if (state === "error")
    return (
      <ErrorState
        message="Could not reach the server."
        onRetry={() => {
          setState("loading");
          setN((x) => x + 1);
        }}
      />
    );
  return <>{children}</>;
}

/** Run `fn` with the fresh snapshot after every sandbox tick on this page. */
export function useOnTick(fn: (snapshot: Snapshot) => void) {
  useEffect(() => {
    const h = (e: Event) => fn((e as CustomEvent<Snapshot>).detail);
    window.addEventListener(TICK_EVENT, h);
    return () => window.removeEventListener(TICK_EVENT, h);
  }, [fn]);
}
