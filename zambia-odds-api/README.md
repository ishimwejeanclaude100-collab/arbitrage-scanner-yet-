# Zambia Odds API

Aggregated odds from **Zambia-based bookmakers** plus international sharps, served as a
REST API that is **wire-compatible with The Odds API v4**, plus an **arbitrage research
dashboard**. Built for research use: scan cross-bookmaker arbitrage, middles, and best
prices in one place — through the same shapes, params and auth conventions that The Odds
API clients already speak.

## v2.2 — upstream provider integration (scan + diagnostics, config-driven auth)

The operator surface now scans a real upstream odds provider (The Odds API v4 protocol,
direct or via any compatible proxy) and reports exactly what the provider returned —
never fabricated results:

- **Configuration (env only, nothing hard-coded)**: `ODDS_API_KEY` (required — the app
  fails clearly with `CONFIG_MISSING` before any upstream call if unset),
  `ODDS_API_BASE_URL` (default `https://api.the-odds-api.com`; point it at an
  intermediary/proxy that speaks the same v4 protocol), `ODDS_API_KEY_HEADER`
  (empty → `apiKey` query param, the direct provider's documented auth; set e.g.
  `x-api-key` or `Authorization` + `ODDS_API_AUTH_SCHEME=bearer` for proxies),
  `ODDS_API_REGIONS` (default `zm,uk,eu`), `ODDS_API_MARKETS`
  (default `h2h,spreads,totals`), plus timeout/retries/cache-TTL knobs. Base URLs are
  slash-normalized; the key never appears in logs, errors, or responses.
- **`GET /health`** (public) — service + provider config summary without key material.
- **`GET /diagnostics/odds-provider`** (requires `x-api-key: $APP_API_KEY`) — makes a
  minimal authenticated upstream call and returns reachability, authentication status,
  HTTP status, the provider error code (e.g. `INVALID_KEY`), quota headers, and safe
  next steps. A 401/`INVALID_KEY` diagnosis never claims sportsbooks were reached.
- **`POST /arbitrage/scan`** (same app auth) — calls the configured provider for the
  requested sports (default `upcoming`), regions and markets; returns coverage
  (`sports[]`, `markets[]`, `books[]`, `regions[]`, `events_count`, `warnings[]`),
  quota info, and arbitrage/middle opportunities computed by the v2 engine.
  Upstream failures (401/403/429/5xx/timeout/malformed) produce **zero opportunities**
  plus structured warnings (`UPSTREAM_AUTHENTICATION_FAILED`, `RATE_LIMITED`,
  `PROVIDER_ERROR`, `UPSTREAM_TIMEOUT`, `UPSTREAM_MALFORMED_RESPONSE`, ...
  ). Synthetic results only when the request explicitly sets `"use_test_data": true`.
- **Region reality check**: api.the-odds-api.com has **no `zm` region** (uk, us, us2,
  eu, au, ca, de, fr, se only) and does **not** carry Zambia-local bookmakers
  (betpawa/premierbet/supabets/meridianbet are absent upstream; `betway` is the UK
  book). The scanner detects `INVALID_REGION`, retries with the supported subset and
  flags `REGION_UNAVAILABLE` — and the Firecrawl connector layer remains the source for
  actual Zambia books. See `docs/odds-provider.md`.
- Successful odds responses are cached for `ODDS_API_CACHE_TTL_SECONDS` (default 60s)
  so repeated scans don't burn quota; retries are bounded and only for network/5xx;
  4xx auth errors are never retried.

## v2.1 — The Odds API v4 parity layer

The public interface now mirrors The Odds API v4:

- **Auth**: `apiKey` query parameter or `x-api-key` header. Errors carry the upstream
  codes (`MISSING_KEY`, `INVALID_KEY`, `DEACTIVATED_KEY`, `OUT_OF_USAGE_CREDITS`,
  `EXCEEDED_FREQ_LIMIT`), and every response carries `x-requests-remaining`,
  `x-requests-used`, `x-requests-last`. Keys persist in `data/api_keys.json`
  (issue/revoke via the admin endpoints below). Odds calls cost `markets x regions`
  credits (upstream formula); sports/events/scores calls are free; 30 req/s limit.
