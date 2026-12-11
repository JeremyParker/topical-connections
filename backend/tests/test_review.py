from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import func, select, update

from app.games import load_history, today
from app.models import Candidate, GameEntry, Link, PublishedGame, Review, ReviewPlay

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


def test_rejecting_and_reopening(filled, game, music_db):  # noqa: F811
    assert filled.post(url(game, "/reopen")).status_code == 409
    give_up(filled, game)
    assert ok(decide(filled, game, "reject", feedback="Dull"))["status"] == "rejected"
    rejected = ok(filled.get(f"{API}/candidates", params={"status": "rejected"}))
    assert [c["id"] for c in rejected["items"]] == [game.id]
    assert ok(filled.post(url(game, "/reopen")))["status"] == "pending"
    assert decide(filled, game).is_success
    assert music_db.scalars(select(Review)).one().verdict == "approve"


def test_reopened_games_go_to_whoever_reopened_them(filled, reviewer_two, game):  # noqa: F811
    give_up(filled, game)
    ok(decide(filled, game, "reject"))
    ok(reviewer_two.post(url(game, "/reopen")))
    assert next_game(reviewer_two)["candidate_id"] == game.id
    assert ok(filled.get(f"{API}/candidates"))["items"] == []


def test_stale_reopened_game_is_spaced_out_when_scheduled(filled, game, music_db):  # noqa: F811
    """A reopened game can go stale, when another game uses one of its meanings
    meanwhile. Approval allows it, and scheduling keeps the two apart."""
    give_up(filled, game)
    ok(decide(filled, game, "reject"))
    group = game.game["groups"][0]
    word = group["words"][0]
    other = PublishedGame(snapshot={}, serve_date=day(1))
    music_db.add(other)
    music_db.flush()
    music_db.add(
        GameEntry(
            game_id=other.id,
            link_id=word["link_id"],
            word_id=word["word_id"],
            category_id=group["category_id"],
        )
    )
    music_db.commit()
    fill_days(music_db, day(2), day(3), day(4))
    ok(filled.post(url(game, "/reopen")))
    assert decide(filled, game).is_success

    music_db.rollback()
    mine = music_db.scalars(
        select(PublishedGame).where(PublishedGame.candidate_id == game.id)
    ).one()
    refused = set_date(filled, mine.id, day(0))
    assert refused.status_code == 409
    assert f"{word['text'].upper()} in {group['name'].upper()}" in refused.json()["detail"]
    ok(filled.post(f"{API}/schedule/{mine.id}/next-date"))
    # Days 1-4 are taken, and day 5 has 3 games between it and day 1
    assert dates(filled)[mine.id] == str(day(5))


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


# --- scheduling ---


def set_date(client, game_id, day):
    return client.put(
        f"{API}/schedule/{game_id}", json={"serve_date": None if day is None else str(day)}
    )


def dates(client):
    return {g["id"]: g["serve_date"] for g in ok(client.get(f"{API}/schedule"))["games"]}


@pytest.fixture
def pair(filled, music_db):  # noqa: F811
    """Two approved games, sharing exactly one meaning."""
    a, b = approve(filled, music_db, 2)
    mine = music_db.scalars(select(GameEntry).where(GameEntry.game_id == a)).first()
    shared = {
        (e.word_id, e.category_id)
        for e in music_db.scalars(select(GameEntry).where(GameEntry.game_id == a))
    }
    for entry in music_db.scalars(select(GameEntry).where(GameEntry.game_id == b)).all():
        if (entry.word_id, entry.category_id) in shared or entry.word_id == mine.word_id:
            music_db.delete(entry)
    music_db.flush()
    music_db.add(
        GameEntry(
            game_id=b,
            link_id=mine.link_id,
            word_id=mine.word_id,
            category_id=mine.category_id,
        )
    )
    music_db.commit()
    return a, b


def fill_days(db, *days):
    """Scheduled games that share nothing, to space other games apart."""
    for day in days:
        db.add(PublishedGame(snapshot={}, serve_date=day))
    db.commit()


