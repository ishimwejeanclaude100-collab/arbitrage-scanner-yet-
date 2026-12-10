import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import {
  getBookmakersRegistry,
  isTimestampExpired,
  loadNearArbs,
  loadReports,
  loadRwandaArbs,
  loadZambiaArbs,
} from "./server/dataLoader.ts";
import {
  buildCompoundingSchedule,
  getBuiltInDemoSnapshots,
  runManualComboScan,
} from "./server/comboEngine.ts";
import { resolveDateRange, runLiveScan } from "./server/liveScanner.ts";
import { calculateDutching, enrichLegsWithDutching } from "./src/lib/arbitrage.ts";
import type {
  ArbOpportunity,
  ComboScanMode,
  LiveScanMeta,
  ManualScanResult,
  MarketRegion,
  NearArbItem,
} from "./src/types.ts";

const PORT = 3000;
const HOST = "0.0.0.0";

export const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  next();
});
app.use(express.json({ limit: "6mb" }));

// In-memory store initialized asynchronously from repository datasets
let zambiaArbs: ArbOpportunity[] = [];
let rwandaArbs: ArbOpportunity[] = [];
let liveArbs: ArbOpportunity[] = [];
let liveMiddleArbs: ArbOpportunity[] = [];
let liveNearArbs: ArbOpportunity[] = [];
let liveNearItems: NearArbItem[] = [];
let lastLiveScan: LiveScanMeta | null = null;
let lastManualScan: ManualScanResult | null = null;
const LIVE_SCAN_TTL_MS = 60_000;
const inFlightLiveScans = new Map<string, Promise<Awaited<ReturnType<typeof runLiveScan>>>>();
let lastLiveScanKey = "";
let lastLiveScanTimestampMs = 0;
let lastLiveScanFullResult: Awaited<ReturnType<typeof runLiveScan>> | null = null;
let nearArbsData: Awaited<ReturnType<typeof loadNearArbs>> = {
  generated: "",
  near: [],
  valueZone: [],
  scanStats: {},
  winnerbetSweep: {},
};
let reportDocs: Awaited<ReturnType<typeof loadReports>> = [];
const bookmakers = getBookmakersRegistry();

export const MAX_CACHE_ENTRIES = 200;
export const UPSTREAM_CACHE = new Map<string, { expiresAt: number; payload: unknown }>();
export const FIRECRAWL_CACHE_TTL_MS = 30 * 60 * 1000;
export const MAX_FIRECRAWL_CACHE_ENTRIES = 100;
export const FIRECRAWL_CACHE = new Map<string, { expiresAt: number; markdown: string }>();
const DEFAULT_FIRECRAWL_HOSTS = [
  "1win.co.rw",
  "winner.rw",
  "www.winner.rw",
  "gorillagames.rw",
  "www.betway.co.zm",
  "www.meridianbet.com",
  "www.premierbet.co.zm",
];
let firecrawlBudgetState = { day: new Date().toISOString().slice(0, 10), used: 0 };
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 60;
const RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>();

