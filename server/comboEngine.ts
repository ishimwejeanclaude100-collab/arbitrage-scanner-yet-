import { createHash, randomUUID } from "node:crypto";
import type {
  ArbLeg,
  ArbOpportunity,
  ComboScanMode,
  CompoundingScheduleItem,
  CompoundingScheduleResult,
  ManualEventMatch,
  ManualScanResult,
  ManualSnapshotProfile,
  MarketFamily,
  MarketPeriod,
} from "../src/types.ts";

export type ComboSelection =
  | "1"
  | "X"
  | "2"
  | "1X"
  | "X2"
  | "12"
  | "YES"
  | "NO"
  | "OVER"
  | "UNDER";

type SettlementStatus = "win" | "half_win" | "push" | "half_loss" | "loss";

export interface NormalizedComboOffer {
  id: string;
  bookmaker: string;
  eventId: string;
  sport: string;
  home: string;
  away: string;
  competition: string;
  startTime?: string;
  period: MarketPeriod;
  family: MarketFamily;
  selection: ComboSelection;
  line?: number;
  odds: number;
  rawMarket: string;
  rawSelection: string;
  derivedRule?: string;
}

export interface SnapshotEventRecord {
  id: string;
  sport: string;
  home: string;
  away: string;
  competition: string;
  startTime?: string;
}

export interface ParsedManualSnapshot {
  bookmaker: string;
  filename: string;
  events: SnapshotEventRecord[];
  offers: NormalizedComboOffer[];
  profile: ManualSnapshotProfile;
  rejectedMarkets: Array<{ bookmaker: string; eventId: string; market: string; reason: string }>;
}

const MAX_GOALS = 6;
const SCORE_STATES: [number, number][] = Array.from(
  { length: (MAX_GOALS + 1) * (MAX_GOALS + 1) },
  (_, i) => [Math.floor(i / (MAX_GOALS + 1)), i % (MAX_GOALS + 1)]
);

const MAX_CANDIDATES_PER_SCAN = 12_000;

