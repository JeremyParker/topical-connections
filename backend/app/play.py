"""The rules of play: works out where a game stands from its guesses."""

from dataclasses import dataclass
from typing import Any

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