export function hasValidAppKey(req: express.Request): boolean {
  const expected = (process.env.APP_API_KEY || "").trim();
  if (!expected) return false;
  const supplied = String(req.header("x-api-key") || req.query.apiKey || "").trim();
  if (!supplied) return false;
  const digestA = crypto.createHash("sha256").update(expected, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(supplied, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split(".").map(Number);
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  } else if (ipVer === 6) {
    if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

export function validateFirecrawlUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only https:// URLs are permitted." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in URL are not permitted." };
  }
  if (isPrivateOrDisallowedHost(parsed.hostname)) {
    return { ok: false, error: "Private or loopback hosts are not permitted." };
  }
  const extraHosts = (process.env.FIRECRAWL_ALLOWED_HOSTS || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const allowlist = new Set([...DEFAULT_FIRECRAWL_HOSTS, ...extraHosts]);
  if (!allowlist.has(parsed.hostname.toLowerCase())) {
    return { ok: false, error: `Host '${parsed.hostname}' is not in the sportsbook allowlist.` };
  }
  return { ok: true, url: parsed.toString() };
}

export function getFirecrawlBudgetStatus() {
  const today = new Date().toISOString().slice(0, 10);
  if (firecrawlBudgetState.day !== today) {
    firecrawlBudgetState = { day: today, used: 0 };
  }
  const dailyBudget = Math.max(0, Number.parseInt(process.env.FC_DAILY_CREDIT_BUDGET || "60", 10) || 60);
  return {
    day: firecrawlBudgetState.day,
    creditsUsedToday: firecrawlBudgetState.used,
    dailyBudget,
    remainingToday: Math.max(0, dailyBudget - firecrawlBudgetState.used),
    cacheEntries: FIRECRAWL_CACHE.size,
    cacheTtlSeconds: FIRECRAWL_CACHE_TTL_MS / 1000,
  };
}

export function resetFirecrawlStateForTests(): void {
  FIRECRAWL_CACHE.clear();
  firecrawlBudgetState = { day: new Date().toISOString().slice(0, 10), used: 0 };
}

export function setUpstreamCache(key: string, payload: unknown, ttlSec: number): void {
  const now = Date.now();
  for (const [k, entry] of UPSTREAM_CACHE) {
    if (entry.expiresAt <= now) {
      UPSTREAM_CACHE.delete(k);
    }
  }
  if (UPSTREAM_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = UPSTREAM_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      UPSTREAM_CACHE.delete(oldestKey);
    }
  }
  UPSTREAM_CACHE.set(key, {
    expiresAt: now + ttlSec * 1000,
    payload,
  });
}

export function validateUpstreamParams(sportKey: string, regions: string, markets: string): string | null {
  if (!/^[a-z0-9_]{1,64}$/i.test(sportKey)) {
    return "Invalid sport_key parameter.";
  }
  if (!/^[a-z0-9_,]{0,64}$/i.test(regions)) {
    return "Invalid regions parameter.";
  }
  if (!/^[a-z0-9_,]{0,128}$/i.test(markets)) {
    return "Invalid markets parameter.";
  }
  return null;
}

function rateLimitUpstream(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const now = Date.now();
  if (RATE_BUCKETS.size > 1000) {
    for (const [ip, bucket] of RATE_BUCKETS) {
      if (bucket.resetAt <= now) RATE_BUCKETS.delete(ip);
    }
  }
  const key = req.ip || "unknown";
  const current = RATE_BUCKETS.get(key);
  if (!current || current.resetAt <= now) {
    RATE_BUCKETS.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  if (current.count >= RATE_MAX_REQUESTS) {
    res.status(429).json({ error: "RATE_LIMITED", message: "Too many requests. Please retry shortly." });
    return;
  }
  current.count += 1;
  next();
}

export async function reloadStore(): Promise<void> {
  const [zm, rw, near, reports] = await Promise.all([
    loadZambiaArbs(),
    loadRwandaArbs(),
    loadNearArbs(),
    loadReports(),
  ]);
  zambiaArbs = zm;
  rwandaArbs = rw;
  nearArbsData = near;
  reportDocs = reports;
}

export function setLiveScanStateForTests(state: {
  arbs: ArbOpportunity[];
  middleArbs?: ArbOpportunity[];
  nearArbs: ArbOpportunity[];
  nearItems: NearArbItem[];
  meta: LiveScanMeta | null;
}): void {
  liveArbs = state.arbs;
  liveMiddleArbs = state.middleArbs ?? [];
  liveNearArbs = state.nearArbs;
  liveNearItems = state.nearItems;
  lastLiveScan = state.meta;
  lastLiveScanFullResult = null;
  lastLiveScanKey = "";
  lastLiveScanTimestampMs = 0;
}

await reloadStore();

function getProviderConfig() {
  const oddsApiKey = (process.env.ODDS_API_KEY || "").trim();
  const baseUrl = (process.env.ODDS_API_BASE_URL || "https://api.the-odds-api.com").replace(/\/+$/, "");
  const regions = (process.env.ODDS_API_REGIONS || "zm,uk,eu")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const markets = (process.env.ODDS_API_MARKETS || "h2h,spreads,totals")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    oddsApiConfigured: oddsApiKey.length > 0,
    oddsApiBaseUrl: baseUrl,
    firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || "").trim()),
    firecrawlDailyBudget: getFirecrawlBudgetStatus().dailyBudget,
    exaConfigured: Boolean((process.env.EXA_API_KEY || "").trim()),
    appKeyConfigured: Boolean((process.env.APP_API_KEY || "").trim()),
    regions,
    markets,
  };
}

export function scrubSecret(text: string, secret: string): string {
  if (!secret) return text;
  let scrubbed = text.split(secret).join("[REDACTED]");
  const encoded = encodeURIComponent(secret);
  if (encoded && encoded !== secret) {
    scrubbed = scrubbed.split(encoded).join("[REDACTED]");
  }
  return scrubbed;
}

export async function fetchUpstreamOdds(sportKey: string, regions: string, markets: string) {
  const paramError = validateUpstreamParams(sportKey, regions, markets);
  if (paramError) {
    return {
      ok: false as const,
      code: "INVALID_PARAMS",
      status: 400,
      message: paramError,
    };
  }

  const apiKey = (process.env.ODDS_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false as const,
      code: "CONFIG_MISSING",
      status: 400,
      message: "ODDS_API_KEY is not configured in environment variables.",
    };
  }

  const rawBaseUrl = (process.env.ODDS_API_BASE_URL || "https://api.the-odds-api.com").replace(/\/+$/, "");
  let parsedBase: URL;
  try {
    parsedBase = new URL(rawBaseUrl);
    if (parsedBase.protocol !== "https:" && parsedBase.protocol !== "http:") {
      throw new Error("Unsupported protocol");
    }
  } catch {
    return {
      ok: false as const,
      code: "INVALID_CONFIG",
      status: 500,
      message: "ODDS_API_BASE_URL must be a valid http or https URL.",
    };
  }
  const baseUrl = parsedBase.toString().replace(/\/+$/, "");
  const headerName = (process.env.ODDS_API_KEY_HEADER || "").trim();
  const authScheme = (process.env.ODDS_API_AUTH_SCHEME || "").trim();
  const ttlSec = Math.max(1, Number.parseInt(process.env.ODDS_API_CACHE_TTL_SECONDS || "60", 10) || 60);

  const cacheKey = `${sportKey}|${regions}|${markets}`;
  const cached = UPSTREAM_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true as const, cached: true, data: cached.payload };
  }

  const url = new URL(`${baseUrl}/v4/sports/${encodeURIComponent(sportKey)}/odds`);
  if (regions) url.searchParams.set("regions", regions);
  if (markets) url.searchParams.set("markets", markets);

  const headers: Record<string, string> = { Accept: "application/json" };
  if (headerName) {
    headers[headerName] = authScheme ? `${authScheme} ${apiKey}` : apiKey;
  } else {
    url.searchParams.set("apiKey", apiKey);
  }

  let text = "";
  try {
    const resp = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    text = await resp.text();
    if (!resp.ok) {
      return {
        ok: false as const,
        code: resp.status === 401 ? "UPSTREAM_AUTHENTICATION_FAILED" : "PROVIDER_ERROR",
        status: resp.status,
        message: scrubSecret(text.slice(0, 300), apiKey),
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false as const,
      code: "UPSTREAM_TIMEOUT",
      status: 504,
      message: scrubSecret(msg, apiKey),
    };
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return {
      ok: false as const,
      code: "UPSTREAM_MALFORMED_RESPONSE",
      status: 502,
      message: "Upstream returned invalid JSON payload.",
    };
  }

  setUpstreamCache(cacheKey, json, ttlSec);
  return { ok: true as const, cached: false, data: json };
}

