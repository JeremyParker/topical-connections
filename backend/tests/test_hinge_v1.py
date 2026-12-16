import random
import time
from datetime import UTC, datetime

import pytest

from generator.algorithms.hinge_v1 import MAX_ATTEMPTS, generate
from generator.graph import Graph, Link
from generator.history import History, Use

from .test_generator import (
    BOARD,
    FRESH,
    RECENT,
    A,
    B,
    C,
    D,
    brute_force,
    ids,
    make_graph,
    synthetic,
)

LONG_AGO = datetime(2026, 1, 1, tzinfo=UTC)
RECENTLY = datetime(2026, 12, 1, tzinfo=UTC)


def with_stamps(graph, stamp):
    """The graph, with each link last featured at stamp(word, category name)."""
    links = [
        Link(
            x.id,
            x.word_id,
            x.category_id,
            x.difficulty_override,
            stamp(graph.words[x.word_id], graph.categories[x.category_id].name),
        )
        for x in graph.links
    ]
    return Graph(graph.words, graph.categories, links)


def fits(graph, game):
    """How many of the game's words each category fits, by name."""
    board = game.word_ids
    return {
        c.name: len({w for w in board if c.id in graph.categories_of[w]})
        for c in graph.categories.values()
    }


def names(game):
    return sorted(g.category.name for g in game.groups)


@pytest.mark.parametrize("seed", range(30))
def test_every_board_has_a_single_solution(seed):
    rng = random.Random(seed)
    graph = synthetic(rng)
    graph = with_stamps(graph, lambda word, category: rng.choice([None, LONG_AGO, RECENTLY]))
    result = generate(graph, FRESH, 3, rng=rng)
    assert result.games
    for game in result.games:
        answers = {g.category.id: {x.word_id for x in g.links} for g in game.groups}
        board = game.word_ids
        for c in graph.categories:
            on_board = {w for w in board if c in graph.categories_of[w]}
            if c in answers:
                assert on_board == answers[c] and graph.categories[c].is_topical
            else:
                assert len(on_board) <= 3
        assert len(brute_force(graph, board)) == 1


@pytest.mark.parametrize("seed", range(10))
def test_prefers_categories_featured_longest_ago(seed):
    times = {"B1": LONG_AGO, "E1": RECENTLY}
    graph = make_graph(A1=A, B1=B, C1=C, D1=D, E1="e1 e2 e3 e4")
    graph = with_stamps(graph, lambda word, category: times.get(category))
    [game] = generate(graph, FRESH, 1, rng=random.Random(seed)).games
    # Never featured counts as longest ago
    assert names(game) == ["A1", "B1", "C1", "D1"]


@pytest.mark.parametrize("seed", range(10))
def test_prefers_words_featured_longest_ago(seed):
    """A word is as new as its newest meaning, in any category."""
    recent = {("a2", "A1"), ("a1", "other")}
    graph = make_graph(A1=f"{A} a5 a6", B1=B, C1=C, D1=D, other="a1 z1")
    graph = with_stamps(graph, lambda w, c: RECENTLY if (w, c) in recent else None)
    [game] = generate(graph, FRESH, 1, rng=random.Random(seed)).games
    [a] = [g for g in game.groups if g.category.name == "A1"]
    assert {x.word_id for x in a.links} == set(ids(graph, "a3 a4 a5 a6"))


@pytest.mark.parametrize("seed", range(10))
def test_hinges_chain_the_groups(seed):
    graph = make_graph(A1=A, B1=B, C1=C, D1=D, x="a1 b1", y="b2 c1", z="c2 d1")
    result = generate(graph, FRESH, 1, rng=random.Random(seed))
    [game] = result.games
    assert names(game) == ["A1", "B1", "C1", "D1"]
    assert {name: n for name, n in fits(graph, game).items() if name.islower()} == {
        "x": 2,
        "y": 2,
        "z": 2,
    }
    assert result.stats["hinges"] == 3 and "plain_groups" not in result.stats


def test_a_hinge_never_fits_four_words():
    graph = make_graph(A1=A, B1=B, C1=C, D1=f"{D} d5", h="a1 b1 c1 d1")
    result = generate(graph, FRESH, 1, rng=random.Random(1))
    [game] = result.games
    assert fits(graph, game)["h"] == 3
    assert ids(graph, "d1")[0] not in game.word_ids
    assert result.stats["hinges"] == 1 and result.stats["plain_groups"] == 1


def test_blocked_meanings_are_never_answers():
    graph = synthetic(random.Random(5))
    blocked = {(x.word_id, x.category_id) for x in graph.links if x.id % 4 == 0}
    history = History([Use(w, c, 3) for w, c in blocked], RECENT)
    games = generate(graph, history, 10, rng=random.Random(1)).games
    assert games
    for game in games:
        for group in game.groups:
            assert not blocked & {(x.word_id, x.category_id) for x in group.links}


def test_never_repeats_a_published_game():
    graph = make_graph(A1=A, B1=B, C1=C, D1=D)
    history = History([], RECENT, [frozenset(ids(graph, BOARD))])
    result = generate(graph, history, 1)
    assert result.games == [] and result.stats["repeats"] == MAX_ATTEMPTS
    assert result.problem.startswith(f"No game could be made in {MAX_ATTEMPTS} tries.")


def test_dead_ends_are_explained():
    # Whichever group has x, it's in every other category, so none can be filled
    graph = make_graph(A1="x a2 a3 a4", B1="x b2 b3 b4", C1="x c2 c3 c4", D1="x d2 d3 d4")
    result = generate(graph, FRESH, 1)
    assert result.games == [] and result.stats["dead_ends"] == MAX_ATTEMPTS
    assert "Add words that link topical categories" in result.problem


def test_needs_four_topical_categories():
    graph = make_graph(A1=A, B1=B, C1=C, d=D)
    assert "Games need 4 topical categories" in generate(graph, FRESH, 1).problem
    # with 4 available words
    graph = make_graph(A1=A, B1=B, C1=C, D1=D, e="e1 e2 e3 e4")
    [d1] = ids(graph, "d1")
    history = History([Use(d1, 4, 1)], RECENT)
    assert "There are 3." in generate(graph, history, 1).problem


@pytest.mark.parametrize("seed", range(5))
def test_each_game_moves_on_to_what_is_oldest(seed):
    more = {f"{x.upper()}1": " ".join(f"{x}{i}" for i in range(1, 5)) for x in "efgh"}
    graph = make_graph(A1=A, B1=B, C1=C, D1=D, **more)
    first, second = generate(graph, FRESH, 2, rng=random.Random(seed)).games
    assert not set(names(first)) & set(names(second))


def test_ties_are_broken_at_random():
    graph = synthetic(random.Random(3))
    games = {generate(graph, FRESH, 1, rng=random.Random(s)).games[0].word_ids for s in range(5)}
    assert len(games) > 1


def test_large_graph_is_fast():
    graph = synthetic(random.Random(1), n_categories=600, n_words=3000, per_category=10)
    start = time.monotonic()
    result = generate(graph, FRESH, 20, rng=random.Random(1))
    assert len(result.games) == 20
    assert time.monotonic() - start < 3