export function extractDivisionTag(league = "", home = "", away = ""): string {
  const hay = `${league} ${home} ${away}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/\b(women'?s?|woman|female|ladies|femenil|femeni|femminile|feminin|frauen|damer|kobiety|nainen)\b|\(w\)|\[w\]|-w$/i.test(hay)) {
    return "women";
  }
  const uMatch = hay.match(/\b(u17|u18|u19|u20|u21|u23|under\s*19|under\s*20|under\s*21|under\s*23)\b/i);
  if (uMatch) {
    return uMatch[1].replace(/under\s*/i, "u").toLowerCase();
  }
  if (/\b(reserves?|b\s+team|youth|academy|espoirs|primavera|jong)\b|\bii\b/i.test(hay)) {
    return "youth_res";
  }
  return "senior";
}

export function divisionsCompatible(
  leagueA: string,
  homeA: string,
  awayA: string,
  leagueB: string,
  homeB: string,
  awayB: string
): boolean {
  const a = extractDivisionTag(leagueA, homeA, awayA);
  const b = extractDivisionTag(leagueB, homeB, awayB);
  if (a === b) return true;
  if (a === "women" || b === "women") return false;
  if (a === "senior" || b === "senior") return false;
  if (a.startsWith("u") && b.startsWith("u")) return false;
  return true;
}

export function normalizeComboText(value: unknown): string {
  return String(value ?? "")
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[æÆ]/g, "ae")
    .replace(/[łŁ]/g, "l")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[´’'`]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.+/-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeComboTeam(value: unknown): string {
  return normalizeComboText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(
      /\b(the|fc|cf|sc|ac|as|cd|ca|ud|sd|fk|sk|bk|if|ik|afc|cfc|sfc|club|clube|deportivo|rc|rcd|sv|tsv|vfl|vfb|hc|bc)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

function comboTeamsEqual(a: string, b: string): boolean {
  const na = normalizeComboTeam(a);
  const nb = normalizeComboTeam(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if ((na.length >= 5 && nb.includes(na)) || (nb.length >= 5 && na.includes(nb))) return true;
  const ta = na.split(" ").filter((t) => t.length >= 2);
  const tb = nb.split(" ").filter((t) => t.length >= 2);
  if (!ta.length || !tb.length) return false;
  const setB = new Set(tb);
  const overlap = ta.filter((t) => setB.has(t)).length;
  const minLen = Math.min(ta.length, tb.length);
  return overlap >= minLen || (minLen >= 2 && overlap / Math.max(ta.length, tb.length) >= 0.6);
}

function singleHandicap(value: number): SettlementStatus {
  return value > 0 ? "win" : value < 0 ? "loss" : "push";
}

function isQuarterLine(line: number): boolean {
  const fractional = Math.round((line - Math.floor(line)) * 4) / 4;
  return Math.abs(fractional - 0.25) < 1e-9 || Math.abs(fractional - 0.75) < 1e-9;
}

function quarterParts(line: number): [number, number] {
  const low = Math.floor(line * 2) / 2;
  return [low, low + 0.5];
}

function combineHalfStatuses(first: SettlementStatus, second: SettlementStatus): SettlementStatus {
  const values = [first, second];
  if (values.every((v) => v === "win")) return "win";
  if (values.every((v) => v === "loss")) return "loss";
  if (values.every((v) => v === "push")) return "push";
  if (values.includes("win") && values.includes("push")) return "half_win";
  if (values.includes("loss") && values.includes("push")) return "half_loss";
  return "push";
}

function handicapStatus(metric: number, line: number): SettlementStatus {
  if (isQuarterLine(line)) {
    const [low, high] = quarterParts(line);
    return combineHalfStatuses(singleHandicap(metric + low), singleHandicap(metric + high));
  }
  return singleHandicap(metric + line);
}

function totalStatus(total: number, line: number, selection: ComboSelection): SettlementStatus {
  const sign = selection === "UNDER" ? -1 : 1;
  if (isQuarterLine(line)) {
    const [low, high] = quarterParts(line);
    return combineHalfStatuses(
      singleHandicap(sign * (total - low)),
      singleHandicap(sign * (total - high))
    );
  }
  return singleHandicap(sign * (total - line));
}

export function settlementStatus(
  offer: Pick<NormalizedComboOffer, "family" | "selection" | "line">,
  homeGoals: number,
  awayGoals: number
): SettlementStatus {
  const diff = homeGoals - awayGoals;
  const total = homeGoals + awayGoals;
  if (offer.family === "RESULT") {
    return (offer.selection === "1" && diff > 0) ||
      (offer.selection === "2" && diff < 0) ||
      (offer.selection === "X" && diff === 0)
      ? "win"
      : "loss";
  }
  if (offer.family === "DC") {
    return (offer.selection === "1X" && diff >= 0) ||
      (offer.selection === "X2" && diff <= 0) ||
      (offer.selection === "12" && diff !== 0)
      ? "win"
      : "loss";
  }
  if (offer.family === "BTTS") {
    const scored = homeGoals > 0 && awayGoals > 0;
    return (offer.selection === "YES" && scored) || (offer.selection === "NO" && !scored)
      ? "win"
      : "loss";
  }
  if (offer.family === "DNB") {
    if (diff === 0) return "push";
    return (offer.selection === "1" && diff > 0) || (offer.selection === "2" && diff < 0)
      ? "win"
      : "loss";
  }
  if (offer.family === "AH") {
    const metric = offer.selection === "1" ? diff : -diff;
    return handicapStatus(metric, offer.line ?? 0);
  }
  if (offer.family === "TOTAL") {
    return totalStatus(total, offer.line ?? 0, offer.selection);
  }
  return "loss";
}

function statusMultiplier(s: SettlementStatus, odds: number): number {
  if (s === "win") return odds;
  if (s === "half_win") return (odds + 1) / 2;
  if (s === "push") return 1;
  if (s === "half_loss") return 0.5;
  return 0;
}

function offerReturnVector(offer: NormalizedComboOffer): {
  returns: number[];
  states: SettlementStatus[];
} {
  const states = SCORE_STATES.map(([h, a]) => settlementStatus(offer, h, a));
  const returns = states.map((s) => statusMultiplier(s, offer.odds));
  return { returns, states };
}

/**
 * Exact lower-envelope convex hull LP maximizing min_s (w * left[s] + (1-w) * right[s]) over w in [0, 1].
 */
export function solveTwoLegMinimax(left: number[], right: number[]): {
  firstStake: number;
  secondStake: number;
  minReturn: number;
  minimumIndex: number;
  payouts: number[];
} {
  const lowerBySlope = new Map<number, { slope: number; intercept: number; stateIndex: number }>();
  left.forEach((lv, index) => {
    const slope = lv - right[index];
    const slopeKey = Math.round(slope * 1e9);
    const intercept = right[index];
    const current = lowerBySlope.get(slopeKey);
    if (!current || intercept < current.intercept) {
      lowerBySlope.set(slopeKey, { slope, intercept, stateIndex: index });
    }
  });

  const hull: Array<{ slope: number; intercept: number; start: number }> = [];
  Array.from(lowerBySlope.values())
    .sort((a, b) => b.slope - a.slope)
    .forEach((line) => {
      let start = -Infinity;
      while (hull.length) {
        const prev = hull[hull.length - 1];
        const denom = prev.slope - line.slope;
        if (Math.abs(denom) <= 1e-12) {
          if (line.intercept <= prev.intercept) {
            hull.pop();
            continue;
          }
          return;
        }
        start = (line.intercept - prev.intercept) / denom;
        if (start <= prev.start + 1e-12) hull.pop();
        else break;
      }
      hull.push({ slope: line.slope, intercept: line.intercept, start: hull.length ? start : -Infinity });
    });

  const candidates = new Set<number>([0, 1]);
  hull.forEach((line) => {
    if (Number.isFinite(line.start) && line.start > 0 && line.start < 1) candidates.add(line.start);
  });

  let best = {
    firstStake: 0,
    secondStake: 1,
    minReturn: -Infinity,
    minimumIndex: 0,
    payouts: [] as number[],
  };
  candidates.forEach((firstStake) => {
    const payouts = left.map((v, idx) => firstStake * v + (1 - firstStake) * right[idx]);
    const minReturn = Math.min(...payouts);
    const minimumIndex = payouts.indexOf(minReturn);
    if (minReturn > best.minReturn + 1e-12) {
      best = { firstStake, secondStake: 1 - firstStake, minReturn, minimumIndex, payouts };
    }
  });
  return best;
}

export function isComboPairAllowed(first: NormalizedComboOffer, second: NormalizedComboOffer): boolean {
  if (first.period !== second.period) return false;
  if (first.family === second.family) {
    if (first.selection === second.selection) return false;
    if ((first.family === "AH" || first.family === "TOTAL") && first.line !== second.line) return false;
    // Direct 1 vs 2 on 3-way RESULT requires DRAW cover; 2-leg RESULT pairs aren't exhaustive by themselves
    if (first.family === "RESULT") return false;
    return ["DC", "BTTS", "AH", "TOTAL", "DNB"].includes(first.family);
  }
  const pair = [first.family, second.family].sort().join("|");
  return [
    "AH|DC",
    "AH|RESULT",
    "AH|TOTAL",
    "BTTS|DC",
    "BTTS|RESULT",
    "BTTS|TOTAL",
    "DC|DNB",
    "DC|RESULT",
  ].includes(pair);
}

export function isMiddlePairAllowed(first: NormalizedComboOffer, second: NormalizedComboOffer): boolean {
  return (
    first.period === second.period &&
    first.family === second.family &&
    (first.family === "AH" || first.family === "TOTAL") &&
    first.selection !== second.selection &&
    first.line !== undefined &&
    second.line !== undefined &&
    first.line !== second.line
  );
}

function formatComboTag(first: NormalizedComboOffer, second: NormalizedComboOffer, isMiddle: boolean): string {
  if (isMiddle) {
    return `Conditional Middle (${first.family} ${first.line ?? ""} vs ${second.line ?? ""})`;
  }
  if (first.derivedRule || second.derivedRule) {
    return `Derived AH·${first.period} vs DC 1X`;
  }
  if (first.family !== second.family) {
    return `Cross-Market Combo (${first.family} + ${second.family})`;
  }
  return `${first.family}${first.line !== undefined ? ` (${first.line})` : ""}`;
}

function formatSelectionLabel(o: NormalizedComboOffer): string {
  if (o.family === "AH") {
    const sign = (o.line ?? 0) > 0 ? `+${o.line}` : String(o.line ?? 0);
    return `${o.selection === "1" ? "Home" : "Away"} AH ${sign}`;
  }
  if (o.family === "TOTAL") {
    return `${o.selection === "OVER" ? "Over" : "Under"} ${o.line ?? ""}`;
  }
  if (o.family === "DC") return `DC ${o.selection}`;
  if (o.family === "BTTS") return `BTTS ${o.selection === "YES" ? "Yes" : "No"}`;
  if (o.family === "DNB") return `DNB ${o.selection === "1" ? "Home" : "Away"}`;
  if (o.selection === "1") return "Home (1)";
  if (o.selection === "2") return "Away (2)";
  if (o.selection === "X") return "Draw (X)";
  return o.selection;
}

function detectComboFlagReason(league: string, event: string, roiPct: number): string | undefined {
  const hay = `${league} ${event}`.toLowerCase();
  if (/\b(u17|u18|u19|u20|u21|u23|youth)\b/.test(hay)) return "Youth / U19–U23 fixture";
  if (/\b(women|female|\(w\))\b/.test(hay)) return "Women's fixture — verify line parity";
  if (/\b(reserve|reserves|ii|b team)\b/.test(hay)) return "Reserve / II squad";
  if (/\b(friendly|club friendlies)\b/.test(hay)) return "Friendly match — limits/rules vary";
  if (/\b(srl|simulated)\b/.test(hay)) return "Simulated Reality League (SRL)";
  if (roiPct >= 10) return "High ROI (>10%) — verify settlement parity & limits before staking";
  return undefined;
}

type OfferVector = { returns: number[]; states: SettlementStatus[] };

function evaluateTwoOfferOpportunity(
  first: NormalizedComboOffer,
  second: NormalizedComboOffer,
  opts: {
    sport: string;
    league: string;
    event: string;
    startsAt: string;
    source: "live" | "manual";
    region?: "zambia" | "rwanda" | "global";
    orientation?: "direct" | "reversed";
    isMiddle: boolean;
    scannedAt: string;
    vectorCache?: Map<string, OfferVector>;
  }
): ArbOpportunity | { reason: string } {
  const getVec = (offer: NormalizedComboOffer): OfferVector => {
    if (!opts.vectorCache) return offerReturnVector(offer);
    const cached = opts.vectorCache.get(offer.id);
    if (cached) return cached;
    const computed = offerReturnVector(offer);
    opts.vectorCache.set(offer.id, computed);
    return computed;
  };
  const firstVec = getVec(first);
  const secondVec = getVec(second);

  const uncovered = SCORE_STATES.filter(
    (_, idx) =>
      (firstVec.states[idx] === "loss" || firstVec.states[idx] === "half_loss") &&
      (secondVec.states[idx] === "loss" || secondVec.states[idx] === "half_loss")
  );
  const overlap = SCORE_STATES.filter(
    (_, idx) => firstVec.states[idx] === "win" && secondVec.states[idx] === "win"
  );
  const pushRefundExposure = [...firstVec.states, ...secondVec.states].some(
    (s) => s !== "win" && s !== "loss"
  );

  if (pushRefundExposure) {
    return { reason: "PUSH_OR_REFUND_EXPOSURE" };
  }
  if (!opts.isMiddle && uncovered.length > 0) {
    return { reason: "UNCOVERED_SCORE_STATES" };
  }
  if (opts.isMiddle && overlap.length === 0) {
    return { reason: "NO_SIMULTANEOUS_WIN_OVERLAP" };
  }

  const sol = solveTwoLegMinimax(firstVec.returns, secondVec.returns);
  const middleReturn = overlap.length
    ? Math.min(
        ...overlap.map(([h, a]) => {
          const idx = h * (MAX_GOALS + 1) + a;
          return sol.payouts[idx];
        })
      )
    : undefined;

  if (!opts.isMiddle && sol.minReturn <= 1 + 1e-6) {
    return { reason: "NON_POSITIVE_MINIMUM_RETURN" };
  }
  if (opts.isMiddle && (!middleReturn || middleReturn <= 1 + 1e-6 || sol.minReturn < 0.72)) {
    return { reason: "NON_POSITIVE_OR_HIGH_RISK_MIDDLE" };
  }

  const roiPct = opts.isMiddle
    ? Math.round(((middleReturn ?? 1) - 1) * 10000) / 100
    : Math.round((sol.minReturn - 1) * 10000) / 100;

  const invSum = 1 / first.odds + 1 / second.odds;
  const booksumPct = opts.isMiddle
    ? Math.round(invSum * 10000) / 100
    : Math.round((100 / sol.minReturn) * 100) / 100;

  const books = Array.from(new Set([first.bookmaker, second.bookmaker]));
  const flagReason = opts.isMiddle
    ? `Conditional overlap (${overlap.length} score states) — non-overlap return ${(
        (sol.minReturn - 1) *
        100
      ).toFixed(2)}%`
    : detectComboFlagReason(opts.league, opts.event, roiPct);

  const tier = opts.isMiddle
    ? "flagged"
    : flagReason
    ? "flagged"
    : roiPct < 0.3
    ? "marginal"
    : "credible";

  const legs: ArbLeg[] = [
    {
      book: first.bookmaker,
      outcome: formatSelectionLabel(first),
      odds: first.odds,
      marketFamily: first.family,
      period: first.period,
      line: first.line,
      rawMarket: first.rawMarket,
      rawSelection: first.rawSelection,
      derivedRule: first.derivedRule,
    },
    {
      book: second.bookmaker,
      outcome: formatSelectionLabel(second),
      odds: second.odds,
      marketFamily: second.family,
      period: second.period,
      line: second.line,
      rawMarket: second.rawMarket,
      rawSelection: second.rawSelection,
      derivedRule: second.derivedRule,
    },
  ];

  const idSeed = [
    opts.source,
    opts.event,
    first.bookmaker,
    first.family,
    first.selection,
    first.line ?? "",
    second.bookmaker,
    second.family,
    second.selection,
    second.line ?? "",
  ].join("|");

  return {
    id: `${opts.source}-${createHash("sha1").update(idSeed).digest("hex").slice(0, 12)}`,
    region: opts.region ?? "global",
    tier,
    arbPct: roiPct,
    booksumPct,
    sport: opts.sport,
    league: opts.league,
    event: opts.event,
    startsAt: opts.startsAt,
    market:
      first.family === second.family
        ? `${first.period} ${first.family}`
        : `${first.period} ${first.family} + ${second.family}`,
    line:
      first.line !== undefined || second.line !== undefined
        ? [first.line, second.line].filter((v) => v !== undefined).join(" / ")
        : "",
    books,
    legs,
    source: opts.source,
    isExpired: false,
    scannedAt: opts.scannedAt,
    flagReason,
    comboTag: formatComboTag(first, second, opts.isMiddle),
    classification: opts.isMiddle
      ? "VERIFIED_PROFITABLE_MIDDLE"
      : "VERIFIED_GUARANTEED_ARBITRAGE",
    scope: books.length > 1 ? "cross_book" : "within_book",
    middleRoiPct: opts.isMiddle ? roiPct : undefined,
    proof: {
      outcomeSpaceSize: SCORE_STATES.length,
      minimumState: SCORE_STATES[sol.minimumIndex],
      uncoveredStates: uncovered.slice(0, 12),
      overlapStates: overlap.slice(0, 12),
      pushRefundExposure,
      settlementAssumptions: [
        `${first.period === "FT" ? "Full-time" : "First-half"} score settlement verified across ${SCORE_STATES.length} exact score states`,
        "Decimal odds represent total return including stake",
        "Zero uncovered loss states & zero push/refund exposure",
      ],
    },
  };
}

export function deriveSyntheticPositiveAhOffers(
  offers: NormalizedComboOffer[],
  period: MarketPeriod
): NormalizedComboOffer[] {
  const qualifying = offers.filter(
    (o) => o.period === period && o.family === "AH" && o.selection === "2" && (o.line ?? 0) > 0 && o.odds > 3.5
  );
  const bestByBookEvent = new Map<string, NormalizedComboOffer>();
  for (const o of qualifying) {
    const key = `${o.bookmaker}|${o.eventId}`;
    const prev = bestByBookEvent.get(key);
    if (!prev || o.odds > prev.odds || (o.odds === prev.odds && (o.line ?? 0) > (prev.line ?? 0))) {
      bestByBookEvent.set(key, o);
    }
  }
  const synthetic: NormalizedComboOffer[] = [];
  for (const resOffer of offers.filter(
    (o) => o.period === period && o.family === "RESULT" && o.selection === "2"
  )) {
    const src = bestByBookEvent.get(`${resOffer.bookmaker}|${resOffer.eventId}`);
    if (!src) continue;
    synthetic.push({
      ...resOffer,
      id: `derived|${resOffer.id}|${src.id}`,
      odds: src.odds,
      rawMarket: `Synthetic ${period} Away Result from AH +${src.line ?? 0}`,
      rawSelection: src.rawSelection,
      derivedRule: `highest_positive_ah_away_over_3_5 (+${src.line ?? 0} @ ${src.odds})`,
    });
  }
  return synthetic;
}

/**
 * Evaluates all deep cross-market combos and middles for a single matched football/soccer fixture across >=2 books.
 */
export function evaluateLiveComboOffersForEvent(
  offers: NormalizedComboOffer[],
  meta: {
    sport: string;
    league: string;
    event: string;
    startsAt: string;
    scannedAt: string;
    region?: "zambia" | "rwanda" | "global";
  }
): { combos: ArbOpportunity[]; middles: ArbOpportunity[] } {
  const combos: ArbOpportunity[] = [];
  const middles: ArbOpportunity[] = [];

  // Deduplicate by book + period + family + selection + line keeping highest odds
  const dedup = new Map<string, NormalizedComboOffer>();
  for (const o of offers) {
    if (!Number.isFinite(o.odds) || o.odds <= 1.01) continue;
    const key = [o.bookmaker, o.period, o.family, o.selection, o.line ?? ""].join("|");
    const prev = dedup.get(key);
    if (!prev || o.odds > prev.odds) dedup.set(key, o);
  }
  const uniqueOffers = Array.from(dedup.values());
  const vectorCache = new Map<string, OfferVector>();

  const seenComboKey = new Set<string>();
  for (let i = 0; i < uniqueOffers.length; i += 1) {
    for (let j = i + 1; j < uniqueOffers.length; j += 1) {
      const a = uniqueOffers[i];
      const b = uniqueOffers[j];
      // Live feed strictly requires distinct bookmakers
      if (a.bookmaker === b.bookmaker) continue;

      if (isComboPairAllowed(a, b)) {
        // Cross-market combos only (plain TOTAL|TOTAL or AH|AH same-family already handled cleanly, or also capture AH|AH & BTTS|BTTS here!)
        const res = evaluateTwoOfferOpportunity(a, b, {
          ...meta,
          source: "live",
          isMiddle: false,
          vectorCache,
        });
        if (!("reason" in res)) {
          // Guard live cross-book anomalous data spikes (>35% without derived proof)
          if (res.arbPct <= 35) {
            const k = `${res.market}|${res.books.join(",")}|${res.legs.map((l) => `${l.outcome}@${l.odds}`).join("+")}`;
            if (!seenComboKey.has(k)) {
              seenComboKey.add(k);
              combos.push(res);
            }
          }
        }
      } else if (isMiddlePairAllowed(a, b)) {
        const res = evaluateTwoOfferOpportunity(a, b, {
          ...meta,
          source: "live",
          isMiddle: true,
          vectorCache,
        });
        if (!("reason" in res) && res.arbPct <= 250) {
          middles.push(res);
        }
      }
    }
  }

  return { combos, middles };
}

// ============================================================================
// MANUAL SCRAPED SNAPSHOT PARSER + DEEP COMBO SCANNER
// ============================================================================

function decimalNum(val: unknown): number | undefined {
  if (val === null || val === undefined || val === "") return undefined;
  const n = Number(String(val).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function periodForMarketName(name: string): MarketPeriod | undefined {
  const value = normalizeComboText(name);
  if (
    /\b(2nd|second|ht\/ft|halftime\/fulltime|corner|card|booking|penalty|scorer|minute|exact|correct score|race|next goal|multigoal|half with|combo|&|\+)\b/.test(
      value
    )
  ) {
    return undefined;
  }
  if (/\b(1h|1st half|first half|ht)\b/.test(value)) return "H1";
  return "FT";
}

function familyForMarketName(name: string): MarketFamily | undefined {
  const value = normalizeComboText(name);
  if (/\b(1x2|result|moneyline|match winner|winner|full time)\b/.test(value) && !/double|draw no/.test(value)) {
    return "RESULT";
  }
  if (/\b(double chance|dc)\b/.test(value)) return "DC";
  if (/\b(both teams|btts|gg\/ng)\b/.test(value)) return "BTTS";
  if (/\b(draw no bet|dnb)\b/.test(value)) return "DNB";
  if (/\b(asian handicap|handicap|ah|spread)\b/.test(value) && !/3\s*way|european/.test(value)) {
    return "AH";
  }
  if (/\b(total|over\/under|o\/u|goals)\b/.test(value) && !/team|home|away|player|corner/.test(value)) {
    return "TOTAL";
  }
  return undefined;
}

function selectionForManualRow(
  rawSel: string,
  home: string,
  away: string,
  family: MarketFamily
): ComboSelection | undefined {
  const val = normalizeComboText(rawSel).replace(/\s+/g, " ");
  if (family === "RESULT") {
    if (/^(1|home|home win)$/.test(val) || comboTeamsEqual(val, home)) return "1";
    if (/^(x|draw|tie)$/.test(val)) return "X";
    if (/^(2|away|away win)$/.test(val) || comboTeamsEqual(val, away)) return "2";
  }
  if (family === "DC") {
    const compact = val.replace(/\s|\//g, "");
    if (compact === "1x" || compact.includes("or draw") && compact.includes(normalizeComboTeam(home))) return "1X";
    if (compact === "x2" || compact.includes("draw or") && compact.includes(normalizeComboTeam(away))) return "X2";
    if (compact === "12") return "12";
    if (compact.includes("1x")) return "1X";
    if (compact.includes("x2")) return "X2";
  }
  if (family === "BTTS") {
    if (/\b(yes|gg)\b/.test(val)) return "YES";
    if (/\b(no|ng)\b/.test(val)) return "NO";
  }
  if (family === "DNB" || family === "AH") {
    if (/^(1|home)/.test(val) || comboTeamsEqual(val.replace(/[+-]?\d+(\.\d+)?/g, ""), home)) return "1";
    if (/^(2|away)/.test(val) || comboTeamsEqual(val.replace(/[+-]?\d+(\.\d+)?/g, ""), away)) return "2";
  }
  if (family === "TOTAL") {
    if (/\bover\b|^o\s*\d/.test(val)) return "OVER";
    if (/\bunder\b|^u\s*\d/.test(val)) return "UNDER";
  }
  return undefined;
}

function extractLineFromTextOrField(rawLine: unknown, rawText: string): number | undefined {
  const direct = decimalNum(rawLine);
  if (direct !== undefined) return direct;
  const m = rawText.match(/([+-]?\d+(?:\.\d+)?)/);
  return m ? decimalNum(m[1]) : undefined;
}

function inferBookmakerName(filename: string, rawRoot: unknown, explicitBook?: string): string {
  if (explicitBook && explicitBook !== "auto") return explicitBook;
  const lower = filename.toLowerCase();
  if (lower.includes("winner")) return "winner";
  if (lower.includes("1win") || lower.includes("onewin")) return "1win";
  if (lower.includes("1xbet") || lower.includes("onexbet")) return "1xbet";
  if (lower.includes("fortebet")) return "fortebet";
  if (lower.includes("melbet")) return "melbet";
  if (rawRoot && typeof rawRoot === "object" && !Array.isArray(rawRoot)) {
    const r = rawRoot as Record<string, unknown>;
    if (typeof r.bookmaker === "string" && r.bookmaker.trim()) return r.bookmaker.trim();
  }
  return filename.replace(/\.json$/i, "") || "uploaded_book";
}

export function parseManualSnapshot(
  rawContent: string,
  filename = "snapshot.json",
  explicitBook?: string
): ParsedManualSnapshot {
  const bytes = Buffer.from(rawContent, "utf8");
  const root: unknown = JSON.parse(rawContent);
  const bookmaker = inferBookmakerName(filename, root, explicitBook);

  const events: SnapshotEventRecord[] = [];
  const offers: NormalizedComboOffer[] = [];
  const rejectedMarkets: Array<{ bookmaker: string; eventId: string; market: string; reason: string }> = [];
  const rejectionReasons = new Map<string, number>();
  const seen = new Set<string>();
  const eventIds = new Set<string>();
  let rawMarketCount = 0;

  const reject = (eventId: string, market: string, reason: string) => {
    rejectionReasons.set(reason, (rejectionReasons.get(reason) ?? 0) + 1);
    if (rejectedMarkets.length < 250) {
      rejectedMarkets.push({ bookmaker, eventId, market, reason });
    }
  };

  const addOffer = (o: Omit<NormalizedComboOffer, "id">) => {
    const key = [
      o.bookmaker,
      o.eventId,
      o.period,
      o.family,
      o.selection,
      o.line ?? "",
      o.odds,
      normalizeComboText(o.rawMarket),
    ].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    offers.push({ id: key, ...o });
  };

  // Format A: 1xBet flat cleaned selection array [{ event_id, home, away, market_label, selection_label_explicit, market_group_id, market_type_code, odds_decimal }]
  if (
    Array.isArray(root) &&
    root.length > 0 &&
    typeof root[0] === "object" &&
    root[0] !== null &&
    "event_id" in (root[0] as Record<string, unknown>) &&
    "odds_decimal" in (root[0] as Record<string, unknown>)
  ) {
    for (const row of root as Array<Record<string, unknown>>) {
      const id = String(row.event_id ?? "");
      const home = String(row.home ?? "").trim();
      const away = String(row.away ?? "").trim();
      const rawMarket = String(row.market_label ?? row.market_key ?? "");
      if (!id || !home || !away) {
        reject(id || "unknown", rawMarket || "event", "MALFORMED_EVENT");
        continue;
      }
      if (!eventIds.has(id)) {
        eventIds.add(id);
        events.push({
          id,
          sport: String(row.sport ?? "Football"),
          home,
          away,
          competition: String(row.competition_name ?? ""),
          startTime: String(row.start_utc ?? "") || undefined,
        });
      }
      rawMarketCount += 1;
      const odds = decimalNum(row.odds_decimal);
      if (!odds || odds <= 1) {
        reject(id, rawMarket, "MALFORMED_ODDS");
        continue;
      }
      const group = decimalNum(row.market_group_id);
      const type = decimalNum(row.market_type_code);
      const selUpper = String(row.selection_label_explicit ?? row.selection_label ?? "")
        .trim()
        .toUpperCase();

      let mapped: { period: MarketPeriod; family: MarketFamily; selection: ComboSelection; line?: number } | undefined;
      if (rawMarket === "Full-time result (1X2)" && group === 1) {
        if (selUpper === "HOME WIN" && type === 1) mapped = { period: "FT", family: "RESULT", selection: "1" };
        if (selUpper === "DRAW" && type === 2) mapped = { period: "FT", family: "RESULT", selection: "X" };
        if (selUpper === "AWAY WIN" && type === 3) mapped = { period: "FT", family: "RESULT", selection: "2" };
      } else if (rawMarket === "Double chance candidate" && group === 8) {
        if (selUpper === "1X" && type === 4) mapped = { period: "FT", family: "DC", selection: "1X" };
        if (selUpper === "12" && type === 5) mapped = { period: "FT", family: "DC", selection: "12" };
        if (selUpper === "X2" && type === 6) mapped = { period: "FT", family: "DC", selection: "X2" };
      } else {
        const period = periodForMarketName(rawMarket);
        const family = period ? familyForMarketName(rawMarket) : undefined;
        const sel = family ? selectionForManualRow(selUpper, home, away, family) : undefined;
        const line = extractLineFromTextOrField(row.line, selUpper);
        if (period && family && sel) {
          mapped = { period, family, selection: sel, line };
        }
      }

      if (!mapped) {
        reject(id, rawMarket, "UNMAPPED_1XBET_MARKET");
        continue;
      }
      if ((mapped.family === "AH" || mapped.family === "TOTAL") && mapped.line === undefined) {
        reject(id, rawMarket, "MISSING_LINE");
        continue;
      }
      addOffer({
        bookmaker,
        eventId: id,
        sport: String(row.sport ?? "Football"),
        home,
        away,
        competition: String(row.competition_name ?? ""),
        startTime: String(row.start_utc ?? "") || undefined,
        period: mapped.period,
        family: mapped.family,
        selection: mapped.selection,
        line: mapped.line,
        odds,
        rawMarket,
        rawSelection: selUpper,
      });
    }
  } else {
    // Format B: Event array or wrapper { events | matches | data: [...] } with nested markets / oddsGroups / offers
    const rawList: Array<Record<string, unknown>> = Array.isArray(root)
      ? (root as Array<Record<string, unknown>>)
      : root && typeof root === "object"
      ? (((root as Record<string, unknown>).events ||
          (root as Record<string, unknown>).matches ||
          (root as Record<string, unknown>).items ||
          []) as Array<Record<string, unknown>>)
      : [];

    for (const rawEv of rawList) {
      if (!rawEv || typeof rawEv !== "object") continue;
      const id = String(rawEv.id ?? rawEv.eventId ?? rawEv.match_id ?? "");
      const home = String(rawEv.home ?? rawEv.home_team ?? rawEv.homeTeam ?? "").trim();
      const away = String(rawEv.away ?? rawEv.away_team ?? rawEv.awayTeam ?? "").trim();
      if (!id || !home || !away) {
        reject(id || "unknown", "event", "MALFORMED_EVENT");
        continue;
      }
      const evRecord: SnapshotEventRecord = {
        id,
        sport: String(rawEv.sport ?? "Football"),
        home,
        away,
        competition: String(rawEv.competition ?? rawEv.league ?? ""),
        startTime: String(rawEv.startTime ?? rawEv.start_time ?? rawEv.startsAt ?? "") || undefined,
      };
      if (!eventIds.has(id)) {
        eventIds.add(id);
        events.push(evRecord);
      }

      const marketsArr = (
        Array.isArray(rawEv.markets)
          ? rawEv.markets
          : Array.isArray(rawEv.oddsGroups)
          ? rawEv.oddsGroups
          : []
      ) as Array<Record<string, unknown>>;

      for (const mk of marketsArr) {
        if (!mk || typeof mk !== "object") continue;
        rawMarketCount += 1;
        const rawMarket = String(mk.name ?? mk.rawName ?? mk.marketName ?? mk._key ?? "");

        // Support legacy 1xBet flat-inside-match shape { type: 1..24, name, odds }
        if (mk.odds !== undefined && !Array.isArray(mk.selections) && !Array.isArray(mk.oddsList)) {
          const directOdds = decimalNum(mk.odds);
          const period = periodForMarketName(rawMarket) ?? "FT";
          const family = familyForMarketName(rawMarket);
          const sel = family ? selectionForManualRow(rawMarket, home, away, family) : undefined;
          if (!directOdds || directOdds <= 1 || !family || !sel) {
            reject(id, rawMarket, !family ? "UNMAPPED_MARKET" : "MALFORMED_ODDS_OR_SEL");
            continue;
          }
          addOffer({
            bookmaker,
            eventId: id,
            sport: evRecord.sport,
            home,
            away,
            competition: evRecord.competition,
            startTime: evRecord.startTime,
            period,
            family,
            selection: sel,
            line: extractLineFromTextOrField(mk.line, rawMarket),
            odds: directOdds,
            rawMarket,
            rawSelection: rawMarket,
          });
          continue;
        }

        const period = periodForMarketName(rawMarket);
        if (!period) {
          reject(id, rawMarket, "UNSUPPORTED_PERIOD_OR_INCIDENT");
          continue;
        }
        const family = familyForMarketName(rawMarket);
        if (!family) {
          reject(id, rawMarket, "UNMAPPED_OR_COMPOUND_MARKET");
          continue;
        }

        const rows = (
          Array.isArray(mk.selections)
            ? mk.selections
            : Array.isArray(mk.oddsList)
            ? mk.oddsList
            : Array.isArray(mk.outcomes)
            ? mk.outcomes
            : []
        ) as Array<Record<string, unknown>>;

        if (!rows.length) {
          reject(id, rawMarket, "MALFORMED_EMPTY_SELECTIONS");
          continue;
        }

        for (const row of rows) {
          const odds = decimalNum(row.price ?? row.odds ?? row.cf);
          const rawSel = String(row.name ?? row.outcome ?? row.label ?? "");
          const sel = selectionForManualRow(rawSel, home, away, family);
          const line = extractLineFromTextOrField(row.line ?? mk.line, rawSel);
          if (!odds || odds <= 1) {
            reject(id, rawMarket, "MALFORMED_ODDS");
            continue;
          }
          if (!sel) {
            reject(id, rawMarket, "UNMAPPED_SELECTION");
            continue;
          }
          if ((family === "AH" || family === "TOTAL") && line === undefined) {
            reject(id, rawMarket, "MISSING_LINE");
            continue;
          }
          addOffer({
            bookmaker,
            eventId: id,
            sport: evRecord.sport,
            home,
            away,
            competition: evRecord.competition,
            startTime: evRecord.startTime,
            period,
            family,
            selection: sel,
            line,
            odds,
            rawMarket,
            rawSelection: rawSel,
          });
        }
      }
    }
  }

  return {
    bookmaker,
    filename,
    events,
    offers,
    profile: {
      bookmaker,
      filename,
      byteSize: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex").slice(0, 16),
      eventCount: events.length,
      rawMarketCount,
      normalizedOfferCount: offers.length,
      rejectionReasons: Object.fromEntries(rejectionReasons),
    },
    rejectedMarkets,
  };
}

function orientComboOffer(
  offer: NormalizedComboOffer,
  orientation: "direct" | "reversed"
): NormalizedComboOffer {
  if (orientation === "direct") return offer;
  const sideMap: Partial<Record<ComboSelection, ComboSelection>> = {
    "1": "2",
    "2": "1",
    "1X": "X2",
    X2: "1X",
  };
  return {
    ...offer,
    home: offer.away,
    away: offer.home,
    selection: sideMap[offer.selection] ?? offer.selection,
  };
}

function secondsApart(a?: string, b?: string): number {
  if (!a || !b) return 0;
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return 0;
  return Math.abs(msA - msB) / 1000;
}

export function runManualComboScan(
  inputs: Array<{ filename: string; content: string; bookmaker?: string }>,
  modes: ComboScanMode[] = ["all"]
): ManualScanResult {
  if (!inputs.length) {
    throw new Error("Provide at least one scraped JSON snapshot to run the deep combo scan.");
  }

  const parsedSnapshots = inputs.map((i) => parseManualSnapshot(i.content, i.filename, i.bookmaker));
  const enabled = new Set<ComboScanMode>(
    modes.includes("all") ? (["standard", "middles", "ah-ft", "ah-h1"] as ComboScanMode[]) : modes
  );
  const scannedAt = new Date().toISOString();

  const arbitrages: ArbOpportunity[] = [];
  const middles: ArbOpportunity[] = [];
  const ahFullTimeArbs: ArbOpportunity[] = [];
  const ahFirstHalfArbs: ArbOpportunity[] = [];
  const eventMatches: ManualEventMatch[] = [];
  const rejections = new Map<string, number>();
  let candidatesEvaluated = 0;

  const reject = (reason: string) => rejections.set(reason, (rejections.get(reason) ?? 0) + 1);

  const capture = (res: ArbOpportunity | { reason: string }, bucket: ArbOpportunity[]) => {
    if ("reason" in res) reject(res.reason);
    else bucket.push(res);
  };

  // Group all parsed events by normalized team pair across snapshots (supporting reversed orientation)
  const grouped = new Map<
    string,
    Array<{ snapIdx: number; ev: SnapshotEventRecord; offers: NormalizedComboOffer[] }>
  >();

  parsedSnapshots.forEach((snap, snapIdx) => {
    const offersByEv = new Map<string, NormalizedComboOffer[]>();
    for (const o of snap.offers) {
      const list = offersByEv.get(o.eventId) || [];
      list.push(o);
      offersByEv.set(o.eventId, list);
    }
    for (const ev of snap.events) {
      const div = extractDivisionTag(ev.competition, ev.home, ev.away);
      const key = `${div}|${[normalizeComboTeam(ev.home), normalizeComboTeam(ev.away)].sort().join("|")}`;
      const list = grouped.get(key) || [];
      list.push({ snapIdx, ev, offers: offersByEv.get(ev.id) || [] });
      grouped.set(key, list);
    }
  });

  let reversedEvents = 0;

  for (const entries of grouped.values()) {
    const canonical = entries[0];
    const alignedOffers: NormalizedComboOffer[] = [];

    for (let idx = 0; idx < entries.length; idx += 1) {
      const item = entries[idx];
      const diffSec = secondsApart(canonical.ev.startTime, item.ev.startTime);
      if (idx > 0 && diffSec > 30 * 60) {
        reject("START_TIME_MISMATCH_OVER_30M");
        continue;
      }
      const isDirect = comboTeamsEqual(canonical.ev.home, item.ev.home);
      const orientation: "direct" | "reversed" = isDirect ? "direct" : "reversed";
      if (idx > 0) {
        if (orientation === "reversed") reversedEvents += 1;
        eventMatches.push({
          leftBook: canonical.offers[0]?.bookmaker || parsedSnapshots[canonical.snapIdx].bookmaker,
          rightBook: item.offers[0]?.bookmaker || parsedSnapshots[item.snapIdx].bookmaker,
          home: canonical.ev.home,
          away: canonical.ev.away,
          competition: canonical.ev.competition || item.ev.competition,
          startTime: canonical.ev.startTime || item.ev.startTime,
          orientation,
          timeDifferenceSeconds: diffSec,
        });
      }
      for (const o of item.offers) {
        alignedOffers.push(orientComboOffer(o, orientation));
      }
    }

    const meta = {
      sport: canonical.ev.sport,
      league: canonical.ev.competition || canonical.ev.sport,
      event: `${canonical.ev.home} vs ${canonical.ev.away}`,
      startsAt: canonical.ev.startTime || scannedAt,
      source: "manual" as const,
      region: "rwanda" as const,
      scannedAt,
    };

    // Deduplicate aligned offers by bookmaker + period + family + selection + line keeping highest odds
    const dedupAligned = new Map<string, NormalizedComboOffer>();
    for (const o of alignedOffers) {
      if (!Number.isFinite(o.odds) || o.odds <= 1.0) continue;
      const dKey = `${o.bookmaker}|${o.period}|${o.family}|${o.selection}|${o.line ?? ""}`;
      const prev = dedupAligned.get(dKey);
      if (!prev || o.odds > prev.odds) dedupAligned.set(dKey, o);
    }
    const uniqueAligned = Array.from(dedupAligned.values());
    const vectorCache = new Map<string, OfferVector>();

    if (enabled.has("standard") || enabled.has("middles")) {
      pairLoop: for (let i = 0; i < uniqueAligned.length; i += 1) {
        for (let j = i + 1; j < uniqueAligned.length; j += 1) {
          if (candidatesEvaluated >= MAX_CANDIDATES_PER_SCAN) break pairLoop;
          const first = uniqueAligned[i];
          const second = uniqueAligned[j];
          if (enabled.has("standard") && isComboPairAllowed(first, second)) {
            candidatesEvaluated += 1;
            capture(
              evaluateTwoOfferOpportunity(first, second, { ...meta, isMiddle: false, vectorCache }),
              arbitrages
            );
          }
          if (enabled.has("middles") && isMiddlePairAllowed(first, second)) {
            candidatesEvaluated += 1;
            capture(
              evaluateTwoOfferOpportunity(first, second, { ...meta, isMiddle: true, vectorCache }),
              middles
            );
          }
        }
      }
    }

    const scanRestrictedAh = (period: MarketPeriod, bucket: ArbOpportunity[]) => {
      const derivedAway = deriveSyntheticPositiveAhOffers(uniqueAligned, period);
      const dc1X = uniqueAligned.filter(
        (o) => o.period === period && o.family === "DC" && o.selection === "1X"
      );
      if (!derivedAway.length || !dc1X.length) {
        return;
      }
      const bestDerived = derivedAway.reduce((a, b) => (b.odds > a.odds ? b : a));
      const bestDc = dc1X.reduce((a, b) => (b.odds > a.odds ? b : a));
      candidatesEvaluated += 1;
      capture(
        evaluateTwoOfferOpportunity(bestDerived, bestDc, { ...meta, isMiddle: false, vectorCache }),
        bucket
      );
    };

    if (enabled.has("ah-ft")) scanRestrictedAh("FT", ahFullTimeArbs);
    if (enabled.has("ah-h1")) scanRestrictedAh("H1", ahFirstHalfArbs);
  }

  arbitrages.sort((a, b) => b.arbPct - a.arbPct);
  middles.sort((a, b) => b.arbPct - a.arbPct);
  ahFullTimeArbs.sort((a, b) => b.arbPct - a.arbPct);
  ahFirstHalfArbs.sort((a, b) => b.arbPct - a.arbPct);

  const crossMarketCombos = arbitrages.filter((a) => a.comboTag?.startsWith("Cross-Market")).length;
  const totalNormalized = parsedSnapshots.reduce((sum, s) => sum + s.offers.length, 0);

  const summary = {
    matchedEvents: grouped.size,
    reversedEvents,
    normalizedOffers: totalNormalized,
    candidatesEvaluated,
    verifiedArbs: arbitrages.length,
    crossMarketCombos,
    verifiedMiddles: middles.length,
    verifiedAhFullTime: ahFullTimeArbs.length,
    verifiedAhFirstHalf: ahFirstHalfArbs.length,
    rejectionBreakdown: Object.fromEntries(rejections),
  };

  const mdLines = [
    "# Deep Cross-Market & Combo Arbitrage Scan Report",
    "",
    `- **Generated**: ${scannedAt}`,
    `- **Files Loaded**: ${parsedSnapshots.map((p) => `${p.bookmaker} (${p.profile.eventCount} events, ${p.profile.normalizedOfferCount} offers)`).join(", ")}`,
    `- **Matched Fixtures**: ${summary.matchedEvents} (${summary.reversedEvents} reversed-orientation alignments)`,
    `- **Verified Standard & Cross-Market Arbs**: ${summary.verifiedArbs} (${summary.crossMarketCombos} cross-market combos)`,
    `- **Conditional Profitable Middles**: ${summary.verifiedMiddles}`,
    `- **Derived AH·FT / AH·1H**: ${summary.verifiedAhFullTime} / ${summary.verifiedAhFirstHalf}`,
    "",
    "## Top Opportunities",
    ...[...arbitrages, ...ahFullTimeArbs, ...ahFirstHalfArbs]
      .slice(0, 20)
      .map(
        (o) =>
          `- **${o.event}** (${o.comboTag || o.market}) — **+${o.arbPct.toFixed(2)}%** | ${o.legs
            .map((l) => `${l.book} ${l.outcome} @ ${l.odds}`)
            .join(" + ")}`
      ),
  ];

  return {
    id: randomUUID(),
    createdAt: scannedAt,
    modes,
    profiles: parsedSnapshots.map((p) => p.profile),
    eventMatches,
    summary,
    arbitrages,
    middles,
    ahFullTimeArbs,
    ahFirstHalfArbs,
    rejectedSamples: parsedSnapshots.flatMap((p) => p.rejectedMarkets).slice(0, 120),
    markdown: mdLines.join("\n"),
  };
}

// ============================================================================
// COMPOUNDING SCHEDULE BUILDER (60-MIN GAP + PAYOUT-PARITY GATE)
// ============================================================================

export function buildCompoundingSchedule(
  opportunities: ArbOpportunity[],
  capital: number,
  maxMatches = 8,
  scheduleMode: Exclude<ComboScanMode, "all"> = "standard",
  nowMs = Date.now()
): CompoundingScheduleResult {
  const MIN_GAP_MINUTES = 60;
  const rejected: Record<string, number> = {};
  const reject = (k: string) => {
    rejected[k] = (rejected[k] ?? 0) + 1;
  };

  const eligible = opportunities
    .filter((o) => {
      if (o.legs.length !== 2) {
        reject("NON_TWO_LEG_EXCLUDED");
        return false;
      }
      const ms = Date.parse(o.startsAt);
      if (!Number.isFinite(ms)) {
        reject("INVALID_START_TIME");
        return false;
      }
      if (ms <= nowMs) {
        reject("EXPIRED_EVENT_TIME");
        return false;
      }
      if (scheduleMode === "middles" && o.classification !== "VERIFIED_PROFITABLE_MIDDLE") return false;
      if (scheduleMode !== "middles" && o.classification === "VERIFIED_PROFITABLE_MIDDLE") return false;
      return true;
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || b.arbPct - a.arbPct);

  // Choose single highest-ROI opportunity per event
  const bestByEvent = new Map<string, ArbOpportunity>();
  for (const o of eligible) {
    const prev = bestByEvent.get(o.event);
    if (!prev || o.arbPct > prev.arbPct) bestByEvent.set(o.event, o);
  }

  let bankroll = Math.round(capital);
  let priorStartMs: number | undefined;
  const schedule: CompoundingScheduleItem[] = [];

  for (const o of bestByEvent.values()) {
    if (schedule.length >= maxMatches) break;
    const startMs = Date.parse(o.startsAt);
    const gap = priorStartMs === undefined ? null : Math.round((startMs - priorStartMs) / 60_000);
    if (gap !== null && gap < MIN_GAP_MINUTES) {
      reject("INSUFFICIENT_60_MINUTE_GAP");
      continue;
    }

    const [l1, l2] = o.legs;
    if (!Number.isFinite(l1?.odds) || !Number.isFinite(l2?.odds) || l1.odds <= 1 || l2.odds <= 1) {
      reject("INVALID_LEG_ODDS");
      continue;
    }
    const inv1 = 1 / l1.odds;
    const inv2 = 1 / l2.odds;
    const invSum = inv1 + inv2;
    const stake1 = Math.round(bankroll * (inv1 / invSum) * 100) / 100;
    const stake2 = Math.max(0, Math.round((bankroll - stake1) * 100) / 100);
    const pay1 = Math.round(stake1 * l1.odds * 100) / 100;
    const pay2 = Math.round(stake2 * l2.odds * 100) / 100;
    const minPay = Math.round(Math.min(pay1, pay2) * 100) / 100;
    const maxPay = Math.max(pay1, pay2);
    const variancePct = minPay > 0 ? ((maxPay - minPay) / minPay) * 100 : 100;
    const maxParityVariancePct = Math.max(0.5, (Math.max(l1.odds, l2.odds) / Math.max(1, bankroll)) * 100);

    if (scheduleMode !== "middles" && minPay <= bankroll) {
      reject("ROUNDING_REMOVED_PROFIT");
      continue;
    }
    if (scheduleMode !== "middles" && variancePct >= maxParityVariancePct) {
      reject("PAYOUT_PARITY_VARIANCE_EXCEEDED");
      continue;
    }

    schedule.push({
      sequence: schedule.length + 1,
      opportunityId: o.id,
      event: o.event,
      competition: o.league,
      startTime: o.startsAt,
      gapFromPreviousMinutes: gap,
      type: o.comboTag || o.market,
      bookmaker: o.books.join(" + "),
      legs: [
        { book: l1.book, market: o.market, selection: l1.outcome, odds: l1.odds, stake: stake1, payout: pay1 },
        { book: l2.book, market: o.market, selection: l2.outcome, odds: l2.odds, stake: stake2, payout: pay2 },
      ],
      booksumPct: o.booksumPct,
      profitPct: o.arbPct,
      bankroll,
      minimumPayout: minPay,
      profit: Math.round((minPay - bankroll) * 100) / 100,
      payoutVariancePct: Math.round(variancePct * 1000) / 1000,
    });

    if (scheduleMode !== "middles") {
      bankroll = minPay;
    }
    priorStartMs = startMs;
  }

  const totalRoiPct = capital > 0 ? ((bankroll / capital - 1) * 100) : 0;
  const multiplier = capital > 0 ? bankroll / capital : 1;
  const conditional = scheduleMode === "middles";

  const textLines = [
    `COMPOUNDING SCHEDULE (${scheduleMode.toUpperCase()})`,
    `Initial Bank: ${capital.toLocaleString()} | Final Bank: ${bankroll.toLocaleString()} | ROI: ${totalRoiPct.toFixed(2)}% (${multiplier.toFixed(4)}x)`,
    `Min Kickoff Gap: ${MIN_GAP_MINUTES} min`,
    "",
    ...schedule.map(
      (s) =>
        `#${s.sequence} ${s.event} (${s.startTime}) [${s.type}] | ${s.legs
          .map((l) => `${l.book} ${l.selection} @${l.odds} (${l.stake})`)
          .join(" + ")} -> Min Return ${s.minimumPayout.toLocaleString()}`
    ),
  ];

  const csvHeader = "Seq,Event,StartTime,Type,Leg1,Odds1,Stake1,Leg2,Odds2,Stake2,ProfitPct,Bankroll,MinPayout";
  const csvRows = schedule.map((s) =>
    [
      s.sequence,
      `"${s.event.replace(/"/g, '""')}"`,
      s.startTime,
      `"${s.type.replace(/"/g, '""')}"`,
      `"${s.legs[0].book} ${s.legs[0].selection}"`,
      s.legs[0].odds,
      s.legs[0].stake,
      `"${s.legs[1].book} ${s.legs[1].selection}"`,
      s.legs[1].odds,
      s.legs[1].stake,
      s.profitPct.toFixed(2),
      s.bankroll,
      s.minimumPayout,
    ].join(",")
  );

  return {
    scheduleMode,
    returnBasis: conditional ? "conditional_overlap" : "guaranteed_minimum",
    capital,
    finalBank: bankroll,
    totalRoiPct: Math.round(totalRoiPct * 100) / 100,
    multiplier: Math.round(multiplier * 10000) / 10000,
    minimumGapMinutes: MIN_GAP_MINUTES,
    schedule,
    rejected,
    notes: [
      conditional
        ? "Middle schedule: returns reflect conditional overlap scenarios and are NOT risk-free."
        : "Every sequential step preserves a 60-minute minimum kickoff buffer and whole-unit payout parity.",
    ],
    text: textLines.join("\n"),
    csv: [csvHeader, ...csvRows].join("\n"),
  };
}

export function getBuiltInDemoSnapshots(): Array<{ filename: string; bookmaker: string; content: string }> {
  const futureA = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const futureB = new Date(Date.now() + 5.5 * 3_600_000).toISOString();
  const futureC = new Date(Date.now() + 8 * 3_600_000).toISOString();

  const winnerSnap = {
    bookmaker: "winner",
    events: [
      {
        id: "win-101",
        sport: "Football",
        home: "APR FC",
        away: "Rayon Sports",
        competition: "Rwanda Premier League",
        startTime: futureA,
        markets: [
          {
            name: "FT Asian Handicap",
            selections: [
              { name: "APR FC", line: -0.5, price: 2.08 },
              { name: "Rayon Sports", line: 0.5, price: 1.92 },
            ],
          },
          {
            name: "FT Total Goals",
            selections: [
              { name: "Over 2.25", line: 2.25, price: 2.05 },
              { name: "Under 2.25", line: 2.25, price: 1.82 },
            ],
          },
          {
            name: "1X2 Full Time",
            selections: [
              { name: "1", price: 2.05 },
              { name: "X", price: 3.35 },
              { name: "2", price: 4.15 },
            ],
          },
          {
            name: "FT Asian Handicap Underdog",
            selections: [
              { name: "Rayon Sports", line: 0.5, price: 4.35 },
            ],
          },
        ],
      },
      {
        id: "win-102",
        sport: "Football",
        home: "Kiyovu Sports",
        away: "Police FC",
        competition: "Rwanda Premier League",
        startTime: futureB,
        markets: [
          {
            name: "Both Teams To Score",
            selections: [
              { name: "Yes", price: 2.18 },
              { name: "No", price: 1.72 },
            ],
          },
          {
            name: "FT Total Goals",
            selections: [
              { name: "Over 2.75", line: 2.75, price: 2.38 },
              { name: "Under 2.75", line: 2.75, price: 1.68 },
            ],
          },
        ],
      },
    ],
  };

  const oneWinSnap = {
    bookmaker: "1win",
    matches: [
      {
        id: "1w-901",
        sport: "Football",
        // Deliberately reversed orientation to demonstrate automatic alignment flip!
        home: "Rayon Sports",
        away: "APR FC",
        competition: "Rwanda Premier League",
        startTime: futureA,
        oddsGroups: [
          {
            name: "Double Chance",
            oddsList: [
              { name: "1X", outcome: "1X", cf: 1.38 },
              { name: "X2", outcome: "X2", cf: 2.04 },
              { name: "12", outcome: "12", cf: 1.31 },
            ],
          },
          {
            name: "Total Goals",
            oddsList: [
              { name: "Over 2.75", outcome: "Over 2.75", cf: 2.25 },
              { name: "Under 2.75", outcome: "Under 2.75", cf: 2.12 },
            ],
          },
        ],
      },
      {
        id: "1w-902",
        sport: "Football",
        home: "Kiyovu Sports",
        away: "Police FC",
        competition: "Rwanda Premier League",
        startTime: futureB,
        oddsGroups: [
          {
            name: "Total Goals",
            oddsList: [
              { name: "Over 0.5", outcome: "Over 0.5", cf: 1.09 },
              { name: "Under 1.5", outcome: "Under 1.5", cf: 2.35 },
            ],
          },
        ],
      },
      {
        id: "1w-903",
        sport: "Football",
        home: "Mukura Victory",
        away: "AS Kigali",
        competition: "Rwanda Premier League",
        startTime: futureC,
        oddsGroups: [
          {
            name: "Double Chance",
            oddsList: [
              { name: "1X", outcome: "1X", cf: 1.62 },
              { name: "X2", outcome: "X2", cf: 1.54 },
            ],
          },
        ],
      },
    ],
  };

  const oneXBetFlat = [
    {
      event_id: "1xb-501",
      sport: "Football",
      home: "Mukura Victory",
      away: "AS Kigali",
      competition_name: "Rwanda Premier League",
      start_utc: futureC,
      market_label: "Full-time result (1X2)",
      selection_label_explicit: "AWAY WIN",
      market_group_id: 1,
      market_type_code: 3,
      odds_decimal: 2.78,
    },
    {
      event_id: "1xb-501",
      sport: "Football",
      home: "Mukura Victory",
      away: "AS Kigali",
      competition_name: "Rwanda Premier League",
      start_utc: futureC,
      market_label: "Double chance candidate",
      selection_label_explicit: "1X",
      market_group_id: 8,
      market_type_code: 4,
      odds_decimal: 1.66,
    },
  ];

  return [
    { filename: "winner_rwanda_sample.json", bookmaker: "winner", content: JSON.stringify(winnerSnap, null, 2) },
    { filename: "1win_rwanda_sample.json", bookmaker: "1win", content: JSON.stringify(oneWinSnap, null, 2) },
    { filename: "1xbet_flat_sample.json", bookmaker: "1xbet", content: JSON.stringify(oneXBetFlat, null, 2) },
  ];
}
