# Deploying FourFour

How to put FourFour on the internet, first as a staging copy and then for real.
None of this has been run yet, so expect to adjust details as you go, and
update this guide when you do.

## How it fits together

| Part | Where | Staging | Production |
|---|---|---|---|
| Website | Cloudflare Workers (static files) | `staging.fourfour.com` | `fourfour.com` |
| API | Fly, behind Cloudflare | `api-staging.fourfour.com` | `api.fourfour.com` |
| Database | Neon Postgres, London | its own project | its own project |
| Email | Resend | shared domain | shared domain |

`fourfour.com` stands for whatever domain you choose. Keep the API one level
below the domain (`api-staging`, not `api.staging`), so that Cloudflare's free
certificate covers it.

Cloudflare sits in front of the API so that it can cache today's game for
everyone until midnight UTC. Most visits then never reach Fly or Neon, and both
can sleep.

Staging runs exactly as production does (`ENVIRONMENT=production`), with its
own database, so nothing you do there touches real players.

## 1. Choose the domain and fill in the placeholders

Placeholders end in `.example`. The API refuses to start, and the website
refuses to build, until they're replaced:

- `backend/topics.staging.toml` and `backend/topics.production.toml`: the
  sender address and the website's address (`origins`)
- `frontend/.env.staging` and `frontend/.env.production`: the API's address

The Fly app names in `backend/fly.staging.toml` and `backend/fly.production.toml`
must be unique across all of Fly. Change them if they're taken.

## 2. Accounts

- **Cloudflare**: add the domain and switch its nameservers to Cloudflare. All
  DNS below is set there.
- **Fly**: install `flyctl` and run `fly auth login`.
- **Neon** and **Resend**: sign up.

Check current prices and free-tier limits for each before committing. They
conflicted when checked in November 2026.

## 3. Database (Neon)

Create one Neon project for staging and one for production, both in AWS London
(`aws-eu-west-2`), next to the Fly region `lhr`. Copy each project's **direct**
(not pooled) connection string. It should end with `?sslmode=require`.

## 4. Email (Resend)

1. Add the domain in Resend, and add the DNS records it shows (SPF and DKIM)
   in Cloudflare. Set them to **DNS only**, not proxied.
2. Add a DMARC record: a TXT record named `_dmarc` with
   `v=DMARC1; p=none; rua=mailto:you@yourdomain`. Once reports show that real
   mail passes, change `p=none` to `p=quarantine`.
3. Create an API key with sending access only.

## 5. API (Fly), staging first

From `backend/`:

    fly apps create fourfour-api-staging
    fly secrets set --config fly.staging.toml \
      SECRET_KEY="$(openssl rand -base64 48)" \
      RESEND_API_KEY=re_... \
      DATABASE_URL_MUSIC="postgresql://...?sslmode=require"
    fly deploy --config fly.staging.toml

Each deploy first runs the migrations on a temporary machine. If they fail, the
deploy stops and the old version keeps running.

Changing `SECRET_KEY` later signs everyone out, including anonymous players,
who then lose their stats. Keep a copy somewhere safe.

Then give it its address:

    fly certs add api-staging.fourfour.com --config fly.staging.toml

## 6. DNS and caching (Cloudflare)

1. Add a CNAME record `api-staging` pointing to `fourfour-api-staging.fly.dev`,
   **proxied** (orange cloud).
2. `fly certs show api-staging.fourfour.com` lists an `_acme-challenge` record
   for Fly's certificate. Add it in Cloudflare as **DNS only**.
3. Under SSL/TLS, set the encryption mode to **Full (strict)**.
4. Under Caching → Cache Rules, create a rule:
   - When: hostname equals `api-staging.fourfour.com` **and** URI path ends
     with `/games/today`
   - Then: eligible for cache. Edge TTL: use the cache-control header if
     present, **bypass cache if not**. Browser TTL: respect origin.

The API marks today's game as cacheable until midnight UTC, and "no game today"
for 60 seconds. Everything else is never cached, because it isn't eligible.

The API trusts Cloudflare's `CF-Connecting-IP` header only on requests that
come from Cloudflare's addresses, which are listed in the Fly config. Check
them against <https://www.cloudflare.com/ips/> now and then.

## 7. Website (Cloudflare Workers)

From `frontend/`:

    npx wrangler login
    npm run deploy:staging

Then, in the Cloudflare dashboard: Workers → `fourfour-staging` → Settings →
Domains & Routes → add the custom domain `staging.fourfour.com`.

The build writes a `_headers` file with security headers. Its content security
policy allows the page to call only its own site and the API.

## 8. Make yourself an admin

    fly ssh console --config fly.staging.toml \
      -C "python -m app.cli set-role music you@example.com admin"

## 9. Check staging

- [ ] Sign in: the code email arrives, isn't in spam, and its headers show
      SPF, DKIM and DMARC passing.
- [ ] Add content in the studio, generate games, review one and schedule it
      for today.
- [ ] Today's game loads. Run
      `curl -sI https://api-staging.fourfour.com/api/music/games/today` twice:
      the second shows `cf-cache-status: HIT`.
- [ ] Finish a game while signed out, then reload: the result and stats stay.
- [ ] `fly logs --config fly.staging.toml` shows no errors. Rate limits work per
      visitor, not for everyone at once.
- [ ] On real phones (iOS Safari and Android Chrome): play, share, and check
      the layout. Try Firefox too, and a screen reader.
- [ ] After a few idle minutes, the API wakes on the next request within a
      second or two.

## 10. Production

Repeat steps 3 and 5–9 with the production names: `fly.production.toml`,
`api.fourfour.com`, `npm run deploy:production`, and the custom domain
`fourfour.com`. Also:

- Add a Cloudflare redirect rule from `www.fourfour.com` to `fourfour.com`.
  Each topic allows one website address.
- Schedule enough approved games ahead of launch day.
- Check Neon's restore window on your plan, and know how to restore before you
  need to.

## Day to day

- Deploy the API: `fly deploy --config fly.<staging|production>.toml` from
  `backend/`.
- Deploy the website: `npm run deploy:<staging|production>` from `frontend/`.
- Deploy to staging first, check it, then production.
- GitHub runs the tests, linting and a Docker build on every push and pull
  request (`.github/workflows/ci.yml`). Deploys stay manual for now.
