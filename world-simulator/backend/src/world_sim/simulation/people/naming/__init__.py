"""People's names by ancestry and sex: a Katz back-off Markov chain over each ancestry's examples (`config/names.yaml`)."""

import random
from typing import Any

from ..contracts import NamePool
from .markov import MarkovNames
from .styles import NameBook, style_of

__all__ = ["MarkovNames", "NameBook", "given_name", "family_name", "style_of"]


def given_name(pool: NamePool, ancestry: str, sex: str, rng: random.Random, naming: dict[str, Any] | None) -> str:
    """A given name from the settlement's pool for this ancestry and sex; one made on the spot for an ancestry the pool
    lacks (a newcomer's child); the settlement's shared list under rules frozen before names by ancestry existed."""
    names = pool.styles.get(ancestry)
    if names and getattr(names, sex):
        return rng.choice(getattr(names, sex))
    if naming and (made := NameBook(naming).given(ancestry, sex, rng)):
        return made
    return rng.choice(pool.given)


def family_name(pool: NamePool, ancestry: str, rng: random.Random) -> str:
    names = pool.styles.get(ancestry)
    return rng.choice(names.family) if names and names.family else rng.choice(pool.family)
