"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ensureWorld } from "@/hooks/useApi";
import { ErrorState, LoadingState } from "@/components/ui";

/** Makes sure the visitor has a sandbox cookie before rendering children. */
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
