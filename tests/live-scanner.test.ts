import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app, setLiveScanStateForTests } from "../server.ts";
import { loadRwandaArbs, loadZambiaArbs } from "../server/dataLoader.ts";
import {
  americanToDecimal,
  matchEventsAndFindArbs,
  orientStandardMarket,
  resolveDateRange,
  runLiveScan,
  teamsMatch,
} from "../server/liveScanner.ts";
import { calculateDutching } from "../src/lib/arbitrage.ts";

describe("Live real-time scanner, calendar range & expiration checks", () => {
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
    setLiveScanStateForTests({ arbs: [], nearArbs: [], nearItems: [], meta: null });
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("flags FC Bayern vs Slavia (2026-12-08) and Rwanda 'today' rows as expired and excludes them by default", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const [zm, rw] = await Promise.all([
      loadZambiaArbs(process.cwd(), nowMs),
      loadRwandaArbs(process.cwd(), nowMs),
    ]);

    const bayern = zm.find((x) => x.event.includes("Bayern Munich"));
    assert.ok(bayern, "Expected FC Bayern Munich SRL vs SK Slavia Prague SRL in historical Zambia CSV");
    assert.equal(bayern.isExpired, true);
    assert.equal(bayern.source, "historical");
    assert.ok(bayern.flagReason?.includes("Expired"));

    const rwToday = rw.find((x) => x.window?.startsWith("today"));
    assert.ok(rwToday, "Expected Rwanda 'today' row from 2026-12-08");
    assert.equal(rwToday.isExpired, true);

    // Default /api/arbitrage?source=historical hides expired matches
    const activeRes = await fetch(`${baseUrl}/api/arbitrage?source=historical`);
    assert.equal(activeRes.status, 200);
    const activeJson = (await activeRes.json()) as {
      opportunities: Array<{ event: string; isExpired?: boolean }>;
    };
    assert.equal(
      activeJson.opportunities.some((o) => o.isExpired === true),
      false
    );
    assert.equal(
      activeJson.opportunities.some((o) => o.event.includes("Bayern Munich")),
      false
    );

    // Explicitly requesting include_expired=true surfaces them with isExpired=true badge
    const expRes = await fetch(`${baseUrl}/api/arbitrage?source=historical&include_expired=true`);
    const expJson = (await expRes.json()) as {
      opportunities: Array<{ event: string; isExpired?: boolean }>;
    };
    const expBayern = expJson.opportunities.find((o) => o.event.includes("Bayern Munich"));
    assert.ok(expBayern);
    assert.equal(expBayern.isExpired, true);
  });

  it("resolves calendar date ranges cleanly and converts odds/team matching accurately", () => {
    const nowMs = Date.parse("2026-12-09T10:00:00.000Z");
    const singleDay = resolveDateRange("2026-12-09", "2026-12-09", nowMs);
    assert.equal(singleDay.fromDate, "2026-12-09");
    assert.equal(singleDay.toDate, "2026-12-09");

    const swapped = resolveDateRange("2026-12-12", "2026-12-10", nowMs);
    assert.equal(swapped.fromDate, "2026-12-10");
    assert.equal(swapped.toDate, "2026-12-12");

    assert.equal(americanToDecimal(150), 2.5);
    assert.equal(americanToDecimal(-200), 1.5);
    assert.equal(teamsMatch("FC Bayern Munich", "Bayern Munchen"), true);
    assert.equal(teamsMatch("FC Bayern Munich", "1860 Munich"), false);
    assert.equal(teamsMatch("FC Barcelona", "Barcelona"), true);
    assert.equal(teamsMatch("Atletico Madrid", "Madrid"), true);

    const dutch = calculateDutching(
      [
        { outcome: "1", book: "Pinnacle", odds: 2.15 },
        { outcome: "X", book: "Unibet (Kambi)", odds: 3.75 },
        { outcome: "2", book: "BetRivers (Kambi)", odds: 4.05 },
      ],
      1000
    );
    const totalLegStakes = Math.round(dutch.legs.reduce((acc, l) => acc + l.stake, 0) * 100) / 100;
    assert.equal(totalLegStakes, 1000);
  });

  it("orients reversed spreads markets accurately and prevents cross-sport mismatches", () => {
    const flipped = orientStandardMarket(
      {
        market: "spreads",
        line: "0.5",
        outcomes: [
          { key: "home_ah", label: "Home AH +0.5", odds: 1.9 },
          { key: "away_ah", label: "Away AH -0.5", odds: 2.25 },
        ],
      },
      true
    );
    assert.equal(flipped.line, "-0.5");
    assert.deepEqual(
      flipped.outcomes.map((o) => ({ key: o.key, label: o.label, odds: o.odds })),
      [
        { key: "away_ah", label: "Away AH +0.5", odds: 1.9 },
        { key: "home_ah", label: "Home AH -0.5", odds: 2.25 },
      ]
    );

    const zeroFlipped = orientStandardMarket(
      {
        market: "spreads",
        line: "0",
        outcomes: [
          { key: "home_ah", label: "Home AH 0", odds: 1.95 },
          { key: "away_ah", label: "Away AH 0", odds: 1.95 },
        ],
      },
      true
    );
    assert.equal(zeroFlipped.line, "0");

    const res = matchEventsAndFindArbs(
      [
        {
          book: "BookA",
          bookSlug: "a",
          region: "global",
          sport: "Football",
          league: "League",
          home: "Arsenal",
          away: "Chelsea",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "spreads",
              line: "-0.5",
              outcomes: [
                { key: "home_ah", label: "Home AH -0.5", odds: 2.25 },
                { key: "away_ah", label: "Away AH +0.5", odds: 1.85 },
              ],
            },
          ],
        },
        {
          book: "BookB",
          bookSlug: "b",
          region: "global",
          sport: "Football",
          league: "League",
          home: "Chelsea",
          away: "Arsenal",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "spreads",
              line: "0.5",
              outcomes: [
                { key: "home_ah", label: "Home AH +0.5", odds: 2.1 },
                { key: "away_ah", label: "Away AH -0.5", odds: 1.75 },
              ],
            },
          ],
        },
        // Different sport with identical teams must not match across sports
        {
          book: "BookC",
          bookSlug: "c",
          region: "global",
          sport: "Basketball",
          league: "Bball",
          home: "Arsenal",
          away: "Chelsea",
          startsAt: "2026-12-09T20:00:00Z",
          startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
          markets: [
            {
              market: "h2h",
              line: "",
              outcomes: [
                { key: "home", label: "Home (1)", odds: 5.0 },
                { key: "away", label: "Away (2)", odds: 5.0 },
              ],
            },
          ],
        },
      ],
      "2026-12-09T12:00:00.000Z"
    );

    assert.equal(res.matchedGroupsCount, 1);
    assert.equal(res.positive.length, 1);
    assert.equal(res.positive[0].market, "Asian Handicap");
    assert.ok(res.positive[0].arbPct > 8);
  });

  it("matches live cross-book events, blocks >3x anomaly mismatches, and excludes out-of-range/expired events", async () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");
    const realFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("pinnacle.com/0.1/sports/29/matchups")) {
          return new Response(
            JSON.stringify([
              // Expired match from yesterday -> must be skipped
              {
                id: 1,
                type: "matchup",
                parentId: null,
                units: "Regular",
                isLive: false,
                startTime: "2026-12-08T14:00:00Z",
                league: { name: "UEFA" },
                participants: [
                  { alignment: "home", name: "FC Bayern Munich" },
                  { alignment: "away", name: "SK Slavia Prague" },
                ],
              },
              // Today match inside 2026-12-09 window
              {
                id: 2,
                type: "matchup",
                parentId: null,
                units: "Regular",
                isLive: false,
                startTime: "2026-12-09T19:00:00Z",
                league: { name: "Champions League" },
                participants: [
                  { alignment: "home", name: "Arsenal FC" },
                  { alignment: "away", name: "AS Monaco" },
                ],
              },
              // Derivative child matchup -> must be ignored because parentId is set
              {
                id: 3,
                type: "matchup",
                parentId: 2,
                units: "Corners",
                isLive: false,
                startTime: "2026-12-09T19:00:00Z",
                league: { name: "Champions League - Corners" },
                participants: [
                  { alignment: "home", name: "Arsenal FC" },
                  { alignment: "away", name: "AS Monaco" },
                ],
              },
              // Next week match -> outside 2026-12-09 single-day scan range
              {
                id: 4,
                type: "matchup",
                parentId: null,
                units: "Regular",
                isLive: false,
                startTime: "2026-12-15T19:00:00Z",
                league: { name: "Premier League" },
                participants: [
                  { alignment: "home", name: "Chelsea" },
                  { alignment: "away", name: "Everton" },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (u.includes("pinnacle.com/0.1/sports/29/markets/straight")) {
          return new Response(
            JSON.stringify([
              {
                matchupId: 2,
                period: 0,
                isAlternate: false,
                status: "open",
                type: "moneyline",
                prices: [
                  { designation: "home", price: -125 }, // 1.80
                  { designation: "draw", price: 320 },  // 4.20
                  { designation: "away", price: 420 },  // 5.20
                ],
              },
              {
                matchupId: 3,
                period: 0,
                isAlternate: false,
                status: "open",
                type: "moneyline",
                prices: [
                  { designation: "home", price: 400 },
                  { designation: "draw", price: 700 },
                  { designation: "away", price: -200 },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (u.includes("kambicdn.com/offering/v2018/ub/listView/football.json")) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  event: {
                    state: "NOT_STARTED",
                    start: "2026-12-09T19:00:00Z",
                    group: "Champions League",
                    homeName: "Arsenal",
                    awayName: "Monaco",
                  },
                  betOffers: [
                    {
                      status: "OPEN",
                      betOfferType: { englishName: "Match" },
                      criterion: { englishLabel: "Full Time" },
                      outcomes: [
                        { type: "OT_ONE", label: "1", odds: 2100, status: "OPEN" },   // 2.10
                        { type: "OT_CROSS", label: "X", odds: 4000, status: "OPEN" }, // 4.00
                        { type: "OT_TWO", label: "2", odds: 4800, status: "OPEN" },   // 4.80
                      ],
                    },
                  ],
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes("top-parser.com")) {
          return new Response(JSON.stringify({ result: { items: [] } }), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch;

      const scan = await runLiveScan({
        fromDate: "2026-12-09",
        toDate: "2026-12-09",
        sports: ["Football"],
        nowMs,
      });

      assert.equal(scan.meta.expiredFilteredOut >= 1, true);
      assert.equal(scan.opportunities.length, 1);
      const arb = scan.opportunities[0];
      assert.equal(arb.event, "Arsenal FC vs AS Monaco");
      assert.equal(arb.source, "live");
      assert.equal(arb.isExpired, false);
      assert.ok(arb.arbPct > 0);
      assert.deepEqual(arb.books.sort(), ["Pinnacle", "Unibet (Kambi)"]);

      // Paid scan via POST /api/scan rejects without APP_API_KEY
      const paidDenied = await realFetch(`${baseUrl}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromDate: "2026-12-09", toDate: "2026-12-09", useFirecrawl: true }),
      });
      assert.equal(paidDenied.status, 401);

      // Anomaly guard test (>3x difference on same outcome is rejected)
      const anomaly = matchEventsAndFindArbs(
        [
          {
            book: "BookA",
            bookSlug: "a",
            region: "global",
            sport: "Football",
            league: "Cup",
            home: "Team Alpha",
            away: "Team Beta",
            startsAt: "2026-12-09T20:00:00Z",
            startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
            markets: [
              {
                market: "h2h",
                line: "",
                outcomes: [
                  { key: "home", label: "Home (1)", odds: 1.5 },
                  { key: "away", label: "Away (2)", odds: 2.5 },
                ],
              },
            ],
          },
          {
            book: "BookB",
            bookSlug: "b",
            region: "global",
            sport: "Football",
            league: "Cup",
            home: "Team Alpha",
            away: "Team Beta",
            startsAt: "2026-12-09T20:00:00Z",
            startsAtMs: Date.parse("2026-12-09T20:00:00Z"),
            markets: [
              {
                market: "h2h",
                line: "",
                outcomes: [
                  { key: "home", label: "Home (1)", odds: 6.0 }, // 4x anomaly!
                  { key: "away", label: "Away (2)", odds: 2.5 },
                ],
              },
            ],
          },
        ],
        "2026-12-09T12:00:00.000Z"
      );
      assert.equal(anomaly.positive.length, 0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
