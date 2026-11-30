"""Which values change when a never-stepped scenario is reloaded? Counts type changes (2 vs 2.0) per path shape."""
import asyncio
import collections
import re
import tempfile
from pathlib import Path

import world_sim
from world_sim.config import load_config
from world_sim.simulation.manager import ScenarioManager
from world_sim.world.model import build_world_model


def walk(a, b, path=""):
    if type(a) is not type(b) and not (isinstance(a, dict) and isinstance(b, dict)):
        yield path, a, b
    elif isinstance(a, dict):
        for k in a.keys() | b.keys():
            yield from walk(a.get(k), b.get(k), f"{path}.{k}")
    elif isinstance(a, list):
        if len(a) != len(b):
            yield path + "#len", len(a), len(b)
        for i, (x, y) in enumerate(zip(a, b)):
            yield from walk(x, y, f"{path}[{i}]")
    elif a != b:
        yield path, a, b


print("code:", Path(world_sim.__file__).parent)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    model = build_world_model(load_config(env={"WS_SCENARIO_STORAGE": tmp}))
    a = ScenarioManager(model)
    for days in (0, 30, 60, 360):
        if days:
            a.step("baseline-pilot", days)
        b = ScenarioManager(model)
        x, y = a.session("baseline-pilot"), b.session("baseline-pilot")
        shapes = collections.Counter()
        sample = {}
        for path, u, v in walk(x.state.model_dump(), y.state.model_dump()):
            shape = re.sub(r"\[\d+\]", "[]", path)
            shapes[shape] += 1
            sample.setdefault(shape, (path, u, v))
        print("after step", days, "checksum equal:", x.checksum == y.checksum, "replay after reload:",
              asyncio.run(b.replay("baseline-pilot"))["matches"])
        for shape, n in shapes.most_common(6):
            print("   ", n, shape, sample[shape])