def test_same_meaning_needs_a_gap_both_ways(filled, pair, music_db):  # noqa: F811
    a, b = pair
    base = today() + timedelta(days=100)
    assert set_date(filled, a, base).is_success
    fill_days(music_db, *(base + timedelta(days=d) for d in (-2, -1, 1, 2, 3)))

    def refused(day):
        response = set_date(filled, b, day)
        return response.status_code == 409 and "within 3 games" in response.json()["detail"]

    # Counted in games, not days: with nothing between, even months apart is too close
    for days in (-3, -60, 4 + 60):
        assert refused(base + timedelta(days=days)) == (days < 0)
    assert set_date(filled, b, base + timedelta(days=4)).is_success  # 3 games between
    assert set_date(filled, b, None).is_success
    fill_days(music_db, base - timedelta(days=5))
    assert set_date(filled, b, base - timedelta(days=10)).is_success
    # Moving the first game is checked as well
    assert set_date(filled, a, base - timedelta(days=4)).status_code == 409
    assert set_date(filled, a, base).is_success  # its own date is fine


def test_different_meaning_can_be_next_day(filled, pair, music_db):  # noqa: F811
    a, b = pair
    music_db.execute(
        GameEntry.__table__.delete().where(
            GameEntry.game_id == b,
            GameEntry.word_id.in_(select(GameEntry.word_id).where(GameEntry.game_id == a)),
        )
    )
    music_db.commit()
    base = today() + timedelta(days=5)
    assert set_date(filled, a, base).is_success
    assert set_date(filled, b, base + timedelta(days=1)).is_success


def day(n):
    return today() + timedelta(days=n)


def test_next_date_skips_taken_and_conflicting_days(filled, pair, music_db):  # noqa: F811
    a, b = pair
    fill_days(music_db, day(2), day(3), day(4))
    ok(filled.post(f"{API}/schedule/{a}/next-date"))
    ok(filled.post(f"{API}/schedule/{b}/next-date"))
    shown = dates(filled)
    # Days 2-4 are taken, and day 5 is the first with 3 games between it and day 1
    assert (shown[a], shown[b]) == (str(day(1)), str(day(5)))


def test_dates_are_checked(filled, pair):  # noqa: F811
    a, b = pair
    assert set_date(filled, a, today() - timedelta(days=1)).status_code == 409
    assert set_date(filled, a, today() + timedelta(days=1000)).status_code == 409
    assert set_date(filled, a, "soon").status_code == 422
    assert set_date(filled, 999, today()).status_code == 404
    day = today() + timedelta(days=3)
    assert set_date(filled, a, day).is_success
    assert "already a game" in set_date(filled, b, day).json()["detail"]
    assert set_date(filled, a, None).is_success
    assert set_date(filled, b, day).is_success


def test_parallel_scheduling_cant_share_a_date(filled, pair):  # noqa: F811
    day = today() + timedelta(days=3)
    with ThreadPoolExecutor(2) as pool:
        codes = [r.status_code for r in pool.map(lambda g: set_date(filled, g, day), pair)]
    assert sorted(codes) == [204, 409]


def test_served_games_cant_change(filled, pair, music_db):  # noqa: F811
    a, _ = pair
    assert set_date(filled, a, today()).is_success
    assert set_date(filled, a, today() + timedelta(days=1)).status_code == 409
    assert filled.post(f"{API}/schedule/{a}/next-date").status_code == 409
    assert filled.delete(f"{API}/schedule/{a}").status_code == 409
    for days, listed in ((7, True), (8, False)):
        music_db.execute(
            update(PublishedGame)
            .where(PublishedGame.id == a)
            .values(serve_date=today() - timedelta(days=days))
        )
        music_db.commit()
        assert (a in dates(filled)) == listed


def test_withdrawing_returns_a_game_to_review(filled, game, music_db):  # noqa: F811
    give_up(filled, game)
    ok(decide(filled, game))
    published = music_db.scalar(select(PublishedGame.id))
    ok(filled.delete(f"{API}/schedule/{published}"))
    assert ok(filled.get(url(game)))["status"] == "pending"
    assert music_db.scalar(select(func.count()).select_from(GameEntry)) == 0
    assert decide(filled, game).is_success
