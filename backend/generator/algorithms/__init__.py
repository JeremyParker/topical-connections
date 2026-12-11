"""Every game-generation algorithm, by the name that candidates record.

A name, once games have been made with it, must keep meaning the same thing:
change an algorithm's behaviour by adding a new version, not by editing it.
"""

import random
from collections.abc import Collection
from typing import Protocol

from ..generate import Result
from ..graph import Graph
from ..history import History
from .sampling_v1 import SamplingV1


class Algorithm(Protocol):
    name: str

    def generate(
        self,
        graph: Graph,
        history: History,
        count: int,
        *,
        rng: random.Random | None = None,
        avoid: Collection[frozenset[int]] = (),
    ) -> Result:
        """Up to `count` games, best first, never with the exact set of words
        of any in `avoid`. With none, `problem` says why."""
        ...


def registry(*algorithms: Algorithm) -> dict[str, Algorithm]:
    by_name: dict[str, Algorithm] = {}
    for algorithm in algorithms:
        if algorithm.name in by_name:
            raise ValueError(f"Two algorithms are named {algorithm.name!r}")
        by_name[algorithm.name] = algorithm
    return by_name


ALGORITHMS = registry(SamplingV1())
DEFAULT = SamplingV1.name


def get(name: str) -> Algorithm:
    try:
        return ALGORITHMS[name]
    except KeyError:
        raise ValueError(f"Unknown generation algorithm {name!r}") from None