// Health endpoints
app.get(["/health", "/api/health"], (_req, res) => {
  res.json({
    status: "ok",
    service: "Zambia & Rwanda Odds Arbitrage Scanner",
    version: "2.4.0",
    datasets: {
      liveArbs: liveArbs.length,
      liveNearArbs: liveNearArbs.length,
      zambiaArbs: zambiaArbs.length,
      rwandaArbs: rwandaArbs.length,
      nearArbs: nearArbsData.near.length,
      reports: reportDocs.length,
    },
    lastLiveScan,
    providerConfig: getProviderConfig(),
  });
});

async function executeLiveScanWithDedup(params: {
  fromDate?: string;
  toDate?: string;
  sports?: string[];
  useOddsApi: boolean;
  useFirecrawl: boolean;
  force: boolean;
}): Promise<Awaited<ReturnType<typeof runLiveScan>>> {
  const normalizedRange = resolveDateRange(params.fromDate, params.toDate);
  const sportsKey = (params.sports || []).map((s) => s.toLowerCase()).sort().join(",");
  const scanKey = `${normalizedRange.fromDate}|${normalizedRange.toDate}|${sportsKey}|${params.useOddsApi}|${params.useFirecrawl}`;

  const now = Date.now();
  if (
    !params.force &&
    lastLiveScanFullResult &&
    lastLiveScanKey === scanKey &&
    now - lastLiveScanTimestampMs < LIVE_SCAN_TTL_MS
  ) {
    return lastLiveScanFullResult;
  }

  const existingInFlight = inFlightLiveScans.get(scanKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    let oddsApiEvents: unknown[] | undefined;
    if (params.useOddsApi && (process.env.ODDS_API_KEY || "").trim()) {
      const config = getProviderConfig();
      const probe = await fetchUpstreamOdds(
        "upcoming",
        config.regions.filter((r) => r !== "zm").join(",") || "eu",
        "h2h"
      );
      if (probe.ok && Array.isArray(probe.data)) {
        oddsApiEvents = probe.data;
      }
    }

    const scanResult = await runLiveScan({
      fromDate: params.fromDate,
      toDate: params.toDate,
      sports: params.sports,
      oddsApiEvents,
      useFirecrawl: params.useFirecrawl && Boolean((process.env.FIRECRAWL_API_KEY || "").trim()),
      firecrawlScrape: async (targetUrl: string) => {
        const validated = validateFirecrawlUrl(targetUrl);
        if (!validated.ok) return { ok: false, creditsCharged: 0 };
        const tsNow = Date.now();
        const cached = FIRECRAWL_CACHE.get(validated.url);
        if (cached && cached.expiresAt > tsNow) {
          return { ok: true, markdown: cached.markdown, creditsCharged: 0 };
        }
        const budget = getFirecrawlBudgetStatus();
        const firecrawlKey = (process.env.FIRECRAWL_API_KEY || "").trim();
        if (!firecrawlKey || budget.remainingToday <= 0) {
          return { ok: false, creditsCharged: 0 };
        }
        try {
          const resp = await fetch("https://api.firecrawl.dev/v2/scrape", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${firecrawlKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ url: validated.url, formats: ["markdown"], waitFor: 6000 }),
            signal: AbortSignal.timeout(25000),
          });
          if (!resp.ok) return { ok: false, creditsCharged: 0 };
          const parsed = (await resp.json()) as { data?: { markdown?: string } };
          const markdown = String(parsed.data?.markdown || "");
          firecrawlBudgetState.used += 1;
          if (FIRECRAWL_CACHE.size >= MAX_FIRECRAWL_CACHE_ENTRIES) {
            const oldestKey = FIRECRAWL_CACHE.keys().next().value;
            if (oldestKey !== undefined) FIRECRAWL_CACHE.delete(oldestKey);
          }
          FIRECRAWL_CACHE.set(validated.url, { expiresAt: Date.now() + FIRECRAWL_CACHE_TTL_MS, markdown });
          return { ok: true, markdown, creditsCharged: 1 };
        } catch {
          return { ok: false, creditsCharged: 0 };
        }
      },
    });

    liveArbs = scanResult.opportunities;
    liveMiddleArbs = scanResult.middleOpportunities;
    liveNearArbs = scanResult.nearOpportunities;
    liveNearItems = scanResult.nearItems;
    lastLiveScan = scanResult.meta;
    lastLiveScanKey = scanKey;
    lastLiveScanTimestampMs = Date.now();
    lastLiveScanFullResult = scanResult;
    return scanResult;
  })();

  inFlightLiveScans.set(scanKey, promise);
  try {
    return await promise;
  } finally {
    inFlightLiveScans.delete(scanKey);
  }
}

