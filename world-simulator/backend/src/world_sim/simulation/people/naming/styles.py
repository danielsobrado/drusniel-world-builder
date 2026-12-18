"""
Each ancestry's way of naming, from `config/names.yaml` as frozen in the scenario's people rules (`naming`): given
names by sex from the ancestry's own chain, family names by its `family.kind`.
"""

import json
import random
from functools import lru_cache
from typing import Any

from ...economy.names import NameGenerator
from ..contracts import AncestryNames
from .markov import MarkovNames

SEXES = ("female", "male")


def style_of(naming: dict[str, Any], ancestry: str) -> dict[str, Any]:
    """The ancestry's style with `like` followed; an ancestry without one is named as humans are."""
    styles, seen = naming["styles"], set()
    key = ancestry if ancestry in styles else "human"
    while "like" in styles[key] and key not in seen:
        seen.add(key)
        key = styles[key]["like"]
    return styles[key]


def _rejects(naming: dict[str, Any], style: dict[str, Any], part: dict[str, Any] | None = None) -> list[str]:
    own = [*(style.get("reject") or []), *((part or {}).get("reject") or [])]
    return own if style.get("skipDefaultReject") else [*naming.get("reject", []), *own]


@lru_cache(maxsize=256)
def _chain(spec: str) -> MarkovNames:
    s = json.loads(spec)
    return MarkovNames(s["examples"], s["orders"], s["prior"], s["length"], s["reject"])


def _chain_for(naming: dict[str, Any], examples: list[str], length: list[int], reject: list[str],
               orders: list[int] | None = None) -> MarkovNames:
    model = naming["model"]
    return _chain(json.dumps({"examples": examples, "orders": orders or model["orders"], "prior": model["prior"], "length": length,
                              "reject": reject}, sort_keys=True))


class NameBook:
    """Names for the people of one settlement: `culture` is its Azgaar culture's generator, for `family.kind: culture`."""

    def __init__(self, naming: dict[str, Any], culture: NameGenerator | None = None):
        self.naming, self.culture = naming, culture
        self.attempts = int(naming["model"]["attempts"])

    def given(self, ancestry: str, sex: str, rng: random.Random) -> str | None:
        style = style_of(self.naming, ancestry)
        chain = _chain_for(self.naming, style[sex], style.get("length", [3, 9]), _rejects(self.naming, style), style.get("orders"))
        return chain.name(rng, self.attempts)

    def family(self, ancestry: str, rng: random.Random) -> str | None:
        style = style_of(self.naming, ancestry)
        part = style["family"]
        kind, length = part["kind"], part.get("length", [4, 10])
        if kind == "culture":
            return self.culture.name(rng, length[1]) if self.culture else None
        if kind == "compound":
            for _ in range(self.attempts):
                first, second = rng.choice(part["first"]), rng.choice(part["second"])
                if first.lower() != second.lower() and first[-1].lower() != second[0].lower():
                    return (first + second).capitalize()
            return None
        chain = _chain_for(self.naming, part["examples"], length, _rejects(self.naming, style, part), style.get("orders"))
        return chain.name(rng, self.attempts)

    def _distinct(self, draw: Any, count: int) -> list[str]:
        out: dict[str, None] = {}
        for _ in range(count * 4):
            if len(out) >= count:
                break
            if name := draw():
                out.setdefault(name, None)
        return list(out)

    def pool(self, ancestry: str, rng: random.Random) -> AncestryNames:
        size = self.naming["pool"]
        return AncestryNames(**{sex: self._distinct(lambda sex=sex: self.given(ancestry, sex, rng), size[sex]) for sex in SEXES},
                             family=self._distinct(lambda: self.family(ancestry, rng), size["family"]))
