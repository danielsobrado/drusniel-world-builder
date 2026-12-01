"""Copies one 50-year scenario 1, 10 and 50 times and measures each size in three fresh processes. Scratch storage only."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
source = here / "p5live" / "sim50abs" / "baseline-pilot"
assert "scratchpad" in here.parts and (source / "scenario.json").is_file()
rows = []
for n in (1, 10, 50):
    target = here / "p5live" / f"many-{n}"
    shutil.rmtree(target, ignore_errors=True)
    for i in range(n):
        d = target / ("baseline-pilot" if i == 0 else f"copy-{i:02d}")
        shutil.copytree(source, d)
        if i:
            raw = json.loads((d / "scenario.json").read_text(encoding="utf-8"))
            raw["meta"]["id"] = raw["state"]["scenarioId"] = d.name
            (d / "scenario.json").write_text(json.dumps(raw, separators=(",", ":")), encoding="utf-8")
    for run in range(3):
        out = subprocess.run([sys.executable, str(here / "mem_probe.py"), str(target), str(n), "0", "measure"],
                             capture_output=True, text=True, timeout=180)
        row = {"scenarios": n, "run": run, **(json.loads(out.stdout.strip().splitlines()[-1]) if out.returncode == 0 else {"error": out.stderr[-600:]})}
        rows.append(row)
        print(json.dumps(row), flush=True)
    shutil.rmtree(target)
(here / "p5live" / "many-scenarios.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
