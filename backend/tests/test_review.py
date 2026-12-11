from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import func, select, update

from app.games import load_history, meanings
from app.models import Candidate, GameEntry, Link, PublishedGame, ReviewPlay, User

from .conftest import RECENT_GAMES
from .test_games import filled, next_game, reviewer_two  # noqa: F401
from .test_studio import API, add_words, ok, studio  # noqa: F401


@pytest.fixture
def game(filled, music_db):  # noqa: F811
    made = next_game(filled)
    music_db.rollback()
    return music_db.get_one(Candidate, made["candidate_id"])


def ids(group):
    return [w["word_id"] for w in group["words"]]


def url(game, action=""):
    return f"{API}/candidates/{game.id}{action}"


def record(client, game, guesses, gave_up=False):
    return client.post(url(game, "/play"), json={"guesses": guesses, "gave_up": gave_up})


def give_up(client, game):
    return ok(record(client, game, [], gave_up=True))


def decide(client, game, verdict="approve", **extra):
    return client.post(url(game, "/review"), json={"verdict": verdict, **extra})


def wrong_guesses(game):
    """Different guesses that each have two words from one group."""
    a, b, c, d = (ids(g) for g in game.game["groups"])
    return [a[:2] + x for x in (b[:2], b[2:], c[:2], c[2:], d[:2])]


def approve(client, db, count):
    """Makes and approves games one at a time, returning their published ids."""
    for _ in range(count):
        made = next_game(client)
        db.rollback()
        game = db.get_one(Candidate, made["candidate_id"])
        give_up(client, game)
        assert decide(client, game).is_success
    return list(db.scalars(select(PublishedGame.id).order_by(PublishedGame.id)))


# --- playing ---


def winning(game):
    return [ids(g)[::-1] for g in game.game["groups"]]


def test_groups_are_sent_but_the_score_only_once_played(filled, game):  # noqa: F811
    shown = ok(filled.get(url(game)))
    groups = sorted(sorted(g["word_ids"]) for g in shown["groups"])
    assert groups == sorted(sorted(ids(g)) for g in game.game["groups"])
    assert sorted(g["color"] for g in shown["groups"]) == [0, 1, 2, 3]
    assert all(g["examples"] == [None] * 4 for g in shown["groups"])
    assert shown["play"] is None and shown["answers"] is None
    assert {w["word_id"] for w in shown["board"]} == {w for g in groups for w in g}
    assert ok(filled.get(f"{API}/candidates"))["items"][0]["play"] == "not_started"


def test_examples_are_current(filled, game, music_db):  # noqa: F811
    word = game.game["groups"][0]["words"][0]
    music_db.execute(
        update(Link).where(Link.id == word["link_id"]).values(example_sentence="Like this.")
    )
    music_db.commit()
    shown = ok(filled.get(url(game)))
    pairs = (zip(g["word_ids"], g["examples"], strict=True) for g in shown["groups"])
    assert dict(p for group in pairs for p in group)[word["word_id"]] == "Like this."


def test_winning(filled, game):  # noqa: F811
    state = ok(record(filled, game, winning(game)))
    assert state["play"] == {"guesses": [sorted(g) for g in winning(game)], "gave_up": False}
    assert state["answers"]["game"]["groups"] == game.game["groups"]
    assert state["answers"]["problems"] == []
    assert ok(filled.get(f"{API}/candidates"))["items"][0]["play"] == "finished"


def test_losing_needs_every_mistake(filled, game):  # noqa: F811
    wrong = wrong_guesses(game)
    assert record(filled, game, wrong[:3]).status_code == 422
    assert ok(record(filled, game, wrong[:4]))["answers"] is not None


def test_bad_plays_are_refused(filled, game):  # noqa: F811
    a, b, *_ = (ids(g) for g in game.game["groups"])
    for guesses in (
        [a[:3] + a[:1]],  # a word twice
        [a[:3] + [10**6]],  # not on the board
        [a[:3]],  # too few
        [a[:3] + b[:1], b[:1] + a[:3]],  # a repeat
        [a, a[:1] + b[:3]],  # a word already in a group
    ):
        assert record(filled, game, guesses, gave_up=True).status_code == 422, guesses
    assert ok(filled.get(url(game)))["play"] is None


def test_the_first_result_stands(filled, game, music_db):  # noqa: F811
    with ThreadPoolExecutor(4) as pool:
        plays = pool.map(lambda _: record(filled, game, [], gave_up=True), range(4))
        assert [r.status_code for r in plays] == [200] * 4
    assert ok(record(filled, game, winning(game)))["play"]["gave_up"]
    assert music_db.scalars(select(ReviewPlay)).one().gave_up


# --- verdicts ---


def test_must_play_before_reviewing(filled, game):  # noqa: F811
    assert decide(filled, game).status_code == 409
    give_up(filled, game)
    assert decide(filled, game).is_success


