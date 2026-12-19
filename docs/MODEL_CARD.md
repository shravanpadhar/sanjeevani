# Model card

Generated from `ml/exports/model_card.json` (scikit-learn 1.4.2, seed 42, created 2026-12-17, trained on: local (ml/train_local.py running kaggle_train.py unchanged)).

## Models
- **Anomaly detector** per service: Isolation Forest (50 trees, 128 samples), trained on healthy rows only (novelty mode).
- **Fault classifier** per service: multinomial logistic regression on standardized features, trained on anomalous rows.
- Both are exported to JSON and scored in TypeScript (`src/ml/iforest.ts`, `src/ml/logreg.ts`). `tests/ml/parity.test.ts` checks scores match scikit-learn within 1e-6.

## Data
Synthetic telemetry from the simulator (`npm run dataset`): 400 episodes, 144,000 rows, split by episode 70/15/15. Labels are exact because the simulator knows ground truth. A row is anomalous once a fault reaches half strength.

## Test-split results
| Service | Features | Train rows | IF precision | IF recall | IF F1 | Classifier accuracy |
|---|---|---|---|---|---|---|
| feature-pipeline | 8 | 33600 | 0.8214 | 0.8351 | 0.8282 | 1.0 |
| inference-api | 7 | 33600 | 0.7904 | 0.8261 | 0.8078 | 1.0 |
| llm-gateway | 9 | 33600 | 0.7298 | 0.8233 | 0.7737 | 1.0 |

## Limits
- The data is simulated. Fault signatures are cleaner than in real systems, which is why classifier accuracy is 1.0. Don't read these numbers as real-world performance.
- The inference-api `cpu_saturation` class has no rows in the test split.
- In production the Isolation Forest alone is not trusted: a signal needs a rule hit or a metric out of range (see docs/DECISIONS.md).