// Live real-time odds scan endpoint (free Pinnacle + Kambi + 1win feeds; optional paid OddsAPI/Firecrawl with APP_API_KEY)
app.post("/api/scan", rateLimitUpstream, async (req, res) => {
  const rawFrom = typeof req.body?.fromDate === "string" ? req.body.fromDate : undefined;
  const rawTo = typeof req.body?.toDate === "string" ? req.body.toDate : undefined;
  const sports = Array.isArray(req.body?.sports)
    ? req.body.sports.map((s: unknown) => String(s)).filter(Boolean)
    : undefined;
  const useOddsApi = req.body?.useOddsApi === true;
  const useFirecrawl = req.body?.useFirecrawl === true;
  const force = req.body?.force === true;

  if ((useOddsApi || useFirecrawl) && !hasValidAppKey(req)) {
    res.status(401).json({
      error: "INVALID_KEY",
      message: "Paid upstream Odds API / Firecrawl scraping requires a valid x-api-key matching APP_API_KEY.",
    });
    return;
  }

  const scanResult = await executeLiveScanWithDedup({
    fromDate: rawFrom,
    toDate: rawTo,
    sports,
    useOddsApi,
    useFirecrawl,
    force,
  });

  res.json({
    ok: true,
    meta: scanResult.meta,
    positiveCount: scanResult.opportunities.length,
    comboCount: scanResult.comboOpportunities.length,
    middleCount: scanResult.middleOpportunities.length,
    nearCount: scanResult.nearOpportunities.length,
  });
});

// Arbitrage query endpoint with live dutching calculation, date-range, market_mode & expiration filters
app.get("/api/arbitrage", (req, res) => {
  const regionParam = String(req.query.region || "all").toLowerCase();
  const tierParam = String(req.query.tier || "all").toLowerCase();
  const sportParam = String(req.query.sport || "all").toLowerCase();
  const marketMode = String(req.query.market_mode || "all").toLowerCase();
  const sourceParam = String(req.query.source || (lastLiveScan ? "live" : "all")).toLowerCase();
  const includeExpired = String(req.query.include_expired || "false").toLowerCase() === "true";
  const includeNear = String(req.query.include_near || "false").toLowerCase() === "true";
  const fromParam = typeof req.query.from === "string" ? req.query.from.trim() : "";
  const toParam = typeof req.query.to === "string" ? req.query.to.trim() : "";
  const q = String(req.query.q || "").trim().toLowerCase();
  const minPctRaw = req.query.min_pct !== undefined ? String(req.query.min_pct) : includeNear ? "-5" : "0";
  const minPct = Number.parseFloat(minPctRaw);
  const rawStake = Number.parseFloat(String(req.query.stake || "1000"));
  const stake = Number.isFinite(rawStake) ? Math.min(1_000_000_000, Math.max(1, rawStake)) : 1000;
  const nowMs = Date.now();

  const baseLivePool =
    marketMode === "middles"
      ? [...liveMiddleArbs]
      : includeNear
      ? [...liveArbs, ...liveNearArbs]
      : [...liveArbs];
  const historicalPool = marketMode === "middles" ? [] : [...zambiaArbs, ...rwandaArbs];

  let pool: ArbOpportunity[] =
    sourceParam === "live"
      ? baseLivePool
      : sourceParam === "historical"
      ? historicalPool
      : [...baseLivePool, ...historicalPool];

  // Refresh dynamic expiration against current clock and filter out expired matches by default
  pool = pool.map((item) => {
    const expired = Boolean(item.isExpired) || isTimestampExpired(item.startsAt, nowMs);
    return expired !== item.isExpired
      ? {
          ...item,
          isExpired: expired,
          flagReason: item.flagReason || (expired ? "Expired kickoff — match already started" : undefined),
        }
      : item;
  });

  if (!includeExpired) {
    pool = pool.filter((item) => !item.isExpired);
  }

  if (fromParam || toParam) {
    const range = resolveDateRange(fromParam || toParam, toParam || fromParam, nowMs);
    pool = pool.filter((item) => {
      const ms = Date.parse(item.startsAt);
      if (!Number.isFinite(ms)) return false;
      return ms >= range.fromMs && ms <= range.toMs;
    });
  }

  if (regionParam === "zambia" || regionParam === "rwanda" || regionParam === "global") {
    pool = pool.filter((item) => item.region === (regionParam as MarketRegion));
  }
  if (tierParam !== "all") {
    pool = pool.filter((item) => item.tier === tierParam);
  }
  if (sportParam !== "all") {
    pool = pool.filter((item) => item.sport.toLowerCase() === sportParam);
  }
  if (marketMode === "combo") {
    pool = pool.filter(
      (item) =>
        item.comboTag?.startsWith("Cross-Market") ||
        item.comboTag?.startsWith("Derived") ||
        item.market.includes("+")
    );
  } else if (marketMode === "standard") {
    pool = pool.filter(
      (item) =>
        !item.comboTag?.startsWith("Cross-Market") &&
        item.classification !== "VERIFIED_PROFITABLE_MIDDLE"
    );
  } else if (marketMode === "totals") {
    pool = pool.filter(
      (item) =>
        item.market.toLowerCase().includes("over/under") ||
        item.market.toLowerCase().includes("totals")
    );
  } else if (marketMode === "spreads") {
    pool = pool.filter(
      (item) =>
        item.market.toLowerCase().includes("handicap") ||
        item.market.toLowerCase().includes("spread") ||
        (item.comboTag || "").toLowerCase().includes("handicap")
    );
  } else if (marketMode === "btts-dnb") {
    pool = pool.filter((item) => {
      const mLow = item.market.toLowerCase();
      return (
        mLow.includes("both teams") ||
        mLow.includes("btts") ||
        mLow.includes("draw no bet") ||
        mLow.includes("dnb")
      );
    });
  } else if (marketMode === "h1") {
    pool = pool.filter(
      (item) =>
        item.market.toLowerCase().includes("1st half") ||
        item.legs.some((l) => l.period === "H1") ||
        (item.comboTag || "").toLowerCase().includes("1st half")
    );
  }
  if (!Number.isNaN(minPct)) {
    pool = pool.filter((item) => item.arbPct >= minPct);
  }
  if (q) {
    pool = pool.filter(
      (item) =>
        item.event.toLowerCase().includes(q) ||
        item.league.toLowerCase().includes(q) ||
        item.books.some((b) => b.toLowerCase().includes(q)) ||
        item.market.toLowerCase().includes(q) ||
        (item.comboTag || "").toLowerCase().includes(q)
    );
  }

  pool.sort((a, b) => b.arbPct - a.arbPct);

  const enriched = pool.map((item) => {
    const dutched = enrichLegsWithDutching(item.legs, stake);
    return {
      ...item,
      legs: dutched.legs,
      dutchedTotalStake: stake,
      guaranteedPayout: dutched.guaranteedPayout,
      guaranteedProfit: dutched.guaranteedProfit,
    };
  });

  const sportsPool = sourceParam === "live" ? baseLivePool : sourceParam === "historical" ? historicalPool : [...baseLivePool, ...historicalPool];

  res.json({
    count: enriched.length,
    stake,
    source: sourceParam,
    marketMode,
    includeExpired,
    lastLiveScan,
    sports: Array.from(new Set(sportsPool.map((i) => i.sport))).sort(),
    opportunities: enriched,
  });
});

