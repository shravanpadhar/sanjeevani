import { loadEvalResults } from "@/engine/eval-results";
import { Badge, Card, CardTitle, EmptyState, MetricTile, PageHeader } from "@/components/ui";
import { AblationChart, ConfusionMatrix, LearningCurve } from "@/components/eval/EvalCharts";
import { fmtPct, fmtSeconds } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Benchmark · Sanjeevani" };

export default function EvalPage() {
  const { results: r, model } = loadEvalResults();
  const kaggle = process.env.NEXT_PUBLIC_KAGGLE_URL;
  const gh = process.env.NEXT_PUBLIC_GITHUB_URL;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Benchmark"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={model.kind === "trained" ? "healthy" : "degraded"}>
              ML model: {model.kind === "trained" ? `trained (${model.card?.trained_on?.startsWith("local") ? "local run of the Kaggle script" : "Kaggle"}, ${model.card?.created})` : "placeholder"}
            </Badge>
            {r && <span className="num text-xs">seed {r.seed} · {r.scenarios} fault + {r.faultFree} fault-free scenarios · {r.gitSha ?? "no git sha"} · {r.generatedAt.slice(0, 10)}</span>}
          </span>
        }
      />
      {!r ? (
        <EmptyState>No benchmark yet. Run npm run eval and commit eval/results.json.</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricTile label="Recovery success" value={fmtPct(r.headline.recoverySuccess, 1)} />
            <MetricTile label="MTTR" value={fmtSeconds(r.headline.mttrSeconds)} />
            <MetricTile label="Detection F1" value={r.headline.detectionF1.toFixed(3)} />
            <MetricTile label="RCA top-1 accuracy" value={fmtPct(r.headline.rcaAccuracy, 1)} />
          </div>
          <Card>
            <CardTitle className="mb-2">Ablations</CardTitle>
            <AblationChart configs={r.configs} />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    {["Config", "Precision", "Recall", "F1", "False alarms /1k ticks", "MTTD", "MTTR", "Recovery", "First action", "Escalated", "RCA acc."].map((h) => (
                      <th key={h} className="py-1 pr-3 font-normal" scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="num">
                  {r.configs.map((c) => (
                    <tr key={c.name} className="border-t border-border">
                      <th scope="row" className="py-1.5 pr-3 text-left font-sans font-normal">
                        <span className="font-medium">{c.name}</span> <span className="text-xs text-muted">{c.label}</span>
                      </th>
                      <td className="pr-3">{c.detection.precision.toFixed(3)}</td>
                      <td className="pr-3">{c.detection.recall.toFixed(3)}</td>
                      <td className="pr-3">{c.detection.f1.toFixed(3)}</td>
                      <td className="pr-3">{c.detection.falseAlarmsPer1k.toFixed(2)}</td>
                      <td className="pr-3">{fmtSeconds(c.mttdSeconds)}</td>
                      <td className="pr-3">{fmtSeconds(c.mttrSeconds)}</td>
                      <td className="pr-3">{fmtPct(c.recoverySuccess, 1)}</td>
                      <td className="pr-3">{fmtPct(c.firstActionSuccess, 1)}</td>
                      <td className="pr-3">{fmtPct(c.escalation, 1)}</td>
                      <td className="pr-3">{fmtPct(c.rcaAccuracy, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card>
            <CardTitle className="mb-2">Learning curve: first-action success (rolling, by scenario index)</CardTitle>
            <LearningCurve data={r.learningCurve} />
            <p className="text-xs text-muted">The static runbook ranks a partial fix first for 5 faults; outcome learning corrects it.</p>
          </Card>
          {r.llm && (
            <Card>
              <CardTitle className="mb-2">LLM vs local root cause ({r.llm.scenarios} scenarios)</CardTitle>
              <p className="num text-sm">
                local {fmtPct(r.llm.localAccuracy, 1)} · LLM {fmtPct(r.llm.llmAccuracy, 1)} · agreement {fmtPct(r.llm.agreement, 1)}
              </p>
            </Card>
          )}
        </>
      )}
      {model.card && (
        <Card>
          <CardTitle className="mb-3">Model card (test split, per service)</CardTitle>
          <div className="grid gap-4 md:grid-cols-3">
            {Object.entries(model.card.services).map(([svc, m]) => (
              <div key={svc} className="text-sm">
                <h3 className="font-medium">{svc}</h3>
                <p className="num text-xs text-muted">
                  {m.n_features} features · {m.rows_train} train rows
                </p>
                <p className="num">
                  Isolation Forest P {m.anomaly_test.precision} · R {m.anomaly_test.recall} · F1 {m.anomaly_test.f1}
                </p>
                <p className="num">Classifier accuracy {m.classifier_test_accuracy}</p>
                <div className="mt-2">
                  <ConfusionMatrix title="Fault classifier confusion matrix" classes={m.classes} matrix={m.confusion_matrix} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            scikit-learn {model.card.sklearn}. Data is synthetic telemetry from the simulator; labels are exact because the simulator knows the ground truth. See docs/MODEL_CARD.md.
          </p>
        </Card>
      )}
      <p className="text-sm">
        {kaggle && (
          <a href={kaggle} className="mr-4 text-primary underline" rel="noreferrer">
            Kaggle notebook
          </a>
        )}
        {gh && (
          <a href={`${gh}/blob/main/eval/REPORT.md`} className="text-primary underline" rel="noreferrer">
            eval/REPORT.md
          </a>
        )}
      </p>
    </div>
  );
}
