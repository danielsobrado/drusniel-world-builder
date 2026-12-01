"""One scenario stepped for many years: memory, save size and timings every five years, then a reload check.
args: storage_dir years out.json. Storage must be scratch; nothing outside it is written."""
import ctypes
import ctypes.wintypes as w
import gc
import json
import sys
import time
from pathlib import Path

from world_sim.config import load_config
from world_sim.simulation.manager import ScenarioManager
from world_sim.world.model import build_world_model

SCENARIO, YEAR, MAX_PRIVATE_MIB = "baseline-pilot", 360, 6144


class PMC(ctypes.Structure):
    _fields_ = [("cb", w.DWORD), ("faults", w.DWORD)] + [(n, ctypes.c_size_t) for n in (
        "peakWs", "ws", "qpp", "qp", "qpnp", "qnp", "pagefile", "peakPagefile", "private")]


def private_mib():
    gc.collect()
    c = PMC()
    c.cb = ctypes.sizeof(c)
    k = ctypes.windll.kernel32
    k.GetCurrentProcess.restype = w.HANDLE
    k.K32GetProcessMemoryInfo.argtypes = [w.HANDLE, ctypes.POINTER(PMC), w.DWORD]
    k.K32GetProcessMemoryInfo(k.GetCurrentProcess(), ctypes.byref(c), c.cb)
    return round(c.private / 2**20, 1)


def sizes(value):
    """Longest lists in the state, to show which parts keep growing."""
    found = {}

    def walk(node, path):
        if isinstance(node, dict):
            if len(node) > 50:
                found[path + "{}"] = len(node)
            for key, child in node.items():
                walk(child, f"{path}.{key}" if len(node) <= 50 else f"{path}.*")
        elif isinstance(node, list):
            found[path + "[]"] = max(found.get(path + "[]", 0), len(node))
            for child in node[:3]:
                walk(child, path + "[]")

    walk(value, "")
    return dict(sorted(found.items(), key=lambda kv: -kv[1])[:12])


storage, years, out = Path(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
config = load_config(env={"WS_SCENARIO_STORAGE": str(storage)})
# The simulator joins this onto its own root, so a relative path would write into the repository.
used = (config.root / config.simulation["storage"]).resolve()
assert storage.is_absolute() and used == storage.resolve() and "scratchpad" in used.parts, used
print("storage", used, flush=True)
model = build_world_model(config)
base = private_mib()
manager = ScenarioManager(model)
rows, result = [], {"years": years, "modelMiB": base, "rows": []}
save = storage / SCENARIO / "scenario.json"


def record(year, step_s):
    row = {"year": year, "privateMiB": private_mib(), "saveMiB": round(save.stat().st_size / 2**20, 3),
           "secondsPerYear": round(step_s, 2)}
    result["rows"].append(row)
    out.write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(json.dumps(row), flush=True)
    return row


record(0, 0)
for year in range(1, years + 1):
    started = time.perf_counter()
    manager.step(SCENARIO, YEAR)
    took = time.perf_counter() - started
    if year % 5 == 0 and record(year, took)["privateMiB"] > MAX_PRIVATE_MIB:
        result["stopped"] = "private memory limit"
        break

raw = json.loads(save.read_text(encoding="utf-8"))
result["largestLists"] = sizes(raw)
before = {row["id"]: row for row in manager.statuses()}[SCENARIO]
started = time.perf_counter()
again = ScenarioManager(model)
after = {row["id"]: row for row in again.statuses()}[SCENARIO]
result["reload"] = {"seconds": round(time.perf_counter() - started, 2), "bothManagersMiB": private_mib(),
                    "statusKeys": sorted(after),
                    "checksumMatches": before.get("checksum") is not None and before.get("checksum") == after.get("checksum"),
                    "day": [before.get("day"), after.get("day")]}
out.write_text(json.dumps(result, indent=1), encoding="utf-8")
print(json.dumps({"reload": result["reload"], "largestLists": result["largestLists"]}), flush=True)
