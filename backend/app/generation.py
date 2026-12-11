"""Choosing, for each game generated, which algorithm makes it.

Each topic has its own selector, so one topic can run an A/B test while
another uses a single algorithm. The game is the unit of an experiment, since
everyone plays the same game: each generation is assigned independently.
"""

import logging
import random
import uuid
from dataclasses import dataclass
from typing import Protocol

from .config import GeneratorConfig, Topic

log = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class SelectionContext:
    topic: Topic
    user_id: int  # the reviewer the game is for


class AlgorithmSelector(Protocol):
    def choose(self, ctx: SelectionContext) -> str:
        """The name of a registered algorithm."""
        ...


class ExperimentClient(Protocol):
    """An A/B testing service."""

    def variant(self, experiment: str, unit_id: str, attributes: dict[str, str]) -> str | None:
        """The variant assigned to the unit, or None when it isn't in the experiment."""
        ...


class WeightedSelector:
    def __init__(self, config: GeneratorConfig, rng: random.Random | None = None):
        self.names = [name for name, _ in config.algorithms]
        self.weights = [weight for _, weight in config.algorithms]
        self.rng = rng or random.Random()

    def choose(self, ctx: SelectionContext) -> str:
        return self.rng.choices(self.names, self.weights)[0]


class ExperimentSelector:
    """Asks the A/B service, and falls back to the configured weights when it
    fails or names an algorithm the topic doesn't allow."""

    def __init__(
        self, config: GeneratorConfig, client: ExperimentClient, fallback: AlgorithmSelector
    ):
        assert config.experiment
        self.experiment = config.experiment
        self.allowed = {name for name, _ in config.algorithms}
        self.client = client
        self.fallback = fallback

    def choose(self, ctx: SelectionContext) -> str:
        attributes = {"topic": ctx.topic.slug, "user_id": str(ctx.user_id)}
        try:
            name = self.client.variant(self.experiment, uuid.uuid4().hex, attributes)
        except Exception:
            log.exception("Experiment %r failed; using the configured weights", self.experiment)
            return self.fallback.choose(ctx)
        if name is None:
            return self.fallback.choose(ctx)
        if name not in self.allowed:
            log.warning(
                "Experiment %r chose %r, which topic %r doesn't allow",
                self.experiment,
                name,
                ctx.topic.slug,
            )
            return self.fallback.choose(ctx)
        return name


def build_selector(topic: Topic, experiments: ExperimentClient | None) -> AlgorithmSelector:
    weighted = WeightedSelector(topic.generator)
    if topic.generator.experiment is None:
        return weighted
    if experiments is None:
        log.warning(
            "Topic %r has experiment %r, but there's no experiment service; using the weights",
            topic.slug,
            topic.generator.experiment,
        )
        return weighted
    return ExperimentSelector(topic.generator, experiments, weighted)
