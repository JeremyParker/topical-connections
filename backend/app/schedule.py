"""Deciding which approved game is served on which day."""

from bisect import bisect_left, bisect_right
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession
from sqlalchemy.orm import aliased

from .auth import Contributor, require_role
from .games import today
from .models import Candidate, Category, GameEntry, PublishedGame, Word
from .studio import Id
from .topics import CurrentTopic, Db

SCHEDULE_LOCK = 4446
PAST_DAYS = 7  # recently served games to list
MAX_AHEAD = 730  # days

router = APIRouter(
    prefix="/api/{topic_slug}/studio/schedule",
    tags=["schedule"],
    dependencies=[Depends(require_role("contributor", "admin"))],
)


class ScheduledGame(BaseModel):
    id: int
    candidate_id: int | None
    serve_date: date | None
    can_change: bool
    game: dict[str, Any]


class ScheduleOut(BaseModel):
    today: date
    games: list[ScheduledGame]  # by date, then unscheduled ones in order of approval


class ScheduleIn(BaseModel):
    serve_date: date | None


def lock_schedule(db: DbSession) -> None:
    db.execute(select(func.pg_advisory_xact_lock(SCHEDULE_LOCK)))


def get_changeable(db: DbSession, game_id: int) -> PublishedGame:
    lock_schedule(db)
    game = db.get(PublishedGame, game_id)
    if game is None:
        raise HTTPException(404, "That game doesn't exist.")
    if not can_change(game):
        raise HTTPException(409, "That game has already been served.")
    return game


def can_change(game: PublishedGame) -> bool:
    return game.serve_date is None or game.serve_date > today()


def reuses(db: DbSession, game: PublishedGame) -> list[tuple[date, int, int]]:
    """Other dates on which any of this game's meanings are served."""
    mine, theirs = aliased(GameEntry), aliased(GameEntry)
    return db.execute(
        select(PublishedGame.serve_date, theirs.word_id, theirs.category_id)
        .join(theirs, theirs.game_id == PublishedGame.id)
        .join(
            mine,
            (mine.word_id == theirs.word_id) & (mine.category_id == theirs.category_id),
        )
        .where(
            mine.game_id == game.id,
            PublishedGame.id != game.id,
            PublishedGame.serve_date.is_not(None),
        )
        .order_by(PublishedGame.serve_date)
    ).all()


def other_dates(db: DbSession, game: PublishedGame) -> list[date]:
    """The dates of every other scheduled game, in order."""
    return list(
        db.scalars(
            select(PublishedGame.serve_date)
            .where(PublishedGame.serve_date.is_not(None), PublishedGame.id != game.id)
            .order_by(PublishedGame.serve_date)
        )
    )


def games_apart(dates: list[date], a: date, b: date) -> int:
    """How far apart two days are in the schedule, counted in games: 1 for
    neighbours, and one more for each of the sorted `dates` strictly between.

    Withdrawing a game brings its neighbours closer, so it can leave two games
    that share a meaning within the limit. Nothing rechecks that."""
    first, last = sorted((a, b))
    return 1 + bisect_left(dates, last) - bisect_right(dates, first)


def check_date(db: DbSession, game: PublishedGame, day: date, recent_games: int) -> None:
    if day < today():
        raise HTTPException(409, "That date has passed.")
    if day > today() + timedelta(days=MAX_AHEAD):
        raise HTTPException(409, "That date is too far ahead.")
    taken = select(PublishedGame.id).where(
        PublishedGame.serve_date == day, PublishedGame.id != game.id
    )
    if db.scalar(taken) is not None:
        raise HTTPException(409, f"There's already a game on {day}.")
    dates = other_dates(db, game)
    for served, word_id, category_id in reuses(db, game):
        if games_apart(dates, day, served) <= recent_games:
            word = db.get_one(Word, word_id).text.upper()
            category = db.get_one(Category, category_id).name.upper()
            raise HTTPException(
                409,
                f"{word} in {category} is also served on {served}. "
                f"The same meaning can't repeat within {recent_games} games.",
            )


@router.get("")
def get_schedule(db: Db) -> ScheduleOut:
    now = today()
    games = db.scalars(
        select(PublishedGame)
        .where(
            PublishedGame.serve_date.is_(None)
            | (PublishedGame.serve_date >= now - timedelta(days=PAST_DAYS))
        )
        .order_by(PublishedGame.serve_date.nulls_last(), PublishedGame.id)
    )
    return ScheduleOut(
        today=now,
        games=[
            ScheduledGame(
                id=g.id,
                candidate_id=g.candidate_id,
                serve_date=g.serve_date,
                can_change=can_change(g),
                game=g.snapshot,
            )
            for g in games
        ],
    )


@router.put("/{game_id}", status_code=204)
def set_date(game_id: Id, body: ScheduleIn, db: Db, topic: CurrentTopic) -> None:
    game = get_changeable(db, game_id)
    if body.serve_date is not None:
        check_date(db, game, body.serve_date, topic.generator.recent_games)
    game.serve_date = body.serve_date
    db.commit()


@router.post("/{game_id}/next-date", status_code=204)
def set_next_date(game_id: Id, db: Db, topic: CurrentTopic) -> None:
    """Schedules a game on the first free day, from tomorrow, with no conflicts."""
    game = get_changeable(db, game_id)
    start = today() + timedelta(days=1)
    taken = set(
        db.scalars(
            select(PublishedGame.serve_date).where(
                PublishedGame.serve_date >= start, PublishedGame.id != game.id
            )
        )
    )
    dates = other_dates(db, game)
    used = {served for served, _, _ in reuses(db, game)}
    recent = topic.generator.recent_games
    for offset in range(MAX_AHEAD):
        day = start + timedelta(days=offset)
        if day not in taken and all(games_apart(dates, day, d) > recent for d in used):
            game.serve_date = day
            db.commit()
            return
    raise HTTPException(409, "There's no suitable date.")


@router.delete("/{game_id}", status_code=204)
def withdraw(game_id: Id, db: Db, user: Contributor) -> None:
    """Takes a game out of the queue, so that it needs review again, by whoever
    withdrew it."""
    game = get_changeable(db, game_id)
    if game.candidate_id is not None:
        candidate = db.get_one(Candidate, game.candidate_id, with_for_update=True)
        candidate.status = "pending"
        candidate.assigned_to = user.id
    db.delete(game)
    db.commit()
