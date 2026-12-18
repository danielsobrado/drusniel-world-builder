"""
A letter Markov chain with Katz back-off and a Dirichlet prior, for names in the style of a set of examples.

Several chains of different order are trained on the same examples. A name is drawn one letter at a time from the
highest-order chain that has seen the current context, backing off to shorter contexts when it has not (the
simplified Katz back-off of the RogueBasin article, as in Tw1ddle/markov-namegen). The prior adds a small, equal
weight for every letter of the alphabet after a seen context, so the chain can leave its examples a little.
"""

import bisect
import random
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence

BOUNDARY = "#"


class _Chain:
    """One order: the next-letter weights after each context it has seen, as cumulative sums for sampling."""

    def __init__(self, words: Sequence[str], order: int, alphabet: Sequence[str], prior: float):
        counts: dict[str, Counter[str]] = defaultdict(Counter)
        for word in words:
            padded = BOUNDARY * order + word + BOUNDARY
            for i in range(len(padded) - order):
                counts[padded[i:i + order]][padded[i + order]] += 1
        self.order = order
        self.alphabet = list(alphabet)
        self.table: dict[str, list[float]] = {}
        for context, seen in counts.items():
            total, sums = 0.0, []
            smooth = 0.0 if context == BOUNDARY * order else prior    # a name only begins as an example begins
            for letter in self.alphabet:
                total += seen[letter] + smooth
                sums.append(total)
            self.table[context] = sums

    def draw(self, context: str, rng: random.Random) -> str | None:
        sums = self.table.get(context[-self.order:])
        if sums is None:
            return None
        return self.alphabet[bisect.bisect_right(sums, rng.random() * sums[-1])]


class MarkovNames:
    """Names in the style of `examples`: never one of them, within `length`, and matching none of `reject`."""

    def __init__(self, examples: Iterable[str], orders: Sequence[int] = (2, 1), prior: float = 0.0005,
                 length: Sequence[int] = (3, 9), reject: Iterable[str] = ()):
        words = sorted({w.strip().lower() for w in examples if w and w.strip().isalpha()})
        if not words:
            raise ValueError("a name style needs at least one example")
        alphabet = sorted({c for w in words for c in w} | {BOUNDARY})
        self.examples = frozenset(words)
        self.openings = frozenset(w[:2] for w in words)
        self.closings = frozenset(w[-2:] for w in words)
        self.chains = [_Chain(words, order, alphabet, prior) for order in sorted(set(orders), reverse=True)]
        self.top = max(orders)
        self.low, self.high = int(length[0]), int(length[1])
        self.reject = [re.compile(pattern, re.IGNORECASE) for pattern in reject]

    def _raw(self, rng: random.Random) -> str:
        out, context = "", BOUNDARY * self.top
        while len(out) <= self.high:
            letter = next((x for chain in self.chains if (x := chain.draw(context, rng)) is not None), BOUNDARY)
            if letter == BOUNDARY:
                break
            out += letter
            context = (context + letter)[-self.top:]
        return out

    def accepts(self, word: str) -> bool:
        return (self.low <= len(word) <= self.high and word not in self.examples
                and word[:2] in self.openings and word[-2:] in self.closings
                and not any(pattern.search(word) for pattern in self.reject))

    def name(self, rng: random.Random, attempts: int = 200) -> str | None:
        """One new name, or None when `attempts` draws all failed the filters."""
        for _ in range(attempts):
            word = self._raw(rng)
            if self.accepts(word):
                return word.capitalize()
        return None
