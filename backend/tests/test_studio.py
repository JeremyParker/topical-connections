from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import func, select, update

from app.models import Contribution, Link, User, Word

from .test_auth import sign_in

API = "/studio"


def sign_in_as(client, mailer, db, role):
    sign_in(client, mailer)
    db.execute(update(User).values(role=role))
    db.commit()


@pytest.fixture
def studio(music, mailer, music_db):
    sign_in_as(music, mailer, music_db, "contributor")
    return music


def ok(response):
    assert response.is_success, response.text
    return response.json() if response.content else None


def add_category(client, name="instruments", is_topical=True, difficulty=0, **extra):
    body = {"name": name, "is_topical": is_topical, "difficulty": difficulty, **extra}
    return ok(client.post(f"{API}/categories", json=body))["id"]


def add_word(client, category_id, text):
    return ok(client.post(f"{API}/categories/{category_id}/words", json={"text": text}))


def add_words(client, category_id, *texts):
    return [add_word(client, category_id, text) for text in texts]


def words_in(client, category_id):
    return ok(client.get(f"{API}/categories/{category_id}"))["words"]


def word_id(client, text):
    items = ok(client.get(f"{API}/words", params={"search": text}))["items"]
    return items[0]["id"]


ROUTES = [
    ("GET", "/summary"),
    ("GET", "/words"),
    ("POST", "/words"),
    ("GET", "/words/1"),
    ("PATCH", "/words/1"),
    ("DELETE", "/words/1"),
    ("GET", "/categories"),
    ("POST", "/categories"),
    ("GET", "/categories/1"),
    ("PATCH", "/categories/1"),
    ("DELETE", "/categories/1"),
    ("POST", "/categories/1/words"),
    ("POST", "/links"),
    ("PATCH", "/links/1"),
    ("DELETE", "/links/1"),
    ("POST", "/candidates/next"),
    ("GET", "/candidates"),
    ("GET", "/suggestions"),
    ("GET", "/candidates/1"),
    ("POST", "/candidates/1/play"),
    ("POST", "/candidates/1/review"),
    ("GET", "/queue"),
    ("DELETE", "/queue/1"),
]
ADMIN_ROUTES = [("GET", "/queue"), ("DELETE", "/queue/1"), ("GET", "/candidates?status=approved")]


def test_access_checks_cover_every_route(app):
    prefix = "/api/{topic_slug}/studio"
    paths = app.openapi()["paths"]
    found = {
        (method.upper(), path.removeprefix(prefix))
        for path, methods in paths.items()
        if path.startswith(prefix)
        for method in methods
    }
    assert len(found) == len(ROUTES)


@pytest.mark.parametrize("method,path", ROUTES)
def test_players_have_no_access(music, mailer, method, path):
    assert music.request(method, API + path, json={}).status_code == 401
    sign_in(music, mailer)
    assert music.request(method, API + path, json={}).status_code == 403


@pytest.mark.parametrize("method,path", ADMIN_ROUTES)
def test_only_admins_see_whats_coming_up(studio, music_db, method, path):
    assert studio.request(method, API + path).status_code == 403
    music_db.execute(update(User).values(role="admin"))
    music_db.commit()
    assert studio.request(method, API + path).status_code != 403


def test_empty_database(studio):
    assert set(ok(studio.get(f"{API}/summary")).values()) == {0}
    assert ok(studio.get(f"{API}/words")) == {"total": 0, "items": []}
    assert ok(studio.get(f"{API}/categories")) == {"total": 0, "items": []}


def test_adding_a_word_reports_what_happened(studio):
    instruments, fish = add_category(studio), add_category(studio, "fish", False)
    bass = add_word(studio, instruments, "Bass")
    assert bass["result"] == "created"
    assert add_word(studio, instruments, " French   horn ")["result"] == "created"
    assert add_word(studio, fish, "BASS") == {"id": bass["id"], "result": "linked"}
    assert add_word(studio, fish, "bass") == {"id": bass["id"], "result": "already_there"}
    assert [w["text"] for w in words_in(studio, instruments)] == ["bass", "french horn"]


def test_names_are_lowercased_and_can_be_short(studio):
    category = add_category(studio, "Dance MUSIC", notes="Keep Capitals")
    add_words(studio, category, "DJ", "C", "Björk", "Bjo\u0308rk")
    detail = ok(studio.get(f"{API}/categories/{category}"))
    assert (detail["name"], detail["notes"]) == ("dance music", "Keep Capitals")
    assert [w["text"] for w in detail["words"]] == ["björk", "c", "dj"]
    ok(studio.post(f"{API}/words", json={"text": "ÉCLAIR"}))
    assert word_id(studio, "éclair")


