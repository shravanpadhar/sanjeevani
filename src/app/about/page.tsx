import { Card, CardTitle, PageHeader } from "@/components/ui";

export const metadata = { title: "About · Sanjeevani" };

const BOXES = [
  { x: 20, y: 30, w: 150, label: "Browser UI", sub: "polls /api/tick every 5 s" },
  { x: 230, y: 30, w: 170, label: "API routes", sub: "zod · rate limit · auth" },
  { x: 230, y: 120, w: 170, label: "Tick engine", sub: "lock · step · persist" },
  { x: 20, y: 210, w: 150, label: "Simulator", sub: "3 services · 11 faults" },
  { x: 230, y: 210, w: 170, label: "Detector", sub: "11 rules + Isolation Forest" },
  { x: 460, y: 210, w: 170, label: "Agent", sub: "diagnose · decide · verify" },
  { x: 460, y: 120, w: 170, label: "LLM router", sub: "budget · cache · fallback" },
  { x: 460, y: 30, w: 170, label: "Neon Postgres", sub: "worlds · incidents · stats" },
];

export default function AboutPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="About Sanjeevani" subtitle="A self-healing agent for ML and LLM services, built to be safe, explainable and measurable." />
      <Card>
        <CardTitle className="mb-3">Architecture</CardTitle>
        <svg viewBox="0 0 650 290" role="img" aria-labelledby="arch-t" className="h-auto w-full max-w-3xl">
          <title id="arch-t">Browser calls API routes; the tick engine steps the simulator, runs the detector and the agent, persists to Postgres; the LLM router enriches incidents after the response.</title>
          <defs>
            <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" />
            </marker>
          </defs>
          {[
            [170, 55, 230, 55],
            [315, 80, 315, 120],
            [230, 155, 120, 210],
            [315, 170, 315, 210],
            [400, 235, 460, 235],
            [545, 210, 545, 170],
            [545, 120, 545, 80],
            [400, 140, 460, 60],
          ].map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted)" strokeWidth={1.5} markerEnd="url(#arr)" />
          ))}
          {BOXES.map((b) => (
            <g key={b.label}>
              <rect x={b.x} y={b.y} width={b.w} height={50} rx={8} fill="var(--surface)" stroke="var(--primary)" />
              <text x={b.x + b.w / 2} y={b.y + 21} textAnchor="middle" fontSize={13} fontWeight={600} fill="var(--text)">
                {b.label}
              </text>
              <text x={b.x + b.w / 2} y={b.y + 38} textAnchor="middle" fontSize={11} fill="var(--muted)">
                {b.sub}
              </text>
            </g>
          ))}
        </svg>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardTitle className="mb-2">How the agent stays safe</CardTitle>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>The agent only sees metrics, logs and deploy history, never the simulator&apos;s ground truth (enforced by types and a lint rule).</li>
            <li>Only 9 whitelisted actions exist, each with a risk level and a cost.</li>
            <li>Confidence threshold, approval for high-risk actions, max attempts, cooldowns, a circuit breaker and max 2 concurrent recoveries.</li>
            <li>Every fix must pass 3 healthy ticks in a row; a relapse within 75 s counts as a failure.</li>
            <li>The LLM gives an advisory second opinion only. Its output is schema-checked; it cannot trigger actions.</li>
          </ul>
        </Card>
        <Card>
          <CardTitle className="mb-2">Honest scope</CardTitle>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>The platform is a seeded digital twin, not real infrastructure. That&apos;s on purpose: on a free serverless host nothing real can be restarted, and simulation makes accuracy measurable.</li>
            <li>The simulation advances while someone is watching; a GitHub Actions job fast-forwards the public showcase every 30 minutes.</li>
            <li>Free LLM tiers: budget of 80 calls/day, cache, Groq → Gemini → OpenRouter → offline fallback.</li>
            <li>Models are trained in Python (scikit-learn) and served in TypeScript from JSON, with a parity test (&lt;1e-6).</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
