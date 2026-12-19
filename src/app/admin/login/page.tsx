"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, type ApiError } from "@/hooks/useApi";
import { Button, Card, PageHeader } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      router.replace("/admin");
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-sm">
      <PageHeader title="Admin login" />
      <Card>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div>
            <label htmlFor="email" className="block text-sm">
              Email
            </label>
            <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={err ? "login-err" : undefined} className="mt-1 min-h-10 w-full rounded-md border border-border bg-surface px-3" />
          </div>
          <div>
            <label htmlFor="pw" className="block text-sm">
              Password
            </label>
            <input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby={err ? "login-err" : undefined} className="mt-1 min-h-10 w-full rounded-md border border-border bg-surface px-3" />
          </div>
          {err && (
            <p id="login-err" role="alert" className="text-sm text-down">
              {err}
            </p>
          )}
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
