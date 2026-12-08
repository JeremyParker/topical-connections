"""Reviewing candidates. Reviewers play each one blind, so its answers and score
aren't sent until they've finished playing."""

from copy import deepcopy
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session as DbSession

from generator.generate import evaluate, to_json
from generator.graph import GROUP_SIZE, Graph
from generator.history import History
from generator.solver import solutions

from .auth import Contributor, require_role
from .games import load_graph, load_history, next_free_date, today, word_ids
from .models import Candidate, GameEntry, Link, PublishedGame, Review, ReviewPlay, User
from .play import MAX_MISTAKES, guess_problem, is_one_away, progress, shuffled
from .studio import Id, LongText, lock_graph
from .topics import Db

PAGE_SIZE = 50

router = APIRouter(
    prefix="/api/{topic_slug}/studio/candidates",
    tags=["review"],
    dependencies=[Depends(require_role("contributor", "admin"))],
)


class CandidateItem(BaseModel):
    id: int
    status: str
    created_at: datetime
    play: Literal["not_started", "playing", "finished"]  # by the current user


class CandidatePage(BaseModel):
    total: int
    items: list[CandidateItem]


class BoardWord(BaseModel):
    word_id: int
    text: str


class GuessOut(BaseModel):
    words: list[str]
    result: Literal["correct", "one_away", "wrong"]


class ReviewOut(BaseModel):
    reviewer: str
    verdict: str
    feedback: str | None


class Answers(BaseModel):
    game: dict[str, Any]
    score: float
    problems: list[str]  # why it can't be approved as it stands
    reviews: list[ReviewOut]


class CandidateDetail(BaseModel):
    id: int
    status: str
    board: list[BoardWord]
    solved: list[dict[str, Any]]  # the groups found so far
    guesses: list[GuessOut]
    mistakes: int
    max_mistakes: int
    won: bool
    answers: Answers | None  # only once finished


class GuessIn(BaseModel):
    word_ids: list[Id] = Field(min_length=GROUP_SIZE, max_length=GROUP_SIZE)


class ReviewIn(BaseModel):
    verdict: Literal["approve", "reject"]
    feedback: LongText = None


# --- helpers ---


def get_candidate(db: DbSession, candidate_id: int, lock: bool = False) -> Candidate:
    candidate = db.get(Candidate, candidate_id, with_for_update=lock)
    if candidate is None:
        raise HTTPException(404, "That game doesn't exist.")
    return candidate


def get_play(db: DbSession, candidate: Candidate, user: User) -> ReviewPlay | None:
    return db.scalar(
        select(ReviewPlay).where(
            ReviewPlay.candidate_id == candidate.id, ReviewPlay.user_id == user.id
        )
    )


def lock_play(db: DbSession, candidate: Candidate, user: User) -> ReviewPlay:
    """Starts the user's play if they haven't, and locks it."""
    db.execute(
        insert(ReviewPlay)
        .values(candidate_id=candidate.id, user_id=user.id)
        .on_conflict_do_nothing()
    )
    return db.scalars(
        select(ReviewPlay)
        .where(ReviewPlay.candidate_id == candidate.id, ReviewPlay.user_id == user.id)
        .with_for_update()
    ).one()


def is_finished(candidate: Candidate, play: ReviewPlay | None) -> bool:
    return play is not None and (play.gave_up or progress(candidate.game, play.guesses).finished)


def board(candidate: Candidate) -> list[dict[str, Any]]:
    return shuffled(candidate.game, str(candidate.id))


def recheck(graph: Graph, game: dict[str, Any]) -> tuple[list[str], dict[str, Any] | None]:
    """Checks a candidate against the graph as it is now. Returns any problems,
    or otherwise an up-to-date copy of the game."""
    links = {link.id: link for link in graph.links}
    problems = []
    picked = {}
    for group in game["groups"]:
        picked[group["category_id"]] = []
        for word in group["words"]:
            if word["link_id"] in links:
                picked[group["category_id"]].append(links[word["link_id"]])
            else:
                text, name = word["text"].upper(), group["name"].upper()
                problems.append(f"{text} is no longer in {name}.")
    if problems:
        return problems, None

    original = frozenset(
        frozenset(w["word_id"] for w in group["words"]) for group in game["groups"]
    )
    for other in solutions(graph, word_ids(game)):
        if other != original:
            groups = (", ".join(sorted(graph.words[w].upper() for w in g)) for g in other)
            return [f"There's another solution: {'; '.join(sorted(groups))}."], None

    # Freshness is irrelevant here, so there's no history
    updated = evaluate(graph, History([], datetime.min.date()), picked)
    topical = {g.category.is_topical for g in updated.groups}
    if len(topical) == 1:
        return ["It no longer mixes topical and non-topical categories."], None
    return [], to_json(graph, updated) | {"scores": game["scores"]}


