import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app, setLiveScanStateForTests } from "../server.ts";
import { calculateDutching } from "../src/lib/arbitrage.ts";
import {
  buildCandidateMatcher,
  fetchBetPawaZmEvents,
  fetchBetwayZmEvents,
  fetchForteBetEvents,
  fetchMelbetEvents,
  fetchPinnacleEvents,
  ingestKambiBetOffers,
  matchEventsAndFindArbs,
  orientStandardMarket,
  parseFirecrawlSportsbookMarkdown,
  parseOneWinWsGroups,
  runLiveScan,
  teamsMatch,
} from "../server/liveScanner.ts";

describe("Deep multi-sport, multi-market & two-pass scanner checks", () => {
  let baseUrl = "";
  let server: ReturnType<typeof app.listen>;

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    setLiveScanStateForTests({ arbs: [], middleArbs: [], nearArbs: [], nearItems: [], meta: null });
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("extracts BetPawa ZM Pass-1 & Pass-2 markets while strictly excluding 1UP/2UP and Handicap 1X2 traps", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const fromMs = Date.parse("2026-12-09T00:00:00.000Z");
    const toMs = Date.parse("2026-12-09T23:59:59.999Z");
    const realFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("betpawa.co.zm/api/sportsbook/v4/events/lists/by-queries")) {
          return new Response(
            JSON.stringify({
              responses: [
                {
                  responses: [
                    {
                      id: "bp-1",
                      name: "Zesco United - Power Dynamos",
                      startTime: "2026-12-09T15:00:00Z",
                      participants: [{ name: "Zesco United" }, { name: "Power Dynamos" }],
                      competition: { name: "Zambia Super League" },
                      markets: [
                        {
                          marketType: { id: "3743", name: "1X2 - FT" },
                          row: [
                            {
                              prices: [
                                { name: "1", odds: 2.35, suspended: false },
                                { name: "X", odds: 3.15, suspended: false },
                                { name: "2", odds: 3.1, suspended: false },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes("betpawa.co.zm/api/sportsbook/v4/events/bp-1")) {
          return new Response(
            JSON.stringify({
              markets: [
                {
                  marketType: { name: "1X2 1UP - FT" }, // MUST IGNORE
                  row: [{ prices: [{ name: "1", odds: 5.5 }, { name: "X", odds: 5.5 }, { name: "2", odds: 5.5 }] }],
                },
                {
                  marketType: { name: "Handicap 1X2 - FT" }, // MUST IGNORE (3-way Euro handicap)
                  row: [{ prices: [{ name: "1", odds: 4.5 }, { name: "X", odds: 3.8 }, { name: "2", odds: 1.6 }] }],
                },
                {
                  marketType: { name: "Both Teams To Score - FT" },
                  row: [{ prices: [{ name: "Yes", odds: 1.95 }, { name: "No", odds: 1.92 }] }],
                },
                {
                  marketType: { name: "Draw No Bet - FT" },
                  row: [{ prices: [{ name: "1", odds: 1.75 }, { name: "2", odds: 2.15 }] }],
                },
                {
                  marketType: { name: "Total Score Over/Under - FT" },
                  row: [
                    { specifier: { total: "2.5" }, prices: [{ name: "Over", odds: 2.08 }, { name: "Under", odds: 1.82 }] },
                  ],
                },
                {
                  marketType: { name: "Asian Handicap - 1H" },
                  row: [
                    { specifier: { hcp: "-0.25" }, prices: [{ name: "1", odds: 2.05, handicap: "-0.25" }, { name: "2", odds: 1.85, handicap: "+0.25" }] },
                  ],
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const res = await fetchBetPawaZmEvents(fromMs, toMs, nowMs, new Set(["football"]));
      assert.equal(res.events.length, 1);
      const ev = res.events[0];
      assert.equal(ev.book, "BetPawa Zambia");
      assert.equal(ev.region, "zambia");
      assert.ok(ev.markets.some((m) => m.market === "h2h" && m.period === "FT"));
      assert.ok(ev.markets.some((m) => m.market === "btts"));
      assert.ok(ev.markets.some((m) => m.market === "dnb"));
      assert.ok(ev.markets.some((m) => m.market === "totals" && m.line === "2.5"));
      assert.ok(ev.markets.some((m) => m.market === "spreads" && m.period === "H1" && m.line === "-0.25"));
      // 1UP odds (5.5) must never leak into h2h FT
      const h2h = ev.markets.find((m) => m.market === "h2h" && m.period === "FT")!;
      assert.equal(h2h.outcomes[0].odds, 2.35);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("extracts Betway Zambia relational events & skips esoccer/outright rows", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const fromMs = Date.parse("2026-12-09T00:00:00.000Z");
    const toMs = Date.parse("2026-12-09T23:59:59.999Z");
    const realFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("betway.co.zm/sportsapi/br/v1/BetBook/Upcoming/") && u.includes("sportId=basketball")) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  eventId: 901,
                  expectedStartEpoch: Math.floor(Date.parse("2026-12-09T18:00:00Z") / 1000),
                  sportId: "basketball",
                  regionId: "usa",
                  league: "NBA",
                  homeTeam: "Boston Celtics",
                  awayTeam: "Miami Heat",
                  isOutright: false,
                  isLive: false,
                  isActive: true,
                },
                {
                  eventId: 902,
                  expectedStartEpoch: Math.floor(Date.parse("2026-12-09T18:00:00Z") / 1000),
                  sportId: "basketball",
                  regionId: "esoccer",
                  league: "eBasketball",
                  homeTeam: "Celtics (Bot)",
                  awayTeam: "Heat (Bot)",
                  isOutright: false,
                  isLive: false,
                  isActive: true,
                },
              ],
              markets: [
                { marketId: 1001, eventId: 901, name: "[Head To Head]", isActive: true, isSuspended: false },
                { marketId: 1002, eventId: 901, name: "[Total Points]", isActive: true, isSuspended: false, handicap: 218.5 },
              ],
              outcomes: [
                { outcomeId: 5001, marketId: 1001, name: "Boston Celtics", isTradingActive: true },
                { outcomeId: 5002, marketId: 1001, name: "Miami Heat", isTradingActive: true },
                { outcomeId: 5003, marketId: 1002, name: "Over", isTradingActive: true },
                { outcomeId: 5004, marketId: 1002, name: "Under", isTradingActive: true },
              ],
              prices: [
                { outcomeId: 5001, priceDecimal: 1.55 },
                { outcomeId: 5002, priceDecimal: 2.55 },
                { outcomeId: 5003, priceDecimal: 1.92 },
                { outcomeId: 5004, priceDecimal: 1.92 },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ events: [], markets: [], outcomes: [], prices: [] }), { status: 200 });
      }) as typeof fetch;

      const res = await fetchBetwayZmEvents(fromMs, toMs, nowMs, new Set(["basketball"]));
      assert.equal(res.events.length, 1);
      assert.equal(res.events[0].home, "Boston Celtics");
      assert.ok(res.events[0].markets.some((m) => m.market === "h2h" && m.outcomes.length === 2));
      assert.ok(res.events[0].markets.some((m) => m.market === "totals" && m.line === "218.5"));
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("extracts Melbet GE (G=101 OT ML, G=2 Spread, G=17 Totals, G=19 BTTS without P-trap) and prioritizes matched fixtures", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const fromMs = Date.parse("2026-12-09T00:00:00.000Z");
    const toMs = Date.parse("2026-12-09T23:59:59.999Z");
    const realFetch = globalThis.fetch;

    const matcher = buildCandidateMatcher(
      [
        {
          bookSlug: "pinnacle",
          sport: "Basketball",
          home: "Los Angeles Lakers",
          away: "Phoenix Suns",
          startMs: Date.parse("2026-12-09T21:00:00Z"),
        },
      ],
      "melbet"
    );

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("melbet.mobi/service-api/LineFeed/Asia/AsiaGetGames")) {
          assert.ok(u.includes("count=1000"));
          return new Response(
            JSON.stringify({
              Value: [
                {
                  I: 5501,
                  SN: "Basketball",
                  TN: "NBA",
                  O1: "Los Angeles Lakers",
                  O2: "Phoenix Suns",
                  S: Math.floor(Date.parse("2026-12-09T21:00:00Z") / 1000),
                },
                {
                  I: 5502,
                  SN: "Football",
                  TN: "Friendlies",
                  O1: "Random FC",
                  O2: "Test SC",
                  S: Math.floor(Date.parse("2026-12-09T19:00:00Z") / 1000),
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes("GetGameZip") && u.includes("5501")) {
          assert.ok(u.includes("GroupEvents=true"));
          return new Response(
            JSON.stringify({
              Value: {
                GE: [
                  {
                    G: 101,
                    E: [
                      [{ G: 101, T: 401, C: 1.72 }],
                      [{ G: 101, T: 402, C: 2.24 }],
                    ],
                  },
                  {
                    G: 2,
                    E: [
                      [{ G: 2, T: 7, P: -3.5, C: 1.95 }],
                      [{ G: 2, T: 8, P: 3.5, C: 1.93 }],
                    ],
                  },
                  {
                    G: 17,
                    E: [
                      [{ G: 17, T: 9, P: 224.5, C: 1.91 }],
                      [{ G: 17, T: 10, P: 224.5, C: 1.95 }],
                    ],
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes("GetGameZip") && u.includes("5502")) {
          return new Response(
            JSON.stringify({
              Value: {
                GE: [
                  {
                    G: 19,
                    E: [
                      // Standard BTTS (no P)
                      [{ G: 19, T: 180, C: 1.85 }],
                      [{ G: 19, T: 181, C: 1.98 }],
                      // Compound BTTS + Total >= 2.5 (has P=2) -> MUST BE IGNORED
                      [{ G: 19, T: 180, P: 2, C: 3.45 }],
                    ],
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const res = await fetchMelbetEvents(fromMs, toMs, nowMs, undefined, matcher);
      assert.equal(res.events.length, 2);
      const lakers = res.events.find((e) => e.home === "Los Angeles Lakers")!;
      assert.equal(lakers.sport, "Basketball");
      assert.ok(lakers.markets.some((m) => m.market === "h2h" && m.outcomes.length === 2));
      assert.ok(lakers.markets.some((m) => m.market === "spreads" && m.line === "-3.5"));
      assert.ok(lakers.markets.some((m) => m.market === "totals" && m.line === "224.5"));

      const randomFc = res.events.find((e) => e.home === "Random FC")!;
      const btts = randomFc.markets.find((m) => m.market === "btts")!;
      assert.equal(btts.outcomes.find((o) => o.key === "yes")?.odds, 1.85);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("ignores 3-way Euro handicap on ForteBet and maps DNB/Totals across Basketball", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const fromMs = Date.parse("2026-12-09T00:00:00.000Z");
    const toMs = Date.parse("2026-12-09T23:59:59.999Z");
    const realFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("fortebet.ug/api/web/v1/offer/full-prematch-en")) {
          return new Response(
            JSON.stringify({
              data: {
                sport: { "2": { name: "Basketball" } },
                category: { "10": { name: "USA", sportId: 2 } },
                tournament: { "20": { name: "NBA", categoryId: 10 } },
                competitors: { "101": { name: "Denver Nuggets" }, "102": { name: "Golden State Warriors" } },
                market_list: {
                  "2": {
                    "5": { name: "Match Winner", outcome: { "1": { short: "1" }, "2": { short: "2" } } },
                    "18": { name: "Match Points  - Inc. OT", outcome: { "12": { short: "Over" }, "13": { short: "Under" } } },
                    "99": { name: "Handicap 1X2", outcome: { "1": { short: "1" }, "2": { short: "X" }, "3": { short: "2" } } },
                  },
                },
                event: {
                  "ev-9": { tournamentId: 20, competitors: [101, 102], startTs: "2026-12-09T22:00:00Z" },
                },
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes("fortebet.ug/api/web/v1/offer/event_detail")) {
          return new Response(
            JSON.stringify({
              data: {
                markets: {
                  m1: { marketId: 5, odds: { o1: { locked: 0, outcomeId: 1, odds: 1.88 }, o2: { locked: 0, outcomeId: 2, odds: 2.02 } } },
                  m2: { marketId: 18, specifiers: "total=228.5", odds: { o1: { locked: 0, outcomeId: 12, odds: 1.94 }, o2: { locked: 0, outcomeId: 13, odds: 1.92 } } },
                  m3: { marketId: 99, specifiers: "hcp=0:1", odds: { o1: { locked: 0, outcomeId: 1, odds: 2.6 }, o2: { locked: 0, outcomeId: 2, odds: 4.0 }, o3: { locked: 0, outcomeId: 3, odds: 2.1 } } },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const res = await fetchForteBetEvents(fromMs, toMs, nowMs);
      assert.equal(res.events.length, 1);
      assert.equal(res.events[0].sport, "Basketball");
      assert.ok(res.events[0].markets.some((m) => m.market === "h2h" && m.outcomes.length === 2));
      assert.ok(res.events[0].markets.some((m) => m.market === "totals" && m.line === "228.5"));
      assert.equal(res.events[0].markets.some((m) => m.market === "spreads"), false);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("isolates FT vs 1H periods, reverses DNB safely, parses Firecrawl markdown, and supports new /api/arbitrage market_mode filters", async () => {
    const revDnb = orientStandardMarket(
      {
        market: "dnb",
        period: "H1",
        line: "",
        outcomes: [
          { key: "home_dnb", label: "Home (DNB)", odds: 1.75 },
          { key: "away_dnb", label: "Away (DNB)", odds: 2.2 },
        ],
      },
      true
    );
    assert.equal(revDnb.period, "H1");
    assert.deepEqual(
      revDnb.outcomes.map((o) => [o.key, o.odds]),
      [
        ["away_dnb", 1.75],
        ["home_dnb", 2.2],
      ]
    );

    // Ensure FT Totals vs 1H Totals with the exact same line ("1.5") do NOT collide!
    const periodMatch = matchEventsAndFindArbs(
      [
        {
          book: "BookA",
          bookSlug: "a",
          region: "global",
          sport: "Football",
          league: "Premier League",
          home: "Liverpool",
          away: "Everton",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "totals",
              period: "H1",
              line: "1.5",
              outcomes: [
                { key: "over", label: "Over 1.5", odds: 2.55 },
                { key: "under", label: "Under 1.5", odds: 1.55 },
              ],
            },
            {
              market: "btts",
              period: "FT",
              line: "",
              outcomes: [
                { key: "yes", label: "BTTS Yes", odds: 2.08 },
                { key: "no", label: "BTTS No", odds: 1.8 },
              ],
            },
          ],
        },
        {
          book: "BookB",
          bookSlug: "b",
          region: "rwanda",
          sport: "Football",
          league: "Premier League",
          home: "Everton",
          away: "Liverpool",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "totals",
              period: "FT",
              line: "1.5",
              outcomes: [
                { key: "over", label: "Over 1.5", odds: 1.25 },
                { key: "under", label: "Under 1.5", odds: 3.9 }, // Different period (FT vs H1) must NOT cross-match!
              ],
            },
            {
              market: "btts",
              period: "FT",
              line: "",
              outcomes: [
                { key: "yes", label: "BTTS Yes", odds: 1.85 },
                { key: "no", label: "BTTS No", odds: 2.1 },
              ],
            },
          ],
        },
      ],
      "2026-12-09T12:00:00.000Z"
    );

    assert.equal(periodMatch.positive.length, 1);
    assert.equal(periodMatch.positive[0].market, "Both Teams To Score");
    assert.ok(periodMatch.positive[0].arbPct > 4);

    // Firecrawl markdown parser extraction
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const parsedFc = parseFirecrawlSportsbookMarkdown(
      `| Fixture | 1 | X | 2 |
| --- | --- | --- | --- |
| Rayon Sports vs APR FC | 2.85 | 3.10 | 2.65 |

Real Madrid
Atletico Madrid
2.15 3.45 3.60`,
      { book: "Winnerbet RW", bookSlug: "winnerbet_rw", region: "rwanda" },
      Date.parse("2026-12-09T00:00:00Z"),
      Date.parse("2026-12-09T23:59:59Z"),
      nowMs
    );
    assert.equal(parsedFc.length, 2);
    assert.equal(parsedFc[0].home, "Rayon Sports");
    assert.equal(parsedFc[0].away, "APR FC");
    assert.equal(parsedFc[0].markets[0].outcomes.length, 3);
    assert.equal(parsedFc[1].home, "Real Madrid");

    // Verify /api/arbitrage filtering for new market_mode options
    setLiveScanStateForTests({
      arbs: periodMatch.positive,
      nearArbs: [],
      nearItems: [],
      meta: null,
    });
    const bttsRes = await fetch(`${baseUrl}/api/arbitrage?source=live&market_mode=btts-dnb&include_expired=true`);
    const bttsJson = (await bttsRes.json()) as { count: number };
    assert.equal(bttsJson.count, 1);

    const h1Res = await fetch(`${baseUrl}/api/arbitrage?source=live&market_mode=h1&include_expired=true`);
    const h1Json = (await h1Res.json()) as { count: number };
    assert.equal(h1Json.count, 0);

    // Verify runLiveScan uses parsed Firecrawl events instead of discarding markdown
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch;
      const fcScan = await runLiveScan({
        fromDate: "2026-12-09",
        toDate: "2026-12-09",
        nowMs,
        useFirecrawl: true,
        firecrawlScrape: async (url) =>
          url.includes("winner.rw")
            ? { ok: true, markdown: "| Rayon Sports vs APR FC | 2.85 | 3.10 | 2.65 |", creditsCharged: 1 }
            : { ok: false, creditsCharged: 0 },
      });
      assert.equal(fcScan.meta.creditsUsed, 1);
      assert.ok(fcScan.meta.totalEventsInRange >= 1);
      const wbSource = fcScan.meta.sources.find((s) => s.slug === "winnerbet_rw");
      assert.equal(wbSource?.eventsInRange, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("blocks Kambi 'Total Goals by <Team>' traps and deduplicates standard + combo Over/Under pairs regardless of leg order", () => {
    const markets: Array<Parameters<typeof ingestKambiBetOffers>[0]["markets"][number]> = [];
    const comboOffers: Array<Parameters<typeof ingestKambiBetOffers>[0]["comboOffers"][number]> = [];

    ingestKambiBetOffers({
      offers: [
        {
          betOfferType: { englishName: "Over/Under" },
          criterion: { englishLabel: "Total Goals by Avellino - 1st Half" },
          status: "OPEN",
          outcomes: [
            { type: "OT_OVER", odds: 2650, line: 500, status: "OPEN" },
            { type: "OT_UNDER", odds: 1450, line: 500, status: "OPEN" },
          ],
        },
        {
          betOfferType: { englishName: "Over/Under" },
          criterion: { englishLabel: "Total Goals by Hellas Verona" },
          status: "OPEN",
          outcomes: [
            { type: "OT_OVER", odds: 1850, line: 1500, status: "OPEN" },
            { type: "OT_UNDER", odds: 1950, line: 1500, status: "OPEN" },
          ],
        },
        {
          betOfferType: { englishName: "Over/Under" },
          criterion: { englishLabel: "Both Teams To Score & Total Goals" },
          status: "OPEN",
          outcomes: [
            { type: "OT_OVER", odds: 2400, line: 2500, status: "OPEN" },
            { type: "OT_UNDER", odds: 1600, line: 2500, status: "OPEN" },
          ],
        },
        {
          betOfferType: { englishName: "Over/Under" },
          criterion: { englishLabel: "Total Goals - 1st Half" },
          status: "OPEN",
          outcomes: [
            { type: "OT_OVER", odds: 2150, line: 1500, status: "OPEN" },
            { type: "OT_UNDER", odds: 1700, line: 1500, status: "OPEN" },
          ],
        },
        {
          betOfferType: { englishName: "Yes/No" },
          criterion: { englishLabel: "Both Teams To Score - 1st Half" },
          status: "OPEN",
          outcomes: [
            { type: "OT_YES", label: "Yes", odds: 4100, status: "OPEN" },
            { type: "OT_NO", label: "No", odds: 1220, status: "OPEN" },
          ],
        },
      ],
      brandCfg: { slug: "unibet", name: "Unibet", offering: "ub", region: "global", country: "GB" },
      evId: "1028488246",
      sport: "Football",
      league: "Serie B",
      home: "Hellas Verona",
      away: "Avellino",
      startIso: "2026-12-09T19:30:00Z",
      markets,
      comboOffers,
    });

    assert.equal(markets.length, 2);
    assert.ok(markets.some((m) => m.market === "totals" && m.period === "H1" && m.line === "1.5"));
    assert.ok(markets.some((m) => m.market === "btts" && m.period === "H1"));
    assert.equal(markets.some((m) => m.line === "0.5"), false);

    // Order-independent deduplication between standard Over/Under and combo FT TOTAL
    const dedupRes = matchEventsAndFindArbs(
      [
        {
          book: "Unibet",
          bookSlug: "unibet",
          region: "global",
          sport: "Football",
          league: "Primera RFEF",
          home: "Eibar",
          away: "Logrono United",
          startsAt: "2026-12-09T19:00:00Z",
          startsAtMs: Date.parse("2026-12-09T19:00:00Z"),
          markets: [
            {
              market: "totals",
              period: "FT",
              line: "1.5",
              outcomes: [
                { key: "over", label: "Over 1.5", odds: 2.2 },
                { key: "under", label: "Under 1.5", odds: 1.65 },
              ],
            },
          ],
          comboOffers: [
            {
              id: "ub:1:O:1.5",
              bookmaker: "Unibet",
              eventId: "1",
              sport: "Football",
              home: "Eibar",
              away: "Logrono United",
              competition: "Primera RFEF",
              startTime: "2026-12-09T19:00:00Z",
              period: "FT",
              family: "TOTAL",
              selection: "OVER",
              line: 1.5,
              odds: 2.2,
              rawMarket: "Total Goals",
              rawSelection: "Over 1.5",
            },
          ],
        },
        {
          book: "BetPawa Zambia",
          bookSlug: "betpawa_zm",
          region: "zambia",
          sport: "Football",
          league: "Primera RFEF",
          home: "Eibar",
          away: "Logrono United",
          startsAt: "2026-12-09T19:00:00Z",
          startsAtMs: Date.parse("2026-12-09T19:00:00Z"),
          markets: [
            {
              market: "totals",
              period: "FT",
              line: "1.5",
              outcomes: [
                { key: "over", label: "Over 1.5", odds: 1.35 },
                { key: "under", label: "Under 1.5", odds: 3.12 },
              ],
            },
          ],
          comboOffers: [
            {
              id: "bp:1:U:1.5",
              bookmaker: "BetPawa Zambia",
              eventId: "1",
              sport: "Football",
              home: "Eibar",
              away: "Logrono United",
              competition: "Primera RFEF",
              startTime: "2026-12-09T19:00:00Z",
              period: "FT",
              family: "TOTAL",
              selection: "UNDER",
              line: 1.5,
              odds: 3.12,
              rawMarket: "Total Score Over/Under - FT",
              rawSelection: "Under 1.5",
            },
          ],
        },
      ],
      "2026-12-09T12:00:00.000Z"
    );

    // Must yield exactly 1 arbitrage (standard Over/Under 2.20 vs 3.12), not 2 duplicate cards!
    assert.equal(dedupRes.positive.length, 1);
  });

  it("enforces Men/Women/Youth division isolation, parses Tennis 'Last F.' + umlaut/compound teams, and catches 1win/Pinnacle traps & markets", async () => {
    // 1. Division isolation: Senior vs Women MUST NEVER collide; generic Youth matches explicit U19
    const divIsolation = matchEventsAndFindArbs(
      [
        {
          book: "Pinnacle",
          bookSlug: "pinnacle",
          region: "global",
          sport: "Football",
          league: "Brazil - Serie A",
          home: "Internacional",
          away: "Gremio",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "h2h",
              period: "FT",
              line: "",
              outcomes: [
                { key: "home", label: "Home (1)", odds: 2.0 },
                { key: "draw", label: "Draw (X)", odds: 3.4 },
                { key: "away", label: "Away (2)", odds: 3.9 },
              ],
            },
          ],
        },
        {
          book: "BetPawa Zambia",
          bookSlug: "betpawa_zm",
          region: "zambia",
          sport: "Football",
          league: "Brazil Campeonato Feminino",
          home: "SC Internacional RS Women",
          away: "Gremio FB Porto Alegrense RS Women",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "h2h",
              period: "FT",
              line: "",
              outcomes: [
                { key: "home", label: "Home (1)", odds: 5.5 },
                { key: "draw", label: "Draw (X)", odds: 4.5 },
                { key: "away", label: "Away (2)", odds: 1.5 },
              ],
            },
          ],
        },
        {
          book: "Pinnacle",
          bookSlug: "pinnacle",
          region: "global",
          sport: "Football",
          league: "UEFA - Youth League U19",
          home: "Benfica",
          away: "Ajax",
          startsAt: "2026-12-09T16:00:00Z",
          startsAtMs: Date.parse("2026-12-09T16:00:00Z"),
          markets: [
            {
              market: "btts",
              period: "FT",
              line: "",
              outcomes: [
                { key: "yes", label: "BTTS Yes", odds: 2.1 },
                { key: "no", label: "BTTS No", odds: 1.75 },
              ],
            },
          ],
        },
        {
          book: "Unibet (Kambi)",
          bookSlug: "unibet",
          region: "global",
          sport: "Football",
          league: "UEFA Youth League",
          home: "Benfica",
          away: "Ajax",
          startsAt: "2026-12-09T16:00:00Z",
          startsAtMs: Date.parse("2026-12-09T16:00:00Z"),
          markets: [
            {
              market: "btts",
              period: "FT",
              line: "",
              outcomes: [
                { key: "yes", label: "BTTS Yes", odds: 1.85 },
                { key: "no", label: "BTTS No", odds: 2.02 },
              ],
            },
          ],
        },
      ],
      "2026-12-09T12:00:00.000Z"
    );
    // Senior vs Women must NOT match (so matchedGroupsCount is only 1 from UEFA Youth Benfica vs Ajax!)
    assert.equal(divIsolation.matchedGroupsCount, 1);
    assert.equal(divIsolation.positive.length, 1);
    assert.equal(divIsolation.positive[0].event, "Benfica vs Ajax");

    // 2. Name matching upgrades & negative collisions
    assert.equal(teamsMatch("Landaluce M.", "Martin Landaluce"), true);
    assert.equal(teamsMatch("Joel Josef Schwaerzler", "Joel Schwarzler"), true);
    assert.equal(teamsMatch("Starbulls Rosenheim", "Star Bulls Rosenheim"), true);
    assert.equal(teamsMatch("ESB Villeneuve d´Ascq", "Villeneuve d'Ascq"), true);
    assert.equal(teamsMatch("Eislöwen Dresden", "Dresdner Eislowen"), true);
    assert.equal(teamsMatch("Alcaraz C. / Nadal R.", "Carlos Alcaraz"), false);
    assert.equal(teamsMatch("Real Madrid", "Real Betis"), false);

    // 3. 1win WS extraction: Basketball OT totals/handicap, 1st half dotted groups, DNB combos, block period/set/early-payout
    const owBasket = parseOneWinWsGroups(
      {
        id: "ow-bk-1",
        sport: "Basketball",
        league: "BBL",
        home: "Pato",
        away: "Bauru",
        startMs: Date.parse("2026-12-09T22:00:00Z"),
      },
      [
        {
          name: "Winner (incl. OT)",
          oddsList: [
            { outcome: "1", cf: 2.15, status: 1 },
            { outcome: "2", cf: 1.72, status: 1 },
          ],
        },
        {
          name: "Winner (incl. OT) (Early payout 18:0)",
          oddsList: [
            { outcome: "1", cf: 1.9, status: 1 },
            { outcome: "2", cf: 1.9, status: 1 },
          ],
        },
        {
          name: "Total (incl. OT)",
          oddsList: [
            { name: "Over 159.5", outcome: "over", cf: 1.92, status: 1 },
            { name: "Under 159.5", outcome: "under", cf: 1.88, status: 1 },
          ],
        },
        {
          name: "Handicap (incl. OT)",
          oddsList: [
            { name: "Pato -3.5", outcome: "1", cf: 1.95, status: 1 },
            { name: "Bauru +3.5", outcome: "2", cf: 1.85, status: 1 },
          ],
        },
        {
          name: "1st half. Total",
          oddsList: [
            { name: "Over 78.5", outcome: "over", cf: 1.9, status: 1 },
            { name: "Under 78.5", outcome: "under", cf: 1.9, status: 1 },
          ],
        },
        {
          name: "1st period. Both teams to score",
          oddsList: [
            { name: "Yes", outcome: "yes", cf: 2.6, status: 1 },
            { name: "No", outcome: "no", cf: 1.45, status: 1 },
          ],
        },
      ]
    )!;
    assert.ok(owBasket);
    assert.equal(owBasket.markets.find((m) => m.market === "h2h")?.outcomes[0].odds, 2.15);
    assert.ok(owBasket.markets.some((m) => m.market === "totals" && m.period === "FT" && m.line === "159.5"));
    assert.ok(owBasket.markets.some((m) => m.market === "totals" && m.period === "H1" && m.line === "78.5"));
    assert.ok(owBasket.markets.some((m) => m.market === "spreads" && m.period === "FT" && m.line === "-3.5"));
    assert.equal(owBasket.markets.some((m) => m.market === "btts"), false);

    // 1win Football DNB must emit DNB comboOffers & Tennis must block "1st set. Winner"
    const owTennis = parseOneWinWsGroups(
      { id: "ow-ten", sport: "Tennis", league: "ATP", home: "Player A", away: "Player B", startMs: Date.parse("2026-12-09T20:00:00Z") },
      [
        {
          name: "1st set. Winner",
          oddsList: [
            { outcome: "1", cf: 3.1, status: 1 },
            { outcome: "2", cf: 1.3, status: 1 },
          ],
        },
        {
          name: "Winner",
          oddsList: [
            { outcome: "1", cf: 1.85, status: 1 },
            { outcome: "2", cf: 1.95, status: 1 },
          ],
        },
      ]
    )!;
    assert.equal(owTennis.markets.find((m) => m.market === "h2h")?.outcomes[0].odds, 1.85);

    const owFootDnb = parseOneWinWsGroups(
      { id: "ow-fb", sport: "Football", league: "EPL", home: "Arsenal", away: "Chelsea", startMs: Date.parse("2026-12-09T20:00:00Z") },
      [
        {
          name: "Draw no bet",
          oddsList: [
            { outcome: "1", cf: 1.72, status: 1 },
            { outcome: "2", cf: 2.25, status: 1 },
          ],
        },
      ]
    )!;
    assert.ok(owFootDnb.comboOffers?.some((c) => c.family === "DNB" && c.selection === "1"));

    // 4. Pinnacle alternate spreads MUST be preserved (isAlternate: true included)
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/sports/29/matchups")) {
          return new Response(
            JSON.stringify([
              {
                id: 777,
                type: "matchup",
                parentId: null,
                units: "Regular",
                isLive: false,
                startTime: "2026-12-09T20:00:00Z",
                league: { name: "Spain - La Liga" },
                participants: [
                  { alignment: "home", name: "Sevilla" },
                  { alignment: "away", name: "Valencia" },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (u.includes("/sports/29/markets/straight")) {
          return new Response(
            JSON.stringify([
              {
                matchupId: 777,
                period: 0,
                isAlternate: true,
                status: "open",
                type: "spread",
                prices: [
                  { designation: "home", points: -1.5, price: 145 },
                  { designation: "away", points: 1.5, price: -175 },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch;

      const pinRes = await fetchPinnacleEvents(
        Date.parse("2026-12-09T00:00:00Z"),
        Date.parse("2026-12-09T23:59:59Z"),
        Date.parse("2026-12-09T12:00:00Z"),
        new Set(["football"])
      );
      assert.equal(pinRes.events.length, 1);
      assert.ok(pinRes.events[0].markets.some((m) => m.market === "spreads" && m.line === "-1.5"));
    } finally {
      globalThis.fetch = realFetch;
    }

    // 5. Dutching worst-case payout check: thin margins check actual rounded leg payout instead of ideal float payout
    const thin = calculateDutching(
      [
        { book: "A", outcome: "Home", odds: 2.0 },
        { book: "B", outcome: "Away", odds: 2.002 },
      ],
      10
    );
    assert.equal(thin.guaranteedPayout, Math.min(...thin.legs.map((l) => l.payout)));
    assert.equal(thin.guaranteedProfit, Math.round((thin.guaranteedPayout - thin.totalStake) * 100) / 100);
  });
});
