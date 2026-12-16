"""Builds each game from the meanings featured longest ago, chaining its groups
together through hinges: categories outside the game that 2 or 3 of its words
fit. Each word is only added if the board keeps a single solution, so there's
nothing to search for or score."""

import math
import random
import time
from collections import Counter
from collections.abc import Iterable

from ..generate import Game, Result, available_links, evaluate, featured, why_impossible
from ..graph import GROUP_SIZE, GROUPS, Graph, Link
from ..history import History
from ..solver import solutions

MAX_ATTEMPTS = 50
HINGE_MAX = GROUP_SIZE - 1  # with more words, a category outside the game would be a group


class HingeV1:
    name = "hinge-v1"

    def generate(
        self,
        graph: Graph,
        history: History,
        count: int,
        *,
        rng: random.Random | None = None,
    ) -> Result:
        return generate(graph, history, count, rng=rng)


def generate(
    graph: Graph,
    history: History,
    count: int,
    *,
    rng: random.Random | None = None,
    max_attempts: int = MAX_ATTEMPTS,
) -> Result:
    """Returns up to `count` games, never repeating the exact set of words of a
    published game. Every group is a topical category."""
    rng = rng or random.Random()
    stats: Counter[str] = Counter()
    pools = available_links(graph, history)
    if problem := why_impossible(graph, pools) or too_few_topical(graph, pools):
        return Result([], dict(stats), problem)

    # When each meaning was last featured. Never is older than any time.
    stamps = {(x.word_id, x.category_id): stamp(x) for x in graph.links}
    clock = max([time.time(), *stamps.values()])
    games: list[Game] = []
    while len(games) < count and stats["attempts"] < max_attempts:
        stats["attempts"] += 1
        builder = Builder(graph, pools, stamps, rng)
        board = builder.build()
        stats.update(builder.steps)
        if board is None:
            stats["dead_ends"] += 1
        elif history.is_published(frozenset(board.words)):
            stats["repeats"] += 1
        else:
            assert len(solutions(graph, board.words)) == 1, f"Ambiguous board: {board.groups}"
            picked = {c: [graph.link_of[w, c] for w in words] for c, words in board.groups.items()}
            games.append(evaluate(graph, history, picked))
        # What the attempt featured is now the newest, so that the next one differs
        clock += 1
        for link in featured(graph, builder.board.groups):
            stamps[link.word_id, link.category_id] = clock

    stats["valid_games"] = len(games)
    problem = None
    if not games:
        problem = (
            f"No game could be made in {stats['attempts']} tries. "
            "Add words that link topical categories to each other."
        )
    return Result(games, dict(stats), problem)


def stamp(link: Link) -> float:
    if link.last_auditioned_at is None:
        return -math.inf
    return link.last_auditioned_at.timestamp()


def too_few_topical(graph: Graph, pools: dict[int, list[Link]]) -> str | None:
    topical = sum(graph.categories[c].is_topical for c in pools)
    if topical < GROUPS:
        return (
            f"Games need {GROUPS} topical categories with at least {GROUP_SIZE} available words. "
            f"There are {topical}."
        )
    return None


class Board:
    """The groups placed so far, and how many of the words on the board each
    category fits."""

    def __init__(self, graph: Graph):
        self.graph = graph
        self.groups: dict[int, list[int]] = {}
        self.words: set[int] = set()
        self.fits: Counter[int] = Counter()

    def copy(self) -> "Board":
        other = Board(self.graph)
        other.groups = {c: list(words) for c, words in self.groups.items()}
        other.words = set(self.words)
        other.fits = Counter(self.fits)
        return other

    def safe(self, word: int, category: int) -> bool:
        """Whether adding the word to the category's group keeps a single solution:
        it isn't on the board yet, it fits no other group, and no category outside
        the game would then fit 4 words."""
        if word in self.words:
            return False
        return not any(
            other in self.groups or self.fits[other] >= HINGE_MAX
            for other in self.graph.categories_of[word] - {category}
        )

    def add(self, word: int, category: int) -> None:
        self.groups.setdefault(category, []).append(word)
        self.words.add(word)
        self.fits.update(self.graph.categories_of[word])


class Builder:
    """One attempt at a board. Words and categories are tried oldest first, by
    their most recently featured link, with ties in random order."""

    def __init__(
        self,
        graph: Graph,
        pools: dict[int, list[Link]],
        stamps: dict[tuple[int, int], float],
        rng: random.Random,
    ):
        self.graph = graph
        word_last = dict.fromkeys(graph.words, -math.inf)
        category_last = dict.fromkeys(graph.categories, -math.inf)
        for (word, category), when in stamps.items():
            word_last[word] = max(word_last[word], when)
            category_last[category] = max(category_last[category], when)
        self.word_age = {w: (when, rng.random()) for w, when in word_last.items()}
        self.category_age = {c: (when, rng.random()) for c, when in category_last.items()}
        # The words that each topical category could have as its group
        self.answers = {
            c: self.oldest(x.word_id for x in links)
            for c, links in pools.items()
            if graph.categories[c].is_topical
        }
        self.board = Board(graph)
        self.steps: Counter[str] = Counter()

    def oldest(self, words: Iterable[int]) -> list[int]:
        return sorted(words, key=self.word_age.__getitem__)

    def build(self) -> Board | None:
        """The finished board, or None at a dead end."""
        while len(self.board.groups) < GROUPS:
            if self.try_hinge():
                self.steps["hinges"] += 1
            elif self.try_plain_category():
                self.steps["plain_groups"] += 1
            else:
                return None
        return self.board

    def try_hinge(self) -> bool:
        """Adds groups for words of a category outside the game, so that 2 or 3
        of its words are on the board."""
        slots = GROUPS - len(self.board.groups)
        hinges = [c for c in self.graph.categories if c not in self.board.groups]
        # Those with a word on the board first, to chain the groups together
        hinges.sort(key=lambda c: (self.board.fits[c] == 0, self.category_age[c]))
        for hinge in hinges:
            # Each group is placed before looking for the next, so none can spoil another
            board, added = self.board, 0
            for word in self.oldest(x.word_id for x in self.graph.by_category[hinge]):
                if board.fits[hinge] >= HINGE_MAX or added == slots:
                    break
                if word in board.words:
                    continue
                options = [
                    c
                    for c in self.graph.categories_of[word]
                    if c in self.answers and c != hinge and c not in board.groups
                ]
                for category in sorted(options, key=self.category_age.__getitem__):
                    if filled := self.fill(board, category, word):
                        board, added = filled, added + 1
                        break
            if added and board.fits[hinge] >= 2:
                self.board = board
                return True
        return False

    def try_plain_category(self) -> bool:
        options = [c for c in self.answers if c not in self.board.groups]
        for category in sorted(options, key=self.category_age.__getitem__):
            if filled := self.fill(self.board, category):
                self.board = filled
                return True
        return False

    def fill(self, board: Board, category: int, required: int | None = None) -> Board | None:
        """A copy of the board with a group for the category: the required word,
        then its oldest words that keep a single solution. None if it can't have
        a full group, or a word on the board already fits it."""
        if board.fits[category]:
            return None
        words = self.answers[category]
        if required is not None:
            if required not in words:
                return None
            words = [required, *(w for w in words if w != required)]
        filled = board.copy()
        for word in words:
            if filled.safe(word, category):
                filled.add(word, category)
                if len(filled.groups[category]) == GROUP_SIZE:
                    return filled
            elif word == required:
                return None
        return None