- **Endpoints**: `/v4/sports/`, `/v4/sports/{sport_key}/odds/`,
  `/v4/sports/{sport_key}/events/`, `/v4/sports/{sport_key}/events/{eventId}/odds/`,
  `/v4/sports/{sport_key}/scores/` — with `regions=`, `markets=`, `oddsFormat=decimal|american`,
  `dateFormat=iso|unix`, `eventIds=`, `all=`, `daysFrom=` params.
- **Response schema**: events carry 32-char hex ids, `sport_key`, `sport_title`,
  `commence_time`, `home_team`, `away_team`, `bookmakers[]{key,title,last_update,
  markets[]{key,last_update,outcomes[]{name,price,point?}}}`. Soccer `h2h` includes
  `Draw`; `totals` outcomes are `Over/Under` with `point`; `spreads` outcomes are the
  team names with signed `point` (home `-line` / away `+line` share one market entry).
- **Sport keys**: upstream-style `group_league` keys (`soccer_epl`, `basketball_nba`,
  `americanfootball_nfl`, ...) plus documented Zambia-research extensions
  (`soccer_zambia_super_league`, ..., flagged `"extension": true` in `/v4/sports`).
  `upcoming` works as the bulk sport key.
- **Normalization**: internal captures are converted to the upstream wire format by
  `app/normalizer.py` (odds formats, timestamps, outcome names, region/market filters) —
  no hand-shaped JSON in routes.

## v2 — blueprint-adapted taxonomy (markets & sports expansion)

The taxonomy follows the uploaded blueprint (`odds-api-catalog.yaml`, seed snapshot of
The Odds API v4): market keys (`h2h`, `h2h_3_way`, `totals`, `spreads`, `btts`,
`draw_no_bet`, `double_chance`, `correct_score`, `halftime_fulltime`, `outrights`),
outcome shapes (`home/draw/away`, `over/under + point`, `yes/no`), and catalog-driven
arb eligibility (partial grids like `correct_score` are never arb-scanned, so the engine
cannot produce false positives). Legacy `1x2`/`total` keys are accepted as aliases.

Sports expanded to 10 groups (soccer, basketball, tennis, rugby union/league, cricket,
boxing, MMA, American football, ice hockey). Stake's connector parses two-way
basketball cards (sport + league detected from URL) and also scrapes per-sport pages;
Betway's slips map over/under to `totals` with lines.

**Coverage fix**: each book now serves the *union* of its live capture and its fallback
snapshot — live prices win on identical book/market/outcome/line keys, unmatched demo
fixtures are kept. A live page returning a handful of events no longer shrinks the API
to "only a few events"; the fallback corpus (40 fixtures across 8 sport groups) is
always the coverage floor. 89 tests, 86% coverage.

## Bookmakers (v1)

| Book | Market | Data mode (hybrid) |
|---|---|---|
| Betway Zambia | 🇿🇲 ZM | live capture parse (featured slips) |
| BetPawa Zambia | 🇿🇲 ZM | fallback snapshot (JS-only grid) |
| Premier Bet Zambia | 🇿🇲 ZM | fallback snapshot (bot-blocked) |
| Meridianbet | 🇿🇲 ZM | live capture parse (featured matches) |
| Supabets Zambia | 🇿🇲 ZM | fallback snapshot (blocked) |
| 1xBet Zambia | 🇿🇲 ZM | fallback snapshot (geo-gated) |
| 888sport | 🌍 INT | fallback snapshot (client-rendered grid) |
| 1win | 🌍 INT | fallback snapshot (async feed) |
| Stake | 🌍 INT | live capture parse (featured cards) |
| Pinnacle | 🌍 INT | fallback snapshot (blocked) |

