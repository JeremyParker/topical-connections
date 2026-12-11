import ipaddress
import os
import re
import tomllib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import Field, model_validator
from pydantic_settings import BaseSettings

from generator import algorithms

BACKEND_DIR = Path(__file__).parent.parent


class Settings(BaseSettings):
    environment: Literal["development", "production"] = "production"
    secret_key: str = Field(min_length=32)
    email_backend: Literal["console", "resend"] = "resend"
    resend_api_key: str = ""
    topics_file: Path = BACKEND_DIR / "topics.toml"
    # Comma-separated slugs. Empty means every topic, so a topic can be split
    # into its own deployment by setting this.
    enabled_topics: str = ""
    # Header holding the real client IP, set only behind a proxy that overwrites
    # it (e.g. Fly-Client-IP). Otherwise clients could spoof their address.
    client_ip_header: str = ""
    # Behind a CDN (Cloudflare in front of Fly), the proxy sees the CDN's address,
    # and the CDN puts the client's in this header (e.g. CF-Connecting-IP). It's
    # trusted only when the request came from one of the CDN's ranges, given as
    # comma-separated CIDRs, so clients that bypass the CDN can't spoof it.
    cdn_ip_header: str = ""
    cdn_ip_ranges: str = ""

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cdn_networks(self) -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
        return [ipaddress.ip_network(r.strip()) for r in self.cdn_ip_ranges.split(",") if r.strip()]

    @model_validator(mode="after")
    def check_email(self):
        if self.is_production and self.email_backend == "console":
            raise ValueError("EMAIL_BACKEND=console would write login codes to production logs")
        if self.email_backend == "resend" and not self.resend_api_key:
            raise ValueError("EMAIL_BACKEND=resend needs RESEND_API_KEY")
        if bool(self.cdn_ip_header) != bool(self.cdn_networks):
            raise ValueError("CDN_IP_HEADER and CDN_IP_RANGES must be set together")
        if self.cdn_ip_header and not self.client_ip_header:
            raise ValueError("CDN_IP_HEADER needs CLIENT_IP_HEADER, to see the CDN's address")
        return self


@dataclass(frozen=True)
class GeneratorConfig:
    # (algorithm name, weight): one is chosen at random, by weight, for each game
    algorithms: tuple[tuple[str, float], ...] = ((algorithms.DEFAULT, 1.0),)
    # The A/B test that chooses instead, from the same algorithms, when there's a client
    experiment: str | None = None
    # A meaning in any of the last this many games in the queue can't be used again.
    # Small word graphs need a small number.
    recent_games: int = 30


@dataclass(frozen=True)
class Topic:
    slug: str
    name: str
    topical_label: str
    email_from: str
    database_url: str
    origins: tuple[str, ...]
    generator: GeneratorConfig = GeneratorConfig()


def load_topics(settings: Settings) -> list[Topic]:
    raw = tomllib.loads(settings.topics_file.read_text())
    enabled = {s.strip() for s in settings.enabled_topics.split(",") if s.strip()} or set(raw)
    if unknown := enabled - set(raw):
        raise ValueError(f"ENABLED_TOPICS has unknown topics: {sorted(unknown)}")

    # Slugs appear in URLs and cookie names
    if bad := [slug for slug in raw if not re.fullmatch(r"[a-z0-9-]+", slug)]:
        raise ValueError(f"Invalid topic slugs: {bad}")

    topics = []
    for slug in sorted(enabled):
        entry = raw[slug]
        env_name = entry["database_url_env"]
        url = os.environ.get(env_name)
        if not url:
            raise ValueError(f"Topic {slug!r} needs the environment variable {env_name}")
        # Hosts hand out plain URLs; SQLAlchemy needs the driver named.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                url = "postgresql+psycopg://" + url.removeprefix(prefix)
        topics.append(
            Topic(
                slug=slug,
                name=entry["name"],
                topical_label=entry["topical_label"],
                email_from=entry["email_from"],
                database_url=url,
                origins=tuple(entry["origins"]),
                generator=load_generator(slug, entry.get("generator", {})),
            )
        )

    if settings.is_production:
        for topic in topics:
            check_production_topic(topic)

    urls = [t.database_url for t in topics]
    if len(urls) != len(set(urls)):
        raise ValueError("Two topics share a database")
    return topics


def load_generator(slug: str, raw: object) -> GeneratorConfig:
    if not isinstance(raw, dict):
        raise ValueError(f"Topic {slug!r}: generator must be a table")
    if unknown := set(raw) - {"algorithms", "experiment", "recent_games"}:
        raise ValueError(f"Topic {slug!r}: unknown generator settings {sorted(unknown)}")
    config = GeneratorConfig()

    recent = raw.get("recent_games", config.recent_games)
    if isinstance(recent, bool) or not isinstance(recent, int) or recent < 0:
        raise ValueError(
            f"Topic {slug!r}: generator.recent_games must be a whole number, 0 or more"
        )

    if "algorithms" not in raw:
        if "experiment" in raw:
            raise ValueError(f"Topic {slug!r}: an experiment needs the algorithms it chooses from")
        return GeneratorConfig(recent_games=recent)
    weights = raw["algorithms"]
    if not isinstance(weights, dict) or not weights:
        raise ValueError(f"Topic {slug!r}: generator.algorithms needs at least one algorithm")
    for name, weight in weights.items():
        if name not in algorithms.ALGORITHMS:
            raise ValueError(f"Topic {slug!r}: unknown generation algorithm {name!r}")
        if isinstance(weight, bool) or not isinstance(weight, int | float) or weight <= 0:
            raise ValueError(f"Topic {slug!r}: algorithm {name!r} needs a positive weight")
    experiment = raw.get("experiment")
    if experiment is not None and (not isinstance(experiment, str) or not experiment):
        raise ValueError(f"Topic {slug!r}: generator.experiment must be a name")
    return GeneratorConfig(tuple((n, float(w)) for n, w in weights.items()), experiment, recent)


def check_production_topic(topic: Topic) -> None:
    """Stops a deployment that still has development or placeholder values."""
    for origin in topic.origins:
        if not origin.startswith("https://") or "localhost" in origin:
            raise ValueError(f"Topic {topic.slug!r}: origin {origin!r} must be an https address")
    for value in (topic.email_from, *topic.origins):
        if re.search(r"\.example\b", value):
            raise ValueError(f"Topic {topic.slug!r} still has a placeholder: {value!r}")


@lru_cache
def get_settings() -> Settings:
    load_dotenv(BACKEND_DIR / ".env")
    return Settings()
