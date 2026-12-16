import random
from collections import Counter

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import GeneratorConfig, Topic, load_generator, load_topics
from app.generation import (
    ExperimentSelector,
    SelectionContext,
    WeightedSelector,
    build_selector,
)
from app.main import create_app
from app.models import Candidate
from generator import algorithms
from generator.algorithms.sampling_v1 import SamplingV1
from generator.generate import Result

from .test_games import generate, next_game
from .test_studio import add_category, add_words, sign_in_as, studio  # noqa: F401


class Renamed(SamplingV1):
    def __init__(self, name):
        self.name = name


class Barren:
    name = "barren"

    def generate(self, graph, history, count, *, rng=None):
        return Result([], {}, "Barren never makes games.")


@pytest.fixture
def stubs(monkeypatch):
    for algorithm in (Renamed("stub-a"), Renamed("stub-b"), Barren()):
        monkeypatch.setitem(algorithms.ALGORITHMS, algorithm.name, algorithm)


TOPIC = Topic("music", "Music", "is music", "a@b.test", "postgresql://x", ())
CTX = SelectionContext(TOPIC, user_id=1)


def config(**weights):
    return GeneratorConfig(tuple(weights.items()))


# Configuration


def test_no_generator_table_means_the_default():
    assert load_generator("music", {}) == GeneratorConfig()
    assert GeneratorConfig().algorithms == ((algorithms.DEFAULT, 1.0),)


def test_generator_table_is_read(stubs):
    loaded = load_generator(
        "music", {"algorithms": {"sampling-v1": 3, "stub-a": 1.5}, "experiment": "exp"}
    )
    assert loaded == GeneratorConfig((("sampling-v1", 3.0), ("stub-a", 1.5)), "exp")


@pytest.mark.parametrize(
    "raw, message",
    [
        ("sampling-v1", "must be a table"),
        ({"algorithms": {}}, "at least one"),
        ({"algorithms": ["sampling-v1"]}, "at least one"),
        ({"algorithms": {"nope-v1": 1}}, "unknown generation algorithm 'nope-v1'"),
        ({"algorithms": {"sampling-v1": 0}}, "positive weight"),
        ({"algorithms": {"sampling-v1": -1}}, "positive weight"),
        ({"algorithms": {"sampling-v1": True}}, "positive weight"),
        ({"algorithms": {"sampling-v1": "1"}}, "positive weight"),
        ({"algorithms": {"sampling-v1": 1}, "experiment": ""}, "must be a name"),
        ({"experiment": "exp"}, "needs the algorithms"),
        ({"algorithms": {"sampling-v1": 1}, "algorithm": "x"}, "unknown generator settings"),
        ({"recent_games": -1}, "recent_games must be a whole number"),
        ({"recent_games": 2.5}, "recent_games must be a whole number"),
        ({"recent_games": "10"}, "recent_games must be a whole number"),
        ({"recent_games": True}, "recent_games must be a whole number"),
    ],
)
def test_bad_generator_config_stops_startup(raw, message):
    with pytest.raises(ValueError, match=message):
        load_generator("music", raw)


def test_recent_games_can_be_set_alone(stubs):
    assert load_generator("music", {"recent_games": 0}) == GeneratorConfig(recent_games=0)
    assert GeneratorConfig().recent_games == 30
    loaded = load_generator("music", {"algorithms": {"stub-a": 1}, "recent_games": 7})
    assert loaded == GeneratorConfig((("stub-a", 1.0),), None, 7)


def test_duplicate_algorithm_names_are_refused():
    with pytest.raises(ValueError, match="Two algorithms are named 'x'"):
        algorithms.registry(Renamed("x"), Renamed("x"))


# Selectors


def test_weighted_selector_follows_the_weights(stubs):
    selector = WeightedSelector(config(**{"stub-a": 3, "stub-b": 1}), random.Random(1))
    counts = Counter(selector.choose(CTX) for _ in range(4000))
    assert set(counts) == {"stub-a", "stub-b"}
    assert 2700 < counts["stub-a"] < 3300


def test_one_algorithm_is_always_chosen():
    selector = WeightedSelector(GeneratorConfig())
    assert {selector.choose(CTX) for _ in range(50)} == {algorithms.DEFAULT}


class Client:
    def __init__(self, answer):
        self.answer = answer
        self.calls = []

    def variant(self, experiment, unit_id, attributes):
        self.calls.append((experiment, unit_id, attributes))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def experiment_selector(answer):
    cfg = GeneratorConfig((("stub-a", 1.0), ("stub-b", 1.0)), "exp")
    client = Client(answer)
    fallback = WeightedSelector(GeneratorConfig((("stub-b", 1.0),)))
    return ExperimentSelector(cfg, client, fallback), client


