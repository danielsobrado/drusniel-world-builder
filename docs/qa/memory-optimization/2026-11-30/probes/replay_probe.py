"""Does replay match, and does a plain restart change the future? Prints first differing paths. Uses only HEAD APIs."""
import asyncio
import sys
import tempfile
from pathlib import Path

import world_sim
from world_sim.config import load_config
from world_sim.simulation.contracts import CreateScenario
from world_sim.simulation.manager import ScenarioManager
from world_sim.simulation.replay import replay
from world_sim.world.model import build_world_model


def diff(a, b, path="", out=None):
    out = [] if out is None else out
    if len(out) >= 6:
        return out
    if isinstance(a, dict) and isinstance(b, dict):
        if list(a) != list(b) and set(a) == set(b):
            out.append(f"{path}: key order {list(a)[:4]} vs {list(b)[:4]}")
        for k in a.keys() | b.keys():
            if k not in a or k not in b:
                out.append(f"{path}.{k}: only in {'first' if k in a else 'second'}")
            else:
                diff(a[k], b[k], f"{path}.{k}", out)
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            out.append(f"{path}: length {len(a)} vs {len(b)}")
        for i, (x, y) in enumerate(zip(a, b)):
            diff(x, y, f"{path}[{i}]", out)
    elif a != b:
        out.append(f"{path}: {a!r} vs {b!r}")
    return out


print("code:", Path(world_sim.__file__).parent)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    model = build_world_model(load_config(env={"WS_SCENARIO_STORAGE": tmp}))
    m = ScenarioManager(model)
    m.create(CreateScenario(name="One"))
    for sid in ("baseline-pilot", "one"):
        m.step(sid, 60)
        r = asyncio.run(m.replay(sid))
        print(sid, "replay", r["matches"], r["state"]["matches"], r["history"]["matches"])
    s = m.session("one")
    again, _ = replay(model, s.meta, s.state.startYear, m.rules(s), s.meta.journal)
    print("replay diff:", diff(s.state.model_dump(), again.model_dump()))

    again = ScenarioManager(model)
    print("reloaded checksum equal:", again.session("one").checksum == s.checksum)
    print("reload diff:", diff(s.state.model_dump(), again.session("one").state.model_dump()))
    m.step("one", 720)
    straight = m.session("one").state.model_dump()
    # `again` still holds the day-60 state in memory, so this compares an unbroken run with a reloaded one.
    again.step("one", 720)
    print("future after reload equal:", m.session("one").checksum == again.session("one").checksum)
    print("future diff:", diff(straight, again.session("one").state.model_dump()))
