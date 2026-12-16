from collections import Counter
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app import games
from app.models import Candidate, GameEntry, Link, PublishedGame, User, Word
from app.review import publish

from .conftest import RECENT_GAMES
from .test_auth import sign_in
from .test_studio import API, add_category, add_words, ok, studio  # noqa: F401


@pytest.fixture
def filled(studio):  # noqa: F811
    for i in range(8):
        category = add_category(studio, f"c{i}", is_topical=i % 2 == 0, difficulty=i % 4)
        add_words(studio, category, *[f"w{i}-{j}" for j in range(6)], f"w{(i + 1) % 8}-0")
    return studio


@pytest.fixture
def reviewer_two(app, mailer, music_db, filled):
    """Another contributor, in their own browser."""
    client = TestClient(app, base_url=str(filled.base_url))
    sign_in(client, mailer, "second@example.com")
    music_db.execute(update(User).values(role="contributor"))
    music_db.commit()
    return client


def next_game(client):
    return ok(client.post(f"{API}/candidates/next"))


def generate(client, db, count):
    """Makes games one after another, rejecting each so the next can be made."""
    for _ in range(count):
        made = next_game(client)
        assert made["candidate_id"], made
        db.execute(
            update(Candidate).where(Candidate.id == made["candidate_id"]).values(status="rejected")
        )
        db.commit()


def candidates(db):
    db.rollback()
    return [{"id": c.id, "game": c.game} for c in db.scalars(select(Candidate)).all()]


def meanings(candidate):
    return set(games.meanings(candidate["game"]))


def test_next_game_is_made_once_and_kept_until_decided(filled, music_db):
    first = next_game(filled)
    assert first["candidate_id"] and first["problem"] is None
    assert next_game(filled) == first
    [saved] = candidates(music_db)
    assert len(games.word_ids(saved["game"])) == 16

    music_db.execute(update(Candidate).values(status="rejected"))
    music_db.commit()
    assert next_game(filled)["candidate_id"] != first["candidate_id"]


def waiting(client):
    return ok(client.get(f"{API}/candidates/waiting"))["candidate_id"]


def test_waiting_game_only_looks(filled, music_db):
    assert waiting(filled) is None
    assert candidates(music_db) == []
    made = next_game(filled)["candidate_id"]
    assert waiting(filled) == made
    music_db.execute(update(Candidate).values(status="rejected"))
    music_db.commit()
    assert waiting(filled) is None


def test_reviewers_get_games_that_share_no_meaning(filled, reviewer_two, music_db):
    mine, theirs = next_game(filled), next_game(reviewer_two)
    assert mine["candidate_id"] != theirs["candidate_id"]
    a, b = candidates(music_db)
    assert not meanings(a) & meanings(b)
    assert waiting(reviewer_two) == theirs["candidate_id"]


def test_rejected_meanings_are_free_again(filled, music_db):
    next_game(filled)
    history = games.load_history(music_db, RECENT_GAMES)
    [saved] = candidates(music_db)
    assert all(history.is_blocked(w, c) for w, c in meanings(saved))

    music_db.execute(update(Candidate).values(status="rejected"))
    music_db.commit()
    history = games.load_history(music_db, RECENT_GAMES)
    assert not any(history.is_blocked(w, c) for w, c in meanings(saved))


def test_candidates_record_when_each_meaning_was_auditioned(filled, music_db):
    made = next_game(filled)
    music_db.rollback()
    candidate = music_db.get_one(Candidate, made["candidate_id"])
    used = {w["link_id"] for g in candidate.game["groups"] for w in g["words"]}
    links = music_db.scalars(select(Link)).all()
    # And the meanings of hinges: categories outside the game that 2 or more of its words fit
    board = games.word_ids(candidate.game)
    answers = {g["category_id"] for g in candidate.game["groups"]}
    fits = Counter(x.category_id for x in links if x.word_id in board)
    hinges = {c for c, n in fits.items() if n >= 2 and c not in answers}
    used |= {x.id for x in links if x.word_id in board and x.category_id in hinges}
    assert {x.id: x.last_auditioned_at for x in links if x.id in used} == dict.fromkeys(
        used, candidate.created_at
    )
    assert all(x.last_auditioned_at is None for x in links if x.id not in used)


