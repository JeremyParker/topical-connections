"""Generating candidate games, one at a time for each reviewer."""

import logging
from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession

from generator import algorithms
from generator import graph as g
from generator.generate import to_json
from generator.history import History, Use
from generator.suggest import suggest

from .auth import Contributor, require_role
from .generation import SelectionContext
from .models import Candidate, Category, GameEntry, Link, PublishedGame, Word
from .topics import CurrentTopic, Db, Selector

GENERATION_LOCK = 4445

log = logging.getLogger("uvicorn.error")

router = APIRouter(
    prefix="/api/{topic_slug}/studio",
    tags=["games"],
    dependencies=[Depends(require_role("contributor", "admin"))],
)


class NextOut(BaseModel):
    candidate_id: int | None
    problem: str | None  # why there's no game, for contributors to act on


class CategoryLink(BaseModel):
    id: int
    name: str


class SuggestionsOut(BaseModel):
    almost_usable: list[CategoryLink]
    isolated: list[CategoryLink]


def load_graph(db: DbSession) -> g.Graph:
    words = db.execute(select(Word.id, Word.text).where(Word.deleted_at.is_(None)))
    categories = db.execute(
        select(Category.id, Category.name, Category.difficulty, Category.is_topical).where(
            Category.deleted_at.is_(None)
        )
    )
    words = {row.id: row.text for row in words}
    categories = {row.id: g.Category(*row) for row in categories}
    links = db.execute(
        select(Link.id, Link.word_id, Link.category_id, Link.difficulty_override)
        .where(Link.deleted_at.is_(None))
        .order_by(Link.id)
    )
    # An edit may land between these queries, so skip links to anything not loaded
    return g.Graph(
        words,
        categories,
        [g.Link(*x) for x in links if x.word_id in words and x.category_id in categories],
    )


def today() -> date:
    """Games change at midnight UTC."""
    return datetime.now(UTC).date()


def next_free_date(db: DbSession, after: date) -> date:
    taken = set(
        db.scalars(select(PublishedGame.serve_date).where(PublishedGame.serve_date > after))
    )
    day = after + timedelta(days=1)
    while day in taken:
        day += timedelta(days=1)
    return day


def load_history(db: DbSession, on: date, *, pending: bool = True) -> History:
    """Meanings used by approved games, and by games waiting for review unless
    `pending` is false. Waiting games count as served on the day `on`."""
    rows = db.execute(
        select(GameEntry.word_id, GameEntry.category_id, PublishedGame.serve_date).join(
            PublishedGame, PublishedGame.id == GameEntry.game_id
        )
    )
    uses = [Use(*row) for row in rows]
    if pending:
        for game in db.scalars(select(Candidate.game).where(Candidate.status == "pending")):
            uses += [Use(word, category, None) for word, category in meanings(game)]
    return History(uses, on)


def meanings(game: dict[str, Any]) -> list[tuple[int, int]]:
    """The (word, category) pairs of a game."""
    return [(w["word_id"], g["category_id"]) for g in game["groups"] for w in g["words"]]


def word_ids(game: dict[str, Any]) -> frozenset[int]:
    return frozenset(w["word_id"] for group in game["groups"] for w in group["words"])


@router.post("/candidates/next")
def next_candidate(db: Db, user: Contributor, topic: CurrentTopic, selector: Selector) -> NextOut:
    """The reviewer's oldest game waiting for review, or a new one made for them
    now, so that it avoids every meaning approved or waiting for someone else."""
    # One at a time, so that each sees the games made before it
    db.execute(select(func.pg_advisory_xact_lock(GENERATION_LOCK)))
    waiting = db.scalar(
        select(Candidate.id)
        .where(Candidate.status == "pending", Candidate.assigned_to == user.id)
        .order_by(Candidate.created_at, Candidate.id)
        .limit(1)
    )
    if waiting is not None:
        db.commit()
        return NextOut(candidate_id=waiting, problem=None)

    graph = load_graph(db)
    history = load_history(db, next_free_date(db, today()))
    avoid = {word_ids(game) for game in db.scalars(select(Candidate.game))}
    name = selector.choose(SelectionContext(topic, user.id))
    result = algorithms.get(name).generate(graph, history, 1, avoid=avoid)
    if not result.games and name != algorithms.DEFAULT:
        # Don't leave reviewers waiting on an experiment
        log.warning("%s made no game for %r; using %s", name, topic.slug, algorithms.DEFAULT)
        name = algorithms.DEFAULT
        result = algorithms.get(name).generate(graph, history, 1, avoid=avoid)
    if not result.games:
        db.commit()
        return NextOut(candidate_id=None, problem=result.problem or "No game could be made.")
    game = result.games[0]
    candidate = Candidate(
        game=to_json(graph, game), score=game.score, assigned_to=user.id, algorithm=name
    )
    db.add(candidate)
    db.commit()
    return NextOut(candidate_id=candidate.id, problem=None)


@router.get("/suggestions")
def suggestions(db: Db) -> SuggestionsOut:
    graph = load_graph(db)
    found = suggest(graph)

    def named(ids: list[int]) -> list[CategoryLink]:
        return [CategoryLink(id=c, name=graph.categories[c].name) for c in ids[:10]]

    return SuggestionsOut(almost_usable=named(found.almost_usable), isolated=named(found.isolated))