// Manual / Uploaded Scraped JSON Deep Cross-Market Combo & Derived-AH Scanner
app.get("/api/manual-scan/sample", (_req, res) => {
  res.json({ ok: true, files: getBuiltInDemoSnapshots() });
});

app.post("/api/manual-scan", rateLimitUpstream, (req, res) => {
  const rawFiles = req.body?.files;
  if (!Array.isArray(rawFiles) || rawFiles.length === 0 || rawFiles.length > 10) {
    res.status(400).json({ error: "Provide between 1 and 10 scraped JSON snapshot objects in 'files'." });
    return;
  }
  const normalizedInputs: Array<{ filename: string; content: string; bookmaker?: string }> = [];
  for (const item of rawFiles) {
    if (!item || typeof item !== "object" || typeof item.content !== "string" || !item.content.trim()) {
      res.status(400).json({ error: "Each snapshot entry must include a non-empty string 'content'." });
      return;
    }
    normalizedInputs.push({
      filename: String(item.filename || "snapshot.json").slice(0, 120),
      bookmaker: typeof item.bookmaker === "string" ? item.bookmaker.slice(0, 60) : undefined,
      content: item.content,
    });
  }

  const allowedModes = new Set<ComboScanMode>(["standard", "middles", "ah-ft", "ah-h1", "all"]);
  const rawModes = Array.isArray(req.body?.modes) ? req.body.modes : ["all"];
  const modes = rawModes
    .map((m: unknown) => String(m) as ComboScanMode)
    .filter((m: ComboScanMode) => allowedModes.has(m));

  try {
    const result = runManualComboScan(normalizedInputs, modes.length ? modes : ["all"]);
    lastManualScan = result;
    res.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to parse scraped JSON snapshot.";
    res.status(400).json({ error: "INVALID_SNAPSHOT", message: msg });
  }
});

app.post("/api/manual-scan/schedule", rateLimitUpstream, (req, res) => {
  const capitalRaw = Number(req.body?.capital ?? 1000);
  if (!Number.isFinite(capitalRaw) || capitalRaw <= 0 || capitalRaw > 1_000_000_000) {
    res.status(400).json({ error: "Capital must be a positive finite number." });
    return;
  }
  const maxMatchesRaw = Number(req.body?.maxMatches ?? 8);
  const maxMatches = Number.isFinite(maxMatchesRaw) ? Math.min(20, Math.max(1, Math.round(maxMatchesRaw))) : 8;
  const rawMode = String(req.body?.scheduleMode || "standard");
  const scheduleMode: Exclude<ComboScanMode, "all"> =
    rawMode === "middles" || rawMode === "ah-ft" || rawMode === "ah-h1" ? rawMode : "standard";

  let sourceOpps: ArbOpportunity[] = [];
  if (req.body?.opportunities !== undefined) {
    if (!Array.isArray(req.body.opportunities) || req.body.opportunities.length > 500) {
      res.status(400).json({ error: "opportunities must be an array of at most 500 items." });
      return;
    }
    for (const item of req.body.opportunities) {
      if (
        !item ||
        typeof item !== "object" ||
        !Array.isArray((item as ArbOpportunity).legs) ||
        (item as ArbOpportunity).legs.length !== 2 ||
        typeof (item as ArbOpportunity).startsAt !== "string"
      ) {
        res.status(400).json({ error: "Each opportunity must include startsAt and exactly 2 legs." });
        return;
      }
      const legsValid = (item as ArbOpportunity).legs.every(
        (l) => l && typeof l.odds === "number" && Number.isFinite(l.odds) && l.odds > 1.0
      );
      if (!legsValid) {
        res.status(400).json({ error: "Each leg must have finite decimal odds > 1.0." });
        return;
      }
    }
    sourceOpps = req.body.opportunities as ArbOpportunity[];
  } else if (lastManualScan) {
    sourceOpps =
      scheduleMode === "middles"
        ? lastManualScan.middles
        : scheduleMode === "ah-ft"
        ? lastManualScan.ahFullTimeArbs
        : scheduleMode === "ah-h1"
        ? lastManualScan.ahFirstHalfArbs
        : lastManualScan.arbitrages;
  } else {
    sourceOpps = scheduleMode === "middles" ? liveMiddleArbs : liveArbs;
  }

  const schedule = buildCompoundingSchedule(sourceOpps, capitalRaw, maxMatches, scheduleMode);
  res.json({ ok: true, schedule });
});

