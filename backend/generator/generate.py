"""What every generation algorithm produces, and the scoring they share."""

from collections import Counter
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import Any

from .graph import GROUP_SIZE, GROUPS, Category, Graph, Link
from .history import History


@dataclass(frozen=True)
class Group:
    category: Category
    links: tuple[Link, ...]
    difficulty: int


@dataclass(frozen=True)
class Game:
    groups: tuple[Group, ...]
    scores: dict[str, float]
    decoys: dict[int, list[int]]  # word -> the other groups' categories it fits
    red_herrings: dict[int, list[int]]  # category that isn't in the game -> words that fit it

    @property
    def score(self) -> float:
        return round(sum(self.scores.values()), 1)

    @property
    def word_ids(self) -> frozenset[int]:
        return frozenset(link.word_id for g in self.groups for link in g.links)


@dataclass(frozen=True)
class Result:
    games: list[Game]
    stats: dict[str, int]
    problem: str | None  # why there are no games, for contributors to act on


def available_links(graph: Graph, history: History) -> dict[int, list[Link]]:
    """The links of each usable category that weren't served too recently."""
    pools = {}
    for category in graph.usable():
        links = [
            link
            for link in graph.by_category[category]
            if not history.is_blocked(link.word_id, category)
        ]
        if len(links) >= GROUP_SIZE:
            pools[category] = links
    return pools


def why_impossible(graph: Graph, pools: dict[int, list[Link]]) -> str | None:
    usable = len(graph.usable())
    if usable < GROUPS:
        return (
            f"Games need {GROUPS} categories with at least {GROUP_SIZE} words. There are {usable}."
        )
    if len(pools) < GROUPS:
        return "Too many words were served recently. Add more words, or wait."
    if not any(graph.categories[c].is_topical for c in pools):
        return f"Games need a topical category with at least {GROUP_SIZE} available words."
    return None


def evaluate(graph: Graph, history: History, picked: dict[int, list[Link]]) -> Game:
    """Scores a game out of 100."""
    groups = [
        Group(
            category=graph.categories[c],
            links=tuple(links),
            # A group is as hard as its hardest word
            difficulty=max(graph.difficulty(link) for link in links),
        )
        for c, links in picked.items()
    ]
    groups.sort(key=lambda g: (g.difficulty, g.category.difficulty, g.category.id))

    decoys: dict[int, list[int]] = {}
    fits: dict[int, list[int]] = {}
    for category, links in picked.items():
        for link in links:
            for other in sorted(graph.categories_of[link.word_id] - {category}):
                if other in picked:
                    decoys.setdefault(link.word_id, []).append(other)
                else:
                    fits.setdefault(other, []).append(link.word_id)
    # Three words that seem to belong together, but have no fourth group to form
    red_herrings = {c: words for c, words in fits.items() if len(words) >= GROUP_SIZE - 1}

    topical = sum(g.category.is_topical for g in groups)
    links = [link for links in picked.values() for link in links]
    staleness = (
        sum(history.link_penalty(link.word_id, link.category_id) for link in links) / len(links)
        + sum(history.category_penalty(c) for c in picked) / len(picked)
    ) / 2
    scores = {
        "decoys": 6.0 * min(5, len(decoys)),
        "red_herrings": 10.0 * min(2, len(red_herrings)),
        "difficulty": 5.0 * len({g.difficulty for g in groups}),
        "topical_mix": 15.0 if topical == GROUPS // 2 else 8.0,
        "freshness": round(15.0 * (1 - staleness), 1),
    }
    return Game(tuple(groups), scores, decoys, red_herrings)


def featured(graph: Graph, groups: Mapping[int, Collection[int]]) -> list[Link]:
    """The links a board features, given each group's category and words: each
    word in its group, and the words of each hinge, a category outside the game
    that 2 or more of them fit. A category that only 1 word fits isn't featured."""
    links = [graph.link_of[w, c] for c, words in groups.items() for w in words]
    board = [w for words in groups.values() for w in words]
    fits = Counter(c for w in board for c in graph.categories_of[w] if c not in groups)
    hinges = {c for c, n in fits.items() if n >= 2}
    links += [graph.link_of[w, c] for w in board for c in graph.categories_of[w] & hinges]
    return links


def to_json(graph: Graph, game: Game) -> dict[str, Any]:
    """A self-contained copy of the game, unaffected by later edits. It's the
    same whatever algorithm made the game, so it holds only the game itself."""
    return {
        "groups": [
            {
                "category_id": g.category.id,
                "name": g.category.name,
                "difficulty": g.difficulty,
                "is_topical": g.category.is_topical,
                "words": [
                    {"word_id": x.word_id, "link_id": x.id, "text": graph.words[x.word_id]}
                    for x in g.links
                ],
            }
            for g in game.groups
        ],
    }