def reused(db: DbSession, game: dict[str, Any]) -> list[str]:
    """Meanings in the game that an approved game uses too close to when this
    one could be served. A reopened or withdrawn game may have gone stale."""
    history = load_history(db, next_free_date(db, today()), pending=False)
    return [
        f"{w['text'].upper()} in {group['name'].upper()} is in another approved game."
        for group in game["groups"]
        for w in group["words"]
        if history.is_blocked(w["word_id"], group["category_id"])
    ]


def names(game: dict[str, Any]) -> set[tuple[int, str, str]]:
    return {(w["link_id"], w["text"], g["name"]) for g in game["groups"] for w in g["words"]}


def detail(db: DbSession, candidate: Candidate, play: ReviewPlay | None) -> CandidateDetail:
    game = candidate.game
    guesses = play.guesses if play else []
    state = progress(game, guesses)
    texts = {w["word_id"]: w["text"] for w in board(candidate)}

    def result(guess: list[int]) -> str:
        if progress(game, [guess]).solved:
            return "correct"
        return "one_away" if is_one_away(game, guess) else "wrong"

    answers = None
    if is_finished(candidate, play):
        problems = []
        if candidate.status == "pending":
            problems, _ = recheck(load_graph(db), game)
        reviews = db.execute(
            select(Review, User)
            .join(User, User.id == Review.user_id)
            .where(Review.candidate_id == candidate.id)
            .order_by(Review.id)
        )
        answers = Answers(
            game=game,
            score=candidate.score,
            problems=problems,
            reviews=[
                ReviewOut(
                    reviewer=user.display_name or user.email or "Anonymous",
                    verdict=review.verdict,
                    feedback=review.feedback,
                )
                for review, user in reviews
            ],
        )
    return CandidateDetail(
        id=candidate.id,
        status=candidate.status,
        board=[BoardWord(word_id=w["word_id"], text=w["text"]) for w in board(candidate)],
        solved=[game["groups"][i] for i in state.solved],
        guesses=[GuessOut(words=[texts[w] for w in g], result=result(g)) for g in guesses],
        mistakes=state.mistakes,
        max_mistakes=MAX_MISTAKES,
        won=state.won,
        answers=answers,
    )


# --- playing ---


@router.get("")
def list_candidates(
    db: Db,
    user: Contributor,
    status: Literal["pending", "approved", "rejected"] = "pending",
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
) -> CandidatePage:
    where = Candidate.status == status
    if status == "pending":
        where &= Candidate.assigned_to == user.id  # each reviewer has their own
    rows = db.execute(
        select(Candidate, ReviewPlay)
        .outerjoin(
            ReviewPlay,
            (ReviewPlay.candidate_id == Candidate.id) & (ReviewPlay.user_id == user.id),
        )
        .where(where)
        .order_by(Candidate.score.desc(), Candidate.id)
        .offset(offset)
        .limit(PAGE_SIZE)
    )

    def play_state(candidate: Candidate, play: ReviewPlay | None) -> str:
        if play is None:
            return "not_started"
        return "finished" if is_finished(candidate, play) else "playing"

    return CandidatePage(
        total=db.scalar(select(func.count()).select_from(Candidate).where(where)),
        items=[
            CandidateItem(
                id=c.id, status=c.status, created_at=c.created_at, play=play_state(c, play)
            )
            for c, play in rows
        ],
    )


@router.get("/{candidate_id}")
def get_candidate_detail(candidate_id: Id, db: Db, user: Contributor) -> CandidateDetail:
    candidate = get_candidate(db, candidate_id)
    return detail(db, candidate, get_play(db, candidate, user))


