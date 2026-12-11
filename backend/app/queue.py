"""The queue of approved games, which only admins can see. Games are served
from it in order of approval, one each day, by the daily game itself."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select

from .auth import Admin, require_role
from .daily import lock_schedule
from .models import Candidate, PublishedGame
from .review import record_verdict
from .studio import Id
from .topics import Db

router = APIRouter(
    prefix="/api/{topic_slug}/studio/queue",
    tags=["queue"],
    dependencies=[Depends(require_role("admin"))],
)


class QueuedGame(BaseModel):
    id: int
    candidate_id: int | None
    game: dict[str, Any]


@router.get("")
def get_queue(db: Db) -> list[QueuedGame]:
    games = db.scalars(
        select(PublishedGame).where(PublishedGame.serve_date.is_(None)).order_by(PublishedGame.id)
    )
    return [QueuedGame(id=g.id, candidate_id=g.candidate_id, game=g.snapshot) for g in games]


@router.delete("/{game_id}", status_code=204)
def reject(game_id: Id, db: Db, user: Admin) -> None:
    """Takes a game out of the queue, rejecting it, so its meanings are free again."""
    lock_schedule(db)
    game = db.get(PublishedGame, game_id)
    if game is None:
        raise HTTPException(404, "That game doesn't exist.")
    if game.serve_date is not None:
        raise HTTPException(409, "That game has already been served.")
    if game.candidate_id is not None:
        candidate = db.get_one(Candidate, game.candidate_id, with_for_update=True)
        candidate.status = "rejected"
        record_verdict(db, candidate, user, "reject")
    db.delete(game)
    db.commit()