// Pure dutching calculator endpoint
app.post("/api/arbitrage/calculate", (req, res) => {
  const { legs, stake } = req.body || {};
  if (!Array.isArray(legs) || legs.length < 2 || legs.length > 20) {
    res.status(400).json({ error: "Provide between 2 and 20 legs with odds > 1.0." });
    return;
  }
  const parsedStake = stake === undefined ? 1000 : Number(stake);
  if (!Number.isFinite(parsedStake) || parsedStake <= 0 || parsedStake > 1_000_000_000) {
    res.status(400).json({ error: "Stake must be a positive finite number." });
    return;
  }
  const parsedLegs = legs.map((l: { outcome?: string; book?: string; odds?: number | string }) => ({
    outcome: String(l?.outcome || "Selection"),
    book: String(l?.book || "Bookmaker"),
    odds: Number(l?.odds),
  }));
  const validCount = parsedLegs.filter((l) => Number.isFinite(l.odds) && l.odds > 1.0).length;
  if (validCount < 2) {
    res.status(400).json({ error: "At least 2 legs must have valid decimal odds > 1.0." });
    return;
  }
  res.json(calculateDutching(parsedLegs, parsedStake));
});

// Bookmaker provenance registry merged with latest live scan counts
app.get("/api/bookmakers", (req, res) => {
  const region = String(req.query.region || "all").toLowerCase();
  const liveBySlug = new Map((lastLiveScan?.sources || []).map((s) => [s.slug, s]));

  const merged = bookmakers.map((b) => {
    const live = liveBySlug.get(b.slug);
    return live
      ? {
          ...b,
          liveEventsInRange: live.eventsInRange,
          liveMarketsExtracted: live.marketsExtracted,
          sportsCovered: Math.max(b.sportsCovered, live.sportsCovered),
          lastScannedAt: lastLiveScan?.scannedAt,
        }
      : b;
  });

  // Include live Kambi / discovered books not listed in static registry
  for (const s of lastLiveScan?.sources || []) {
    if (!merged.some((b) => b.slug === s.slug)) {
      const regionGuess: MarketRegion = s.slug.endsWith("_zm")
        ? "zambia"
        : s.slug.endsWith("_rw")
        ? "rwanda"
        : "global";
      merged.unshift({
        slug: s.slug,
        name: s.name,
        region: regionGuess,
        countryFlag: regionGuess === "zambia" ? "ZM" : regionGuess === "rwanda" ? "RW" : "INT",
        mode: "Kambi live JSON feed (free)",
        eventsCaptured: s.eventsInRange,
        liveEventsInRange: s.eventsInRange,
        liveMarketsExtracted: s.marketsExtracted,
        sportsCovered: s.sportsCovered,
        lastScannedAt: lastLiveScan?.scannedAt,
        notes: s.note || "Real-time offering feed.",
      });
    }
  }

  const filtered =
    region === "zambia" || region === "rwanda" || region === "global"
      ? merged.filter((b) => b.region === region)
      : merged;
  res.json({
    count: filtered.length,
    bookmakers: filtered,
  });
});

// Reports & near-arb board (combines live near-arbs when available + archive snapshots)
app.get("/api/reports", (_req, res) => {
  res.json({
    reports: reportDocs,
    nearArbs:
      liveNearItems.length > 0 && lastLiveScan
        ? {
            generated: lastLiveScan.scannedAt,
            near: liveNearItems,
            valueZone: nearArbsData.valueZone,
            scanStats: {
              liveEvents: lastLiveScan.totalEventsInRange,
              matchedEvents: lastLiveScan.matchedEvents,
              expiredFiltered: lastLiveScan.expiredFilteredOut,
              positiveArbs: lastLiveScan.positiveArbCount,
              nearArbs: lastLiveScan.nearArbCount,
            },
            winnerbetSweep: nearArbsData.winnerbetSweep,
          }
        : nearArbsData,
  });
});

// Diagnostics & upstream scan endpoints (fail-closed auth)
app.get("/diagnostics/odds-provider", rateLimitUpstream, async (req, res) => {
  if (!hasValidAppKey(req)) {
    res.status(401).json({
      error: "INVALID_KEY",
      message: "Missing or invalid x-api-key (configure APP_API_KEY to enable upstream diagnostics).",
    });
    return;
  }
  const config = getProviderConfig();
  if (!config.oddsApiConfigured) {
    res.status(400).json({
      ok: false,
      code: "CONFIG_MISSING",
      message: "ODDS_API_KEY is unset. Running on bundled Zambia & Rwanda scan snapshots.",
      providerConfig: config,
    });
    return;
  }
  const probe = await fetchUpstreamOdds("upcoming", "eu", "h2h");
  res.status(probe.ok ? 200 : probe.status).json({
    ok: probe.ok,
    code: probe.ok ? "OK" : probe.code,
    cached: probe.ok ? probe.cached : false,
    eventsReturned: probe.ok && Array.isArray(probe.data) ? probe.data.length : 0,
    message: probe.ok ? "Upstream Odds API v4 reachable and authenticated." : probe.message,
  });
});

