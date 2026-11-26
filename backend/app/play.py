"""The rules of play: works out where a game stands from its guesses."""

import hashlib
from dataclasses import dataclass
from typing import Any

from generator.graph import GROUP_SIZE

MAX_MISTAKES = 4


@dataclass(frozen=True)
class Progress:
    solved: list[int]  # indexes of groups, in the order they were found
    mistakes: int
    total: int

    @property
    def won(self) -> bool:
        return len(self.solved) == self.total

    @property
    def finished(self) -> bool:
        return self.won or self.mistakes >= MAX_MISTAKES


def group_words(game: dict[str, Any]) -> list[set[int]]:
    return [{w["word_id"] for w in group["words"]} for group in game["groups"]]


def progress(game: dict[str, Any], guesses: list[list[int]]) -> Progress:
    groups = group_words(game)
    solved = []
    for guess in guesses:
        if set(guess) in groups:
            solved.append(groups.index(set(guess)))
    return Progress(solved, len(guesses) - len(solved), len(groups))


def is_one_away(game: dict[str, Any], guess: list[int]) -> bool:
    return any(len(words & set(guess)) == len(words) - 1 for words in group_words(game))


def guess_problem(game: dict[str, Any], guesses: list[list[int]], guess: list[int]) -> str | None:
    """Why a guess can't follow the earlier ones, if it can't."""
    if len(set(guess)) != GROUP_SIZE or not set().union(*group_words(game)).issuperset(guess):
        return "Guess four different words from the board."
    if progress(game, guesses).finished:
        return "You've already finished this game."
    if set(guess) in map(set, guesses):
        return "You've already guessed that."
    found = {w for g in guesses if progress(game, [g]).solved for w in g}
    if found.intersection(guess):
        return "Some of those words are already in a group."
    return None


def shuffled(game: dict[str, Any], seed: str) -> list[dict[str, Any]]:
    """The words in a fixed order for this seed, which says nothing about their groups."""

    def key(word: dict[str, Any]) -> bytes:
        return hashlib.sha256(f"{seed}:{word['word_id']}".encode()).digest()

    return sorted((w for g in game["groups"] for w in g["words"]), key=key)
