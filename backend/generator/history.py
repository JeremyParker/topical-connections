"""How recently each meaning was used, counted in games, and how much that
counts against it."""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

LINK_HALF_LIFE = 90  # games for a meaning's penalty to halve, once it's allowed again
CATEGORY_HALF_LIFE = 14  # games for a category's penalty to halve


@dataclass(frozen=True)
class Use:
    word_id: int
    category_id: int
    ago: int  # games before the new one: 1 is the game just before it


class History:
    """Usage as seen from where a new game would go in the queue.

    Meanings are tracked by word and category, so a word can be reused at any
    time with a different category. A meaning used in any of the last
    `recent_games` games can't be used again. The words of each published game
    are known too, so that none is repeated exactly.
    """

    def __init__(
        self, uses: Iterable[Use], recent_games: int, published: Iterable[frozenset[int]] = ()
    ):
        self.recent_games = recent_games
        self._published = frozenset(published)
        self._link_ago: dict[tuple[int, int], int] = defaultdict(lambda: 10**6)
        self._category_ago: dict[int, int] = defaultdict(lambda: 10**6)
        for use in uses:
            key = (use.word_id, use.category_id)
            self._link_ago[key] = min(self._link_ago[key], use.ago)
            self._category_ago[use.category_id] = min(self._category_ago[use.category_id], use.ago)

    def is_published(self, words: frozenset[int]) -> bool:
        """Whether a queued or served game had exactly these words."""
        return words in self._published

    def is_blocked(self, word_id: int, category_id: int) -> bool:
        return self._link_ago[word_id, category_id] <= self.recent_games

    def link_penalty(self, word_id: int, category_id: int) -> float:
        """From 0 (fresh) to 1 (just allowed again)."""
        since = self._link_ago[word_id, category_id] - self.recent_games - 1
        return 0.5 ** (max(0, since) / LINK_HALF_LIFE)

    def category_penalty(self, category_id: int) -> float:
        """From 0 (fresh) to 1 (in the game just before)."""
        return 0.5 ** (max(0, self._category_ago[category_id] - 1) / CATEGORY_HALF_LIFE)