app.post("/api/refresh", rateLimitUpstream, async (req, res) => {
  await reloadStore();
  const wantsLive = req.body?.live === true || String(req.query.live || "") === "true";
  const config = getProviderConfig();

  if (!wantsLive) {
    res.json({
      ok: true,
      mode: "snapshot",
      warnings: ["Reloaded local Zambia & Rwanda datasets (0 upstream credits spent)."],
      datasets: {
        zambiaArbs: zambiaArbs.length,
        rwandaArbs: rwandaArbs.length,
      },
    });
    return;
  }

  if (!hasValidAppKey(req)) {
    res.status(401).json({
      error: "INVALID_KEY",
      message: "Live upstream refresh requires a valid x-api-key matching APP_API_KEY.",
    });
    return;
  }

  if (!config.oddsApiConfigured) {
    res.json({
      ok: true,
      mode: "snapshot",
      warnings: ["ODDS_API_KEY unset — reloaded local Zambia & Rwanda scan datasets."],
      datasets: {
        zambiaArbs: zambiaArbs.length,
        rwandaArbs: rwandaArbs.length,
      },
    });
    return;
  }

  const probe = await fetchUpstreamOdds(
    "upcoming",
    config.regions.filter((r) => r !== "zm").join(",") || "eu",
    config.markets.join(",")
  );
  res.json({
    ok: probe.ok,
    mode: probe.ok ? "upstream+snapshot" : "snapshot",
    warnings: probe.ok ? [] : [probe.code, probe.message],
    datasets: {
      zambiaArbs: zambiaArbs.length,
      rwandaArbs: rwandaArbs.length,
    },
  });
});

// Minimal The Odds API v4 parity endpoints (cache/snapshot-first to save credits)
app.get("/v4/sports", (_req, res) => {
  res.json([
    { key: "soccer_zambia_super_league", group: "Soccer", title: "Zambia Super League", active: true, has_outrights: false, extension: true },
    { key: "soccer_uefa_champs_league", group: "Soccer", title: "UEFA Champions League", active: true, has_outrights: false },
    { key: "soccer_italy_serie_a", group: "Soccer", title: "Italian Serie A", active: true, has_outrights: false },
    { key: "soccer_spain_la_liga", group: "Soccer", title: "Spanish La Liga", active: true, has_outrights: false },
    { key: "basketball_nba", group: "Basketball", title: "NBA", active: true, has_outrights: false },
    { key: "tennis_atp_finals", group: "Tennis", title: "ATP Finals", active: true, has_outrights: false },
    { key: "cricket_big_bash", group: "Cricket", title: "T20 Big Bash", active: true, has_outrights: false },
  ]);
});

app.get("/v4/sports/:sport_key/odds", rateLimitUpstream, async (req, res) => {
  const sport_key = String(req.params.sport_key || "");
  const regions = String(req.query.regions || "zm,uk,eu");
  const markets = String(req.query.markets || "h2h");
  const paramError = validateUpstreamParams(sport_key, regions, markets);
  if (paramError) {
    res.status(400).json({ error: "INVALID_PARAMS", message: paramError });
    return;
  }
  const wantsLive = String(req.query.live || "") === "true";
  if (wantsLive && !hasValidAppKey(req)) {
    res.status(401).json({
      error: "INVALID_KEY",
      message: "Live upstream odds fetch requires a valid apiKey or x-api-key matching APP_API_KEY.",
    });
    return;
  }
  if ((process.env.ODDS_API_KEY || "").trim() && hasValidAppKey(req)) {
    const upstream = await fetchUpstreamOdds(sport_key, regions, markets);
    if (upstream.ok) {
      res.json(upstream.data);
      return;
    }
  }
  const nowMs = Date.now();
  const includeExpired = String(req.query.include_expired || "false").toLowerCase() === "true";
  const pool =
    liveArbs.length > 0 || liveNearArbs.length > 0
      ? [...liveArbs, ...liveNearArbs]
      : [...zambiaArbs, ...rwandaArbs];
  const activePool = includeExpired
    ? pool
    : pool.filter((item) => !item.isExpired && !isTimestampExpired(item.startsAt, nowMs));
  const filtered =
    sport_key === "upcoming"
      ? activePool
      : activePool.filter((a) => sport_key.toLowerCase().includes(a.sport.toLowerCase()));
  res.json(
    filtered.slice(0, 25).map((item) => ({
      id: item.id,
      sport_key,
      sport_title: item.league || item.sport,
      commence_time: item.startsAt,
      home_team: item.event.split(" vs ")[0] || item.event,
      away_team: item.event.split(" vs ")[1] || "",
      bookmakers: item.books.map((b) => ({
        key: b,
        title: b,
        markets: [
          {
            key: item.market,
            outcomes: item.legs
              .filter((l) => l.book === b)
              .map((l) => ({ name: l.outcome, price: l.odds })),
          },
        ],
      })),
    }))
  );
});

