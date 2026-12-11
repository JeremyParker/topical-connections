# Deploying FourFour

How to put FourFour on the internet. None of this has been run yet, so expect
to adjust details as you go, and update this guide when you do.

There is no staging copy for now: with no live users, we deploy straight to
production. The staging setup is written but parked; see
[Later: a staging copy](#later-a-staging-copy-parked).

## How it fits together

| Part | Where | Address |
|---|---|---|
| Website | Cloudflare Workers (static files) | `fourfour.com` |
| API | Fly, behind Cloudflare | `api.fourfour.com` |
| Database | Neon Postgres, London | its own project |
| Email | Resend | the same domain |

`fourfour.com` stands for whatever domain you choose. Keep the API one level
below the domain (`api.fourfour.com`), so that Cloudflare's free certificate
covers it.

Cloudflare sits in front of the API so that it can cache today's game for
everyone until midnight UTC. Most visits then never reach Fly or Neon, and both
can sleep.

## 1. Choose the domain and fill in the placeholders

Placeholders end in `.example`. The API refuses to start, and the website
refuses to build, until they're replaced:

- `backend/topics.production.toml`: the sender address and the website's
  address (`origins`)
- `frontend/.env.production`: the API's address

The Fly app name in `backend/fly.production.toml` must be unique across all of
Fly. Change it if it's taken.

## 2. Accounts

- **Cloudflare**: add the domain and switch its nameservers to Cloudflare. All
  DNS below is set there.
- **Fly**: install `flyctl` and run `fly auth login`.
- **Neon** and **Resend**: sign up.

Check current prices and free-tier limits for each before committing. They
conflicted when checked in November 2026.

## 3. Database (Neon)

Create a Neon project in AWS London (`aws-eu-west-2`), next to the Fly region
`lhr`. Copy its **direct** (not pooled) connection string. It should end with
`?sslmode=require`.

## 4. Email (Resend)

1. Add the domain in Resend, and add the DNS records it shows (SPF and DKIM)
   in Cloudflare. Set them to **DNS only**, not proxied.
2. Add a DMARC record: a TXT record named `_dmarc` with
   `v=DMARC1; p=none; rua=mailto:you@yourdomain`. Once reports show that real
   mail passes, change `p=none` to `p=quarantine`.
3. Create an API key with sending access only.

## 5. API (Fly)

From `backend/`:

    fly apps create fourfour-api
    fly secrets set --config fly.production.toml \
      SECRET_KEY="$(openssl rand -base64 48)" \
      RESEND_API_KEY=re_... \
      DATABASE_URL_MUSIC="postgresql://...?sslmode=require"
    fly deploy --config fly.production.toml

Each deploy first runs the migrations on a temporary machine. If they fail, the
deploy stops and the old version keeps running.

Changing `SECRET_KEY` later signs everyone out, including anonymous players,
who then lose their stats. Keep a copy somewhere safe.

Then give it its address:

    fly certs add api.fourfour.com --config fly.production.toml

## 6. DNS and caching (Cloudflare)

1. Add a CNAME record `api` pointing to `fourfour-api.fly.dev`, **proxied**
   (orange cloud).
2. `fly certs show api.fourfour.com` lists an `_acme-challenge` record for
   Fly's certificate. Add it in Cloudflare as **DNS only**.
3. Under SSL/TLS, set the encryption mode to **Full (strict)**.
4. Under Caching → Cache Rules, create a rule:
   - When: hostname equals `api.fourfour.com` **and** URI path ends with
     `/games/today`
   - Then: eligible for cache. Edge TTL: use the cache-control header if
     present, **bypass cache if not**. Browser TTL: respect origin.
5. Add a redirect rule from `www.fourfour.com` to `fourfour.com`. Each topic
   allows one website address.

The API marks today's game as cacheable until midnight UTC, and "no game today"
for 60 seconds. Everything else is never cached, because it isn't eligible.

The API trusts Cloudflare's `CF-Connecting-IP` header only on requests that
come from Cloudflare's addresses, which are listed in the Fly config. Check
them against <https://www.cloudflare.com/ips/> now and then.

## 7. Website (Cloudflare Workers)

From `frontend/`:

    npx wrangler login
    npm run deploy:production

Then, in the Cloudflare dashboard: Workers → `fourfour` → Settings →
Domains & Routes → add the custom domain `fourfour.com`.

The build writes a `_headers` file with security headers. Its content security
policy allows the page to call only its own site and the API.

## 8. Make yourself an admin

    fly ssh console --config fly.production.toml \
      -C "python -m app.cli set-role music you@example.com admin"

## 9. Check it before telling anyone

- [ ] Sign in: the code email arrives, isn't in spam, and its headers show
      SPF, DKIM and DMARC passing.
- [ ] Add content in the studio, generate games and approve one. The first
      request for today's game serves it.
- [ ] Today's game loads. Run
      `curl -sI https://api.fourfour.com/api/music/games/today` twice:
      the second shows `cf-cache-status: HIT`.
- [ ] Finish a game while signed out, then reload: the result and stats stay.
- [ ] `fly logs --config fly.production.toml` shows no errors. Rate limits work
      per visitor, not for everyone at once.
- [ ] On real phones (iOS Safari and Android Chrome): play, share, and check
      the layout. Try Firefox too, and a screen reader.
- [ ] After a few idle minutes, the API wakes on the next request within a
      second or two.

## 10. Before launch day

- Approve enough games to fill the queue ahead of launch day.
- Check Neon's restore window on your plan, and know how to restore before you
  need to.

## Day to day

- Deploy the API: `fly deploy --config fly.production.toml` from `backend/`.
- Deploy the website: `npm run deploy:production` from `frontend/`.
- GitHub runs the tests, linting and a Docker build on every push and pull
  request (`.github/workflows/ci.yml`). Deploys stay manual for now.
- Change how a topic's games are generated in its `generator` table in
  `backend/topics.production.toml` (see `backend/topics.toml`), then deploy.
  Each candidate records the algorithm that made it, in `candidates.algorithm`.

## Later: a staging copy (parked)

Once there are live users, add a staging copy so changes can be checked before
they reach players. Its configuration already exists and is tested, so
restoring it is mostly a matter of running commands:

| File | What it holds |
|---|---|
| `backend/fly.staging.toml` | the Fly app `fourfour-api-staging` |
| `backend/topics.staging.toml` | sender and website addresses for staging |
| `frontend/.env.staging` | the staging API's address |
| `frontend/wrangler.jsonc` | the `staging` env, Worker `fourfour-staging` |
| `frontend/package.json` | `build:staging` and `deploy:staging` |

Staging runs exactly as production does (`ENVIRONMENT=production`), with its
own database, so nothing done there touches real players. Its addresses are
`staging.fourfour.com` and `api-staging.fourfour.com` (`api-staging`, not
`api.staging`, so that Cloudflare's free certificate covers it).

To set it up:

1. Replace the `.example` placeholders in the three staging files above.
2. Create a second Neon project for staging, in AWS London, and copy its
   direct connection string.
3. From `backend/`:

       fly apps create fourfour-api-staging
       fly secrets set --config fly.staging.toml \
         SECRET_KEY="$(openssl rand -base64 48)" \
         RESEND_API_KEY=re_... \
         DATABASE_URL_MUSIC="postgresql://...?sslmode=require"
       fly deploy --config fly.staging.toml
       fly certs add api-staging.fourfour.com --config fly.staging.toml

4. In Cloudflare, repeat step 6 for `api-staging` (CNAME to
   `fourfour-api-staging.fly.dev`, the `_acme-challenge` record, and a cache
   rule for `api-staging.fourfour.com`).
5. From `frontend/`, run `npm run deploy:staging`, then add the custom domain
   `staging.fourfour.com` to the Worker `fourfour-staging`.
6. Make yourself an admin with `--config fly.staging.toml`, and run the step 9
   checks against the staging addresses.
7. Keep staging private, since nothing restricts who can visit it:
   - Put Cloudflare Access (free for up to 50 users) on both
     `staging.fourfour.com` and `api-staging.fourfour.com`, allowing only your
     team's email addresses. Check that the website's calls to the API still
     carry the Access cookie.
   - Set `"workers_dev": false` in the `staging` env of `frontend/wrangler.jsonc`,
     so the Worker isn't also reachable at its `workers.dev` address.
   - Make the staging API refuse requests that don't come from Cloudflare's
     addresses (`CDN_IP_RANGES`), so `fourfour-api-staging.fly.dev` can't be
     used to get around Access.
   - Send `X-Robots-Tag: noindex` from staging, so search engines don't
     list it.
8. Then deploy to staging first, check it, and only then deploy to production.
