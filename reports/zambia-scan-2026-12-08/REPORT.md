# Zambia Odds Scan - fresh run 2026-12-08 (UTC)

Pipeline: the handover zip stack (`zambia-odds-api`), round-10 scan flow
(`scripts/scan_fresh_resume.py`, resume-capable cache-grace variant of
`scan_round10.py`). All 10 bookmakers live-refreshed.

## Headline

- **31 positive arb records** found: **17 credible**, 11 flagged
  for manual verification, 3 marginal same-book artifacts.
- Strongest cluster: **UEFA Champions League SRL** (Simulated Reality League) -
  books price the simulated fixture independently, producing +10.8% to +18.0%
  spreads across onexbet_zm / pinnacle / stake / betpawa_zm / p888.
- **2 Zambia Super League arbs** in this run: Red Arrows vs Forest
  Rangers +0.66% and Green Buffaloes vs Napsa Stars +0.15%.
- Senior-football credible arbs: Lazio vs Atalanta (+1.11%, Serie A 1X2),
  Barcelona vs Sevilla (+1.02%, La Liga totals), Sinner vs Alcaraz (+0.86%,
  ATP Finals 2-way), Mamelodi Sundowns vs Al Ahly (+1.21%, CAF CL totals).

## Coverage (fresh captures)

- Events by sport: {"soccer": 788, "basketball": 347, "tennis": 202, "volleyball": 75, "handball": 33, "cricket": 2, "icehockey": 1, "americanfootball": 1, "rugbyunion": 2, "boxing": 2}
- Events per book: {"pinnacle": 831, "onexbet_zm": 181, "p888": 335, "betpawa_zm": 580, "stake": 439, "meridianbet_zm": 48, "betway_zm": 116, "premierbet_zm": 40, "supabets_zm": 44, "onewin": 40}
- Matched on 2+ books: 555
- Football events starting today (UTC): 256

Book sources this run: 6 deep JSON feeds free (onexbet 150, supabets 4, p888 297,
betpawa 546, pinnacle 801, stake 412); HTML pages re-captured for betway,
meridianbet, premierbet.

## Credible cross-book arbs

| Margin | Event | League | Market | Winning legs |
|---|---|---|---|---|
| +18.00% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | spreads -1.25 | onexbet_zm home @1.909 + pinnacle away @3.09 |
| +17.60% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | spreads -1.0 | pinnacle home @1.735 + stake away @3.65 |
| +16.20% | Manchester United FC SRL vs RB Leipzig SRL | UEFA Champions League SRL | spreads -1.75 | stake home @3.7 + pinnacle away @1.694 |
| +16.17% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | spreads -1.5 | onexbet_zm home @2.12 + pinnacle away @2.57 |
| +13.13% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | h2h_3_way | onexbet_zm home @1.46 + betpawa_zm draw @8.19 + p888 away @13.0 |
| +13.00% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | spreads -0.75 | pinnacle home @1.575 + stake away @4.0 |
| +10.84% | FC Bayern Munich SRL vs SK Slavia Prague SRL | UEFA Champions League SRL | btts | betpawa_zm yes @1.62 + onexbet_zm no @3.51 |
| +1.21% | Mamelodi Sundowns vs Al Ahly | CAF Champions League | totals 2.5 | pinnacle over @1.86 + onewin under @2.22 |
| +1.11% | Lazio vs Atalanta | Italian Serie A | h2h_3_way | onewin home @2.35 + pinnacle draw @3.7 + pinnacle away @3.41 |
| +1.02% | Barcelona vs Sevilla | Spanish La Liga | totals 3.0 | p888 over @2.17 + pinnacle under @1.89 |
| +0.86% | Jannik Sinner vs Carlos Alcaraz | ATP Finals | h2h | pinnacle home @1.61 + onewin away @2.7 |
| +0.70% | Lazio vs Atalanta | Italian Serie A | totals 2.5 | pinnacle over @1.85 + onewin under @2.21 |
| +0.66% | Red Arrows vs Forest Rangers | Zambia Super League | h2h_3_way | pinnacle home @2.39 + pinnacle draw @3.02 + betpawa_zm away @4.1 |
| +0.20% | AEK Athens SRL vs Galatasaray SRL | UEFA Champions League SRL | totals 3.0 | pinnacle over @2.05 + stake under @1.96 |
| +0.19% | AEK Athens SRL vs Galatasaray SRL | UEFA Champions League SRL | totals 2.5 | onexbet_zm over @1.695 + stake under @2.45 |
| +0.15% | Green Buffaloes vs Napsa Stars | Zambia Super League | totals 3.0 | p888 over @2.17 + pinnacle under @1.86 |
| +0.02% | LA Lakers vs Boston Celtics | NBA | totals 218.5 | betpawa_zm over @2.1 + pinnacle under @1.91 |