def test_lowercasing_cant_exceed_the_length_limit(studio):
    longer = "İ" * 30  # 60 characters in lowercase
    assert studio.post(f"{API}/words", json={"text": longer}).status_code == 422
    path = f"{API}/categories/{add_category(studio)}/words"
    assert studio.post(path, json={"text": longer}).status_code == 422


def test_category_list_includes_words(studio):
    instruments, fish = add_category(studio), add_category(studio, "fish", False)
    empty = add_category(studio, "empty")
    add_words(studio, instruments, "horn", "bass", "drum")
    add_words(studio, fish, "bass")
    ok(studio.delete(f"{API}/words/{word_id(studio, 'horn')}"))
    items = ok(studio.get(f"{API}/categories"))["items"]
    assert {c["id"]: c["words"] for c in items} == {
        instruments: ["bass", "drum"],
        fish: ["bass"],
        empty: [],
    }


def test_topical_is_derived_from_categories(studio):
    instruments, fish = add_category(studio), add_category(studio, "fish", False)
    add_words(studio, instruments, "bass")
    add_words(studio, fish, "bass", "sole")
    words = {w["text"]: w for w in ok(studio.get(f"{API}/words"))["items"]}
    assert words["bass"]["is_topical"] and not words["sole"]["is_topical"]
    ok(studio.patch(f"{API}/categories/{instruments}", json={"is_topical": False}))
    assert not ok(studio.get(f"{API}/words/{words['bass']['id']}"))["is_topical"]


def test_word_list_shows_each_categorys_difficulty(studio):
    hard = add_category(studio, "hard", difficulty=2)
    easy = add_category(studio, "easy", difficulty=0)
    add_words(studio, hard, "bass")
    add_words(studio, easy, "bass")
    [word] = ok(studio.get(f"{API}/words"))["items"]
    assert [(c["id"], c["difficulty"]) for c in word["categories"]] == [(easy, 0), (hard, 2)]


def test_lists_that_show_what_needs_work(studio):
    instruments, fish = add_category(studio), add_category(studio, "fish", False)
    add_words(studio, instruments, "bass", "drum", "viola", "horn")
    add_words(studio, fish, "bass")
    needs = ok(studio.get(f"{API}/categories", params={"only": "needs_words"}))
    assert [c["name"] for c in needs["items"]] == ["fish"]
    one = ok(studio.get(f"{API}/words", params={"only": "one_meaning"}))
    assert {w["text"] for w in one["items"]} == {"drum", "viola", "horn"}
    assert ok(studio.get(f"{API}/summary")) == {
        "words": 4,
        "categories": 2,
        "links": 5,
        "usable_categories": 1,
        "categories_needing_words": 1,
        "words_with_one_meaning": 3,
    }
    assert {w["text"]: w["meanings"] for w in words_in(studio, instruments)}["bass"] == 2


def test_search_ranks_and_escapes(studio):
    category = add_category(studio)
    add_words(studio, category, "snare drum", "drummer", "drum", "100%")

    def search(text):
        items = ok(studio.get(f"{API}/words", params={"search": text}))["items"]
        return [w["text"] for w in items]

    assert search("DRUM") == ["drum", "drummer", "snare drum"]
    assert search("%") == ["100%"]
    assert search("_") == []


def test_paging(studio):
    category = add_category(studio)
    add_words(studio, category, *[f"w{i}" for i in range(60)])
    first = ok(studio.get(f"{API}/words"))
    second = ok(studio.get(f"{API}/words", params={"offset": 50}))
    assert first["total"] == 60
    assert len({w["id"] for w in first["items"] + second["items"]}) == 60


def test_duplicates_are_refused(studio):
    add_category(studio)
    body = {"name": " Instruments ", "is_topical": True, "difficulty": 0}
    assert studio.post(f"{API}/categories", json=body).status_code == 409
    drum = ok(studio.post(f"{API}/words", json={"text": "drum"}))["id"]
    assert studio.post(f"{API}/words", json={"text": "drum"}).status_code == 409
    ok(studio.post(f"{API}/words", json={"text": "horn"}))
    assert studio.patch(f"{API}/words/{drum}", json={"text": "HORN"}).status_code == 409
    ok(studio.patch(f"{API}/words/{drum}", json={"text": "DRUM"}))  # its own name is fine


