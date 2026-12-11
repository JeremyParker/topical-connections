"""Samples random games from the graph and keeps the best."""

import random
import time
from collections import Counter
from collections.abc import Collection

from ..generate import Game, Result, available_links, evaluate, why_impossible
from ..graph import GROUP_SIZE, GROUPS, Graph, Link
from ..history import History
from ..solver import solutions

WORD_TRIES = 8  # attempts at choosing words for each set of categories
POOL_PER_GAME = 20  # games to find for each one wanted, to have a choice


class SamplingV1:
    name = "sampling-v1"

    def generate(
        self,
        graph: Graph,
        history: History,
        count: int,
        *,
        rng: random.Random | None = None,
        avoid: Collection[frozenset[int]] = (),
    ) -> Result:
        return generate(graph, history, count, rng=rng, avoid=avoid)


def generate(
    graph: Graph,
    history: History,
    count: int,
    *,
    rng: random.Random | None = None,
    avoid: Collection[frozenset[int]] = (),
    seconds: float = 3.0,
    max_attempts: int = 20_000,
) -> Result:
    """Returns up to `count` varied games, best first, never repeating the exact
    set of words of any in `avoid`."""
    rng = rng or random.Random()
    stats: Counter[str] = Counter()
    pools = available_links(graph, history)
    if problem := why_impossible(graph, pools):
        return Result([], dict(stats), problem)

    seen = set(avoid)
    pool: list[Game] = []
    deadline = time.monotonic() + seconds
    while (
        len(pool) < count * POOL_PER_GAME
        and stats["attempts"] < max_attempts
        and time.monotonic() < deadline
    ):
        stats["attempts"] += 1
        categories = pick_categories(graph, history, pools, rng)
        if categories is None:
            stats["no_matching_categories"] += 1
            continue
        for _ in range(WORD_TRIES):
            picked = pick_words(graph, history, pools, categories, rng)
            if picked is None:
                stats["not_enough_words"] += 1
                continue
            words = frozenset(link.word_id for links in picked.values() for link in links)
            if words in seen:
                stats["repeats"] += 1
                continue
            if len(solutions(graph, words)) != 1:
                stats["ambiguous"] += 1
                continue
            seen.add(words)
            pool.append(evaluate(graph, history, picked))
            break

    stats["valid_games"] = len(pool)
    problem = None
    if not pool:
        problem = "Every game tried was ambiguous, a repeat, or short of words. " + (
            "Try adding more words to categories, and more categories."
        )
    return Result(choose_varied(pool, count), dict(stats), problem)


def pick_categories(
    graph: Graph, history: History, pools: dict[int, list[Link]], rng: random.Random
) -> list[int] | None:
    """Favors categories that share words, so that the groups overlap."""
    chosen: list[int] = []
    while len(chosen) < GROUPS:
        options = [c for c in pools if c not in chosen]
        kinds = {graph.categories[c].is_topical for c in chosen}
        if len(chosen) == GROUPS - 1 and len(kinds) == 1:
            # Every game mixes topical and non-topical
            options = [c for c in options if graph.categories[c].is_topical not in kinds]
        if not options:
            return None

        levels = {graph.categories[c].difficulty for c in chosen}
        weights = []
        for c in options:
            if chosen:
                overlap = sum(min(3, graph.shared[c][other]) for other in chosen)
            else:
                overlap = min(5, len(graph.shared[c]))
            weight = 0.3 + overlap
            if graph.categories[c].difficulty not in levels:
                weight *= 1.5
            weights.append(weight * (1.05 - history.category_penalty(c)))
        chosen.append(rng.choices(options, weights)[0])
    return chosen


def pick_words(
    graph: Graph,
    history: History,
    pools: dict[int, list[Link]],
    categories: list[int],
    rng: random.Random,
) -> dict[int, list[Link]] | None:
    """Favors words that also fit other categories, especially in this game."""
    picked: dict[int, list[Link]] = {}
    used: set[int] = set()
    # Categories with the least choice go first
    for category in sorted(categories, key=lambda c: len(pools[c])):
        options = [link for link in pools[category] if link.word_id not in used]
        if len(options) < GROUP_SIZE:
            return None
        picked[category] = []
        for _ in range(GROUP_SIZE):
            weights = []
            for link in options:
                others = graph.categories_of[link.word_id] - {category}
                in_game = len(others.intersection(categories))
                weight = 1 + 2 * in_game + 0.5 * min(3, len(others))
                weights.append(weight * (1.05 - history.link_penalty(link.word_id, category)))
            link = rng.choices(options, weights)[0]
            options.remove(link)
            used.add(link.word_id)
            picked[category].append(link)
    return picked


def choose_varied(pool: list[Game], count: int) -> list[Game]:
    """Takes the best game, then repeatedly the best that isn't too like those taken."""
    remaining = sorted(pool, key=lambda g: g.score, reverse=True)
    most_alike = [0] * len(remaining)
    chosen: list[Game] = []
    while remaining and len(chosen) < count:
        best = max(range(len(remaining)), key=lambda i: remaining[i].score - 4 * most_alike[i])
        game = remaining.pop(best)
        most_alike.pop(best)
        chosen.append(game)
        for i, other in enumerate(remaining):
            most_alike[i] = max(most_alike[i], len(game.word_ids & other.word_ids))
    return sorted(chosen, key=lambda g: g.score, reverse=True)