## Flagged - verify before staking

Margins of +20% to +68% with youth-league or ambiguous club-name pairings.
Most likely two DIFFERENT fixtures matched by name similarity (e.g. Al Ahli vs
Shabab Al-Ahli Dubai FC are distinct AFC clubs; Villa/PSG entries are tagged
UEFA Youth League, not the senior UCL fixture). The engine keeps them because
name/date guards pass; a human must confirm identical fixture + identical
spread/total line before any stake.

| Margin | Event | League | Market | Legs |
|---|---|---|---|---|
| +68.06% | Al Ahli vs Shabab Al-Ahli Dubai FC | AFC Champions League | h2h_3_way | pinnacle home @5.48 + pinnacle draw @4.67 + betpawa_zm away @5.04 |
| +41.82% | SSC Napoli U20 vs Club Brugge | UEFA Youth League | spreads | pinnacle home @2.34 + stake away @3.6 |
| +36.55% | Viking FK vs Feyenoord Rotterdam | UEFA Youth League | spreads | pinnacle home @1.98 + stake away @4.4 |
| +29.30% | Villarreal CF vs Sabah Masazir U19 | UEFA Youth League | totals | betpawa_zm over @3.83 + pinnacle under @1.952 |
| +20.93% | AS Roma U20 vs Sporting Lissabon | UEFA Youth League | h2h_3_way | stake home @2.21 + betpawa_zm draw @5.01 + betpawa_zm away @5.72 |
| +20.25% | Roma vs Sporting | UEFA Champions League | spreads | pinnacle home @1.685 + stake away @4.2 |
| +2.99% | Aston Villa vs Paris Saint-Germain FC | UEFA Youth League | totals | betpawa_zm over @2.18 + onexbet_zm under @1.952 |
| +2.94% | Aston Villa vs Paris Saint-Germain FC | UEFA Youth League | totals | pinnacle over @2.48 + onexbet_zm under @1.76 |
| +2.85% | Aston Villa vs Paris Saint-Germain FC | UEFA Youth League | totals | betpawa_zm over @3.69 + pinnacle under @1.426 |
| +0.84% | Aston Villa vs Paris Saint-Germain FC | UEFA Youth League | btts | betpawa_zm yes @1.46 + onexbet_zm no @3.26 |
| +0.21% | Viking FK vs Feyenoord Rotterdam | UEFA Youth League | spreads | onexbet_zm home @2.029 + pinnacle away @1.98 |

## Marginal same-book artifacts

| Margin | Event | Market | Book |
|---|---|---|---|
| +0.22% | Rasta Vechta vs Cholet Basket | h2h | betpawa_zm |
| +0.15% | Igokea Aleksandrovac vs Alba Berlin | h2h | betpawa_zm |
| +0.07% | Club Joventut Badalona vs Valencia Basket | h2h | betpawa_zm |

2-way lines at one book summing below 100% by rounding - not stakeable once
stake limits/latency are considered.

## Costs and limits

- Firecrawl credits spent today: 47/60 (daily guard)
- Plan credits remaining: 916/1000 (period ends 2027-01-05)
- Deep JSON feeds (onexbet, p888, betpawa, stake, pinnacle, supabets) are free;
  only CF-gated fallbacks and HTML pages consumed credits.

## Files

- `REPORT.md` - this report
- `arbs.csv` - all 31 positive records with category + legs
- `fresh_arbs.json` - full engine dump (positive + near + counts)
- Repo: `zambia-odds-api/scripts/scan_fresh_resume.py` (resume-capable runner),
  raw logs in `zambia-odds-api/data/research/scan_fresh*.log`
