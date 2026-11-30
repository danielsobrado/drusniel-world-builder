"""Copies subsets of the seeded store and probes each one in a fresh process, 3 runs per size."""
import shutil
import subprocess
import sys
from pathlib import Path

here = Path(__file__).parent
label = sys.argv[1]
for n in (1, 10, 50):
    for run in range(3):
        target = here / f"run-{n}"
        shutil.rmtree(target, ignore_errors=True)
        target.mkdir()
        for d in sorted(p for p in (here / "s50").iterdir() if p.is_dir())[:n]:
            shutil.copytree(d, target / d.name)
        out = subprocess.run([sys.executable, str(here / "mem_probe.py"), str(target), str(n), "0", "measure"],
                             capture_output=True, text=True)
        line = out.stdout.strip().splitlines()[-1] if out.returncode == 0 else out.stderr[-1500:]
        print(label, n, run, line, flush=True)
