import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app, setLiveScanStateForTests } from "../server.ts";
import {
  buildCompoundingSchedule,
  evaluateLiveComboOffersForEvent,
  getBuiltInDemoSnapshots,
  parseManualSnapshot,
  runManualComboScan,
  solveTwoLegMinimax,
  type NormalizedComboOffer,
} from "../server/comboEngine.ts";

describe("Cross-market combo engine, 49-state proof, manual upload scanner & compounding schedule", () => {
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

  it("verifies 49-state AH -0.5 + DC X2 cross-market combos and rejects AH 0.0 push exposure", () => {
    const offers: NormalizedComboOffer[] = [
      {
        id: "a1",
        bookmaker: "Winner",
        eventId: "ev1",
        sport: "Football",
        home: "APR FC",
        away: "Rayon Sports",
        competition: "Rwanda Premier League",
        startTime: "2027-01-10T16:00:00Z",
        period: "FT",
        family: "AH",
        selection: "1",
        line: -0.5,
        odds: 2.15,
        rawMarket: "Asian Handicap",
        rawSelection: "APR FC -0.5",
      },
      {
        id: "b1",
        bookmaker: "1win",
        eventId: "ev2",
        sport: "Football",
        home: "APR FC",
        away: "Rayon Sports",
        competition: "Rwanda Premier League",
        startTime: "2027-01-10T16:00:00Z",
        period: "FT",
        family: "DC",
        selection: "X2",
        odds: 2.08,
        rawMarket: "Double Chance",
        rawSelection: "X2",
      },
      // Push line AH 0.0 must be rejected because draws push rather than clean win/loss
      {
        id: "a_push",
        bookmaker: "Winner",
        eventId: "ev1",
        sport: "Football",
        home: "APR FC",
        away: "Rayon Sports",
        competition: "Rwanda Premier League",
        startTime: "2027-01-10T16:00:00Z",
        period: "FT",
        family: "AH",
        selection: "1",
        line: 0,
        odds: 1.95,
        rawMarket: "Asian Handicap",
        rawSelection: "APR FC 0.0",
      },
    ];

    const evaluated = evaluateLiveComboOffersForEvent(offers, {
      sport: "Football",
      league: "Rwanda Premier League",
      event: "APR FC vs Rayon Sports",
      startsAt: "2027-01-10T16:00:00Z",
      scannedAt: "2026-12-09T12:00:00Z",
      region: "rwanda",
    });

    assert.equal(evaluated.combos.length, 1);
    const combo = evaluated.combos[0];
    assert.equal(combo.classification, "VERIFIED_GUARANTEED_ARBITRAGE");
    assert.ok(combo.comboTag?.startsWith("Cross-Market"));
    assert.ok(combo.arbPct > 5);
    assert.equal(combo.proof?.outcomeSpaceSize, 49);
    assert.equal(combo.proof?.pushRefundExposure, false);
  });

  it("detects Conditional Profitable Middles with simultaneous overlap score states", () => {
    const sol = solveTwoLegMinimax(
      [1.7, 1.7, 0],
      [0, 1.8, 1.8]
    );
    assert.ok(sol.minReturn > 0.7 && sol.minReturn < 1);
    assert.ok(sol.payouts[1] > 1.0);

    const offers: NormalizedComboOffer[] = [
      {
        id: "o15",
        bookmaker: "Winner",
        eventId: "ev10",
        sport: "Football",
        home: "Kiyovu",
        away: "Police FC",
        competition: "Premier League",
        startTime: "2027-01-10T18:00:00Z",
        period: "FT",
        family: "TOTAL",
        selection: "OVER",
        line: 1.5,
        odds: 1.38,
        rawMarket: "Total Goals",
        rawSelection: "Over 1.5",
      },
      {
        id: "u25",
        bookmaker: "Melbet",
        eventId: "ev11",
        sport: "Football",
        home: "Kiyovu",
        away: "Police FC",
        competition: "Premier League",
        startTime: "2027-01-10T18:00:00Z",
        period: "FT",
        family: "TOTAL",
        selection: "UNDER",
        line: 2.5,
        odds: 2.95,
        rawMarket: "Total Goals",
        rawSelection: "Under 2.5",
      },
    ];

    const res = evaluateLiveComboOffersForEvent(offers, {
      sport: "Football",
      league: "Premier League",
      event: "Kiyovu vs Police FC",
      startsAt: "2027-01-10T18:00:00Z",
      scannedAt: "2026-12-09T12:00:00Z",
      region: "rwanda",
    });

    assert.equal(res.combos.length, 0);
    assert.equal(res.middles.length, 1);
    const middle = res.middles[0];
    assert.equal(middle.classification, "VERIFIED_PROFITABLE_MIDDLE");
    assert.ok(middle.arbPct > 0);
    assert.equal(middle.proof?.overlapStates?.length, 3); // (2,0), (1,1), (0,2)
  });

  it("parses Winner, 1win, and 1xBet flat snapshots, auto-flips reversed home/away, derives AH+FT, and builds 60-min compounding schedule", () => {
    const demoFiles = getBuiltInDemoSnapshots();
    assert.equal(demoFiles.length, 3);

    const parsed1x = parseManualSnapshot(demoFiles[2].content, demoFiles[2].filename);
    assert.equal(parsed1x.bookmaker, "1xbet");
    assert.equal(parsed1x.offers.length, 2);

    const scan = runManualComboScan(demoFiles, ["all"]);
    assert.equal(scan.summary.matchedEvents, 3);
    assert.equal(scan.summary.reversedEvents, 1);
    assert.ok(scan.summary.verifiedArbs >= 2);
    assert.ok(scan.summary.crossMarketCombos >= 1);
    assert.ok(scan.summary.verifiedAhFullTime >= 1);
    assert.ok(scan.eventMatches.some((m) => m.orientation === "reversed"));

    const schedule = buildCompoundingSchedule(scan.arbitrages, 1000, 5, "standard");
    assert.equal(schedule.minimumGapMinutes, 60);
    assert.ok(schedule.schedule.length >= 2);
    assert.ok(schedule.finalBank > 1000);
    assert.ok(schedule.csv.includes("Seq,Event,StartTime"));
    assert.ok(schedule.text.includes("COMPOUNDING SCHEDULE"));
  });

  it("exposes /api/manual-scan endpoints and market_mode=combo/middles on /api/arbitrage", async () => {
    const sampleRes = await fetch(`${baseUrl}/api/manual-scan/sample`);
    assert.equal(sampleRes.status, 200);
    const sampleJson = (await sampleRes.json()) as {
      ok: boolean;
      files: Array<{ filename: string; bookmaker: string; content: string }>;
    };
    assert.equal(sampleJson.files.length, 3);

    const scanRes = await fetch(`${baseUrl}/api/manual-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: sampleJson.files, modes: ["all"] }),
    });
    assert.equal(scanRes.status, 200);
    const scanJson = (await scanRes.json()) as {
      ok: boolean;
      result: { summary: { verifiedArbs: number; reversedEvents: number } };
    };
    assert.equal(scanJson.ok, true);
    assert.ok(scanJson.result.summary.verifiedArbs >= 2);
    assert.equal(scanJson.result.summary.reversedEvents, 1);

    const schedRes = await fetch(`${baseUrl}/api/manual-scan/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capital: 2000, maxMatches: 5, scheduleMode: "standard" }),
    });
    assert.equal(schedRes.status, 200);
    const schedJson = (await schedRes.json()) as {
      ok: boolean;
      schedule: { finalBank: number; schedule: unknown[] };
    };
    assert.ok(schedJson.schedule.schedule.length >= 2);
    assert.ok(schedJson.schedule.finalBank > 2000);

    // market_mode filtering check on /api/arbitrage
    const scan = runManualComboScan(sampleJson.files, ["all"]);
    setLiveScanStateForTests({
      arbs: scan.arbitrages.map((a) => ({ ...a, source: "live" as const })),
      middleArbs: scan.middles.map((m) => ({ ...m, source: "live" as const })),
      nearArbs: [],
      nearItems: [],
      meta: null,
    });

    const comboRes = await fetch(`${baseUrl}/api/arbitrage?source=live&market_mode=combo`);
    const comboJson = (await comboRes.json()) as {
      opportunities: Array<{ comboTag?: string }>;
    };
    assert.ok(comboJson.opportunities.length >= 1);
    assert.equal(
      comboJson.opportunities.every((o) => o.comboTag?.startsWith("Cross-Market")),
      true
    );

    const middleRes = await fetch(`${baseUrl}/api/arbitrage?source=live&market_mode=middles`);
    const middleJson = (await middleRes.json()) as {
      opportunities: Array<{ classification?: string }>;
    };
    assert.equal(
      middleJson.opportunities.every((o) => o.classification === "VERIFIED_PROFITABLE_MIDDLE"),
      true
    );
  });

  it("handles near-identical float slopes in solveTwoLegMinimax and guards invalid leg odds in schedule", () => {
    // Co-linear / near-identical slopes should never divide by ~0 or emit NaN/Infinity
    const sol = solveTwoLegMinimax(
      [2.1, 2.1 + 1e-13, 0],
      [0, 2.05, 2.05]
    );
    assert.equal(Number.isFinite(sol.minReturn), true);
    assert.equal(Number.isFinite(sol.firstStake), true);
    assert.equal(Number.isFinite(sol.secondStake), true);
    assert.ok(sol.minReturn > 1.0);

    const badSched = buildCompoundingSchedule(
      [
        {
          id: "bad-odds",
          sport: "Football",
          league: "Test",
          event: "A vs B",
          startsAt: "2027-01-10T16:00:00Z",
          market: "2-Way",
          arbPct: 5,
          tier: "large",
          region: "global",
          books: ["BookA", "BookB"],
          legs: [
            { book: "BookA", outcome: "1", odds: 0 },
            { book: "BookB", outcome: "2", odds: 2.1 },
          ],
        },
      ],
      1000,
      5,
      "standard"
    );
    assert.equal(badSched.schedule.length, 0);
    assert.equal(badSched.finalBank, 1000);
  });
});