def test_links(studio):
    category = add_category(studio)
    drum = ok(studio.post(f"{API}/words", json={"text": "drum"}))["id"]
    body = {"word_id": drum, "category_id": category}
    link = ok(studio.post(f"{API}/links", json=body))["id"]
    assert studio.post(f"{API}/links", json=body).status_code == 409
    ok(studio.patch(f"{API}/links/{link}", json={"difficulty_override": 3}))
    ok(studio.patch(f"{API}/links/{link}", json={"example_sentence": "Hit it."}))
    row = ok(studio.get(f"{API}/words/{drum}"))["categories"][0]
    assert (row["difficulty_override"], row["example_sentence"]) == (3, "Hit it.")
    ok(studio.patch(f"{API}/links/{link}", json={"difficulty_override": None}))
    assert words_in(studio, category)[0]["difficulty_override"] is None
    ok(studio.delete(f"{API}/links/{link}"))
    assert words_in(studio, category) == []
    ok(studio.get(f"{API}/words/{drum}"))  # the word itself stays


def test_deleting_hides_links_and_adding_back_keeps_ids(studio):
    category = add_category(studio)
    add_words(studio, category, "drum", "horn")
    before = {w["text"]: (w["word_id"], w["link_id"]) for w in words_in(studio, category)}
    ok(studio.delete(f"{API}/words/{before['drum'][0]}"))
    assert [w["text"] for w in words_in(studio, category)] == ["horn"]
    assert studio.get(f"{API}/words/{before['drum'][0]}").status_code == 404

    assert add_word(studio, category, "drum")["result"] == "created"
    after = {w["text"]: (w["word_id"], w["link_id"]) for w in words_in(studio, category)}
    assert after["drum"] == before["drum"]

    ok(studio.delete(f"{API}/categories/{category}"))
    assert ok(studio.get(f"{API}/summary"))["links"] == 0
    assert add_category(studio, "Instruments", difficulty=2) == category
    detail = ok(studio.get(f"{API}/categories/{category}"))
    assert (detail["name"], detail["difficulty"], detail["words"]) == ("instruments", 2, [])


def test_contributions_are_recorded(studio, music_db):
    category = add_category(studio)
    add_words(studio, category, "drum")
    ok(studio.patch(f"{API}/categories/{category}", json={"difficulty": 1}))
    ok(studio.patch(f"{API}/categories/{category}", json={"difficulty": 1}))  # no change
    ok(studio.delete(f"{API}/words/{word_id(studio, 'drum')}"))
    rows = music_db.scalars(select(Contribution).order_by(Contribution.id)).all()
    assert [(r.action, r.entity_type) for r in rows] == [
        ("create", "category"),
        ("create", "word"),
        ("create", "link"),
        ("update", "category"),
        ("delete", "link"),
        ("delete", "word"),
    ]
    assert rows[3].details == {"difficulty": {"from": 0, "to": 1}}
    assert len({r.user_id for r in rows}) == 1


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("POST", "/words", {"text": "   "}),
        ("POST", "/words", {"text": "x" * 51}),
        ("POST", "/words", {"text": "a\u0000b"}),
        ("POST", "/categories", {"name": "x", "is_topical": True, "difficulty": 4}),
        ("POST", "/categories", {"name": "x", "difficulty": 1}),
        ("PATCH", "/categories/1", {"name": None}),
        ("PATCH", "/categories/1", {"is_topical": None}),
        ("PATCH", "/links/1", {"difficulty_override": -1}),
        ("POST", "/categories/1/words", {"text": "   "}),
        ("POST", "/categories/1/words", {"text": "x" * 51}),
        ("POST", "/categories/1/words", {"texts": ["drum"]}),
        ("GET", "/words/99999999999", None),
    ],
)
def test_bad_input_is_refused(studio, method, path, body):
    category = add_category(studio)
    add_words(studio, category, "drum")
    assert studio.request(method, API + path, json=body).status_code == 422


def test_odd_characters_dont_crash(studio):
    category = add_category(studio, notes="a\u0000b")
    path = f"{API}/categories/{category}/words"
    assert studio.post(path, json={"text": "a\u0000b"}).status_code == 422
    ok(studio.get(f"{API}/words", params={"search": "\u0000"}))
    ok(studio.get(f"{API}/categories", params={"search": "\u0000"}))


def test_parallel_edits_dont_conflict(studio, music_db):
    categories = [add_category(studio, f"c{i}") for i in range(4)]
    texts = [f"w{i}" for i in range(20)]

    def add(i):
        order = texts if i % 2 else texts[::-1]
        return add_words(studio, categories[i % 4], *order)

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(add, range(8)))
    assert music_db.scalar(select(func.count()).select_from(Word)) == 20
    assert music_db.scalar(select(func.count()).select_from(Link)) == 80