Hybrid mode: on every refresh the API tries a **live Firecrawl capture** of each bookmaker's
page and parses it with the connector. Books that block scraping (or render odds only after
XHR) fall back to bundled **demo snapshots** (realistic Zambian Super League + international
fixtures with engineered arb/middle cases). Every book's status, source and capture
provenance is exposed via `/api/bookmakers`.

Method note (adapting the api-anything philosophy): connectors only parse what is actually
observable in a capture — no odds are ever invented, and blocked sites are documented with
their observed failure mode rather than guessed endpoints.

## Run

```bash
pip install -r requirements.txt
cp .env.example .env          # then paste your FIRECRAWL_API_KEY / EXA_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 3000
```

Dashboard: `http://localhost:3000/` · OpenAPI docs: `http://localhost:3000/docs`

Without a Firecrawl key the API still works entirely on fallback snapshots.

## API — The Odds API v4 compatible (auth required)

```bash
KEY=<your 40-char hex key>
BASE=http://localhost:3000

curl "$BASE/v4/sports/?apiKey=$KEY"
curl "$BASE/v4/sports/upcoming/odds/?apiKey=$KEY&regions=zm,eu&markets=h2h,spreads,totals"
curl "$BASE/v4/sports/soccer_epl/events/?apiKey=$KEY"
curl "$BASE/v4/sports/upcoming/events/?apiKey=$KEY"                     # then pick an id
curl "$BASE/v4/sports/upcoming/events/<eventId>/odds/?apiKey=$KEY&markets=h2h&oddsFormat=american"
curl "$BASE/v4/sports/basketball_nba/scores/?apiKey=$KEY&daysFrom=1"
```

| Endpoint | Credits | Description |
|---|---|---|
| `GET /v4/sports/?all=` | 0 | sport catalog (`extension: true` = Zambia research key) |
| `GET /v4/sports/{sport_key}/odds/?regions=&markets=&oddsFormat=&dateFormat=&eventIds=` | markets × regions | full event objects with bookmakers/markets/outcomes |
| `GET /v4/sports/{sport_key}/events/?dateFormat=` | 0 | event stubs without odds |
| `GET /v4/sports/{sport_key}/events/{eventId}/odds/?markets=&regions=&oddsFormat=` | markets × regions | one event, by 32-char hex id |
| `GET /v4/sports/{sport_key}/scores/?daysFrom=&dateFormat=` | 0 | live/completed shape (captures are pre-match, so `completed: false`) |

`regions` accepts `zm` (Zambia books), `uk`, `eu`, `us`, `au`, ...; the default
`zm,uk,eu` covers our registry. Quota headers ride on every response.

## API — legacy research surface (no auth, powers the dashboard)

| Endpoint | Description |
|---|---|
| `GET /api/health` | service status, key presence, last refresh |
| `GET /api/sports` | catalog of sport groups (blueprint taxonomy) |
| `GET /api/markets` | catalog of market keys, outcome shapes, arb eligibility |
| `GET /api/bookmakers` | registry with status, source, provenance |
| `GET /api/events?sport=&q=` | matched events across books |
| `GET /api/events/{id}/odds?market=1x2` | per-book odds for one event |
| `POST /api/refresh` | scrape/refresh all bookmakers now |
| `GET /api/arbitrage?min_pct=0&stake=1000&kind=all&markets=` | dutched arb + middle opportunities |
| `GET /api/best-prices?market=` | best price matrix + book margin per event |
| `GET /api/research/search?q=` | Exa web search (research tooling) |
| `GET /api/research/scrape?url=` | Firecrawl capture of any page (research tooling) |
| `GET /api/keys` · `POST /api/keys?label=&quota=` · `DELETE /api/keys/{key}` | admin: issue / list / revoke API keys |

Arbitrage math: `arb_pct = (1 / Σ(1/odds_best) − 1) × 100` — the guaranteed ROI when
dutching `stake` across the best prices. Stakes are distributed to equalize the payout.
Middles pair an Over at the lower line with an Under at the higher line across two books.