def test_approving_queues_the_game(filled, game, music_db):  # noqa: F811
    give_up(filled, game)
    state = ok(decide(filled, game, feedback=" Good "))
    assert state["status"] == "approved"
    assert state["answers"]["reviews"][0]["feedback"] == "Good"
    published = music_db.scalars(select(PublishedGame)).one()
    assert published.serve_date is None
    assert published.snapshot["groups"] == game.game["groups"]
    entries = music_db.scalars(select(GameEntry)).all()
    assert {(e.link_id, e.category_id) for e in entries} == {
        (w["link_id"], g["category_id"]) for g in game.game["groups"] for w in g["words"]
    }
    assert decide(filled, game, "reject").status_code == 409


def test_parallel_approvals_publish_once(filled, game, music_db):  # noqa: F811
    give_up(filled, game)
    with ThreadPoolExecutor(4) as pool:
        codes = [r.status_code for r in pool.map(lambda _: decide(filled, game), range(4))]
    assert sorted(codes) == [200, 409, 409, 409]
    assert music_db.scalar(select(func.count()).select_from(PublishedGame)) == 1


def test_missing_link_found_in_review_blocks_approval(filled, game):  # noqa: F811
    """Adding links that allow a second solution makes the game unusable."""
    give_up(filled, game)
    first, second = game.game["groups"][:2]
    # Swapping these two words gives another solution
    add_words(filled, first["category_id"], second["words"][0]["text"])
    add_words(filled, second["category_id"], first["words"][0]["text"])
    problems = ok(filled.get(url(game)))["answers"]["problems"]
    assert len(problems) == 1 and "another solution" in problems[0]
    response = decide(filled, game)
    assert response.status_code == 409 and "another solution" in response.json()["detail"]
    assert decide(filled, game, "reject").is_success


def test_deleted_link_blocks_approval(filled, game):  # noqa: F811
    give_up(filled, game)
    ok(filled.delete(f"{API}/links/{game.game['groups'][0]['words'][0]['link_id']}"))
    assert "is no longer in" in decide(filled, game).json()["detail"]


def test_restored_link_allows_approval_and_records_usage(filled, game, music_db):  # noqa: F811
    give_up(filled, game)
    group = game.game["groups"][0]
    word = group["words"][0]
    ok(filled.delete(f"{API}/links/{word['link_id']}"))
    assert "is no longer in" in decide(filled, game).json()["detail"]
    add_words(filled, group["category_id"], word["text"])
    assert decide(filled, game).is_success
    music_db.rollback()
    entries = music_db.scalars(select(GameEntry)).all()
    assert word["link_id"] in {e.link_id for e in entries}
    history = load_history(music_db, RECENT_GAMES)
    assert all(history.is_blocked(e.word_id, e.category_id) for e in entries)


def test_renames_after_generation_dont_change_the_game(filled, game, music_db):  # noqa: F811
    give_up(filled, game)
    group = game.game["groups"][0]
    ok(filled.patch(f"{API}/categories/{group['category_id']}", json={"name": "renamed"}))
    assert decide(filled, game).is_success
    snapshot = music_db.scalars(select(PublishedGame)).one().snapshot
    assert snapshot["groups"][0]["name"] == group["name"]


def test_verdicts_are_validated(filled, game):  # noqa: F811
    give_up(filled, game)
    assert decide(filled, game, "maybe").status_code == 422
    assert filled.get(f"{API}/candidates/999").status_code == 404


# --- the queue ---


@pytest.fixture
def admin(filled, music_db):  # noqa: F811
    music_db.execute(update(User).values(role="admin"))
    music_db.commit()
    return filled


def queue(client):
    return [g["id"] for g in ok(client.get(f"{API}/queue"))]


def test_queue_is_in_order_of_approval(admin, music_db):
    a, b = approve(admin, music_db, 2)
    assert queue(admin) == [a, b]
    assert ok(admin.get(f"{API}/queue"))[0]["game"]["groups"]


def test_rejecting_from_the_queue_frees_its_meanings(admin, game, music_db):
    give_up(admin, game)
    ok(decide(admin, game))
    published = music_db.scalar(select(PublishedGame.id))
    ok(admin.delete(f"{API}/queue/{published}"))
    state = ok(admin.get(url(game)))
    assert state["status"] == "rejected"
    assert [r["verdict"] for r in state["answers"]["reviews"]] == ["reject"]
    assert queue(admin) == []
    assert music_db.scalar(select(func.count()).select_from(GameEntry)) == 0
    history = load_history(music_db, RECENT_GAMES)
    assert not any(history.is_blocked(*m) for m in meanings(game.game))
    assert admin.delete(f"{API}/queue/{published}").status_code == 404


def test_served_games_cant_be_rejected(admin, music_db):
    a, b = approve(admin, music_db, 2)
    ok(admin.get("/games/today"))
    assert admin.delete(f"{API}/queue/{a}").status_code == 409
    assert queue(admin) == [b]
