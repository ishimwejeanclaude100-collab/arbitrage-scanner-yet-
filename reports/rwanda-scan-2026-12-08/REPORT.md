# Rwanda Wide Scan — 2026-12-08 (evening refresh)

_Generated: 2026-12-08 16:25 Kigali · Books: 1win, Winnerbet RW (winner.rw), Gorilla Games · Windows: today + tomorrow (2026-12-09) + rolling week_

## 1. Coverage after the all-sports unlock

| Book | Events with odds | Sports | Notes |
|---|---|---|---|
| 1win | 498 priced matches (of 1154 listed across 23 sports) | 14 | gateway JSON (free) + league/aggregate Firecrawl pages for totals/deep markets |
| Gorilla Games | 753 matches | 19 | browser DOM unlock v5 — verified sport switching, fresh refs |
| Winnerbet RW | 232 matches | 12 | all 17 sport tabs re-swept via Firecrawl (WAF) |

Gorilla sports reached this run: Football (331), Basketball (71), Ice Hockey (58), Tennis (51), Cricket (44), Volleyball (31), American Football (24), Handball (24), MMA (23), Boxing (17), Table Tennis (16), Counter-Strike 2 (11), Water Polo (10), Badminton (10), Rugby League (9), WWE (8), Futsal (8), Dota 2 (4), Rugby Union (3)

1win sports pulled from gateway: 24 (incl. UFC/Boxing/Martial Arts, Badminton, Bandy, Futsal, Handball, Water Polo, Rugby Union/League, CS2/Dota 2/LoL/Valorant/Arena of Valor, Chess, Darts, Padel, Floorball).

## 2. Tomorrow's window (2026-12-09)

- 1win lists **484 events** tomorrow — the biggest day in the 72h window.
- Gorilla has **132 priced matches** tomorrow.
- 1win priced pages: **109 matches** tomorrow with odds/totals.

## 3. Arbitrage findings

- **9 positive arbs** (3 credible, 6 flagged — mostly cricket pairs where 1win's aggregate page hides the competition; odds gaps >= 10% there are cross-competition pairing risk, not executable arbs).
- 43 cross-book matched pairs scanned; 0 near-arbs in the -1%..0% band.

### Credible arbs (executable candidates — verify stake & limit before placing)

| Arb % | Market | Window | Match | Legs |
|---|---|---|---|---|
| +4.39% | 2-way | later | Melbourne Renegades vs Perth Scorchers (Cricket) | 1 2.43 @ Gorilla Games + 2 1.83 @ 1win |
| +1.04% | 2-way | tomorrow | Moise Kouame vs Pierluigi Basile (Tennis) | 1 1.37 @ 1win + 2 3.85 @ Gorilla Games |
| +0.92% | 1X2 | tomorrow | Plymouth Argyle vs Peterborough United (Football) | 1 2.02 @ 1win + X 3.97 @ Gorilla Games + 2 4.1 @ Gorilla Games |

### Flagged (do NOT fire without manual competition check)

| Arb % | Market | Window | Match | 1win tournament | Gorilla/WB tournament |
|---|---|---|---|---|---|
| +36.83% | 2-way | tomorrow | New Zealand (w) vs Bangladesh (w) (Cricket) | Cricket | International T20 Matches - Women |
| +34.68% | 2-way | later | India vs Sri Lanka (Cricket) | Cricket | One Day International |
| +28.81% | 2-way | later | South Africa vs Bangladesh (Cricket) | Cricket | International T20 Matches |
| +21.89% | 2-way | tomorrow | Kuwait vs Namibia (Cricket) | Cricket | ICC World Cup Qualification |
| +13.68% | 2-way | today | Australia vs New Zealand (Cricket) | Cricket | Test Matches |
| +10.48% | 2-way | today | West Indies (w) vs Pakistan (w) (Cricket) | Cricket | International T20 Matches - Women |

## 4. Unlock engineering (reusable)

- **Gorilla v5 harvester** (`scripts/harvest_gorilla_v5.py`): DOM sport switch via `.sp-s-l-h-title-bc` title click + `active` class verification; a11y-tree region scoping with indentation ranges; fresh snapshot before EVERY click (stale-ref fix); re-click retry when a re-render collapses a region. Resumable via run tags.
- **1win gateway**: sports-list API enumerated 30 sports; 24 had events; all pulled free.
- **Winnerbet**: MMA/Boxing/Rugby tabs render empty upcoming lists on winner.rw (counts include live only) — confirmed twice with longer waits; football/basketball/tennis tabs remain the value surface there.
- **Totals bridge**: Winnerbet's UI labels the O/U line column as `handicap_line`; merge v3 reads `selections.Under/Over`.

## 5. Files

- `arb_findings.csv` — all positive arbs with legs and tiers
- `arb_results.json` / `crossbook_analysis.json` — full engine output
- `onewin_events.json` — 1,154 gateway events (23 sports)
- `onewin_odds.json` — 498 priced matches (15 sports, totals included)
- `gorilla_matches.json` — 753 priced matches (19 sports)
- `winnerbet_matches.json` — 232 priced matches (12 sports)
