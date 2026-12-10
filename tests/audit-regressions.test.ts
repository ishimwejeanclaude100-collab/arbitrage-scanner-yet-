import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  app,
  fetchUpstreamOdds,
  MAX_CACHE_ENTRIES,
  resetFirecrawlStateForTests,
  scrubSecret,
  setLiveScanStateForTests,
  setUpstreamCache,
  UPSTREAM_CACHE,
  validateFirecrawlUrl,
  validateUpstreamParams,
} from "../server.ts";
import {
  loadNearArbs,
  loadReports,
  loadRwandaArbs,
  loadZambiaArbs,
} from "../server/dataLoader.ts";
import { calculateDutching, enrichLegsWithDutching } from "../src/lib/arbitrage.ts";

describe("Audit regression suite", () => {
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

  it("Finding #2: validates upstream params and bounds UPSTREAM_CACHE size", async () => {
    assert.equal(validateUpstreamParams("upcoming", "zm,uk,eu", "h2h,totals"), null);
    assert.ok(validateUpstreamParams("../etc/passwd", "eu", "h2h") !== null);
    assert.ok(validateUpstreamParams("upcoming", "eu;drop", "h2h") !== null);

    UPSTREAM_CACHE.clear();
    for (let i = 0; i < MAX_CACHE_ENTRIES + 25; i++) {
      setUpstreamCache(`k-${i}`, { i }, 60);
    }
    assert.equal(UPSTREAM_CACHE.size, MAX_CACHE_ENTRIES);
    assert.equal(UPSTREAM_CACHE.has("k-0"), false);
    assert.equal(UPSTREAM_CACHE.has(`k-${MAX_CACHE_ENTRIES + 24}`), true);
    UPSTREAM_CACHE.clear();

    const badRes = await fetch(`${baseUrl}/v4/sports/upcoming/odds?regions=bad;region`);
    assert.equal(badRes.status, 400);

    const prevKey = process.env.ODDS_API_KEY;
    const prevBase = process.env.ODDS_API_BASE_URL;
    try {
      process.env.ODDS_API_KEY = "test-secret-key";
      process.env.ODDS_API_BASE_URL = "file:///etc/passwd";
      const res = await fetchUpstreamOdds("upcoming", "eu", "h2h");
      assert.equal(res.ok, false);
      assert.equal(res.code, "INVALID_CONFIG");
      assert.equal(res.status, 500);
    } finally {
      if (prevKey === undefined) delete process.env.ODDS_API_KEY;
      else process.env.ODDS_API_KEY = prevKey;
      if (prevBase === undefined) delete process.env.ODDS_API_BASE_URL;
      else process.env.ODDS_API_BASE_URL = prevBase;
    }
  });

  it("Finding #3: prevents index-shift in enrichLegsWithDutching and validates calculate inputs", async () => {
    const legs = [
      { book: "BookA", outcome: "Home", odds: 1.0 },
      { book: "BookB", outcome: "Away", odds: 2.1 },
    ];
    const enriched = enrichLegsWithDutching(legs, 1000);
    assert.equal(enriched.guaranteedPayout, 0);
    assert.equal(enriched.legs[0].book, "BookA");
    assert.equal(enriched.legs[0].stake, undefined);
    assert.equal(enriched.legs[1].book, "BookB");

    const infCalc = calculateDutching(
      [
        { book: "A", outcome: "1", odds: 2.1 },
        { book: "B", outcome: "2", odds: 2.1 },
      ],
      Number.POSITIVE_INFINITY
    );
    assert.equal(infCalc.guaranteedPayout, 0);
    assert.equal(infCalc.legs.length, 0);

    const tooManyLegs = Array.from({ length: 21 }, (_, idx) => ({
      book: `B${idx}`,
      outcome: `O${idx}`,
      odds: 2.1,
    }));
    const rTooMany = await fetch(`${baseUrl}/api/arbitrage/calculate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ legs: tooManyLegs, stake: 1000 }),
    });
    assert.equal(rTooMany.status, 400);

    const rBadStake = await fetch(`${baseUrl}/api/arbitrage/calculate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        legs: [
          { book: "A", outcome: "1", odds: 2.1 },
          { book: "B", outcome: "2", odds: 2.1 },
        ],
        stake: -100,
      }),
    });
    assert.equal(rBadStake.status, 400);

    const rOneValidLeg = await fetch(`${baseUrl}/api/arbitrage/calculate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        legs: [
          { book: "A", outcome: "1", odds: 1.0 },
          { book: "B", outcome: "2", odds: 2.1 },
        ],
        stake: 1000,
      }),
    });
    assert.equal(rOneValidLeg.status, 400);
  });

  it("Finding #4: scrubs URL-encoded secrets and returns 502 on malformed upstream JSON", async () => {
    const secret = "sk+test/123=abc";
    const encoded = encodeURIComponent(secret);
    const leaked = `GET https://example.com?apiKey=${encoded}&raw=${secret}`;
    const scrubbed = scrubSecret(leaked, secret);
    assert.equal(scrubbed.includes(secret), false);
    assert.equal(scrubbed.includes(encoded), false);

    const prevKey = process.env.ODDS_API_KEY;
    const prevBase = process.env.ODDS_API_BASE_URL;
    const prevFetch = globalThis.fetch;
    try {
      process.env.ODDS_API_KEY = secret;
      process.env.ODDS_API_BASE_URL = "https://mock.invalid";
      globalThis.fetch = (async () =>
        new Response("<html>Cloudflare challenge</html>", { status: 200 })) as typeof fetch;

      const malformed = await fetchUpstreamOdds("upcoming", "eu", "h2h");
      assert.equal(malformed.ok, false);
      assert.equal(malformed.code, "UPSTREAM_MALFORMED_RESPONSE");
      assert.equal(malformed.status, 502);

      globalThis.fetch = (async () => {
        throw new Error(`connect ETIMEDOUT apiKey=${encoded}`);
      }) as typeof fetch;

      const timeout = await fetchUpstreamOdds("upcoming", "eu", "h2h");
      assert.equal(timeout.ok, false);
      assert.equal(timeout.code, "UPSTREAM_TIMEOUT");
      assert.equal(timeout.status, 504);
      assert.equal(timeout.message.includes(encoded), false);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevKey === undefined) delete process.env.ODDS_API_KEY;
      else process.env.ODDS_API_KEY = prevKey;
      if (prevBase === undefined) delete process.env.ODDS_API_BASE_URL;
      else process.env.ODDS_API_BASE_URL = prevBase;
    }
  });

  it("Finding #5: sets defensive HTTP headers and suppresses X-Powered-By", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(res.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "same-site");
  });

  it("Finding #6: loads repo data asynchronously and handles malformed JSON gracefully", async () => {
    const [zm, rw, near, reports] = await Promise.all([
      loadZambiaArbs(),
      loadRwandaArbs(),
      loadNearArbs(),
      loadReports(),
    ]);
    assert.ok(zm.length > 0);
    assert.ok(rw.length > 0);
    assert.ok(reports.length > 0);
    assert.ok(Array.isArray(near.near));

    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "arb-bad-json-"));
    try {
      await mkdir(path.join(tmpRoot, "rwanda-odds-scan", "data"), { recursive: true });
      await writeFile(
        path.join(tmpRoot, "rwanda-odds-scan", "data", "arb_results.json"),
        "{bad json"
      );
      const safeNear = await loadNearArbs(tmpRoot);
      assert.deepEqual(safeNear.near, []);
    } finally {
      await rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("Finding #1: fails closed on diagnostics/live refresh without APP_API_KEY and keeps snapshot mode free", async () => {
    const prevAppKey = process.env.APP_API_KEY;
    try {
      delete process.env.APP_API_KEY;
      const diagUnset = await fetch(`${baseUrl}/diagnostics/odds-provider`);
      assert.equal(diagUnset.status, 401);

      process.env.APP_API_KEY = "operator-secret-123";
      const diagWrong = await fetch(`${baseUrl}/diagnostics/odds-provider`, {
        headers: { "x-api-key": "wrong-key" },
      });
      assert.equal(diagWrong.status, 401);

      // Normal snapshot refresh works with 0 credits and no key
      const snapRefresh = await fetch(`${baseUrl}/api/refresh`, { method: "POST" });
      assert.equal(snapRefresh.status, 200);
      const snapBody = (await snapRefresh.json()) as { mode: string };
      assert.equal(snapBody.mode, "snapshot");

      // Live refresh without key is rejected
      const liveNoKey = await fetch(`${baseUrl}/api/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ live: true }),
      });
      assert.equal(liveNoKey.status, 401);

      // Snapshot /v4/sports/upcoming/odds works without key, live=true rejects without key
      const v4Snap = await fetch(`${baseUrl}/v4/sports/upcoming/odds`);
      assert.equal(v4Snap.status, 200);
      const v4LiveNoKey = await fetch(`${baseUrl}/v4/sports/upcoming/odds?live=true`);
      assert.equal(v4LiveNoKey.status, 401);
    } finally {
      if (prevAppKey === undefined) delete process.env.APP_API_KEY;
      else process.env.APP_API_KEY = prevAppKey;
    }
  });

  it("Firecrawl: enforces auth, SSRF allowlist, 30-min zero-credit cache, and daily credit budget", async () => {
    assert.equal(validateFirecrawlUrl("http://169.254.169.254/latest/meta-data/").ok, false);
    assert.equal(validateFirecrawlUrl("https://127.0.0.1/test").ok, false);
    assert.equal(validateFirecrawlUrl("https://evil.example/page").ok, false);
    assert.equal(validateFirecrawlUrl("https://winner.rw/en/sport/31").ok, true);

    const prevAppKey = process.env.APP_API_KEY;
    const prevFcKey = process.env.FIRECRAWL_API_KEY;
    const prevBudget = process.env.FC_DAILY_CREDIT_BUDGET;
    const realFetch = globalThis.fetch;
    let fcCalls = 0;

    try {
      resetFirecrawlStateForTests();
      process.env.APP_API_KEY = "operator-secret-123";
      process.env.FIRECRAWL_API_KEY = "fc-secret-xyz";
      process.env.FC_DAILY_CREDIT_BUDGET = "1";

      const unauth = await realFetch(`${baseUrl}/api/research/scrape`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://winner.rw/en/sport/31" }),
      });
      assert.equal(unauth.status, 401);

      const ssrf = await realFetch(`${baseUrl}/api/research/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "operator-secret-123",
        },
        body: JSON.stringify({ url: "https://169.254.169.254/latest/meta-data/" }),
      });
      assert.equal(ssrf.status, 400);

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.startsWith("https://api.firecrawl.dev/")) {
          fcCalls += 1;
          return new Response(
            JSON.stringify({ data: { markdown: "# Winnerbet Odds\nMatch 1" } }),
            { status: 200 }
          );
        }
        return realFetch(input, init);
      }) as typeof fetch;

      // First scrape consumes 1 credit
      const first = await realFetch(`${baseUrl}/api/research/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "operator-secret-123",
        },
        body: JSON.stringify({ url: "https://winner.rw/en/sport/31" }),
      });
      assert.equal(first.status, 200);
      const firstJson = (await first.json()) as { cached: boolean; creditsCharged: number; creditsUsedToday: number };
      assert.equal(firstJson.cached, false);
      assert.equal(firstJson.creditsCharged, 1);
      assert.equal(firstJson.creditsUsedToday, 1);
      assert.equal(fcCalls, 1);

      // Second scrape of same URL uses 30-min cache -> 0 credits!
      const second = await realFetch(`${baseUrl}/api/research/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "operator-secret-123",
        },
        body: JSON.stringify({ url: "https://winner.rw/en/sport/31" }),
      });
      assert.equal(second.status, 200);
      const secondJson = (await second.json()) as { cached: boolean; creditsCharged: number };
      assert.equal(secondJson.cached, true);
      assert.equal(secondJson.creditsCharged, 0);
      assert.equal(fcCalls, 1);

      // New URL hits daily credit budget limit (1) -> 429 CREDIT_BUDGET_EXCEEDED
      const overBudget = await realFetch(`${baseUrl}/api/research/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "operator-secret-123",
        },
        body: JSON.stringify({ url: "https://1win.co.rw/betting/prematch/soccer-18" }),
      });
      assert.equal(overBudget.status, 429);
    } finally {
      globalThis.fetch = realFetch;
      resetFirecrawlStateForTests();
      if (prevAppKey === undefined) delete process.env.APP_API_KEY;
      else process.env.APP_API_KEY = prevAppKey;
      if (prevFcKey === undefined) delete process.env.FIRECRAWL_API_KEY;
      else process.env.FIRECRAWL_API_KEY = prevFcKey;
      if (prevBudget === undefined) delete process.env.FC_DAILY_CREDIT_BUDGET;
      else process.env.FC_DAILY_CREDIT_BUDGET = prevBudget;
    }
  });

  it("Validates POST /api/manual-scan/schedule payloads and deduplicates POST /api/scan within TTL", async () => {
    const badScheduleNotArray = await fetch(`${baseUrl}/api/manual-scan/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capital: 1000, opportunities: "not-an-array" }),
    });
    assert.equal(badScheduleNotArray.status, 400);

    const badScheduleLegCount = await fetch(`${baseUrl}/api/manual-scan/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        capital: 1000,
        opportunities: [{ startsAt: "2027-01-10T16:00:00Z", legs: [{ book: "A", outcome: "1", odds: 2.1 }] }],
      }),
    });
    assert.equal(badScheduleLegCount.status, 400);

    const badScheduleOdds = await fetch(`${baseUrl}/api/manual-scan/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        capital: 1000,
        opportunities: [
          {
            startsAt: "2027-01-10T16:00:00Z",
            legs: [
              { book: "A", outcome: "1", odds: 1.0 },
              { book: "B", outcome: "2", odds: 2.2 },
            ],
          },
        ],
      }),
    });
    assert.equal(badScheduleOdds.status, 400);

    const realFetch = globalThis.fetch;
    let upstreamHitCount = 0;
    try {
      setLiveScanStateForTests({ arbs: [], middleArbs: [], nearArbs: [], nearItems: [], meta: null });
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.startsWith(baseUrl)) {
          return realFetch(input, init);
        }
        if (u.includes("pinnacle.com/0.1/sports/29/matchups")) {
          upstreamHitCount += 1;
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch;

      const scanPayload = { fromDate: "2026-12-09", toDate: "2026-12-09", sports: ["Football"] };
      const firstScan = await realFetch(`${baseUrl}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scanPayload),
      });
      assert.equal(firstScan.status, 200);
      assert.equal(upstreamHitCount, 1);

      // Second call without force uses 60s TTL cache -> 0 new upstream requests
      const secondScan = await realFetch(`${baseUrl}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scanPayload),
      });
      assert.equal(secondScan.status, 200);
      assert.equal(upstreamHitCount, 1);

      // force: true bypasses TTL cache -> triggers fresh upstream request
      const forcedScan = await realFetch(`${baseUrl}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...scanPayload, force: true }),
      });
      assert.equal(forcedScan.status, 200);
      assert.equal(upstreamHitCount, 2);
    } finally {
      globalThis.fetch = realFetch;
      setLiveScanStateForTests({ arbs: [], middleArbs: [], nearArbs: [], nearItems: [], meta: null });
    }
  });
});