## Layout

```
app/
  main.py               FastAPI app + dashboard
  models.py             Event / Offer / Bookmaker / ArbOpportunity (pydantic)
  upstream.py           upstream Odds API v4 client (env config, auth modes, errors, cache)
  scan.py               POST /arbitrage/scan service (mapping, coverage, warnings)
  matching.py           team-name normalization, aliases, fuzzy event matching
  arbitrage.py          arb %, dutching, middles, best-price matrix (pure, tested)
  store.py              hybrid refresh cycle + merge + state persistence
  connectors/           per-book parsers with provenance registry
  clients/              minimal Firecrawl + Exa httpx clients
  routes/api.py         REST endpoints
  routes/v4.py          The Odds API v4 parity layer
  routes/ops.py         /health, /diagnostics/odds-provider, /arbitrage/scan (app-key auth)
static/dashboard.html   single-page arbitrage dashboard
data/demo/              fallback snapshots per bookmaker
data/snapshots/         raw page captures (research evidence)
scripts/                research + demo-data generators (repo-level /scripts)
tests/                  151 tests: arb math, matching, parsers, catalog, v4 routes,
                        upstream client + scan/diagnostics endpoints (all mocked)
```

Name matching uses [RapidFuzz](https://github.com/rapidfuzz/RapidFuzz) when installed
(with a difflib fallback); event matching is order-insensitive with team-name
normalization + kickoff-proximity checks.

## Research workflow

1. `/api/refresh` → live captures for reachable books, fallback elsewhere.
2. `/api/arbitrage?min_pct=0` → every cross-book edge, dutched stakes in ZMW.
3. Dashboard tabs: opportunities, best prices, bookmaker provenance, matched events,
   plus built-in Exa search / Firecrawl scrape tools for further research.

## Deploy (public endpoint, not just localhost)

The service is a plain FastAPI app, so any Python host works. Options, easiest first:

1. **Render (one click)** — fork/clone this repo, then open
   `https://render.com/deploy?repo=<your-repo-url>`. The bundled `render.yaml` creates a
   free web service; paste `FIRECRAWL_API_KEY` (and optionally `EXA_API_KEY`) in the
   dashboard when asked. You get `https://<service>.onrender.com` — a real public
   endpoint other agents can hit.
2. **Railway** — `railway init` in a clone, then `railway up`. `railway.json` +
   `Dockerfile` are preconfigured; add the env vars in the project settings.
3. **Fly.io** — `fly launch` (Dockerfile detected), then `fly deploy`. Set secrets with
   `fly secrets set FIRECRAWL_API_KEY=...`.
4. **Docker anywhere** — `docker build -t zambia-odds-api . && docker run -p 8000:8000
   -e FIRECRAWL_API_KEY=... zambia-odds-api`.

After deploy, issue a key for your agent: `curl -X POST
"https://<host>/api/keys?label=my-agent&quota=5000"` (admin surface), or copy the
bootstrap key from `data/api_keys.json`. Then hand the agent `https://<host>/v4/...`
plus the key — the same flow as The Odds API.

Note on region-gated books: Stake's per-sport pages and 1xBet's line pages serve
content by visitor region. A deploy in the EU/UK unlocks more live captures than a
US-located worker (observed in the round-4 scan).

## Security

Keys live only in `.env` (gitignored) and are read via environment variables — never
hardcoded in source, URLs, logs, or the frontend. `ODDS_API_KEY` (upstream provider)
and `APP_API_KEY` (operator endpoint auth) are separate secrets; the diagnostics and
scan endpoints return `api_key_present` / `api_key_preview` flags instead of values,
and provider error text is scrubbed of the key before it is logged or returned.

If a key was ever shared in a chat, screenshot, or commit, treat it as compromised:
rotate it in the provider dashboard, then update `ODDS_API_KEY` (or the proxy's secret
manager) — never paste the replacement into code or docs.
