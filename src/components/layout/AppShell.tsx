"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Activity, FlaskConical, ListChecks, Menu, ShieldCheck, Sprout } from "lucide-react";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/demo", label: "Dashboard" },
  { href: "/chaos", label: "Chaos Lab" },
  { href: "/incidents", label: "Incidents" },
  { href: "/agent", label: "Agent" },
  { href: "/playbooks", label: "Playbooks" },
  { href: "/reports", label: "Reports" },
  { href: "/eval", label: "Eval" },
  { href: "/about", label: "About" },
];

const TABS = [
  { href: "/demo", label: "Demo", icon: Activity },
  { href: "/chaos", label: "Chaos", icon: FlaskConical },
  { href: "/incidents", label: "Incidents", icon: ListChecks },
  { href: "/agent", label: "Agent", icon: ShieldCheck },
];

const MORE = [
  { href: "/playbooks", label: "Playbooks" },
  { href: "/reports", label: "Reports" },
  { href: "/eval", label: "Benchmark" },
  { href: "/about", label: "About" },
  { href: "/admin", label: "Admin" },
];

/** Phone-only menu for the pages that don't fit in the tab bar. */
function MoreMenu({ active }: { active: (h: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    // close after navigating
    setLastPath(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  const here = MORE.some((m) => active(m.href));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="more-menu"
        onClick={() => setOpen((o) => !o)}
        className={cn("flex min-h-12 w-full flex-col items-center justify-center gap-0.5 text-[11px]", here || open ? "text-primary" : "text-muted")}
      >
        <Menu size={18} aria-hidden />
        More
      </button>
      {open && (
        <ul id="more-menu" className="absolute bottom-full right-2 mb-2 w-44 rounded-lg border border-border bg-surface p-1 shadow-lg">
          {MORE.map((m) => (
            <li key={m.href}>
              <Link
                href={m.href}
                aria-current={active(m.href) ? "page" : undefined}
                className={cn("flex min-h-11 items-center rounded-md px-3 text-sm", active(m.href) ? "bg-bg font-medium text-primary" : "text-text")}
              >
                {m.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = (h: string) => path === h || (h !== "/" && path.startsWith(h + "/"));
  return (
    <>
      <a href="#main" className="sr-only-focusable fixed left-2 top-2 z-50 rounded bg-primary px-3 py-2 text-white">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur">
        <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold text-primary">
            <Sprout size={18} aria-hidden /> Sanjeevani
          </Link>
          <ul className="hidden gap-1 md:flex">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active(n.href) ? "page" : undefined}
                  className={cn("rounded-md px-3 py-2 text-sm", active(n.href) ? "bg-bg font-medium text-primary" : "text-muted hover:text-text")}
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-10">
        {children}
      </main>
      <footer className="mx-auto hidden max-w-6xl px-4 pb-8 text-xs text-muted md:block">
        Runs on a seeded simulation of an ML platform so every result is measurable. ·{" "}
        <Link href="/admin" className="underline">
          Admin
        </Link>
      </footer>
      <nav aria-label="Tabs" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface md:hidden">
        <ul className="grid grid-cols-5">
          {TABS.map((t) => (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active(t.href) ? "page" : undefined}
                className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 text-[11px]", active(t.href) ? "text-primary" : "text-muted")}
              >
                <t.icon size={18} aria-hidden />
                {t.label}
              </Link>
            </li>
          ))}
          <li>
            <MoreMenu active={active} />
          </li>
        </ul>
      </nav>
    </>
  );
}
