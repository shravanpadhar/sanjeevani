# Sanjeevani benchmark report

Generated 2026-12-19T14:29:14.344Z · git 66f627d · seed 7 · 300 fault scenarios + 30 fault-free · model: trained (2026-12-17, local (ml/train_local.py running kaggle_train.py unchanged))

All numbers come from `npm run eval` (in-process simulation, autonomous mode, default guardrails). Nothing here is hand-edited.

## Headline (config C)

| Recovery success | MTTR | Detection F1 | RCA top-1 accuracy |
|---|---|---|---|
| 100.0% | 21.9 s | 0.992 | 100.0% |

## Ablations

| Config | Precision | Recall | F1 | False incidents /1k service-ticks | MTTD | MTTR | Recovery | First-action success | Escalated | RCA acc. |
|---|---|---|---|---|---|---|---|---|---|---|
| A: rules only | 1.000 | 0.912 | 0.954 | 0.00 | 16.6 s | 22.2 s | 85.7% | 98.1% | 0.0% | 91.5% |
| B: rules + Isolation Forest | 1.000 | 0.984 | 0.992 | 0.01 | 12.5 s | 28.5 s | 92.0% | 82.0% | 0.0% | 92.0% |
| C: B + classifier diagnosis (learning on) | 1.000 | 0.984 | 0.992 | 0.01 | 12.5 s | 21.9 s | 100.0% | 98.3% | 0.0% | 100.0% |
| D: C with learning off | 1.000 | 0.984 | 0.992 | 0.01 | 12.5 s | 33.8 s | 100.0% | 62.0% | 0.0% | 100.0% |

Detection precision/recall are per service-tick against ground truth (anomalous once a fault reaches half strength). MTTD is from fault onset to incident; MTTR from incident to verified recovery.

## Learning

First-action success with learning on (C): 98.3%; off (D): 62.0%. Rolling window of 30 scenarios: start 100.0% → end 100.0% (on) vs 56.7% (off).
