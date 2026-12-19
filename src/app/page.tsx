import { ArrowRight, Code2, Sprout } from "lucide-react";
import { loadEvalResults } from "@/engine/eval-results";
import { LinkButton, MetricTile, Badge } from "@/components/ui";
import { STEPS } from "@/components/dashboard/PipelineSteps";
import { ShowcaseFeed } from "@/components/landing/ShowcaseFeed";
import { fmtPct, fmtSeconds } from "@/lib/format";

export const dynamic = "force-dynamic";

export default function Landing() {
  const { results, model } = loadEvalResults();
  const h = results?.headline;
  const gh = process.env.NEXT_PUBLIC_GITHUB_URL;
  const kaggle = process.env.NEXT_PUBLIC_KAGGLE_URL;
  return (
    <div className="space-y-10 text-base">
      <section className="pt-6">
        <Badge tone="accent">
          <Sprout size={13} aria-hidden /> Self-healing AI agent
        </Badge>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight md:text-4xl">Sanjeevani heals broken AI services on its own.</h1>
        <p className="mt-3 max-w-2xl text-muted">
          It watches a model API, an LLM gateway and a feature pipeline, finds what broke, applies a safe fix, proves the fix worked, and learns from every incident.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <LinkButton href="/demo?guided=1">
            Watch it heal <ArrowRight size={16} aria-hidden />
          </LinkButton>
          <LinkButton href="/eval" variant="secondary">
            See the benchmark
          </LinkButton>
        </div>
        <p className="mt-3 text-xs text-muted">Runs on a seeded simulation of an ML platform so every result is measurable.</p>
      </section>

      <section aria-labelledby="metrics">
        <h2 id="metrics" className="sr-only">
          Headline metrics
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <MetricTile label="Recovery success" value={h ? fmtPct(h.recoverySuccess, 1) : "–"} hint={results ? `${results.scenarios} fault scenarios` : "run npm run eval"} />
          <MetricTile label="Mean time to recovery" value={h ? fmtSeconds(h.mttrSeconds) : "–"} hint="detection → verified fix" />
          <MetricTile label="Detection F1" value={h ? h.detectionF1.toFixed(3) : "–"} hint="rules + Isolation Forest" />
          <MetricTile label="Root-cause accuracy" value={h?.rcaAccuracy != null ? fmtPct(h.rcaAccuracy, 1) : "–"} hint={`local model (${model.kind})`} />
        </div>
      </section>

      <section aria-labelledby="how">
        <h2 id="how" className="text-lg font-semibold">
          How it works
        </h2>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.id} className="rounded-lg border border-border bg-surface p-3">
              <span className="num text-xs text-primary">{i + 1}</span>
              <div className="font-medium">{s.label}</div>
              <div className="text-xs text-muted">{s.hint}</div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="live" className="grid gap-4 md:grid-cols-2">
        <div>
          <h2 id="live" className="text-lg font-semibold">
            Live from the showcase world
          </h2>
          <p className="mt-1 text-sm text-muted">A public sandbox that breaks itself at random and is fast-forwarded every 30 minutes.</p>
          <ShowcaseFeed />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Built with</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {["Next.js", "TypeScript", "Postgres (Neon)", "Drizzle", "scikit-learn on Kaggle", "Isolation Forest", "Logistic regression", "Groq / Gemini / OpenRouter", "Vitest", "GitHub Actions", "Vercel"].map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            {gh && (
              <a href={gh} className="inline-flex items-center gap-1 text-primary underline" rel="noreferrer">
                <Code2 size={14} aria-hidden /> Source on GitHub
              </a>
            )}
            {kaggle && (
              <a href={kaggle} className="text-primary underline" rel="noreferrer">
                Kaggle training notebook
              </a>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
