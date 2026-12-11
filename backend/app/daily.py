"""The public daily game. Anyone can play; the browser checks guesses, and
finished games are recorded against the player's cookie."""

from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session as DbSession
from sqlalchemy.orm import aliased

from generator.graph import GROUP_SIZE

from .auth import AppSettings, OptionalUser, remember_player
from .games import today
from .models import Contribution, Play, PublishedGame, Review, User
from .play import MAX_GUESSES, MAX_MISTAKES, play_problem, progress, shuffled
from .studio import Id
from .topics import CurrentTopic, Db

# A finished game's guesses, as players and reviewers send them
Guesses = Annotated[
    list[Annotated[list[Id], Field(min_length=GROUP_SIZE, max_length=GROUP_SIZE)]],
    Field(max_length=MAX_GUESSES),
]
NO_GAME_CACHE = 60  # seconds, so a game approved for an empty queue soon appears
SCHEDULE_LOCK = 4446
# The CDN keeps one copy of today's game for everyone, whatever origin asked
# first (or none), so it must be readable from anywhere. It's fetched without
# cookies, and the same game is public anyway.
PUBLIC = {"Access-Control-Allow-Origin": "*"}

router = APIRouter(prefix="/api/{topic_slug}", tags=["daily"])


class BoardWord(BaseModel):
    word_id: int
    text: str


class Group(BaseModel):
    name: str
    color: int  # 0 to 3, easiest first; always different within a game
    word_ids: list[int]
    examples: list[str | None]  # an example sentence for each word, if it has one


class Credits(BaseModel):
    names: list[str]
    others: int  # contributors without a display name


class DailyGame(BaseModel):
    id: int
    number: int
    date: date
    board: list[BoardWord]
    groups: list[Group]  # in color order
    max_mistakes: int
    credits: Credits


class PlayIn(BaseModel):
    game_id: Id
    guesses: Guesses


class PlayOut(BaseModel):
    game_id: int
    number: int
    date: date
    guesses: list[list[int]]
    won: bool
    mistakes: int


def colored_groups(game: dict[str, Any]) -> list[Group]:
    """Ranks groups by difficulty, so that ties still get different colors."""
    groups = game["groups"]
    order = sorted(range(len(groups)), key=lambda i: (groups[i]["difficulty"], i))
    return [
        Group(
            name=groups[i]["name"],
            color=rank,
            word_ids=[w["word_id"] for w in groups[i]["words"]],
            examples=[w.get("example_sentence") for w in groups[i]["words"]],
        )
        for rank, i in enumerate(order)
    ]


def credits(db: DbSession, game: PublishedGame) -> Credits:
    """Everyone who added to the game's words, categories or links before it
    was approved, with most contributions first, and whoever approved it."""
    snapshot = game.snapshot
    entities = {
        "category": {g["category_id"] for g in snapshot["groups"]},
        "word": {w["word_id"] for g in snapshot["groups"] for w in g["words"]},
        "link": {w["link_id"] for g in snapshot["groups"] for w in g["words"]},
    }
    rows = db.execute(
        select(Contribution.user_id, func.count())
        .where(
            Contribution.action != "delete",
            Contribution.created_at <= game.created_at,
            or_(
                *[
                    (Contribution.entity_type == kind) & Contribution.entity_id.in_(ids)
                    for kind, ids in entities.items()
                ]
            ),
        )
        .group_by(Contribution.user_id)
    )
    counts = dict(rows.all())
    approvers = db.scalars(
        select(Review.user_id).where(
            Review.candidate_id == game.candidate_id, Review.verdict == "approve"
        )
    )
    for user_id in approvers:
        counts.setdefault(user_id, 0)
    users = db.scalars(select(User).where(User.id.in_(counts))).all()
    named = sorted(
        (u for u in users if u.display_name), key=lambda u: (-counts[u.id], u.display_name)
    )
    return Credits(names=[u.display_name for u in named], others=len(users) - len(named))


