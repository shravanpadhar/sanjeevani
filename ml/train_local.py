"""
Run ml/kaggle_train.py on this machine, unchanged, by swapping its two Kaggle
paths. Use it to get working models before (or instead of) the Kaggle run.

    npm run dataset
    python ml/train_local.py

Reads  ml/data/telemetry.csv.gz
Writes ml/exports/{anomaly_model,fault_classifier,parity_vectors,model_card}.json
"""
import json
import pathlib

root = pathlib.Path(__file__).resolve().parent
src = (root / "kaggle_train.py").read_text(encoding="utf-8")
data_dir = (root / "data").as_posix()
out_dir = (root / "exports")
out_dir.mkdir(exist_ok=True)

src = src.replace("'/kaggle/input/**/telemetry.csv*'", repr(f"{data_dir}/**/telemetry.csv*"))
src = src.replace("f'/kaggle/working/{name}.json'", f"f'{out_dir.as_posix()}/{{name}}.json'")
assert "glob.glob('/kaggle" not in src and "open(f'/kaggle" not in src, "path swap failed"

exec(compile(src, "kaggle_train.py", "exec"), {"__name__": "__main__"})

card_path = out_dir / "model_card.json"
card = json.loads(card_path.read_text())
card["trained_on"] = "local (ml/train_local.py running kaggle_train.py unchanged)"
card_path.write_text(json.dumps(card, separators=(",", ":")))
print("Local training done ->", out_dir)
