"""Scenario memory probe. args: storage_dir count years(only when seeding) mode(seed|measure|list)."""
import ctypes
import ctypes.wintypes as w
import gc
import json
import shutil
import sys
import time
import tracemalloc
from pathlib import Path

from world_sim.config import load_config
from world_sim.simulation.manager import ScenarioManager
from world_sim.world.model import build_world_model


class PMC(ctypes.Structure):
    _fields_ = [("cb", w.DWORD), ("faults", w.DWORD)] + [(n, ctypes.c_size_t) for n in (
        "peakWs", "ws", "qpp", "qp", "qpnp", "qnp", "pagefile", "peakPagefile", "private")]


def mem():
    gc.collect()
    c = PMC()
    c.cb = ctypes.sizeof(c)
    k = ctypes.windll.kernel32
    k.GetCurrentProcess.restype = w.HANDLE
    k.K32GetProcessMemoryInfo.argtypes = [w.HANDLE, ctypes.POINTER(PMC), w.DWORD]
    k.K32GetProcessMemoryInfo(k.GetCurrentProcess(), ctypes.byref(c), c.cb)
    return c.ws / 2**20, c.private / 2**20, c.peakWs / 2**20


storage, count, years, mode = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
assert "scratchpad" in str(storage)
model = build_world_model(load_config(env={"WS_SCENARIO_STORAGE": str(storage)}))
if mode == "seed":
    m = ScenarioManager(model)
    for _ in range(years):
        m.step("baseline-pilot", 360)
    base = storage / "baseline-pilot"
    for i in range(1, count):
        d = storage / f"copy-{i:02d}"
        shutil.copytree(base, d)
        raw = json.loads((d / "scenario.json").read_text(encoding="utf-8"))
        raw["meta"]["id"] = raw["state"]["scenarioId"] = d.name
        (d / "scenario.json").write_text(json.dumps(raw, separators=(",", ":")), encoding="utf-8")
    print("seeded", count, "bundle", round((base / "scenario.json").stat().st_size / 2**20, 2), "MiB")
    sys.exit()

before = mem()
if mode == "trace":
    tracemalloc.start()
t = time.perf_counter()
m = ScenarioManager(model)
start = time.perf_counter() - t
after = mem()
t = time.perf_counter()
rows = m.statuses()
first_list = time.perf_counter() - t
t = time.perf_counter()
m.statuses()
second_list = time.perf_counter() - t
listed = mem()
out = {"scenarios": len(rows), "resident": len(m.sessions), "startupS": round(start, 2),
       "listS": round(first_list, 3), "listAgainS": round(second_list, 3),
       "privateMiB": {"model": round(before[1], 1), "started": round(after[1], 1), "listed": round(listed[1], 1)},
       "addedMiB": round(listed[1] - before[1], 1), "peakWsMiB": round(listed[2], 1)}
if mode == "trace":
    out["tracemallocMiB"] = [round(x / 2**20, 1) for x in tracemalloc.get_traced_memory()]
print(json.dumps(out))
