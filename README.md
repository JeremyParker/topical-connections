# topical-connections

A daily word-matching game with a separate version for each topic. The first is
FourFour, about music. See [plan.txt](plan.txt) for the design.

## Run locally

With Docker only:

    docker compose up

Open http://localhost:5173. This runs the database, the API and the website,
migrates the database, and reloads when you change code in `backend/` or
`frontend/`. Login codes are printed in the API's output
(`docker compose logs -f backend`).

To give someone access to the studio (this also invites new users):

    docker compose exec backend uv run python -m app.cli set-role music you@example.com admin

After changing dependencies, restart that service (`docker compose restart
backend` or `frontend`) to install them.

### Debugging the API

The API runs under [debugpy](https://github.com/microsoft/debugpy), so a
debugger can attach at any time while `docker compose up` is running. In VS
Code, open this folder and choose **Attach to backend** in Run and Debug
(`.vscode/launch.json`). Breakpoints set in `backend/` then stop the API, and
keep working as the code reloads.

The debugger port, 5678, is published only to this machine, because anyone who
connects can run code. debugpy is a development dependency, so production
images don't include it.

### Without Docker for the app

Needs [uv](https://docs.astral.sh/uv/) and Node 22. Run only the database in
Docker:

    docker compose up -d database
    cd backend
    cp .env.example .env
    uv run python -m app.cli migrate
    uv run uvicorn app.main:create_app --factory --reload

In another terminal:

    cd frontend
    npm install
    npm run dev

Use `uv run python -m app.cli ...` for the commands in this README.

## Test

    cd backend && uv run pytest && uv run ruff check .
    cd frontend && npm run check

Or, with Docker Compose running:

    docker compose exec backend uv run pytest

Tests create and drop their own databases, `test_music` and `test_biology`.

## Change the schema

Edit `backend/app/models.py`, then, with your local database migrated:

    docker compose exec backend uv run python -m app.cli makemigration "what changed"
    docker compose exec backend uv run python -m app.cli migrate

The new file appears in `backend/migrations/versions/`. Read it before
committing it. (Without Docker for the app, run the same commands from
`backend/` without the `docker compose exec backend` prefix.)

## Add a topic

1. Create an empty database. Locally:
   `docker compose exec database createdb -U dev <slug>`
2. Add an entry to `backend/topics.toml`, and set its database URL variable
   (for Docker Compose, in the backend's `environment` in `docker-compose.yml`).
3. Run `python -m app.cli migrate --topic <slug>`. Docker Compose also migrates
   every topic whenever the backend starts.
4. Build the frontend with `VITE_TOPIC=<slug>`, and `VITE_API_BASE` set to an API
   address on the topic's own domain. Otherwise browsers may block its cookies.
   Each deployment needs its own entries, in its `topics.<deployment>.toml` and
   `frontend/.env.<deployment>`.

The slug in each URL (`/api/<slug>/...`) selects the topic, and so the database.
The API address doesn't, so all topics' API addresses can point to one server.

To deploy a topic on its own, set `ENABLED_TOPICS=<slug>`.

## Deploy

See [DEPLOY.md](DEPLOY.md): Fly for the API, Neon for databases, Cloudflare for
the website and caching, and Resend for email.

## Production settings

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | At least 32 random characters. Changing it signs everyone out. |
| `RESEND_API_KEY` | Sends login codes |
| `DATABASE_URL_<TOPIC>` | One per topic |
| `ENABLED_TOPICS` | Optional, comma-separated |
| `TOPICS_FILE` | The deployment's topics, e.g. `topics.production.toml` |
| `CLIENT_IP_HEADER` | The header in which the proxy puts the real client IP, such as `Fly-Client-IP`. Without it, everyone behind the proxy shares one rate limit. Only set a header the proxy always overwrites. |
| `CDN_IP_HEADER`, `CDN_IP_RANGES` | With a CDN in front of the proxy: the CDN's client IP header (`CF-Connecting-IP`), trusted only from the CDN's address ranges. |

In production, migrations don't run on startup. Fly runs
`python -m app.cli migrate` as a release step before each deploy (see
`backend/fly.*.toml`).