@router.post("/{candidate_id}/guesses")
def guess(candidate_id: Id, body: GuessIn, db: Db, user: Contributor) -> CandidateDetail:
    candidate = get_candidate(db, candidate_id)
    words = sorted(set(body.word_ids))
    if len(words) != GROUP_SIZE or not word_ids(candidate.game).issuperset(words):
        raise HTTPException(422, "Guess four different words from the board.")
    play = lock_play(db, candidate, user)
    if play.gave_up:
        raise HTTPException(409, "You've already finished this game.")
    if problem := guess_problem(candidate.game, play.guesses, words):
        raise HTTPException(409, problem)
    play.guesses = [*play.guesses, words]
    db.commit()
    return detail(db, candidate, play)


@router.post("/{candidate_id}/give-up")
def give_up(candidate_id: Id, db: Db, user: Contributor) -> CandidateDetail:
    candidate = get_candidate(db, candidate_id)
    play = lock_play(db, candidate, user)
    if not is_finished(candidate, play):
        play.gave_up = True
    db.commit()
    return detail(db, candidate, play)


# --- deciding ---


@router.post("/{candidate_id}/review")
def review(candidate_id: Id, body: ReviewIn, db: Db, user: Contributor) -> CandidateDetail:
    """One reviewer's verdict decides. Approving puts the game in the queue."""
    lock_graph(db)
    candidate = get_candidate(db, candidate_id, lock=True)
    play = get_play(db, candidate, user)
    if not is_finished(candidate, play):
        raise HTTPException(409, "Play the game before reviewing it.")
    if candidate.status != "pending":
        raise HTTPException(409, f"This game has already been {candidate.status}.")

    if body.verdict == "approve":
        problems, game = recheck(load_graph(db), candidate.game)
        if game is None:
            raise HTTPException(409, " ".join(problems))
        if names(game) != names(candidate.game):
            candidate.game = game
            db.commit()
            raise HTTPException(
                409, "Some names have changed since you played. Check the answers again."
            )
        if problems := reused(db, game):
            raise HTTPException(409, " ".join(problems))
        candidate.game = game
        publish(db, candidate)
    candidate.status = {"approve": "approved", "reject": "rejected"}[body.verdict]
    values = {"verdict": body.verdict, "feedback": body.feedback}
    db.execute(
        insert(Review)
        .values(candidate_id=candidate.id, user_id=user.id, **values)
        .on_conflict_do_update(index_elements=[Review.candidate_id, Review.user_id], set_=values)
    )
    db.commit()
    return detail(db, candidate, play)


def with_examples(db: DbSession, game: dict[str, Any]) -> dict[str, Any]:
    """A copy of the game with the example sentences its links have now, so
    that players can see them once a group is found."""
    link_ids = [w["link_id"] for g in game["groups"] for w in g["words"]]
    examples = dict(
        db.execute(
            select(Link.id, Link.example_sentence).where(
                Link.id.in_(link_ids), Link.example_sentence.is_not(None)
            )
        ).all()
    )
    snapshot = deepcopy(game)
    for group in snapshot["groups"]:
        for word in group["words"]:
            if word["link_id"] in examples:
                word["example_sentence"] = examples[word["link_id"]]
    return snapshot


def publish(db: DbSession, candidate: Candidate) -> None:
    game = PublishedGame(candidate_id=candidate.id, snapshot=with_examples(db, candidate.game))
    db.add(game)
    db.flush()
    for group in candidate.game["groups"]:
        for word in group["words"]:
            db.add(
                GameEntry(
                    game_id=game.id,
                    link_id=word["link_id"],
                    word_id=word["word_id"],
                    category_id=group["category_id"],
                )
            )


@router.post("/{candidate_id}/reopen")
def reopen(candidate_id: Id, db: Db, user: Contributor) -> CandidateDetail:
    """Makes a rejected game reviewable again, by whoever reopened it."""
    candidate = get_candidate(db, candidate_id, lock=True)
    if candidate.status != "rejected":
        raise HTTPException(409, "Only rejected games can be reconsidered.")
    candidate.status = "pending"
    candidate.assigned_to = user.id
    db.commit()
    return detail(db, candidate, get_play(db, candidate, user))
