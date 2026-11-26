"""Settings for deploying behind Fly and Cloudflare."""

import pytest
from pydantic import ValidationError
from starlette.requests import Request

from app.auth import client_ip
from app.config import BACKEND_DIR, Topic, check_production_topic, load_topics

CLOUDFLARE = "173.245.48.0/20,2400:cb00::/32"


def topic(origins=("https://fourfour.com",), email_from="FourFour <login@fourfour.com>"):
    return Topic("music", "FourFour", "is musical", email_from, "postgresql://x", tuple(origins))


def test_production_topic_accepts_real_values():
    check_production_topic(topic())


@pytest.mark.parametrize(
    "bad",
    [
        {"origins": ("http://fourfour.com",)},
        {"origins": ("https://localhost:5173",)},
        {"origins": ("https://fourfour.example",)},
        {"email_from": "FourFour <login@fourfour.example>"},
    ],
)
def test_production_topic_refuses_development_and_placeholder_values(bad):
    with pytest.raises(ValueError):
        check_production_topic(topic(**bad))


@pytest.mark.parametrize("name", ["topics.staging.toml", "topics.production.toml"])
def test_deployment_topics_block_deploys_until_filled_in(settings, monkeypatch, name):
    monkeypatch.setenv("DATABASE_URL_MUSIC", "postgresql://x")
    path = BACKEND_DIR / name
    with pytest.raises(ValueError, match="placeholder"):
        load_topics(settings.model_copy(update={"topics_file": path}))


def make_settings(settings, **extra):
    return settings.model_validate(settings.model_dump() | extra)


def test_cdn_settings_must_be_complete(settings):
    for extra in (
        {"cdn_ip_header": "CF-Connecting-IP"},
        {"cdn_ip_ranges": CLOUDFLARE},
        {"cdn_ip_header": "CF-Connecting-IP", "cdn_ip_ranges": CLOUDFLARE},
    ):
        with pytest.raises(ValidationError):
            make_settings(settings, **extra)
    with pytest.raises(ValidationError):
        make_settings(settings, cdn_ip_header="CF-Connecting-IP", cdn_ip_ranges="nonsense")


def request(peer, **headers):
    raw = [(k.replace("_", "-").lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": (peer, 1234)})


@pytest.fixture
def behind_cdn(settings):
    return make_settings(
        settings,
        client_ip_header="Fly-Client-IP",
        cdn_ip_header="CF-Connecting-IP",
        cdn_ip_ranges=CLOUDFLARE,
    )


def test_client_ip_through_cloudflare(behind_cdn):
    via_cdn = request("10.0.0.1", Fly_Client_IP="173.245.48.7", CF_Connecting_IP="9.9.9.9")
    assert client_ip(via_cdn, behind_cdn) == "9.9.9.9"
    via_cdn6 = request("10.0.0.1", Fly_Client_IP="2400:cb00::1", CF_Connecting_IP="9.9.9.9")
    assert client_ip(via_cdn6, behind_cdn) == "9.9.9.9"


def test_client_ip_cant_be_spoofed_by_skipping_cloudflare(behind_cdn):
    direct = request("10.0.0.1", Fly_Client_IP="8.8.8.8", CF_Connecting_IP="9.9.9.9")
    assert client_ip(direct, behind_cdn) == "8.8.8.8"


def test_client_ip_without_proxies(settings):
    assert client_ip(request("8.8.8.8", CF_Connecting_IP="9.9.9.9"), settings) == "8.8.8.8"