def game_number(served: Any) -> Any:
    """How many games have been served up to and including that date."""
    others = aliased(PublishedGame)
    return select(func.count()).where(others.serve_date <= served).scalar_subquery()


def seconds_until_tomorrow() -> int:
    tomorrow = datetime.combine(today() + timedelta(days=1), time(), UTC)
    return max(1, int((tomorrow - datetime.now(UTC)).total_seconds()))


def lock_schedule(db: DbSession) -> None:
    db.execute(select(func.pg_advisory_xact_lock(SCHEDULE_LOCK)))


def todays(db: DbSession) -> PublishedGame | None:
    return db.scalar(select(PublishedGame).where(PublishedGame.serve_date == today()))


def serve_next(db: DbSession) -> PublishedGame | None:
    """Schedules the next game in the queue for today. This is the only way a
    game is scheduled: on the first request of a day that has no game."""
    lock_schedule(db)
    game = todays(db) or db.scalar(
        select(PublishedGame)
        .where(PublishedGame.serve_date.is_(None))
        .order_by(PublishedGame.id)
        .limit(1)
    )
    if game is not None and game.serve_date is None:
        game.serve_date = today()
    db.commit()
    return game


@router.get("/games/today")
def todays_game(response: Response, db: Db) -> DailyGame:
    """The same for everyone all day, so the CDN can cache it until midnight UTC."""
    game = todays(db) or serve_next(db)
    if game is None:
        raise HTTPException(
            404,
            "There's no game today. Please come back later.",
            headers={"Cache-Control": f"public, max-age={NO_GAME_CACHE}", **PUBLIC},
        )
    response.headers.update(
        {"Cache-Control": f"public, max-age={seconds_until_tomorrow()}", **PUBLIC}
    )
    return DailyGame(
        id=game.id,
        number=db.scalar(select(game_number(game.serve_date))),
        date=game.serve_date,
        board=[
            BoardWord(word_id=w["word_id"], text=w["text"])
            for w in shuffled(game.snapshot, f"game:{game.id}")
        ],
        groups=colored_groups(game.snapshot),
        max_mistakes=MAX_MISTAKES,
        credits=credits(db, game),
    )


def list_plays(db: DbSession, user: User | None) -> list[PlayOut]:
    if user is None:
        return []
    rows = db.execute(
        select(Play, PublishedGame.serve_date, game_number(PublishedGame.serve_date))
        .join(PublishedGame, PublishedGame.id == Play.game_id)
        .where(Play.user_id == user.id)
        .order_by(PublishedGame.serve_date)
    )
    return [
        PlayOut(
            game_id=play.game_id,
            number=number,
            date=served,
            guesses=play.guesses,
            won=play.won,
            mistakes=play.mistakes,
        )
        for play, served, number in rows
    ]


@router.get("/plays")
def get_plays(response: Response, db: Db, user: OptionalUser) -> list[PlayOut]:
    response.headers["Cache-Control"] = "private, no-store"
    return list_plays(db, user)


@router.post("/plays")
def record_play(
    body: PlayIn,
    request: Request,
    response: Response,
    topic: CurrentTopic,
    db: Db,
    settings: AppSettings,
    user: OptionalUser,
) -> list[PlayOut]:
    """Records a finished game. The first result for a game stands."""
    game = db.get(PublishedGame, body.game_id)
    if game is None or game.serve_date is None or game.serve_date > today():
        raise HTTPException(404, "That game doesn't exist.")
    if problem := play_problem(game.snapshot, body.guesses):
        raise HTTPException(422, problem)
    state = progress(game.snapshot, body.guesses)

    user = remember_player(request, response, topic, db, settings, user)
    db.execute(
        insert(Play)
        .values(
            user_id=user.id,
            game_id=game.id,
            guesses=[sorted(g) for g in body.guesses],
            won=state.won,
            mistakes=state.mistakes,
        )
        .on_conflict_do_nothing()
    )
    db.commit()
    return list_plays(db, user)