// Credit-saving Firecrawl research scrape endpoints (30-min cache + daily budget guard)
async function handleFirecrawlScrape(req: express.Request, res: express.Response) {
  if (!hasValidAppKey(req)) {
    res.status(401).json({
      error: "INVALID_KEY",
      message: "Missing or invalid x-api-key (configure APP_API_KEY to use Firecrawl scraping).",
    });
    return;
  }

  const rawUrl = String((req.method === "POST" ? req.body?.url : req.query.url) || "");
  const forceRefresh = req.body?.force === true || String(req.query.force || "") === "true";
  const validated = validateFirecrawlUrl(rawUrl);
  if (!validated.ok) {
    res.status(400).json({ error: "INVALID_URL", message: validated.error });
    return;
  }

  const now = Date.now();
  for (const [k, v] of FIRECRAWL_CACHE) {
    if (v.expiresAt <= now) FIRECRAWL_CACHE.delete(k);
  }
  const cached = FIRECRAWL_CACHE.get(validated.url);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    const budget = getFirecrawlBudgetStatus();
    res.json({
      ok: true,
      cached: true,
      creditsCharged: 0,
      ...budget,
      url: validated.url,
      markdown: cached.markdown,
      length: cached.markdown.length,
    });
    return;
  }

  const firecrawlKey = (process.env.FIRECRAWL_API_KEY || "").trim();
  if (!firecrawlKey) {
    res.status(400).json({
      ok: false,
      code: "CONFIG_MISSING",
      message: "FIRECRAWL_API_KEY is not configured in environment variables.",
    });
    return;
  }

  const budgetBefore = getFirecrawlBudgetStatus();
  if (budgetBefore.remainingToday <= 0) {
    res.status(429).json({
      ok: false,
      code: "CREDIT_BUDGET_EXCEEDED",
      message: `Daily Firecrawl credit budget (${budgetBefore.dailyBudget}) reached.`,
      ...budgetBefore,
    });
    return;
  }

  try {
    const resp = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${firecrawlKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: validated.url,
        formats: ["markdown"],
        waitFor: 6000,
      }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await resp.text();
    if (!resp.ok) {
      res.status(resp.status).json({
        ok: false,
        code: resp.status === 401 ? "UPSTREAM_AUTHENTICATION_FAILED" : "FIRECRAWL_ERROR",
        message: scrubSecret(text.slice(0, 300), firecrawlKey),
      });
      return;
    }

    let parsed: { data?: { markdown?: string } };
    try {
      parsed = JSON.parse(text) as { data?: { markdown?: string } };
    } catch {
      res.status(502).json({
        ok: false,
        code: "UPSTREAM_MALFORMED_RESPONSE",
        message: "Firecrawl returned invalid JSON.",
      });
      return;
    }

    const markdown = String(parsed.data?.markdown || "");
    firecrawlBudgetState.used += 1;
    if (FIRECRAWL_CACHE.size >= MAX_FIRECRAWL_CACHE_ENTRIES) {
      const oldestKey = FIRECRAWL_CACHE.keys().next().value;
      if (oldestKey !== undefined) FIRECRAWL_CACHE.delete(oldestKey);
    }
    FIRECRAWL_CACHE.set(validated.url, {
      expiresAt: Date.now() + FIRECRAWL_CACHE_TTL_MS,
      markdown,
    });

    const budgetAfter = getFirecrawlBudgetStatus();
    res.json({
      ok: true,
      cached: false,
      creditsCharged: 1,
      ...budgetAfter,
      url: validated.url,
      markdown,
      length: markdown.length,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(504).json({
      ok: false,
      code: "UPSTREAM_TIMEOUT",
      message: scrubSecret(msg, firecrawlKey),
    });
  }
}

app.get("/api/research/scrape", rateLimitUpstream, handleFirecrawlScrape);
app.post("/api/research/scrape", rateLimitUpstream, handleFirecrawlScrape);
app.get("/api/research/budget", rateLimitUpstream, (req, res) => {
  if (!hasValidAppKey(req)) {
    res.status(401).json({ error: "INVALID_KEY", message: "Missing or invalid x-api-key." });
    return;
  }
  res.json({ ok: true, ...getFirecrawlBudgetStatus() });
});

app.post("/api/ai/chat", rateLimitUpstream, async (req, res) => {
  try {
    const { model = "meta/llama-3.1-70b-instruct", messages = [], apiKey: clientApiKey } = req.body || {};
    const apiKey = clientApiKey || process.env.NVIDIA_API_KEY;
    if (!apiKey) {
      res.status(400).json({
        error: "MISSING_API_KEY",
        message: "NVIDIA API key is required. Please enter your NVIDIA API key in the AI Assistant settings or set NVIDIA_API_KEY.",
      });
      return;
    }
    const upstreamRes = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 1500,
        stream: false,
      }),
    });
    const data = await upstreamRes.json();
    if (!upstreamRes.ok) {
      res.status(upstreamRes.status).json({
        error: "NVIDIA_UPSTREAM_ERROR",
        message: data.error?.message || JSON.stringify(data),
      });
      return;
    }
    res.json({ ok: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: "NVIDIA_PROXY_ERROR", message: msg });
  }
});

// Stub remaining unmigrated legacy endpoints with 501 per migration guide
app.use(["/api/research", "/api/keys"], (_req, res) => {
  res.status(501).json({ error: "Not yet migrated" });
});

async function start() {
  const isProd = process.env.NODE_ENV === "production";
  const distDir = path.resolve(process.cwd(), "dist");

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Arb Scanner server listening on http://${HOST}:${PORT}`);
    // Run an initial zero-credit live scan for today (deduped with incoming client mount requests)
    void executeLiveScanWithDedup({
      useOddsApi: false,
      useFirecrawl: false,
      force: false,
    })
      .then((res) => {
        console.log(
          `Initial live scan (${res.meta.fromDate}): ${res.meta.totalEventsInRange} active events, ${res.meta.matchedEvents} cross-book matches, ${res.meta.positiveArbCount} arbs (${res.meta.comboArbCount} combo, ${res.meta.middleCount} middles), ${res.meta.expiredFilteredOut} expired skipped.`
        );
      })
      .catch((err) => {
        console.warn("Initial live scan skipped:", err instanceof Error ? err.message : String(err));
      });
  });
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  start();
}
