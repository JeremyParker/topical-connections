from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from app import auth
from app.daily import colored_groups
from app.games import today
from app.models import Contribution, Link, Play, PublishedGame, Session, User

from .test_auth import EMAIL, sign_in
from .test_games import filled  # noqa: F401
from .test_review import approve
from .test_studio import API, ok, studio  # noqa: F401

COOKIE = "__Host-session-music"


@pytest.fixture
def served(filled, music_db):  # noqa: F811
    """Today's game, and the next one in the queue."""
    a, b = approve(filled, music_db, 2)
    ok(filled.get("/games/today"))
    music_db.expire_all()
    return music_db.get(PublishedGame, a), music_db.get(PublishedGame, b)


@pytest.fixture
def player(app):
    return TestClient(app, base_url="https://api.test/api/music")


def groups(game):
    return [[w["word_id"] for w in g["words"]] for g in game.snapshot["groups"]]


def winning(game):
    return groups(game)


def losing(game):
    a, b, c, d = groups(game)
    return [a[:2] + x for x in (b[:2], b[2:], c[:2], c[2:])]


def record(client, game, guesses):
    return client.post("/plays", json={"game_id": game.id, "guesses": guesses})


# --- today's game ---


def test_todays_game(player, served):
    game, _ = served
    response = player.get("/games/today")
    body = ok(response)
    assert body["id"] == game.id and body["number"] == 1 and body["date"] == str(today())
    assert sorted(w["word_id"] for w in body["board"]) == sorted(sum(groups(game), []))
    assert body["board"] == ok(player.get("/games/today"))["board"]  # stable order
    assert [w["word_id"] for w in body["board"]] != sum(groups(game), [])
    assert sorted(g["color"] for g in body["groups"]) == [0, 1, 2, 3]
    assert body["max_mistakes"] == 4
    cache = response.headers["cache-control"]
    assert cache.startswith("public, max-age=")
    assert 0 < int(cache.split("=")[1]) <= 86400
    assert "set-cookie" not in response.headers
    assert response.headers["access-control-allow-origin"] == "*"
    assert all(g["examples"] == [None] * 4 for g in body["groups"])


def test_example_sentences_are_kept_as_approved(player, filled, music_db):  # noqa: F811
    music_db.execute(update(Link).where(Link.id % 2 == 0).values(example_sentence="As approved."))
    music_db.commit()
    [game_id] = approve(filled, music_db, 1)
    music_db.execute(update(Link).values(example_sentence="Changed later."))
    music_db.commit()

    snapshot = music_db.get_one(PublishedGame, game_id).snapshot
    expected = {
        w["word_id"]: "As approved." if w["link_id"] % 2 == 0 else None
        for g in snapshot["groups"]
        for w in g["words"]
    }
    served = ok(player.get("/games/today"))["groups"]
    pairs = (zip(g["word_ids"], g["examples"], strict=True) for g in served)
    assert {word: example for group in pairs for word, example in group} == expected


def test_no_game_when_the_queue_is_empty(player):
    response = player.get("/games/today")
    assert response.status_code == 404
    assert response.headers["cache-control"] == "public, max-age=60"
    assert response.headers["access-control-allow-origin"] == "*"


def test_the_first_request_of_a_day_serves_the_next_game(player, filled, music_db):  # noqa: F811
    a, b = approve(filled, music_db, 2)
    assert ok(player.get("/games/today"))["id"] == a
    assert ok(player.get("/games/today"))["id"] == a
    music_db.expire_all()
    assert music_db.get_one(PublishedGame, b).serve_date is None
    music_db.execute(
        update(PublishedGame)
        .where(PublishedGame.id == a)
        .values(serve_date=today() - timedelta(days=1))
    )
    music_db.commit()
    assert ok(player.get("/games/today"))["id"] == b


def test_parallel_requests_serve_one_game(player, filled, music_db):  # noqa: F811
    approve(filled, music_db, 2)
    with ThreadPoolExecutor(4) as pool:
        served = {ok(r)["id"] for r in pool.map(lambda _: player.get("/games/today"), range(4))}
    assert len(served) == 1
    dated = select(func.count()).where(PublishedGame.serve_date.is_not(None))
    assert music_db.scalar(dated) == 1


def test_numbers_count_served_games(player, served, music_db):
    game, other = served
    music_db.execute(
        update(PublishedGame)
        .where(PublishedGame.id == other.id)
        .values(serve_date=today() - timedelta(days=3))
    )
    music_db.commit()
    assert ok(player.get("/games/today"))["number"] == 2


