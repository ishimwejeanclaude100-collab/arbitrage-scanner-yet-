# Rwanda Odds Scan — 1win vs Winnerbet RW vs Gorilla Games

**Scan window:** today + 3 days (generated 2026-12-07 22:34 CAT, Africa/Kigali)  
**Method:** free-first (direct JSON gateways + headless DOM) with Firecrawl as paid last resort only  
**Firecrawl credits used:** ~17 (winner.rw WAF bypass x6, 1win geo-block fallback x11) — the rest of the scan ran at zero cost

## 1. Headline numbers

| Metric | 1win | Gorilla Games | Winnerbet RW |
|---|---|---|---|
| Events discovered (all sports) | **847** via public JSON gateway | ~2,558 prematch in site tree (Soccer 906 + 8 other sports sampled) | all sports listed; football grid scraped |
| Matches with odds captured | **190** (14 leagues + NBA + tennis) | **234** (97 tournaments) | **71** (football grid + highlights + NBA + tennis) |
| Avg book margin on matched matches (1X2) | 106.7% | 107.5% | 105.2% |
| Sports covered | 8 sports with events | 13 sports in tree | 4 sports scraped (17 sport tabs exist) |

**Cross-book result: 29 verified match pairs** (fuzzy team match + date check + odds-plausibility guard) — **0 true arbs**, 1 near-arb, the rest are value spots where books disagree.

## 2. Multi-sport event discovery (1win public gateway)

| Sport | Events (72h) | Sport | Events (72h) |
|---|---|---|---|
| Football | **206** | Basketball | **200** |
| Ice Hockey | **125** | Tennis | **124** |
| Table Tennis | **117** | Volleyball | **39** |
| Cricket | **36** | UFC | **0** |

*All free: `POST api-gateway.top-parser.com/matches/get-many` with `{service:'prematch', sportId, limit:100, startBefore:<epoch>}` — discovered by capturing the live site's network calls. Paginated across three 24h windows; no auth, no proxy, no credits.*

## 3. Book-by-book findings

### 1win (1win.co.rw)
- Public JSON gateway found: sports/categories/tournaments/matches endpoints (free).
- Odds do NOT ride in the events JSON — they stream over websocket/worker, so odds came from rendered league pages.
- Direct league URLs (`/betting/prematch/soccer-18/<slug>-<id>?time=1w`) render full fixture lists with 1X2 + Totals; geo-policy blocks interactive clicks from flagged IPs (hence a handful of Firecrawl league renders).
- Captured: 190 priced matches incl. UCL 18, UEL 18, UECL 18, Championship 24, EPL 10, Serie B 18, NBA 10, tennis 12.

### Gorilla Games (gorillagames.rw) — BetConstruct platform
- Runs BetConstruct: swarm websocket feed + `spider.<domain>` REST (paths 404 on this deployment) — so harvest was DOM-based via headless browser (free).
- Harvested **234 matches across 97 tournaments** — every match with W1/X/W2 **plus Asian-style goal handicap** and a live market-count badge (+29 to +715, median +228).
- Event-view pages expose the full deep board for free: Match Result, Double Chance, multi-line Totals, Team Totals, **BTTS Yes/No**, Goals Handicap (verified on a live event view).
- URL pattern is stable: `/en/sports/pre-match/event-view/Soccer/<Region>/<tid-slug>/<matchId>-<home>-<away>`.

### Winnerbet RW (winner.rw)
- Cloudflare WAF blocks datacenter IPs at the edge (curl 403, headless browser 403) — the only book that truly needed Firecrawl.
- Scraped 71 matches; every football row carries **1X2 + Double Chance + Under/Over 2.5** plus a market-count badge (+20 to +176 markets per match observed).
- Sport tabs discovered with IDs (Football 31, Basketball 32, Tennis 35, eSoccer 3137, MMA 3117 …) — the same URL scheme scales to all of them.

## 4. Cross-book matching & arbitrage

- **29 matched pairs** after hardened matching (both team names ≥85 fuzzy score, dates within ±1 day, same-outcome odds within 3x plausibility bound).
- **True arbs: 0** — realistic: both books price 8–10% margins, so best-of-two rarely sums under 100.
- Near-arb / value spots (tightest cross-book sums):