def test_experiment_chooses(stubs):
    selector, client = experiment_selector("stub-a")
    assert selector.choose(CTX) == "stub-a"
    selector.choose(CTX)
    [(exp, unit1, attributes), (_, unit2, _)] = client.calls
    assert exp == "exp" and attributes == {"topic": "music", "user_id": "1"}
    assert unit1 != unit2  # each game is assigned separately


@pytest.mark.parametrize("answer", [None, "sampling-v1", "nope", RuntimeError("down")])
def test_experiment_falls_back_to_the_weights(stubs, answer):
    selector, _ = experiment_selector(answer)
    assert selector.choose(CTX) == "stub-b"


def test_experiment_needs_a_client(stubs):
    topic = Topic(**{**TOPIC.__dict__, "generator": GeneratorConfig((("stub-a", 1.0),), "exp")})
    assert isinstance(build_selector(topic, None), WeightedSelector)
    assert isinstance(build_selector(topic, Client("stub-a")), ExperimentSelector)


# Generating games


def fill(client):
    for i in range(8):
        category = add_category(client, f"c{i}", is_topical=i % 2 == 0, difficulty=i % 4)
        add_words(client, category, *[f"w{i}-{j}" for j in range(6)], f"w{(i + 1) % 8}-0")


@pytest.fixture
def configured(app, settings, mailer, tmp_path, stubs):
    """An app whose topics have the given generator tables, each topic signed
    in as a contributor with a graph to make games from."""
    made, sessions = [], []

    def make(**tables):
        toml = settings.topics_file.read_text()
        for slug, algorithms_ in tables.items():
            weights = ", ".join(f'"{name}" = {w}' for name, w in algorithms_.items())
            table = f"[{slug}.generator]\n"
            toml = toml.replace(table, f"{table}algorithms = {{ {weights} }}\n")
        path = tmp_path / "topics.toml"
        path.write_text(toml)
        custom = create_app(settings.model_copy(update={"topics_file": path}), mailer)
        made.append(custom)
        clients, dbs = {}, {}
        for runtime in custom.state.topics.runtimes:
            slug = runtime.topic.slug
            clients[slug] = TestClient(custom, base_url=f"https://api.test/api/{slug}")
            dbs[slug] = runtime.sessions()
            sessions.append(dbs[slug])
            sign_in_as(clients[slug], mailer, dbs[slug], "contributor")
            fill(clients[slug])
        return custom, clients, dbs

    yield make
    for db in sessions:
        db.close()
    for custom in made:
        custom.state.topics.dispose()


def recorded(db):
    db.rollback()
    return [c.algorithm for c in db.scalars(select(Candidate).order_by(Candidate.id))]


def test_candidates_record_the_default_algorithm(studio, music_db):  # noqa: F811
    fill(studio)
    next_game(studio)
    assert recorded(music_db) == ["sampling-v1"]


def test_each_topic_uses_its_own_algorithms(configured):
    custom, clients, dbs = configured(music={"stub-a": 1, "stub-b": 1}, biology={"stub-a": 1})
    custom.state.topics.for_slug("music").selector.rng = random.Random(3)
    for slug in ("music", "biology"):
        generate(clients[slug], dbs[slug], 12)
    assert set(recorded(dbs["music"])) == {"stub-a", "stub-b"}
    assert set(recorded(dbs["biology"])) == {"stub-a"}


def test_config_is_checked_at_startup(settings, tmp_path, stubs):
    table = "[music.generator]\n"
    toml = settings.topics_file.read_text().replace(
        table, f'{table}algorithms = {{ "nope" = 1 }}\n'
    )
    path = tmp_path / "topics.toml"
    path.write_text(toml)
    with pytest.raises(ValueError, match="Topic 'music': unknown generation algorithm 'nope'"):
        load_topics(settings.model_copy(update={"topics_file": path}))


def test_hinge_v1_makes_games(configured):
    _, clients, dbs = configured(music={"hinge-v1": 1})
    generate(clients["music"], dbs["music"], 5)
    assert recorded(dbs["music"]) == ["hinge-v1"] * 5


def test_an_algorithm_that_makes_nothing_falls_back_to_the_default(configured):
    _, clients, dbs = configured(music={"barren": 1})
    made = next_game(clients["music"])
    assert made["candidate_id"] and made["problem"] is None
    assert recorded(dbs["music"]) == [algorithms.DEFAULT]