def test_tied_difficulties_get_different_colors():
    game = {
        "groups": [
            {"name": n, "difficulty": d, "words": [{"word_id": i}]}
            for i, (n, d) in enumerate([("a", 2), ("b", 0), ("c", 2), ("d", 0)])
        ]
    }
    assert [(g.name, g.color) for g in colored_groups(game)] == [
        ("b", 0),
        ("d", 1),
        ("a", 2),
        ("c", 3),
    ]


# --- credits ---


def test_credits_need_a_display_name(player, filled, served):  # noqa: F811
    assert ok(player.get("/games/today"))["credits"] == {"names": [], "others": 1}
    ok(filled.patch("/auth/me", json={"display_name": "  Dee   Jay "}))
    response = player.get("/games/today")
    assert ok(response)["credits"] == {"names": ["Dee Jay"], "others": 0}
    assert EMAIL not in response.text


def test_credits_rank_contributors_and_skip_later_or_deleted_work(player, served, music_db):
    game, _ = served
    word = game.snapshot["groups"][0]["words"][0]["word_id"]
    users = []
    for i, name in enumerate(["Ann", "Bob", "Cy", "Di"]):
        user = User(email=f"{i}@example.com", display_name=name, role="contributor")
        music_db.add(user)
        users.append(user)
    music_db.flush()
    before = game.created_at - timedelta(seconds=1)
    ann, bob, cy, di = users
    for user, action, when in [
        (ann, "update", before),
        (bob, "update", before),
        (bob, "restore", before),
        (cy, "delete", before),
        (di, "update", game.created_at + timedelta(seconds=1)),
    ]:
        music_db.add(
            Contribution(
                user_id=user.id,
                action=action,
                entity_type="word",
                entity_id=word,
                created_at=when,
            )
        )
    music_db.commit()
    credits = ok(player.get("/games/today"))["credits"]
    # The signed-in contributor built the graph and approved the game, unnamed
    assert credits == {"names": ["Bob", "Ann"], "others": 1}


# --- recording plays ---


def test_first_play_remembers_the_player(player, served, music_db):
    game, _ = served
    assert ok(player.get("/plays")) == []
    response = record(player, game, winning(game))
    plays = ok(response)
    assert plays == [
        {
            "game_id": game.id,
            "number": 1,
            "date": str(today()),
            "guesses": [sorted(g) for g in winning(game)],
            "won": True,
            "mistakes": 0,
        }
    ]
    cookie = response.headers["set-cookie"].lower()
    assert f"max-age={int(auth.PLAYER_SESSION_TTL.total_seconds())}" in cookie
    assert "httponly" in cookie
    me = ok(player.get("/auth/me"))
    assert me == {"email": None, "display_name": None, "role": "player"}
    assert ok(player.get("/plays")) == plays
    assert player.get("/plays").headers["cache-control"] == "private, no-store"


def test_losing_is_recorded(player, served):
    game, _ = served
    plays = ok(record(player, game, losing(game)))
    assert plays[0]["won"] is False and plays[0]["mistakes"] == 4


def test_won_after_mistakes(player, served):
    game, _ = served
    guesses = losing(game)[:3] + winning(game)
    assert ok(record(player, game, guesses))[0] | {"guesses": None} == {
        "game_id": game.id,
        "number": 1,
        "date": str(today()),
        "guesses": None,
        "won": True,
        "mistakes": 3,
    }


def test_first_result_stands(player, served, music_db):
    game, _ = served
    ok(record(player, game, losing(game)))
    plays = ok(record(player, game, winning(game)))
    assert len(plays) == 1 and plays[0]["won"] is False
    assert music_db.scalar(select(func.count()).select_from(User)) == 2  # one player


def test_returning_player_session_renews(player, served, music_db):
    game, _ = served
    ok(record(player, game, losing(game)))
    soon = datetime.now(UTC) + timedelta(days=1)
    music_db.execute(update(Session).values(expires_at=soon))
    music_db.commit()
    response = record(player, game, losing(game))
    assert "max-age=" in response.headers["set-cookie"].lower()
    music_db.expire_all()
    session = music_db.scalars(select(Session).join(User).where(User.email.is_(None))).one()
    assert session.expires_at > datetime.now(UTC) + timedelta(days=399)