def test_empty_graph_explains_itself(studio):  # noqa: F811
    made = next_game(studio)
    assert made["candidate_id"] is None
    assert "There are 0" in made["problem"]


def test_candidates_survive_edits(filled, music_db):
    generate(filled, music_db, 1)
    before = candidates(music_db)
    for group in before[0]["game"]["groups"]:
        ok(filled.delete(f"{API}/categories/{group['category_id']}"))
    assert candidates(music_db) == before


def test_deleted_items_are_not_used(filled, music_db):
    page = ok(filled.get(f"{API}/categories"))["items"]
    gone = page[0]["id"]
    ok(filled.delete(f"{API}/categories/{gone}"))
    generate(filled, music_db, 10)
    used = {g["category_id"] for c in candidates(music_db) for g in c["game"]["groups"]}
    assert used and gone not in used


def test_published_meanings_are_not_reused(filled, music_db):
    links = music_db.scalars(
        select(Link).join(Word, Word.id == Link.word_id).where(Word.text.like("w%-3"))
    ).all()
    game = PublishedGame(snapshot={}, serve_date=datetime.now(UTC).date())
    music_db.add(game)
    music_db.flush()
    for x in links:
        music_db.add(
            GameEntry(game_id=game.id, link_id=x.id, word_id=x.word_id, category_id=x.category_id)
        )
    music_db.commit()
    generate(filled, music_db, 10)
    used = {
        w["link_id"] for c in candidates(music_db) for g in c["game"]["groups"] for w in g["words"]
    }
    assert used and not used & {x.id for x in links}


def test_only_approved_games_are_known_to_be_published(filled, music_db):
    generate(filled, music_db, 1)
    pending = next_game(filled)
    rejected, waiting = (games.word_ids(c["game"]) for c in candidates(music_db))
    music_db.execute(
        update(Candidate).where(Candidate.id == pending["candidate_id"]).values(status="approved")
    )
    publish(music_db, music_db.get_one(Candidate, pending["candidate_id"]))
    music_db.commit()

    history = games.load_history(music_db, RECENT_GAMES)
    assert history.is_published(waiting)
    assert not history.is_published(rejected)
    assert not history.is_published(waiting - {min(waiting)})


def test_history_follows_the_queue(filled, music_db):
    """Scheduled games by date, then unscheduled ones in order of approval,
    then games waiting for review. The new game goes after them all."""
    links = music_db.scalars(select(Link).order_by(Link.id).limit(4)).all()
    later, sooner, unscheduled, pending = ((x.word_id, x.category_id) for x in links)
    today = datetime.now(UTC).date()
    for link, day in zip(
        links[:3], (today + timedelta(days=5), today + timedelta(days=1), None), strict=True
    ):
        game = PublishedGame(snapshot={}, serve_date=day)
        music_db.add(game)
        music_db.flush()
        music_db.add(
            GameEntry(
                game_id=game.id,
                link_id=link.id,
                word_id=link.word_id,
                category_id=link.category_id,
            )
        )
    words = [{"word_id": pending[0], "link_id": links[3].id, "text": "x"}]
    game = {"groups": [{"category_id": pending[1], "name": "x", "words": words}]}
    music_db.add(Candidate(game=game, algorithm="sampling-v1"))
    music_db.commit()

    def blocked(recent):
        history = games.load_history(music_db, recent)
        meanings = (sooner, later, unscheduled, pending)
        return [name for name, m in zip("SLUP", meanings, strict=True) if history.is_blocked(*m)]

    assert blocked(1) == ["P"]
    assert blocked(2) == ["U", "P"]
    assert blocked(3) == ["L", "U", "P"]
    assert blocked(4) == ["S", "L", "U", "P"]
    assert blocked(0) == []


def test_suggestions(studio):  # noqa: F811
    add_words(studio, add_category(studio, "nearly"), "a", "b", "c")
    add_words(studio, add_category(studio, "alone"), "d", "e", "f", "g")
    found = ok(studio.get(f"{API}/suggestions"))
    assert [c["name"] for c in found["almost_usable"]] == ["nearly"]
    assert [c["name"] for c in found["isolated"]] == ["alone"]
