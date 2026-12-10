# Odds Scanning Library — Zambia + Rwanda

Backup library of two arbitrage-scanning projects. If you lost the working
sandbox, everything here (or regenerable via the scripts) rebuilds the full
operation. Secrets (.env with Firecrawl key) are NOT in this repo — put the
key in `.env` yourself after recovery.

## Projects

| Dir | What | Books covered | Last scan |
|---|---|---|---|
| `zambia-odds-api/` | Zambia odds API product: 6 deep JSON feeds + 3 HTML books, FastAPI arb engine, 151 tests | onexbet_zm, supabets_zm, 888, betpawa_zm, pinnacle, stake, betway_zm, meridianbet_zm, premierbet_zm | 2026-12-08: 1,453 events, 31 positive arbs (17 credible) |
| `rwanda-odds-scan/` | Rwanda 3-book scan pipelines (side job) | 1win (gateway+Firecrawl), Winnerbet RW winner.rw (Firecrawl-only, WAF), Gorilla Games (free DOM) | 2026-12-08 evening: 1,154 events / 498 priced (1win), 232 (WB, 17 tabs), 753 (Gorilla, 19 sports) |
| `reports/` | Shipped report packages (REPORT.md + arb files) | — | rwanda 12-07, rwanda 12-08 (evening refresh), zambia 12-08 |

## How to regenerate (recovery path)

Zambia: `python3 zambia-odds-api/scripts/scan_fresh_resume.py` (resume-capable,
30-min deep cache; needs `FIRECRAWL_API_KEY` in env for the 3 HTML books).

Rwanda wide cycle v3 (all-sports, today+tomorrow window, ~30 credits):
```
python3 rwanda-odds-scan/scripts/scan_1win_all.py          # free gateway, ALL 24 sports w/ events
python3 rwanda-odds-scan/scripts/scrape_1win_wide.py       # ~27 credits, leagues+women+14 sport aggregates
python3 rwanda-odds-scan/scripts/scrape_winnerbet_all.py   # ~17 credits, all 17 sport tabs
SPORT="Tennis" AB_SESSION=t1 python3 rwanda-odds-scan/scripts/harvest_gorilla_v5.py   # free DOM, any sport (verified switch, fresh refs)
python3 rwanda-odds-scan/scripts/parse_winnerbet.py && python3 rwanda-odds-scan/scripts/parse_odds_files.py && python3 rwanda-odds-scan/scripts/parse_gorilla_v2.py
python3 rwanda-odds-scan/scripts/merge_arb_v3.py           # sport-aware 1X2 + totals arbs, windows, tiers
python3 /home/z/my-project/scripts/build_rwanda_report_v3.py   # REPORT.md package
```

## What is NOT in the repo (and why)

- `.env` files (Firecrawl key) — secrets, always excluded.
- `onevin_events.json` / `onewin_events.json` (~1.2MB) — regenerates free via `scan_1win_all.py`.
- Big parsed JSONs (`onewin_odds.json`, `gorilla_matches.json`, `winnerbet_matches.json`, `arb_results.json`) — regenerate from the raw captures + scripts above; `reports/` holds the durable REPORT.md + arb tables.
- Raw markdown captures (`raw_*.md`), `gorilla_tournaments_raw*.txt`, zambia `data/snapshots/` — regenerable via the scripts above; parsed results ARE committed in the local working copy.
- The full universal zip (`zambia-rwanda-universal-2026-12-08.zip`) — kept locally; the repo holds code + reports + arb-relevant datasets.

## Known arb signatures (from scans)

- Winnerbet NBA moneyline lags 1win incl-OT lines → captured +9.46% (Hawks/Celtics, closed in ~40 min).
- Winnerbet UCL/UEL/UECL home favourites run tighter than 1win → recurring 101–103% booksum zone.
- Gorilla SRL/simulated clusters price independently → large spreads (zambia rounds saw +10–18%).
- Arb lifetime on these books: 30–60 minutes; monitor every 20–30 min around tip-off.

## Rwanda all-sports unlock (2026-12-08, refreshed 19:30 Kigali)

- Gorilla Games: 19 sports reached per cycle (Football 331, Basketball 71, Ice Hockey 58, Cricket 44 incl. 6 SRL clusters, Tennis 51, Volleyball 31, Am. Football 24, Handball 24, MMA 23, Boxing 17, TT 16, CS2 11, Water Polo 10, Badminton 10, RL 9, WWE 8, Futsal 8, Dota 2 4, RU 3) = 753 priced matches (132 tomorrow).
- 1win: 1,154 events across 23 gateway sports (484 tomorrow); 498 priced matches across 15 sports after Firecrawl deep pages (incl. UFC/Boxing/AmFootball/CS2 aggregates).
- Winnerbet: all 17 tabs re-swept (~17 credits); 232 matches; MMA/Boxing/Rugby tabs confirmed empty on upcoming (live-only counts).
- Engine v3: sport-aware matching, 2-way sports, O/U totals cross-book, today/tomorrow windows, credible/flagged tiers.
- Latest scan results: `download/rwanda-scan-2026-12-08/` (9 arbs: 3 credible, 6 flagged; tomorrow window covered).
- Data JSONs in `rwanda-odds-scan/data/` regenerate from the scripts + raw captures; `reports/` holds the durable scan reports.