@pytest.mark.parametrize(
    "change",
    [
        lambda g: g[:3],  # unfinished
        lambda g: g + [g[0]],  # a guess after the end
        lambda g: [g[0], g[0]] + g[1:],  # a repeat
        lambda g: [[g[0][0]] * 4] + g,  # not four different words
        lambda g: [g[0][:3] + [10**6]] + g,  # not on the board
        lambda g: [g[0][:2] + g[1][:2], g[0]] + [g[0][:1] + g[1][1:4]] + g[1:],  # reuses found
    ],
)
def test_bad_plays_are_refused(player, served, music_db, change):
    game, _ = served
    assert record(player, game, change(winning(game))).status_code == 422
    assert music_db.scalar(select(func.count()).select_from(Play)) == 0
    assert COOKIE not in player.cookies


def test_queued_and_unknown_games_are_refused(player, served):
    _, queued = served
    assert record(player, queued, winning(queued)).status_code == 404
    assert player.post("/plays", json={"game_id": 999, "guesses": []}).status_code == 404


def test_new_players_are_rate_limited(app, served, music_db):
    game, _ = served
    for _ in range(auth.MAX_PLAYERS_PER_IP):
        client = TestClient(app, base_url="https://api.test/api/music")
        assert record(client, game, losing(game)).is_success
    client = TestClient(app, base_url="https://api.test/api/music")
    assert record(client, game, losing(game)).status_code == 429


# --- signing in ---


def test_sign_in_adopts_plays_into_an_empty_account(player, served, mailer, music_db):
    game, _ = served
    ok(record(player, game, winning(game)))
    anonymous = music_db.scalar(select(User.id).where(User.email.is_(None)))
    sign_in(player, mailer, "new@example.com")
    assert ok(player.get("/auth/me"))["email"] == "new@example.com"
    assert ok(player.get("/plays"))[0]["won"] is True
    assert music_db.get(User, anonymous) is not None  # kept for analytics
    assert (
        music_db.scalar(select(func.count()).select_from(Session).filter_by(user_id=anonymous)) == 0
    )


def test_sign_in_never_mixes_histories(app, player, served, mailer, music_db):
    game, other = served
    music_db.execute(
        update(PublishedGame)
        .where(PublishedGame.id == other.id)
        .values(serve_date=today() - timedelta(days=1))
    )
    music_db.commit()
    elsewhere = TestClient(app, base_url="https://api.test/api/music")
    sign_in(elsewhere, mailer, "old@example.com")
    ok(record(elsewhere, other, losing(other)))

    ok(record(player, game, winning(game)))
    ok(record(player, other, winning(other)))
    sign_in(player, mailer, "old@example.com")
    plays = ok(player.get("/plays"))
    assert [(p["game_id"], p["number"], p["won"]) for p in plays] == [(other.id, 1, False)]
    anonymous = music_db.scalar(select(User.id).where(User.email.is_(None)))
    assert music_db.scalar(select(func.count()).select_from(Play).filter_by(user_id=anonymous)) == 2


def test_signed_in_players_keep_their_session(player, served, mailer, music_db):
    game, _ = served
    sign_in(player, mailer, "fan@example.com")
    response = record(player, game, winning(game))
    assert "set-cookie" not in response.headers
    assert music_db.scalar(select(func.count()).select_from(User).where(User.email.is_(None))) == 0


# --- display names ---


@pytest.mark.parametrize(
    "name,stored,status",
    [
        ("  Ann  Lee ", "Ann Lee", 200),
        ("   ", None, 200),
        ("x" * 50, "x" * 50, 200),
        ("x" * 51, None, 422),
    ],
)
def test_display_names(music, mailer, name, stored, status):
    sign_in(music, mailer)
    response = music.patch("/auth/me", json={"display_name": name})
    assert response.status_code == status
    assert ok(music.get("/auth/me"))["display_name"] == stored


def test_display_name_needs_a_session(music):
    assert music.patch("/auth/me", json={"display_name": "Ann"}).status_code == 401


def test_reviews_show_names_not_emails_when_set(filled, served):  # noqa: F811
    ok(filled.patch("/auth/me", json={"display_name": "Reviewer"}))
    detail = ok(filled.get(f"{API}/candidates/{served[0].candidate_id}"))
    assert [r["reviewer"] for r in detail["answers"]["reviews"]] == ["Reviewer"]