| Match | Best 1 | Best X | Best 2 | Sum | Edge |
|---|---|---|---|---|---|
| Indiana Pacers vs Miami Heat (07/12/2026) | 1.91 (WB) | — () | 2.09 (1win) | 100.2% | -0.2% |
| Barcelona FC vs Manchester City (08/12/2026) | 2.03 (WB) | 4.42 (1win) | 3.28 (1win) | 102.37% | -2.32% |
| Arsenal vs Real Madrid (09/12/2026) | 2.24 (WB) | 4.02 (1win) | 2.99 (1win) | 102.96% | -2.88% |
| Liverpool vs FC Porto (09/12/2026) | 1.53 (WB) | 4.7 (WB) | 6.0 (1win) | 103.3% | -3.2% |
| NK Celje vs Olympiacos Piraeus (10/12/2026) | 5.6 (1win) | 4.27 (1win) | 1.61 (WB) | 103.39% | -3.28% |
| Manchester United vs RB Leipzig (08/12/2026) | 1.99 (WB) | 4.26 (1win) | 3.31 (1win) | 103.94% | -3.79% |
| AS Roma vs Sporting CP (08/12/2026) | 1.48 (1win) | 4.9 (WB) | 6.2 (1win) | 104.1% | -3.94% |
| Bournemouth vs Viktoria Plzen (10/12/2026) | 1.22 (WB) | 7.3 (1win) | 11.8 (1win) | 104.14% | -3.98% |

Pattern worth trading: **Winnerbet consistently posts higher odds than 1win on favourite home sides in UCL/UEL** (Barcelona 2.03 vs 1.97, Liverpool 1.53, Man Utd 1.99, Bournemouth 1.22) — a stable soft-line signature your aggregator can surface as *value alerts* even when no arb exists.

## 5. Free-endpoint playbook (what made this scan cheap)

| Book | Free path | Paid fallback |
|---|---|---|
| 1win | `api-gateway.top-parser.com` JSON (events, sports, tournaments) + league-page DOM | league renders when IP geo-flagged |
| Gorilla Games | BetConstruct DOM harvest (tree + tournament pages) + event-view URLs | none needed |
| Winnerbet RW | — (WAF blocks everything free) | Firecrawl markdown renders, ~1 credit/page |
| Generic | capture XHR via headless browser → replicate with curl | Firecrawl only when WAF/geo blocks |

**Credit discipline:** the events backbone (847 events) cost 0 credits; credits were spent only where a book actively blocks free access (winner.rw WAF, 1win geo-lock).

## 6. What this means for your independent Zambia aggregator

1. **The free-first pipeline is reusable** — same 4 steps (network capture → endpoint replication → DOM harvest → paid last resort) slot straight into the zambia-odds-api client layer as a `DirectEndpointClient` ahead of Firecrawl.
2. **BetConstruct knowledge transfers**: Gorilla's platform is BetConstruct, and several African books share that stack — one harvester, many books.
3. **Depth is solved on Gorilla**: the event-view URL pattern gives O/U, BTTS, handicaps, DC, team totals without credits — exactly the deep-market gap from the Zambia baseline.
4. **Soft-line value detection works**: even without arbs, the Winnerbet-vs-1win price signature is a sellable feature (value alerts) for your aggregator.
5. **Next moves**: (a) wire `matches/get-many` + Gorilla harvester into the zambia API behind the existing cache/TTL store; (b) keep Firecrawl as a quota-guarded fallback only; (c) rotate the exposed Firecrawl keys.

## 7. Files in this package

- `crossbook_matched.csv` — every matched pair with per-book odds and best prices
- `onewin_events.json` — 847 events, 8 sports (gateway, free)
- `onewin_odds.json` — 190 priced matches (league pages)
- `gorilla_matches.json` — 234 matches, 97 tournaments, with handicaps + market counts
- `winnerbet_matches.json` — 71 matches with 1X2/DC/U-O selections
- `crossbook_analysis.json` — matching + arb engine output
