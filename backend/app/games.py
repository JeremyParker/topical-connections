"""Generating candidate games, one at a time for each reviewer."""

import logging
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session as DbSession

from generator import algorithms
from generator import graph as g
from generator.generate import featured, to_json
from generator.history import History, Use
from generator.suggest import suggest

from .auth import Contributor, require_role
from .generation import SelectionContext
from .models import Candidate, Category, GameEntry, Link, PublishedGame, User, Word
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


class WaitingOut(BaseModel):
    candidate_id: int | None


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
        select(
            Link.id,
            Link.word_id,
            Link.category_id,
            Link.difficulty_override,
            Link.last_auditioned_at,
        )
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


def load_history(db: DbSession, recent_games: int) -> History:
    """Meanings used by approved games and by games waiting for review, as seen
    from the end of the queue, where a new game goes, and the words of each
    approved game.
    The queue is served games by date, then queued ones in order of approval,
    which is the order they'll be served, then games waiting for review in the
    order they were made."""
    queue: list[list[tuple[int, int]]] = []
    published = db.scalars(
        select(PublishedGame.id).order_by(
            PublishedGame.serve_date.is_(None), PublishedGame.serve_date, PublishedGame.id
        )
    ).all()
    entries: dict[int, list[tuple[int, int]]] = {game_id: [] for game_id in published}
    for game_id, word_id, category_id in db.execute(
        select(GameEntry.game_id, GameEntry.word_id, GameEntry.category_id)
    ):
        entries[game_id].append((word_id, category_id))
    queue += [entries[game_id] for game_id in published]
    queue += [
        meanings(game)
        for game in db.scalars(
            select(Candidate.game)
            .where(Candidate.status == "pending")
            .order_by(Candidate.created_at, Candidate.id)
        )
    ]
    uses = [
        Use(word, category, len(queue) - i)
        for i, game in enumerate(queue)
        for word, category in game
    ]
    approved = [frozenset(word for word, _ in entries[game_id]) for game_id in published]
    return History(uses, recent_games, approved)


def meanings(game: dict[str, Any]) -> list[tuple[int, int]]:
    """The (word, category) pairs of a game."""
    return [(w["word_id"], g["category_id"]) for g in game["groups"] for w in g["words"]]


def word_ids(game: dict[str, Any]) -> frozenset[int]:
    return frozenset(w["word_id"] for group in game["groups"] for w in group["words"])


def waiting_for(db: DbSession, user: User) -> int | None:
    """The reviewer's oldest game waiting for review. There's at most one, as a
    new one is only made when none is waiting."""
    return db.scalar(
        select(Candidate.id)
        .where(Candidate.status == "pending", Candidate.assigned_to == user.id)
        .order_by(Candidate.created_at, Candidate.id)
        .limit(1)
    )


@router.get("/candidates/waiting")
def waiting(db: Db, user: Contributor) -> WaitingOut:
    """Only looks, so opening the games page never makes a game."""
    return WaitingOut(candidate_id=waiting_for(db, user))


@router.post("/candidates/next")
def next_candidate(db: Db, user: Contributor, topic: CurrentTopic, selector: Selector) -> NextOut:
    """The reviewer's oldest game waiting for review, or a new one made for them
    now, so that it avoids every meaning approved or waiting for someone else,
    and never repeats an approved game exactly."""
    # One at a time, so that each sees the games made before it
    db.execute(select(func.pg_advisory_xact_lock(GENERATION_LOCK)))
    waiting = waiting_for(db, user)
    if waiting is not None:
        db.commit()
        return NextOut(candidate_id=waiting, problem=None)

    graph = load_graph(db)
    history = load_history(db, topic.generator.recent_games)
    name = selector.choose(SelectionContext(topic, user.id))
    result = algorithms.get(name).generate(graph, history, 1)
    if not result.games and name != algorithms.DEFAULT:
        # Don't leave reviewers waiting on an experiment
        log.warning("%s made no game for %r; using %s", name, topic.slug, algorithms.DEFAULT)
        name = algorithms.DEFAULT
        result = algorithms.get(name).generate(graph, history, 1)
    if not result.games:
        db.commit()
        return NextOut(candidate_id=None, problem=result.problem or "No game could be made.")
    game = result.games[0]
    candidate = Candidate(game=to_json(graph, game), assigned_to=user.id, algorithm=name)
    db.add(candidate)
    groups = {group.category.id: [x.word_id for x in group.links] for group in game.groups}
    link_ids = [link.id for link in featured(graph, groups)]
    db.execute(update(Link).where(Link.id.in_(link_ids)).values(last_auditioned_at=func.now()))
    db.commit()
    return NextOut(candidate_id=candidate.id, problem=None)


@router.get("/suggestions")
def suggestions(db: Db) -> SuggestionsOut:
    graph = load_graph(db)
    found = suggest(graph)

    def named(ids: list[int]) -> list[CategoryLink]:
        return [CategoryLink(id=c, name=graph.categories[c].name) for c in ids[:10]]

    return SuggestionsOut(almost_usable=named(found.almost_usable), isolated=named(found.isolated))
