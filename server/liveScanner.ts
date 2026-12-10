import {
  divisionsCompatible,
  evaluateLiveComboOffersForEvent,
  normalizeComboTeam,
  type ComboSelection,
  type NormalizedComboOffer,
} from "./comboEngine.ts";
import type {
  ArbLeg,
  ArbOpportunity,
  ArbTier,
  LiveScanBookSummary,
  LiveScanMarketCoverage,
  LiveScanMeta,
  MarketPeriod,
  NearArbItem,
} from "../src/types.ts";

export interface NormalizedMarketLine {
  market: "h2h" | "totals" | "spreads" | "btts" | "dnb";
  period?: MarketPeriod;
  line: string;
  outcomes: Array<{
    key: string;
    label: string;
    odds: number;
  }>;
}

export interface NormalizedBookEvent {
  book: string;
  bookSlug: string;
  region: "zambia" | "rwanda" | "global";
  sport: string;
  league: string;
  home: string;
  away: string;
  startsAt: string;
  startsAtMs: number;
  markets: NormalizedMarketLine[];
  comboOffers?: NormalizedComboOffer[];
}

export interface LiveScanOptions {
  fromDate?: string;
  toDate?: string;
  sports?: string[];
  nowMs?: number;
  oddsApiEvents?: unknown[];
  useFirecrawl?: boolean;
  firecrawlScrape?: (url: string) => Promise<{ ok: boolean; markdown?: string; creditsCharged?: number }>;
}

export interface LiveScanResult {
  meta: LiveScanMeta;
  opportunities: ArbOpportunity[];
  comboOpportunities: ArbOpportunity[];
  middleOpportunities: ArbOpportunity[];
  nearOpportunities: ArbOpportunity[];
  nearItems: NearArbItem[];
}

export type CandidateMatchFn = (cand: {
  sport: string;
  league?: string;
  home: string;
  away: string;
  startMs: number;
}) => boolean;

const REQUEST_HEADERS = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; ArbScanner/2.4)",
};

const ONEWIN_HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  "user-agent": "Mozilla/5.0 (compatible; ArbScanner/2.4)",
  origin: "https://1win.com",
  referer: "https://1win.com/",
  "x-external-partner-id": "44ba10e5-7df2-47ab-a44d-dc93803c7a6e",
  "x-lang": "en-001",
};

const BETPAWA_ZM_HEADERS = {
  ...REQUEST_HEADERS,
  "x-pawa-brand": "betpawa-zambia",
};

const KAMBI_BRANDS = [
  { brand: "ub", slug: "unibet", name: "Unibet (Kambi)", lang: "en_GB", market: "GB", region: "global" as const },
  { brand: "paf", slug: "paf", name: "PAF (Kambi)", lang: "en_GB", market: "FI", region: "global" as const },
  { brand: "rsiusil", slug: "betrivers", name: "BetRivers (Kambi)", lang: "en_US", market: "US", region: "global" as const },
  { brand: "svenskaspel", slug: "svenskaspel", name: "Svenska Spel (Kambi)", lang: "en_GB", market: "SE", region: "global" as const },
];

const PINNACLE_SPORTS: Array<{ id: number; sport: string; expectedUnits: string[]; optionalGuestRestricted?: boolean }> = [
  { id: 29, sport: "Football", expectedUnits: ["Regular"] },
  { id: 4, sport: "Basketball", expectedUnits: ["Regular"] },
  { id: 33, sport: "Tennis", expectedUnits: ["Sets"] },
  { id: 19, sport: "Ice Hockey", expectedUnits: ["Regular"] },
  { id: 18, sport: "Handball", expectedUnits: ["Regular"] },
  { id: 34, sport: "Volleyball", expectedUnits: ["Sets", "Regular"] },
  { id: 15, sport: "American Football", expectedUnits: ["Regular"] },
  { id: 8, sport: "Cricket", expectedUnits: ["Regular"] },
  { id: 10, sport: "Darts", expectedUnits: ["Regular", "Sets"] },
  { id: 12, sport: "Esports", expectedUnits: ["Regular", "Maps"] },
  { id: 22, sport: "MMA", expectedUnits: ["Regular"] },
  { id: 6, sport: "Boxing", expectedUnits: ["Regular"], optionalGuestRestricted: true },
];

const KAMBI_SPORTS: Array<{ path: string; sport: string }> = [
  { path: "football", sport: "Football" },
  { path: "basketball", sport: "Basketball" },
  { path: "tennis", sport: "Tennis" },
  { path: "ice_hockey", sport: "Ice Hockey" },
  { path: "handball", sport: "Handball" },
  { path: "volleyball", sport: "Volleyball" },
  { path: "american_football", sport: "American Football" },
  { path: "cricket", sport: "Cricket" },
  { path: "rugby_union", sport: "Rugby Union" },
  { path: "rugby_league", sport: "Rugby League" },
  { path: "table_tennis", sport: "Table Tennis" },
  { path: "darts", sport: "Darts" },
  { path: "snooker", sport: "Snooker" },
  { path: "boxing", sport: "Boxing" },
  { path: "ufc_mma", sport: "MMA" },
  { path: "esports", sport: "Esports" },
];

const BETPAWA_ZM_CATEGORIES: Array<{ id: string; sport: string; marketType: string }> = [
  { id: "2", sport: "Football", marketType: "3743" },
  { id: "3", sport: "Basketball", marketType: "4791" },
  { id: "452", sport: "Tennis", marketType: "2043818" },
];

const BETWAY_ZM_SPORTS: Array<{ sportId: string; sport: string; marketTypes: string[]; take: number }> = [
  {
    sportId: "soccer",
    sport: "Football",
    marketTypes: ["[Win/Draw/Win]", "[Double Chance]", "[Both Teams To Score]", "[Draw No Bet]"],
    take: 250,
  },
  {
    sportId: "basketball",
    sport: "Basketball",
    marketTypes: ["[Head To Head]", "[Total Points]"],
    take: 150,
  },
  {
    sportId: "tennis",
    sport: "Tennis",
    marketTypes: ["[Match Winner]"],
    take: 150,
  },
  {
    sportId: "volleyball",
    sport: "Volleyball",
    marketTypes: ["[Match Winner]"],
    take: 100,
  },
  {
    sportId: "cricket",
    sport: "Cricket",
    marketTypes: ["[Match Winner]"],
    take: 100,
  },
  {
    sportId: "table-tennis",
    sport: "Table Tennis",
    marketTypes: ["[Match Winner]"],
    take: 100,
  },
  {
    sportId: "darts",
    sport: "Darts",
    marketTypes: ["[Match Winner]"],
    take: 100,
  },
  {
    sportId: "ice-hockey",
    sport: "Ice Hockey",
    marketTypes: ["[Win/Draw/Win]"],
    take: 100,
  },
];

const FIRECRAWL_TARGETS: Array<{
  slug: string;
  name: string;
  region: "zambia" | "rwanda" | "global";
  url: string;
  defaultSport: string;
}> = [
  {
    slug: "winnerbet_rw",
    name: "Winnerbet RW (Firecrawl)",
    region: "rwanda",
    url: "https://winner.rw/en/sport/31",
    defaultSport: "Football",
  },
  {
    slug: "gorilla_rw",
    name: "Gorilla Games (Firecrawl)",
    region: "rwanda",
    url: "https://gorillagames.rw/",
    defaultSport: "Football",
  },
  {
    slug: "premierbet_zm",
    name: "Premier Bet ZM (Firecrawl)",
    region: "zambia",
    url: "https://www.premierbet.co.zm/",
    defaultSport: "Football",
  },
  {
    slug: "meridianbet_zm",
    name: "Meridianbet ZM (Firecrawl)",
    region: "zambia",
    url: "https://www.meridianbet.com/",
    defaultSport: "Football",
  },
];

export function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function resolveDateRange(
  fromInput?: string,
  toInput?: string,
  nowMs = Date.now()
): { fromDate: string; toDate: string; fromMs: number; toMs: number } {
  const todayStr = formatUtcDate(nowMs);
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  const validFrom = fromInput && isoDateRe.test(fromInput) ? fromInput : todayStr;
  const validTo = toInput && isoDateRe.test(toInput) ? toInput : validFrom;

  const fromDate = validFrom <= validTo ? validFrom : validTo;
  const toDate = validFrom <= validTo ? validTo : validFrom;

  const fromMs = Date.parse(`${fromDate}T00:00:00.000Z`);
  const maxToMs = fromMs + 30 * 86_400_000 - 1;
  const rawToMs = Date.parse(`${toDate}T23:59:59.999Z`);
  const toMs = Math.min(rawToMs, maxToMs);

  return {
    fromDate,
    toDate: formatUtcDate(toMs),
    fromMs,
    toMs,
  };
}

export function americanToDecimal(american: number): number {
  if (!Number.isFinite(american) || american === 0) return 0;
  const raw = american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
  return Math.round(raw * 1000) / 1000;
}

function roundOdds(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function formatLineNumber(num: number): string {
  if (!Number.isFinite(num)) return "";
  const clean = Math.abs(num) < 1e-9 ? 0 : Math.round(num * 1000) / 1000;
  return String(clean);
}

function formatSignedLine(num: number): string {
  const clean = Math.abs(num) < 1e-9 ? 0 : Math.round(num * 1000) / 1000;
  return clean > 0 ? `+${clean}` : String(clean);
}

const TEAM_NORM_CACHE = new Map<string, string>();
const MAX_TEAM_NORM_CACHE = 8_000;

const SPORT_NOISE_RE =
  /\b(women'?s?|woman|ladies|female|femenil|femeni|basket|basketball|baskets|volleyball|volley|vb|handball|hockey|baseball|futsal|sporting|associacao|association|fundacion|akademia|akademi|academy|ecole|team)\b/g;

function foldGermanDigraphs(s: string): string {
  return s.replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");
}

function diceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      hits += 1;
      bigrams.set(bg, cnt - 1);
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}

function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  const len1 = s1.length;
  const len2 = s2.length;
  if (!len1 || !len2) return 0;
  const matchDist = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);
  const s1Matches = new Array(len1).fill(false);
  const s2Matches = new Array(len2).fill(false);
  let matches = 0;
  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, len2);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches += 1;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < len1; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const jaro = (matches / len1 + matches / len2 + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, len1, len2); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function normalizeTeamName(name: string): string {
  const cached = TEAM_NORM_CACHE.get(name);
  if (cached !== undefined) return cached;
  const base = normalizeComboTeam(name);
  const stripped = base.replace(SPORT_NOISE_RE, " ").replace(/\s+/g, " ").trim();
  const normalized = stripped.length >= 3 ? stripped : base;
  if (TEAM_NORM_CACHE.size >= MAX_TEAM_NORM_CACHE) {
    const oldest = TEAM_NORM_CACHE.keys().next().value;
    if (oldest !== undefined) TEAM_NORM_CACHE.delete(oldest);
  }
  TEAM_NORM_CACHE.set(name, normalized);
  return normalized;
}

function teamTokens(name: string): string[] {
  const norm = normalizeTeamName(name);
  const rawTokens = norm.split(" ").filter((t) => t.length >= 2);
  const out = new Set<string>(rawTokens);
  const compact = norm.replace(/\s+/g, "");
  if (compact.length >= 6) out.add(compact);
  const folded = foldGermanDigraphs(compact);
  if (folded.length >= 6 && folded !== compact) out.add(folded);
  for (const t of rawTokens) {
    const tf = foldGermanDigraphs(t);
    if (tf !== t && tf.length >= 2) out.add(tf);
  }
  return Array.from(out);
}

function matchPlayerInitialFormat(normA: string, normB: string): boolean {
  if (normA.includes("/") || normB.includes("/")) return false;
  const pa = normA.split(" ").filter(Boolean);
  const pb = normB.split(" ").filter(Boolean);
  if (pa.length < 2 || pb.length < 2) return false;

  const tryMatch = (shortParts: string[], fullParts: string[]): boolean => {
    const singleIdx = shortParts.findIndex((p) => p.length === 1);
    if (singleIdx === -1) return false;
    const initial = shortParts[singleIdx];
    const surnameTokens = shortParts.filter((_, idx) => idx !== singleIdx && shortParts[idx].length >= 2);
    if (!surnameTokens.length) return false;
    const surnameCompact = surnameTokens.join("");
    if (surnameCompact.length < 3) return false;

    const fullJoined = fullParts.join("");
    const fullHasSurname =
      surnameTokens.every((t) => fullParts.includes(t)) || fullJoined.includes(surnameCompact);
    if (!fullHasSurname) return false;

    const otherFullTokens = fullParts.filter((t) => !surnameTokens.includes(t));
    return otherFullTokens.some((t) => t.startsWith(initial));
  };

  return tryMatch(pa, pb) || tryMatch(pb, pa);
}

export function teamsMatch(a: string, b: string): boolean {
  if (/[\/&]/.test(a) !== /[\/&]/.test(b)) return false;
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const ca = na.replace(/\s+/g, "");
  const cb = nb.replace(/\s+/g, "");
  if (ca.length >= 7 && (ca === cb || (ca.length >= 8 && cb.includes(ca)) || (cb.length >= 8 && ca.includes(cb)))) {
    return true;
  }

  const fa = foldGermanDigraphs(na);
  const fb = foldGermanDigraphs(nb);
  const fca = fa.replace(/\s+/g, "");
  const fcb = fb.replace(/\s+/g, "");
  if (fa === fb || (fca.length >= 7 && (fca === fcb || (fca.length >= 8 && fcb.includes(fca)) || (fcb.length >= 8 && fca.includes(fcb))))) {
    return true;
  }

  if ((na.length >= 5 && nb.includes(na)) || (nb.length >= 5 && na.includes(nb))) {
    return true;
  }

  if (matchPlayerInitialFormat(na, nb) || matchPlayerInitialFormat(fa, fb)) {
    return true;
  }

  const ta = na.split(" ").filter((t) => t.length >= 2);
  const tb = nb.split(" ").filter((t) => t.length >= 2);
  if (ta.length === 0 || tb.length === 0) return false;
  const tbFolded = tb.map(foldGermanDigraphs);
  const setB = new Set(tbFolded);
  const taFolded = ta.map(foldGermanDigraphs);
  const overlap = taFolded.filter((t) => setB.has(t)).length;
  const minLen = Math.min(ta.length, tb.length);
  if (overlap >= minLen || (minLen >= 2 && overlap / Math.max(ta.length, tb.length) >= 0.6)) {
    return true;
  }

  // Order-invariant token-level inflection/demonym matching (e.g., "Eislöwen Dresden" <-> "Dresdner Eislowen")
  if (taFolded.length >= 2 && taFolded.length === tbFolded.length) {
    const hasLongExactAnchor = taFolded.some((t) => t.length >= 6 && setB.has(t));
    if (hasLongExactAnchor) {
      const usedB = new Array(tbFolded.length).fill(false);
      let matchedAll = true;
      for (const tokA of taFolded) {
        let idx = tbFolded.findIndex((tokB, j) => !usedB[j] && tokA === tokB);
        if (idx === -1 && tokA.length >= 5) {
          idx = tbFolded.findIndex(
            (tokB, j) =>
              !usedB[j] &&
              tokB.length >= 5 &&
              tokA.slice(0, 3) === tokB.slice(0, 3) &&
              jaroWinkler(tokA, tokB) >= 0.88
          );
        }
        if (idx === -1) {
          matchedAll = false;
          break;
        }
        usedB[idx] = true;
      }
      if (matchedAll) return true;
    }
  }

  // Fuzzy similarity on single-club / transliterated variants (strict threshold to prevent prefix collisions)
  const genericPrefixes = /^(real|fc|sc|ac|as|us|cd|ca|fk|sk|bk|hc|bc|st|san|los|las|new|al|el)/;
  if (Math.min(fca.length, fcb.length) >= 7) {
    const cleanA = fa.replace(genericPrefixes, "").trim().replace(/\s+/g, "");
    const cleanB = fb.replace(genericPrefixes, "").trim().replace(/\s+/g, "");
    if (cleanA.length >= 6 && cleanB.length >= 6 && cleanA[0] === cleanB[0]) {
      const dice = diceSimilarity(cleanA, cleanB);
      const jw = jaroWinkler(cleanA, cleanB);
      if (dice >= 0.82 && jw >= 0.90) return true;
    }
  }

  return false;
}

function eventsMatchPair(
  homeA: string,
  awayA: string,
  leagueA: string,
  startMsA: number,
  homeB: string,
  awayB: string,
  leagueB: string,
  startMsB: number
): "direct" | "reversed" | null {
  if (Math.abs(startMsA - startMsB) > 2 * 3_600_000) return null;
  if (!divisionsCompatible(leagueA, homeA, awayA, leagueB, homeB, awayB)) return null;

  if (teamsMatch(homeA, homeB) && teamsMatch(awayA, awayB)) return "direct";
  if (teamsMatch(homeA, awayB) && teamsMatch(awayA, homeB)) return "reversed";

  // Anchor + strong secondary club/city token match when kickoff is within 30 mins (catches sponsor switches like Brose Bamberg vs Bamberg Baskets)
  if (Math.abs(startMsA - startMsB) <= 30 * 60_000) {
    const shareSpecificToken = (x: string, y: string): boolean => {
      const tx = foldGermanDigraphs(normalizeTeamName(x)).split(" ").filter((t) => t.length >= 6);
      const ty = new Set(foldGermanDigraphs(normalizeTeamName(y)).split(" ").filter((t) => t.length >= 6));
      return tx.some((t) => ty.has(t));
    };
    if (teamsMatch(homeA, homeB) && shareSpecificToken(awayA, awayB)) return "direct";
    if (teamsMatch(awayA, awayB) && shareSpecificToken(homeA, homeB)) return "direct";
    if (teamsMatch(homeA, awayB) && shareSpecificToken(awayA, homeB)) return "reversed";
    if (teamsMatch(awayA, homeB) && shareSpecificToken(homeA, awayB)) return "reversed";
  }

  return null;
}

function normalizeSportAlias(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "soccer" || s === "football") return "Football";
  if (s === "hockey" || s === "ice hockey" || s === "ice_hockey" || s === "ice-hockey") return "Ice Hockey";
  if (s === "american football" || s === "american_football") return "American Football";
  if (s === "table tennis" || s === "table_tennis" || s === "table-tennis") return "Table Tennis";
  if (s === "rugby union" || s === "rugby_union" || s === "rugby") return "Rugby Union";
  if (s === "rugby league" || s === "rugby_league") return "Rugby League";
  if (s === "ufc/mma" || s === "ufc_mma" || s === "mixed martial arts" || s === "mma") return "MMA";
  if (s === "basketball") return "Basketball";
  if (s === "tennis") return "Tennis";
  if (s === "handball") return "Handball";
  if (s === "volleyball") return "Volleyball";
  if (s === "cricket") return "Cricket";
  if (s === "boxing") return "Boxing";
  if (s === "darts") return "Darts";
  if (s === "snooker") return "Snooker";
  if (s === "badminton") return "Badminton";
  if (s === "baseball") return "Baseball";
  if (s === "futsal") return "Futsal";
  if (s === "esports" || s === "e-sports") return "Esports";
  return raw.trim() || "Other";
}

function isSimulatedOrEsoccer(league: string, home: string, away: string): boolean {
  const hay = `${league} ${home} ${away}`.toLowerCase();
  return (
    hay.includes("esports battle") ||
    hay.includes("esoccer") ||
    hay.includes("e-soccer") ||
    hay.includes("efootball") ||
    hay.includes("virtual") ||
    hay.includes("gt leagues") ||
    /\(\d+x\d+min\)/.test(hay) ||
    (/\([^)]{2,12}\)/.test(home) && /\([^)]{2,12}\)/.test(away))
  );
}

function detectFlagReason(league: string, event: string, arbPct: number): string | undefined {
  const hay = `${league} ${event}`.toLowerCase();
  if (/\b(u17|u18|u19|u20|u21|u23|youth)\b/.test(hay)) return "Youth / U19–U23 fixture";
  if (/\b(women|female|\(w\))\b/.test(hay)) return "Women's fixture — verify line parity";
  if (/\b(reserve|reserves|ii|b team)\b/.test(hay)) return "Reserve / II squad";
  if (/\b(friendly|club friendlies)\b/.test(hay)) return "Friendly match — limits/rules vary";
  if (/\b(srl|simulated)\b/.test(hay)) return "Simulated Reality League (SRL)";
  if (arbPct >= 10) return "High ROI (>10%) — verify live book rules & limits before staking";
  return undefined;
}

class HttpStatusError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...REQUEST_HEADERS,
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new HttpStatusError(res.status);
  }
  return res.json();
}

async function fetchJsonWithRetry(
  url: string,
  init?: RequestInit,
  timeoutMs = 10_000,
  retries = 1
): Promise<unknown> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchJsonWithTimeout(url, init, timeoutMs);
    } catch (err) {
      lastErr = err;
      const status = err instanceof HttpStatusError ? err.status : 0;
      if (attempt < retries && (status === 401 || status === 429 || status >= 500)) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const run = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length || 1)) }, () => run()));
  return results;
}

function addMarketLineUnique(markets: NormalizedMarketLine[], line: NormalizedMarketLine): void {
  const period = line.period || "FT";
  const idx = markets.findIndex(
    (m) => (m.period || "FT") === period && m.market === line.market && m.line === line.line && m.outcomes.length === line.outcomes.length
  );
  if (idx === -1) {
    markets.push({ ...line, period });
  }
}

export interface LightFixtureRef {
  bookSlug: string;
  sport: string;
  league?: string;
  home: string;
  away: string;
  startMs: number;
}

export function buildCandidateMatcher(
  fixtures: LightFixtureRef[],
  excludeBookSlugs: string | Set<string>
): CandidateMatchFn {
  const excluded = typeof excludeBookSlugs === "string" ? new Set([excludeBookSlugs]) : excludeBookSlugs;
  const bySportToken = new Map<string, LightFixtureRef[]>();

  for (const fx of fixtures) {
    if (excluded.has(fx.bookSlug)) continue;
    const toks = new Set([...teamTokens(fx.home), ...teamTokens(fx.away)]);
    for (const tok of toks) {
      const key = `${fx.sport}|${tok}`;
      const list = bySportToken.get(key) || [];
      list.push(fx);
      bySportToken.set(key, list);
    }
  }

  return (cand) => {
    const toks = [...teamTokens(cand.home), ...teamTokens(cand.away)];
    if (!toks.length) return false;
    const checked = new Set<LightFixtureRef>();
    for (const tok of toks) {
      const bucket = bySportToken.get(`${cand.sport}|${tok}`);
      if (!bucket) continue;
      for (const fx of bucket) {
        if (checked.has(fx)) continue;
        checked.add(fx);
        if (
          eventsMatchPair(
            fx.home,
            fx.away,
            fx.league || fx.sport,
            fx.startMs,
            cand.home,
            cand.away,
            cand.league || cand.sport,
            cand.startMs
          )
        ) {
          return true;
        }
      }
    }
    return false;
  };
}

function selectMatchPrioritizedCandidates<T extends { sport: string; home: string; away: string; startMs: number }>(
  candidates: T[],
  cap: number,
  matcher?: CandidateMatchFn
): T[] {
  if (candidates.length <= cap) {
    return [...candidates].sort((a, b) => a.startMs - b.startMs);
  }
  const scored = candidates.map((c) => ({
    cand: c,
    matched: matcher ? matcher(c) : false,
  }));

  scored.sort((a, b) => {
    if (a.matched !== b.matched) return a.matched ? -1 : 1;
    return a.cand.startMs - b.cand.startMs;
  });

  const matchedItems = scored.filter((s) => s.matched).map((s) => s.cand);
  if (matchedItems.length >= cap) {
    return matchedItems.slice(0, cap);
  }

  // Fill remaining slots with sport diversity across unmatched items
  const picked = [...matchedItems];
  const remaining = cap - picked.length;
  const unmatchedBySport = new Map<string, T[]>();
  for (const s of scored) {
    if (s.matched) continue;
    const arr = unmatchedBySport.get(s.cand.sport) || [];
    arr.push(s.cand);
    unmatchedBySport.set(s.cand.sport, arr);
  }
  const sportBuckets = Array.from(unmatchedBySport.values());
  let roundIdx = 0;
  while (picked.length < cap && remaining > 0) {
    let addedInRound = false;
    for (const bucket of sportBuckets) {
      if (picked.length >= cap) break;
      if (roundIdx < bucket.length) {
        picked.push(bucket[roundIdx]);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    roundIdx += 1;
  }
  return picked;
}

// ============================================================================
// 1. PINNACLE ARCADIA (12 SPORTS · FT+1H · MONEYLINE / SPREAD AH / TOTALS)
// ============================================================================

interface PinnacleParticipant {
  alignment?: string;
  name?: string;
}

interface PinnacleMatchup {
  id?: number;
  type?: string;
  parentId?: number | null;
  units?: string;
  isLive?: boolean;
  startTime?: string;
  league?: { name?: string };
  participants?: PinnacleParticipant[];
}

interface PinnacleMarket {
  matchupId?: number;
  period?: number;
  isAlternate?: boolean;
  status?: string;
  type?: string;
  prices?: Array<{
    designation?: string;
    points?: number;
    price?: number;
  }>;
}

export async function fetchPinnacleEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{ events: NormalizedBookEvent[]; expiredSkipped: number; error?: string }> {
  const events: NormalizedBookEvent[] = [];
  let expiredSkipped = 0;
  const errors: string[] = [];

  await mapLimit(PINNACLE_SPORTS, 2, async (cfg) => {
    if (sportFilter && !sportFilter.has(cfg.sport.toLowerCase())) return;
    try {
      const [matchupsRaw, marketsRaw] = await Promise.all([
        fetchJsonWithRetry(`https://guest.api.arcadia.pinnacle.com/0.1/sports/${cfg.id}/matchups`, undefined, 10_000, 1),
        fetchJsonWithRetry(`https://guest.api.arcadia.pinnacle.com/0.1/sports/${cfg.id}/markets/straight`, undefined, 10_000, 1),
      ]);
      if (!Array.isArray(matchupsRaw) || !Array.isArray(marketsRaw)) return;

      const byId = new Map<number, PinnacleMatchup>();
      for (const m of matchupsRaw as PinnacleMatchup[]) {
        if (
          m.type !== "matchup" ||
          m.parentId ||
          m.isLive ||
          !m.units ||
          !cfg.expectedUnits.includes(m.units) ||
          !m.id ||
          !m.startTime ||
          !Array.isArray(m.participants) ||
          m.participants.length !== 2
        ) {
          continue;
        }
        const startMs = Date.parse(m.startTime);
        if (!Number.isFinite(startMs)) continue;
        if (startMs <= nowMs) {
          expiredSkipped += 1;
          continue;
        }
        if (startMs < fromMs || startMs > toMs) continue;
        byId.set(m.id, m);
      }

      const marketsByMatchup = new Map<number, NormalizedMarketLine[]>();
      const combosByMatchup = new Map<number, NormalizedComboOffer[]>();

      for (const mk of marketsRaw as PinnacleMarket[]) {
        if (
          (mk.period !== 0 && mk.period !== 1) ||
          mk.status !== "open" ||
          !mk.matchupId ||
          !byId.has(mk.matchupId) ||
          !Array.isArray(mk.prices)
        ) {
          continue;
        }
        const m = byId.get(mk.matchupId)!;
        const home = m.participants?.find((p) => p.alignment === "home")?.name || m.participants?.[0]?.name || "";
        const away = m.participants?.find((p) => p.alignment === "away")?.name || m.participants?.[1]?.name || "";
        const league = m.league?.name || cfg.sport;
        const period: MarketPeriod = mk.period === 1 ? "H1" : "FT";
        const comboList = combosByMatchup.get(mk.matchupId) || [];

        if (mk.type === "moneyline") {
          const homeP = mk.prices.find((p) => p.designation === "home");
          const awayP = mk.prices.find((p) => p.designation === "away");
          const drawP = mk.prices.find((p) => p.designation === "draw");
          if (!homeP?.price || !awayP?.price) continue;
          const hOdds = americanToDecimal(homeP.price);
          const aOdds = americanToDecimal(awayP.price);
          const dOdds = drawP?.price ? americanToDecimal(drawP.price) : 0;
          if (hOdds <= 1.01 || aOdds <= 1.01) continue;

          if (!mk.isAlternate) {
            const outs: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: hOdds }];
            if (dOdds > 1.01) outs.push({ key: "draw", label: "Draw (X)", odds: dOdds });
            outs.push({ key: "away", label: "Away (2)", odds: aOdds });
            const list = marketsByMatchup.get(mk.matchupId) || [];
            addMarketLineUnique(list, { market: "h2h", period, line: "", outcomes: outs });
            marketsByMatchup.set(mk.matchupId, list);
          }

          if (cfg.sport === "Football") {
            const base = {
              bookmaker: "Pinnacle",
              eventId: String(mk.matchupId),
              sport: cfg.sport,
              home,
              away,
              competition: league,
              startTime: m.startTime,
              period,
              family: "RESULT" as const,
              rawMarket: `Pinnacle ${period} Moneyline`,
            };
            comboList.push(
              { ...base, id: `pin:${mk.matchupId}:${period}:1`, selection: "1", odds: hOdds, rawSelection: "Home" },
              { ...base, id: `pin:${mk.matchupId}:${period}:2`, selection: "2", odds: aOdds, rawSelection: "Away" }
            );
            if (dOdds > 1.01) {
              comboList.push({
                ...base,
                id: `pin:${mk.matchupId}:${period}:X`,
                selection: "X",
                odds: dOdds,
                rawSelection: "Draw",
              });
            }
          }
        } else if (mk.type === "total") {
          const overP = mk.prices.find((p) => p.designation === "over");
          const underP = mk.prices.find((p) => p.designation === "under");
          if (!overP?.price || !underP?.price || overP.points === undefined) continue;
          const overOdds = americanToDecimal(overP.price);
          const underOdds = americanToDecimal(underP.price);
          if (overOdds <= 1.01 || underOdds <= 1.01) continue;
          const lineNum = overP.points;
          const lineStr = formatLineNumber(lineNum);

          const list = marketsByMatchup.get(mk.matchupId) || [];
          addMarketLineUnique(list, {
            market: "totals",
            period,
            line: lineStr,
            outcomes: [
              { key: "over", label: `Over ${lineStr}`, odds: overOdds },
              { key: "under", label: `Under ${lineStr}`, odds: underOdds },
            ],
          });
          marketsByMatchup.set(mk.matchupId, list);

          if (cfg.sport === "Football") {
            const base = {
              bookmaker: "Pinnacle",
              eventId: String(mk.matchupId),
              sport: cfg.sport,
              home,
              away,
              competition: league,
              startTime: m.startTime,
              period,
              family: "TOTAL" as const,
              line: lineNum,
              rawMarket: `Pinnacle ${period} Total`,
            };
            comboList.push(
              { ...base, id: `pin:${mk.matchupId}:${period}:O:${lineStr}`, selection: "OVER", odds: overOdds, rawSelection: `Over ${lineStr}` },
              { ...base, id: `pin:${mk.matchupId}:${period}:U:${lineStr}`, selection: "UNDER", odds: underOdds, rawSelection: `Under ${lineStr}` }
            );
          }
        } else if (mk.type === "spread") {
          const homeP = mk.prices.find((p) => p.designation === "home");
          const awayP = mk.prices.find((p) => p.designation === "away");
          if (!homeP?.price || !awayP?.price || homeP.points === undefined || awayP.points === undefined) continue;
          if (Math.abs(homeP.points + awayP.points) > 0.001) continue;
          const hOdds = americanToDecimal(homeP.price);
          const aOdds = americanToDecimal(awayP.price);
          if (hOdds <= 1.01 || aOdds <= 1.01) continue;

          const list = marketsByMatchup.get(mk.matchupId) || [];
          addMarketLineUnique(list, {
            market: "spreads",
            period,
            line: formatLineNumber(homeP.points),
            outcomes: [
              { key: "home_ah", label: `Home AH ${formatSignedLine(homeP.points)}`, odds: hOdds },
              { key: "away_ah", label: `Away AH ${formatSignedLine(awayP.points)}`, odds: aOdds },
            ],
          });
          marketsByMatchup.set(mk.matchupId, list);

          if (cfg.sport === "Football") {
            const base = {
              bookmaker: "Pinnacle",
              eventId: String(mk.matchupId),
              sport: cfg.sport,
              home,
              away,
              competition: league,
              startTime: m.startTime,
              period,
              family: "AH" as const,
              rawMarket: `Pinnacle ${period} Asian Handicap`,
            };
            comboList.push(
              { ...base, id: `pin:${mk.matchupId}:${period}:AH1:${homeP.points}`, selection: "1", line: homeP.points, odds: hOdds, rawSelection: `Home ${homeP.points}` },
              { ...base, id: `pin:${mk.matchupId}:${period}:AH2:${awayP.points}`, selection: "2", line: awayP.points, odds: aOdds, rawSelection: `Away ${awayP.points}` }
            );
          }
        }
        combosByMatchup.set(mk.matchupId, comboList);
      }

      for (const [id, m] of byId) {
        const mks = marketsByMatchup.get(id);
        const combos = combosByMatchup.get(id) || [];
        if ((!mks || mks.length === 0) && combos.length === 0) continue;
        const home = m.participants?.find((p) => p.alignment === "home")?.name || m.participants?.[0]?.name || "";
        const away = m.participants?.find((p) => p.alignment === "away")?.name || m.participants?.[1]?.name || "";
        if (!home || !away) continue;
        const league = m.league?.name || cfg.sport;
        if (isSimulatedOrEsoccer(league, home, away)) continue;

        events.push({
          book: "Pinnacle",
          bookSlug: "pinnacle",
          region: "global",
          sport: cfg.sport,
          league,
          home,
          away,
          startsAt: new Date(Date.parse(m.startTime!)).toISOString(),
          startsAtMs: Date.parse(m.startTime!),
          markets: mks || [],
          comboOffers: combos,
        });
      }
    } catch (err) {
      const status = err instanceof HttpStatusError ? err.status : 0;
      if (cfg.optionalGuestRestricted && (status === 401 || status === 403)) {
        return;
      }
      errors.push(`${cfg.sport}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  return { events, expiredSkipped, error: errors.length ? errors[0] : undefined };
}

// ============================================================================
// 2. KAMBI NETWORK (UNIBET / PAF / BETRIVERS / SVENSKA SPEL · 16 SPORTS)
// ============================================================================

interface KambiOutcome {
  type?: string;
  label?: string;
  odds?: number;
  line?: number;
  status?: string;
}

interface KambiOffer {
  betOfferType?: { englishName?: string };
  criterion?: { englishLabel?: string };
  status?: string;
  outcomes?: KambiOutcome[];
}

interface KambiListItem {
  event?: {
    id?: number;
    state?: string;
    start?: string;
    group?: string;
    homeName?: string;
    awayName?: string;
  };
  betOffers?: KambiOffer[];
}

export function ingestKambiBetOffers(params: {
  offers: KambiOffer[];
  brandCfg: (typeof KAMBI_BRANDS)[number];
  evId: string;
  sport: string;
  league: string;
  home: string;
  away: string;
  startIso: string;
  markets: NormalizedMarketLine[];
  comboOffers: NormalizedComboOffer[];
}) {
  const { offers, brandCfg, evId, sport, league, home, away, startIso, markets, comboOffers } = params;

  for (const offer of offers) {
    if (offer.status && offer.status !== "OPEN") continue;
    const typeName = offer.betOfferType?.englishName || "";
    const labelName = offer.criterion?.englishLabel || "";
    const lowLabel = labelName.toLowerCase().trim();
    const outs = offer.outcomes || [];
    const period: MarketPeriod = /half time|1st half|first half/i.test(lowLabel) ? "H1" : "FT";

    if (
      /\bby\b|home|away|2nd half|second half|quarter|period\b|inning|corner|card|booking|team(?!s to score)|player|concede|yellow|red|offside|shot|foul|penalty|exact|odd|even|margin|both halves|each half|score\s+(first|last)|clean sheet|win to nil|&|\+/i.test(
        lowLabel
      )
    ) {
      continue;
    }

    if (
      typeName === "Match" &&
      (labelName === "Full Time" ||
        labelName === "Half Time" ||
        labelName === "Match Odds" ||
        labelName === "Moneyline - Including Overtime" ||
        labelName === "Regular Time" ||
        labelName === "1st Half")
    ) {
      const one = outs.find((o) => o.type === "OT_ONE" && o.odds && o.status === "OPEN");
      const cross = outs.find((o) => o.type === "OT_CROSS" && o.odds && o.status === "OPEN");
      const two = outs.find((o) => o.type === "OT_TWO" && o.odds && o.status === "OPEN");
      if (!one?.odds || !two?.odds) continue;
      const hOdds = roundOdds(one.odds / 1000);
      const aOdds = roundOdds(two.odds / 1000);
      const dOdds = cross?.odds ? roundOdds(cross.odds / 1000) : 0;
      if (hOdds <= 1.01 || aOdds <= 1.01) continue;

      const parsedOuts: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: hOdds }];
      if (dOdds > 1.01) parsedOuts.push({ key: "draw", label: "Draw (X)", odds: dOdds });
      parsedOuts.push({ key: "away", label: "Away (2)", odds: aOdds });
      addMarketLineUnique(markets, { market: "h2h", period, line: "", outcomes: parsedOuts });

      if (sport === "Football") {
        const base = {
          bookmaker: brandCfg.name,
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "RESULT" as const,
          rawMarket: `${brandCfg.name} ${labelName}`,
        };
        if (!comboOffers.some((c) => c.id === `${brandCfg.slug}:${evId}:${period}:1`)) {
          comboOffers.push(
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:1`, selection: "1", odds: hOdds, rawSelection: "1" },
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:2`, selection: "2", odds: aOdds, rawSelection: "2" }
          );
          if (dOdds > 1.01) {
            comboOffers.push({ ...base, id: `${brandCfg.slug}:${evId}:${period}:X`, selection: "X", odds: dOdds, rawSelection: "X" });
          }
        }
      }
    } else if (
      typeName === "Over/Under" &&
      /^(total goals|total points|total runs|total sets|total games|total frames|total maps)(\s*-\s*(1st half|half time|regular time|including overtime))?$/i.test(
        lowLabel
      )
    ) {
      const over = outs.find((o) => o.type === "OT_OVER" && o.odds && o.line !== undefined && o.status === "OPEN");
      const under = outs.find((o) => o.type === "OT_UNDER" && o.odds && o.line !== undefined && o.status === "OPEN");
      if (!over?.odds || !under?.odds || over.line === undefined) continue;
      const lineNum = over.line / 1000;
      const lineStr = formatLineNumber(lineNum);
      const overOdds = roundOdds(over.odds / 1000);
      const underOdds = roundOdds(under.odds / 1000);
      if (overOdds <= 1.01 || underOdds <= 1.01) continue;

      addMarketLineUnique(markets, {
        market: "totals",
        period,
        line: lineStr,
        outcomes: [
          { key: "over", label: `Over ${lineStr}`, odds: overOdds },
          { key: "under", label: `Under ${lineStr}`, odds: underOdds },
        ],
      });

      if (sport === "Football") {
        const base = {
          bookmaker: brandCfg.name,
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "TOTAL" as const,
          line: lineNum,
          rawMarket: `${brandCfg.name} ${labelName}`,
        };
        if (!comboOffers.some((c) => c.id === `${brandCfg.slug}:${evId}:${period}:O:${lineStr}`)) {
          comboOffers.push(
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:O:${lineStr}`, selection: "OVER", odds: overOdds, rawSelection: `Over ${lineStr}` },
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:U:${lineStr}`, selection: "UNDER", odds: underOdds, rawSelection: `Under ${lineStr}` }
          );
        }
      }
    } else if (
      typeName === "Handicap" &&
      /^(asian handicap|handicap|point spread|spread|puck line|run line)(\s*-\s*(1st half|half time|regular time|including overtime))?$/i.test(
        lowLabel
      ) &&
      !/3-way/i.test(lowLabel) &&
      outs.length === 2
    ) {
      const one = outs.find((o) => o.type === "OT_ONE" && o.odds && o.line !== undefined && o.status === "OPEN");
      const two = outs.find((o) => o.type === "OT_TWO" && o.odds && o.line !== undefined && o.status === "OPEN");
      if (!one?.odds || !two?.odds || one.line === undefined || two.line === undefined) continue;
      const hLine = one.line / 1000;
      const aLine = two.line / 1000;
      if (Math.abs(hLine + aLine) > 0.001) continue;
      const hOdds = roundOdds(one.odds / 1000);
      const aOdds = roundOdds(two.odds / 1000);
      if (hOdds <= 1.01 || aOdds <= 1.01) continue;

      addMarketLineUnique(markets, {
        market: "spreads",
        period,
        line: formatLineNumber(hLine),
        outcomes: [
          { key: "home_ah", label: `Home AH ${formatSignedLine(hLine)}`, odds: hOdds },
          { key: "away_ah", label: `Away AH ${formatSignedLine(aLine)}`, odds: aOdds },
        ],
      });

      if (sport === "Football") {
        const base = {
          bookmaker: brandCfg.name,
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "AH" as const,
          rawMarket: `${brandCfg.name} ${labelName}`,
        };
        if (!comboOffers.some((c) => c.id === `${brandCfg.slug}:${evId}:${period}:AH1:${hLine}`)) {
          comboOffers.push(
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:AH1:${hLine}`, selection: "1", line: hLine, odds: hOdds, rawSelection: `Home ${hLine}` },
            { ...base, id: `${brandCfg.slug}:${evId}:${period}:AH2:${aLine}`, selection: "2", line: aLine, odds: aOdds, rawSelection: `Away ${aLine}` }
          );
        }
      }
    } else if (/^both teams to score(\s*-\s*(1st half|half time))?$/i.test(lowLabel)) {
      const yesO = outs.find((o) => (o.type === "OT_YES" || /^yes$/i.test(o.label || "")) && o.odds && o.status === "OPEN");
      const noO = outs.find((o) => (o.type === "OT_NO" || /^no$/i.test(o.label || "")) && o.odds && o.status === "OPEN");
      if (!yesO?.odds || !noO?.odds) continue;
      const yOdds = roundOdds(yesO.odds / 1000);
      const nOdds = roundOdds(noO.odds / 1000);
      if (yOdds <= 1.01 || nOdds <= 1.01) continue;

      addMarketLineUnique(markets, {
        market: "btts",
        period,
        line: "",
        outcomes: [
          { key: "yes", label: "BTTS Yes", odds: yOdds },
          { key: "no", label: "BTTS No", odds: nOdds },
        ],
      });

      if (sport === "Football" && !comboOffers.some((c) => c.id === `${brandCfg.slug}:${evId}:${period}:BTTS:YES`)) {
        const base = {
          bookmaker: brandCfg.name,
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "BTTS" as const,
          rawMarket: `${brandCfg.name} ${labelName}`,
        };
        comboOffers.push(
          { ...base, id: `${brandCfg.slug}:${evId}:${period}:BTTS:YES`, selection: "YES", odds: yOdds, rawSelection: "Yes" },
          { ...base, id: `${brandCfg.slug}:${evId}:${period}:BTTS:NO`, selection: "NO", odds: nOdds, rawSelection: "No" }
        );
      }
    } else if (/^draw no bet(\s*-\s*(1st half|half time))?$/i.test(lowLabel)) {
      const one = outs.find((o) => o.type === "OT_ONE" && o.odds && o.status === "OPEN");
      const two = outs.find((o) => o.type === "OT_TWO" && o.odds && o.status === "OPEN");
      if (!one?.odds || !two?.odds) continue;
      const hOdds = roundOdds(one.odds / 1000);
      const aOdds = roundOdds(two.odds / 1000);
      if (hOdds <= 1.01 || aOdds <= 1.01) continue;

      addMarketLineUnique(markets, {
        market: "dnb",
        period,
        line: "",
        outcomes: [
          { key: "home_dnb", label: "Home (DNB)", odds: hOdds },
          { key: "away_dnb", label: "Away (DNB)", odds: aOdds },
        ],
      });

      if (sport === "Football" && !comboOffers.some((c) => c.id === `${brandCfg.slug}:${evId}:${period}:DNB:1`)) {
        const base = {
          bookmaker: brandCfg.name,
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "DNB" as const,
          rawMarket: `${brandCfg.name} ${labelName}`,
        };
        comboOffers.push(
          { ...base, id: `${brandCfg.slug}:${evId}:${period}:DNB:1`, selection: "1", odds: hOdds, rawSelection: "1" },
          { ...base, id: `${brandCfg.slug}:${evId}:${period}:DNB:2`, selection: "2", odds: aOdds, rawSelection: "2" }
        );
      }
    } else if (sport === "Football" && typeName === "Double Chance") {
      for (const o of outs) {
        if (!o.odds || o.status !== "OPEN") continue;
        const lbl = String(o.label || "").trim().toUpperCase();
        const sel: ComboSelection | undefined =
          lbl === "1X" || o.type === "OT_ONE_OR_CROSS"
            ? "1X"
            : lbl === "X2" || o.type === "OT_CROSS_OR_TWO"
            ? "X2"
            : lbl === "12" || o.type === "OT_ONE_OR_TWO"
            ? "12"
            : undefined;
        if (!sel) continue;
        const price = roundOdds(o.odds / 1000);
        if (price <= 1.01) continue;
        const cid = `${brandCfg.slug}:${evId}:${period}:DC:${sel}`;
        if (!comboOffers.some((c) => c.id === cid)) {
          comboOffers.push({
            id: cid,
            bookmaker: brandCfg.name,
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startIso,
            period,
            family: "DC",
            selection: sel,
            odds: price,
            rawMarket: `${brandCfg.name} ${labelName}`,
            rawSelection: sel,
          });
        }
      }
    }
  }
}

export async function fetchKambiBrandEvents(
  brandCfg: (typeof KAMBI_BRANDS)[number],
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{
  events: NormalizedBookEvent[];
  eventRefs: Map<NormalizedBookEvent, { eventId: string; brandCfg: (typeof KAMBI_BRANDS)[number] }>;
  expiredSkipped: number;
  error?: string;
}> {
  const events: NormalizedBookEvent[] = [];
  const eventRefs = new Map<NormalizedBookEvent, { eventId: string; brandCfg: (typeof KAMBI_BRANDS)[number] }>();
  let expiredSkipped = 0;
  const errors: string[] = [];

  await mapLimit(KAMBI_SPORTS, 4, async (sc) => {
    if (sportFilter && !sportFilter.has(sc.sport.toLowerCase())) return;
    try {
      const url = `https://eu-offering-api.kambicdn.com/offering/v2018/${brandCfg.brand}/listView/${sc.path}.json?lang=${brandCfg.lang}&market=${brandCfg.market}&useCombined=true`;
      const payload = (await fetchJsonWithTimeout(url)) as { events?: KambiListItem[] };
      const list = Array.isArray(payload?.events) ? payload.events : [];

      for (const item of list) {
        const ev = item.event;
        if (!ev || !ev.start || !ev.homeName || !ev.awayName) continue;
        if (ev.state !== "NOT_STARTED") {
          expiredSkipped += 1;
          continue;
        }
        const startMs = Date.parse(ev.start);
        if (!Number.isFinite(startMs)) continue;
        if (startMs <= nowMs) {
          expiredSkipped += 1;
          continue;
        }
        if (startMs < fromMs || startMs > toMs) continue;

        const league = ev.group || sc.sport;
        if (isSimulatedOrEsoccer(league, ev.homeName, ev.awayName)) continue;

        const markets: NormalizedMarketLine[] = [];
        const comboOffers: NormalizedComboOffer[] = [];
        const evId = String(ev.id ?? `${ev.homeName}-${ev.awayName}`);
        const startIso = new Date(startMs).toISOString();

        ingestKambiBetOffers({
          offers: item.betOffers || [],
          brandCfg,
          evId,
          sport: sc.sport,
          league,
          home: ev.homeName,
          away: ev.awayName,
          startIso,
          markets,
          comboOffers,
        });

        if (markets.length === 0 && comboOffers.length === 0) continue;
        const normalizedEv: NormalizedBookEvent = {
          book: brandCfg.name,
          bookSlug: brandCfg.slug,
          region: brandCfg.region,
          sport: sc.sport,
          league,
          home: ev.homeName,
          away: ev.awayName,
          startsAt: startIso,
          startsAtMs: startMs,
          markets,
          comboOffers,
        };
        events.push(normalizedEv);
        if (ev.id) {
          eventRefs.set(normalizedEv, { eventId: String(ev.id), brandCfg });
        }
      }
    } catch (err) {
      errors.push(`${sc.sport}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  return { events, eventRefs, expiredSkipped, error: errors.length ? errors[0] : undefined };
}

async function enrichKambiMatchedEvents(
  targets: Array<{ event: NormalizedBookEvent; eventId: string; brandCfg: (typeof KAMBI_BRANDS)[number] }>,
  matcher: CandidateMatchFn
): Promise<void> {
  const deepSports = new Set(["Football", "Basketball", "Tennis", "Ice Hockey"]);
  const matched = targets
    .filter(
      (t) =>
        deepSports.has(t.event.sport) &&
        matcher({
          sport: t.event.sport,
          league: t.event.league,
          home: t.event.home,
          away: t.event.away,
          startMs: t.event.startsAtMs,
        })
    )
    .sort((a, b) => a.event.startsAtMs - b.event.startsAtMs)
    .slice(0, 48);

  if (!matched.length) return;
  await mapLimit(matched, 5, async (t) => {
    try {
      const url = `https://eu-offering-api.kambicdn.com/offering/v2018/${t.brandCfg.brand}/betoffer/event/${encodeURIComponent(
        t.eventId
      )}.json?lang=${t.brandCfg.lang}&market=${t.brandCfg.market}`;
      const payload = (await fetchJsonWithTimeout(url, undefined, 6_500)) as { betOffers?: KambiOffer[] };
      if (!Array.isArray(payload?.betOffers)) return;
      if (!t.event.comboOffers) t.event.comboOffers = [];
      ingestKambiBetOffers({
        offers: payload.betOffers,
        brandCfg: t.brandCfg,
        evId: t.eventId,
        sport: t.event.sport,
        league: t.event.league,
        home: t.event.home,
        away: t.event.away,
        startIso: t.event.startsAt,
        markets: t.event.markets,
        comboOffers: t.event.comboOffers,
      });
    } catch {
      // Ignore single deep event error
    }
  });
}

// ============================================================================
// 3. BETPAWA ZAMBIA (ZERO-CREDIT LIVE V4 LIST + 118-MARKET EVENT DETAIL)
// ============================================================================

interface BetPawaListResponse {
  responses?: Array<{
    responses?: Array<{
      id?: string;
      name?: string;
      startTime?: string;
      participants?: Array<{ name?: string; position?: number }>;
      competition?: { name?: string };
      region?: { name?: string };
      markets?: BetPawaMarket[];
    }>;
  }>;
}

interface BetPawaMarket {
  marketType?: { id?: string; name?: string };
  row?: Array<{
    specifier?: Record<string, string>;
    prices?: Array<{
      name?: string;
      displayName?: string;
      odds?: number | string;
      suspended?: boolean;
      handicap?: string;
    }>;
  }>;
}

function parseBetPawaMarketsIntoEvent(
  evId: string,
  sport: string,
  league: string,
  home: string,
  away: string,
  startIso: string,
  rawMarkets: BetPawaMarket[],
  markets: NormalizedMarketLine[],
  comboOffers: NormalizedComboOffer[]
) {
  for (const mk of rawMarkets) {
    const mtName = String(mk.marketType?.name || "").trim();
    const low = mtName.toLowerCase();
    if (
      !mtName ||
      low.includes("1up") ||
      low.includes("2up") ||
      low.includes("handicap 1x2") ||
      low.includes("home team") ||
      low.includes("away team") ||
      low.includes("corner") ||
      low.includes("card") ||
      low.includes("booking") ||
      low.includes("2h") ||
      low.includes("1q") ||
      low.includes("2q") ||
      low.includes("3q") ||
      low.includes("4q") ||
      low.includes("correct") ||
      low.includes("exact") ||
      low.includes("margin") ||
      low.includes("odd/even") ||
      low.includes("interval")
    ) {
      continue;
    }

    const period: MarketPeriod = /\b1h\b/.test(low) ? "H1" : "FT";

    if (
      mtName === "1X2 - FT" ||
      mtName === "1X2 - 1H" ||
      mtName === "Moneyline - FT" ||
      mtName === "Moneyline - FT incl OT" ||
      mtName === "Moneyline - 1H"
    ) {
      const prices = (mk.row?.[0]?.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
      if (!prices.length) continue;
      let h = 0;
      let d = 0;
      let a = 0;
      for (const p of prices) {
        const pname = String(p.name || p.displayName || "").trim();
        const o = roundOdds(Number(p.odds));
        if (pname === "1" || teamsMatch(pname, home)) h = o;
        else if (pname.toUpperCase() === "X" || /^draw$/i.test(pname)) d = o;
        else if (pname === "2" || teamsMatch(pname, away)) a = o;
      }
      if (h <= 1.01 || a <= 1.01) continue;
      const outs: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: h }];
      if (d > 1.01) outs.push({ key: "draw", label: "Draw (X)", odds: d });
      outs.push({ key: "away", label: "Away (2)", odds: a });
      addMarketLineUnique(markets, { market: "h2h", period, line: "", outcomes: outs });

      if (sport === "Football" && !comboOffers.some((c) => c.id === `bpzm:${evId}:${period}:1`)) {
        const base = {
          bookmaker: "BetPawa Zambia",
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "RESULT" as const,
          rawMarket: `BetPawa ZM ${mtName}`,
        };
        comboOffers.push(
          { ...base, id: `bpzm:${evId}:${period}:1`, selection: "1", odds: h, rawSelection: "1" },
          { ...base, id: `bpzm:${evId}:${period}:2`, selection: "2", odds: a, rawSelection: "2" }
        );
        if (d > 1.01) {
          comboOffers.push({ ...base, id: `bpzm:${evId}:${period}:X`, selection: "X", odds: d, rawSelection: "X" });
        }
      }
    } else if (sport === "Football" && (mtName === "Double Chance - FT" || mtName === "Double Chance - 1H")) {
      const prices = (mk.row?.[0]?.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
      for (const p of prices) {
        const lbl = String(p.name || p.displayName || "").trim().toUpperCase();
        if (lbl !== "1X" && lbl !== "12" && lbl !== "X2") continue;
        const cid = `bpzm:${evId}:${period}:DC:${lbl}`;
        if (!comboOffers.some((c) => c.id === cid)) {
          comboOffers.push({
            id: cid,
            bookmaker: "BetPawa Zambia",
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startIso,
            period,
            family: "DC",
            selection: lbl as ComboSelection,
            odds: roundOdds(Number(p.odds)),
            rawMarket: `BetPawa ZM ${mtName}`,
            rawSelection: lbl,
          });
        }
      }
    } else if (mtName === "Both Teams To Score - FT" || mtName === "Both Teams To Score - 1H") {
      const prices = (mk.row?.[0]?.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
      const yesP = prices.find((p) => /^yes$/i.test(String(p.name || p.displayName || "")));
      const noP = prices.find((p) => /^no$/i.test(String(p.name || p.displayName || "")));
      if (!yesP || !noP) continue;
      const yOdds = roundOdds(Number(yesP.odds));
      const nOdds = roundOdds(Number(noP.odds));
      addMarketLineUnique(markets, {
        market: "btts",
        period,
        line: "",
        outcomes: [
          { key: "yes", label: "BTTS Yes", odds: yOdds },
          { key: "no", label: "BTTS No", odds: nOdds },
        ],
      });
      if (sport === "Football" && !comboOffers.some((c) => c.id === `bpzm:${evId}:${period}:BTTS:YES`)) {
        const base = {
          bookmaker: "BetPawa Zambia",
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "BTTS" as const,
          rawMarket: `BetPawa ZM ${mtName}`,
        };
        comboOffers.push(
          { ...base, id: `bpzm:${evId}:${period}:BTTS:YES`, selection: "YES", odds: yOdds, rawSelection: "Yes" },
          { ...base, id: `bpzm:${evId}:${period}:BTTS:NO`, selection: "NO", odds: nOdds, rawSelection: "No" }
        );
      }
    } else if (mtName === "Draw No Bet - FT" || mtName === "Draw No Bet - 1H") {
      const prices = (mk.row?.[0]?.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
      const p1 = prices.find((p) => String(p.name || p.displayName || "").trim() === "1");
      const p2 = prices.find((p) => String(p.name || p.displayName || "").trim() === "2");
      if (!p1 || !p2) continue;
      const hOdds = roundOdds(Number(p1.odds));
      const aOdds = roundOdds(Number(p2.odds));
      addMarketLineUnique(markets, {
        market: "dnb",
        period,
        line: "",
        outcomes: [
          { key: "home_dnb", label: "Home (DNB)", odds: hOdds },
          { key: "away_dnb", label: "Away (DNB)", odds: aOdds },
        ],
      });
      if (sport === "Football" && !comboOffers.some((c) => c.id === `bpzm:${evId}:${period}:DNB:1`)) {
        const base = {
          bookmaker: "BetPawa Zambia",
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startIso,
          period,
          family: "DNB" as const,
          rawMarket: `BetPawa ZM ${mtName}`,
        };
        comboOffers.push(
          { ...base, id: `bpzm:${evId}:${period}:DNB:1`, selection: "1", odds: hOdds, rawSelection: "1" },
          { ...base, id: `bpzm:${evId}:${period}:DNB:2`, selection: "2", odds: aOdds, rawSelection: "2" }
        );
      }
    } else if (
      mtName === "Total Score Over/Under - FT" ||
      mtName === "Total Score Over/Under - FT incl OT" ||
      mtName === "Total Score Over/Under - 1H" ||
      mtName === "Total Sets - Over/Under - FT" ||
      mtName === "Total Games - Over/Under - FT"
    ) {
      for (const r of mk.row || []) {
        const totalRaw = r.specifier?.total;
        if (!totalRaw) continue;
        const lineNum = Number.parseFloat(totalRaw);
        if (!Number.isFinite(lineNum)) continue;
        const lineStr = formatLineNumber(lineNum);
        const prices = (r.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
        const overP = prices.find((p) => /^over/i.test(String(p.name || p.displayName || "")));
        const underP = prices.find((p) => /^under/i.test(String(p.name || p.displayName || "")));
        if (!overP || !underP) continue;
        const overOdds = roundOdds(Number(overP.odds));
        const underOdds = roundOdds(Number(underP.odds));
        addMarketLineUnique(markets, {
          market: "totals",
          period,
          line: lineStr,
          outcomes: [
            { key: "over", label: `Over ${lineStr}`, odds: overOdds },
            { key: "under", label: `Under ${lineStr}`, odds: underOdds },
          ],
        });
        if (sport === "Football" && !comboOffers.some((c) => c.id === `bpzm:${evId}:${period}:O:${lineStr}`)) {
          const base = {
            bookmaker: "BetPawa Zambia",
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startIso,
            period,
            family: "TOTAL" as const,
            line: lineNum,
            rawMarket: `BetPawa ZM ${mtName}`,
          };
          comboOffers.push(
            { ...base, id: `bpzm:${evId}:${period}:O:${lineStr}`, selection: "OVER", odds: overOdds, rawSelection: `Over ${lineStr}` },
            { ...base, id: `bpzm:${evId}:${period}:U:${lineStr}`, selection: "UNDER", odds: underOdds, rawSelection: `Under ${lineStr}` }
          );
        }
      }
    } else if (
      mtName === "Asian Handicap - FT" ||
      mtName === "Asian Handicap - FT incl OT" ||
      mtName === "Asian Handicap - 1H"
    ) {
      for (const r of mk.row || []) {
        const prices = (r.prices || []).filter((p) => !p.suspended && Number(p.odds) > 1.01);
        const p1 = prices.find((p) => String(p.name || "").trim() === "1");
        const p2 = prices.find((p) => String(p.name || "").trim() === "2");
        if (!p1 || !p2) continue;
        const hcpSpec = r.specifier?.hcp ? Number.parseFloat(r.specifier.hcp) : Number.NaN;
        const hLine = p1.handicap !== undefined ? Number.parseFloat(p1.handicap) : hcpSpec;
        const aLine = p2.handicap !== undefined ? Number.parseFloat(p2.handicap) : (Number.isFinite(hLine) ? -hLine : Number.NaN);
        if (!Number.isFinite(hLine) || !Number.isFinite(aLine) || Math.abs(hLine + aLine) > 0.001) continue;
        const hOdds = roundOdds(Number(p1.odds));
        const aOdds = roundOdds(Number(p2.odds));
        addMarketLineUnique(markets, {
          market: "spreads",
          period,
          line: formatLineNumber(hLine),
          outcomes: [
            { key: "home_ah", label: `Home AH ${formatSignedLine(hLine)}`, odds: hOdds },
            { key: "away_ah", label: `Away AH ${formatSignedLine(aLine)}`, odds: aOdds },
          ],
        });
        if (sport === "Football" && !comboOffers.some((c) => c.id === `bpzm:${evId}:${period}:AH1:${hLine}`)) {
          const base = {
            bookmaker: "BetPawa Zambia",
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startIso,
            period,
            family: "AH" as const,
            rawMarket: `BetPawa ZM ${mtName}`,
          };
          comboOffers.push(
            { ...base, id: `bpzm:${evId}:${period}:AH1:${hLine}`, selection: "1", line: hLine, odds: hOdds, rawSelection: `Home ${hLine}` },
            { ...base, id: `bpzm:${evId}:${period}:AH2:${aLine}`, selection: "2", line: aLine, odds: aOdds, rawSelection: `Away ${aLine}` }
          );
        }
      }
    }
  }
}

export async function fetchBetPawaZmPrelist(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{
  events: NormalizedBookEvent[];
  eventIdMap: Map<NormalizedBookEvent, string>;
  expiredSkipped: number;
  error?: string;
}> {
  const events: NormalizedBookEvent[] = [];
  const eventIdMap = new Map<NormalizedBookEvent, string>();
  let expiredSkipped = 0;
  const errors: string[] = [];

  const seenEventIds = new Set<string>();
  const categories = BETPAWA_ZM_CATEGORIES.filter(
    (cat) => !sportFilter || sportFilter.has(cat.sport.toLowerCase())
  );

  await mapLimit(categories, 3, async (cat) => {
    const maxPages = cat.sport === "Football" ? 5 : 4;
    for (let page = 0; page < maxPages; page++) {
      const skip = page * 100;
      try {
        const q = JSON.stringify({
          queries: [
            {
              query: { eventType: "UPCOMING", categories: [cat.id] },
              view: { marketTypes: [cat.marketType] },
              skip,
              take: 100,
            },
          ],
        });
        const url = `https://www.betpawa.co.zm/api/sportsbook/v4/events/lists/by-queries?q=${encodeURIComponent(q)}`;
        const payload = (await fetchJsonWithTimeout(url, { headers: BETPAWA_ZM_HEADERS }, 10_000)) as BetPawaListResponse;
        const items = payload?.responses?.[0]?.responses;
        if (!Array.isArray(items) || items.length === 0) break;

        let maxPageStartMs = 0;
        for (const item of items) {
          if (!item?.id || !item.startTime || seenEventIds.has(item.id)) continue;
          seenEventIds.add(item.id);
          const startMs = Date.parse(item.startTime);
          if (!Number.isFinite(startMs)) continue;
          if (startMs > maxPageStartMs) maxPageStartMs = startMs;
          if (startMs <= nowMs) {
            expiredSkipped += 1;
            continue;
          }
          if (startMs < fromMs || startMs > toMs) continue;

          let home = item.participants?.[0]?.name?.trim() || "";
          let away = item.participants?.[1]?.name?.trim() || "";
          if ((!home || !away) && item.name?.includes(" - ")) {
            const parts = item.name.split(" - ");
            home = parts[0]?.trim() || "";
            away = parts.slice(1).join(" - ").trim();
          }
          if (!home || !away) continue;

          const league = item.competition?.name || item.region?.name || cat.sport;
          if (isSimulatedOrEsoccer(league, home, away)) continue;

          const markets: NormalizedMarketLine[] = [];
          const comboOffers: NormalizedComboOffer[] = [];
          const startIso = new Date(startMs).toISOString();

          parseBetPawaMarketsIntoEvent(
            item.id,
            cat.sport,
            league,
            home,
            away,
            startIso,
            Array.isArray(item.markets) ? item.markets : [],
            markets,
            comboOffers
          );

          if (markets.length === 0 && comboOffers.length === 0) continue;
          const normalizedEv: NormalizedBookEvent = {
            book: "BetPawa Zambia",
            bookSlug: "betpawa_zm",
            region: "zambia",
            sport: cat.sport,
            league,
            home,
            away,
            startsAt: startIso,
            startsAtMs: startMs,
            markets,
            comboOffers,
          };
          events.push(normalizedEv);
          eventIdMap.set(normalizedEv, item.id);
        }

        if (items.length < 100) break;
        if (maxPageStartMs > toMs) break;
      } catch (err) {
        errors.push(`${cat.sport}: ${err instanceof Error ? err.message : String(err)}`);
        break;
      }
    }
  });

  return { events, eventIdMap, expiredSkipped, error: errors[0] };
}

export async function enrichBetPawaZmDetails(
  events: NormalizedBookEvent[],
  eventIdMap: Map<NormalizedBookEvent, string>,
  matcher?: CandidateMatchFn
): Promise<void> {
  const withIds = events
    .filter((ev) => eventIdMap.has(ev))
    .map((ev) => ({ ev, id: eventIdMap.get(ev)! }));

  const prioritized = selectMatchPrioritizedCandidates(
    withIds.map((w) => ({
      ...w,
      sport: w.ev.sport,
      league: w.ev.league,
      home: w.ev.home,
      away: w.ev.away,
      startMs: w.ev.startsAtMs,
    })),
    90,
    matcher
  );

  let consecutiveErrors = 0;
  await mapLimit(prioritized, 6, async ({ ev, id }) => {
    if (consecutiveErrors >= 5) return;
    try {
      const payload = (await fetchJsonWithTimeout(
        `https://www.betpawa.co.zm/api/sportsbook/v4/events/${encodeURIComponent(id)}`,
        { headers: BETPAWA_ZM_HEADERS },
        7_000
      )) as { markets?: BetPawaMarket[] };
      consecutiveErrors = 0;
      if (!Array.isArray(payload?.markets)) return;
      if (!ev.comboOffers) ev.comboOffers = [];
      parseBetPawaMarketsIntoEvent(
        id,
        ev.sport,
        ev.league,
        ev.home,
        ev.away,
        ev.startsAt,
        payload.markets,
        ev.markets,
        ev.comboOffers
      );
    } catch {
      consecutiveErrors += 1;
    }
  });
}

export async function fetchBetPawaZmEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>,
  matcher?: CandidateMatchFn
): Promise<{ events: NormalizedBookEvent[]; expiredSkipped: number; error?: string }> {
  const pre = await fetchBetPawaZmPrelist(fromMs, toMs, nowMs, sportFilter);
  await enrichBetPawaZmDetails(pre.events, pre.eventIdMap, matcher);
  return { events: pre.events, expiredSkipped: pre.expiredSkipped, error: pre.error };
}

// ============================================================================
// 4. BETWAY ZAMBIA (BETBOOK REST API · 8 SPORTS · MULTI-MARKET)
// ============================================================================

interface BetwayUpcomingResponse {
  events?: Array<{
    eventId?: number;
    expectedStartEpoch?: number;
    sportId?: string;
    regionId?: string;
    league?: string;
    homeTeam?: string;
    awayTeam?: string;
    isOutright?: boolean;
    isLive?: boolean;
    isActive?: boolean;
  }>;
  markets?: Array<{
    marketId?: number;
    eventId?: number;
    name?: string;
    displayName?: string;
    isActive?: boolean;
    isSuspended?: boolean;
    handicap?: number | null;
  }>;
  outcomes?: Array<{
    outcomeId?: number;
    marketId?: number;
    name?: string;
    displayName?: string;
    isTradingActive?: boolean;
  }>;
  prices?: Array<{
    outcomeId?: number;
    priceDecimal?: number;
  }>;
}

export async function fetchBetwayZmEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{ events: NormalizedBookEvent[]; expiredSkipped: number; error?: string }> {
  const events: NormalizedBookEvent[] = [];
  let expiredSkipped = 0;
  const errors: string[] = [];

  await mapLimit(BETWAY_ZM_SPORTS, 4, async (cfg) => {
    if (sportFilter && !sportFilter.has(cfg.sport.toLowerCase())) return;
    try {
      const qs = new URLSearchParams({
        sportId: cfg.sportId,
        countryCode: "ZM",
        cultureCode: "en-US",
        take: String(cfg.take),
      });
      for (const mt of cfg.marketTypes) {
        qs.append("marketTypes", mt);
      }
      const url = `https://www.betway.co.zm/sportsapi/br/v1/BetBook/Upcoming/?${qs.toString()}`;
      const payload = (await fetchJsonWithTimeout(url, undefined, 10_000)) as BetwayUpcomingResponse;
      if (!payload || !Array.isArray(payload.events)) return;

      const priceByOutcome = new Map<number, number>();
      for (const p of payload.prices || []) {
        if (p.outcomeId && Number(p.priceDecimal) > 1.01) {
          priceByOutcome.set(p.outcomeId, roundOdds(Number(p.priceDecimal)));
        }
      }

      const outcomesByMarket = new Map<number, Array<{ name: string; odds: number }>>();
      for (const o of payload.outcomes || []) {
        if (!o.marketId || !o.outcomeId || o.isTradingActive === false) continue;
        const price = priceByOutcome.get(o.outcomeId);
        if (!price || price <= 1.01) continue;
        const list = outcomesByMarket.get(o.marketId) || [];
        list.push({ name: String(o.displayName || o.name || "").trim(), odds: price });
        outcomesByMarket.set(o.marketId, list);
      }

      const marketsByEvent = new Map<
        number,
        Array<{ marketId: number; name: string; handicap?: number | null }>
      >();
      for (const mk of payload.markets || []) {
        if (!mk.eventId || !mk.marketId || mk.isActive === false || mk.isSuspended) continue;
        const list = marketsByEvent.get(mk.eventId) || [];
        list.push({
          marketId: mk.marketId,
          name: String(mk.name || mk.displayName || "").trim(),
          handicap: mk.handicap,
        });
        marketsByEvent.set(mk.eventId, list);
      }

      for (const ev of payload.events) {
        if (!ev.eventId || ev.isOutright || ev.isLive || ev.isActive === false) continue;
        if (ev.regionId === "esoccer" || !ev.homeTeam || !ev.awayTeam || !ev.expectedStartEpoch) continue;
        const startMs = Number(ev.expectedStartEpoch) * 1000;
        if (!Number.isFinite(startMs)) continue;
        if (startMs <= nowMs) {
          expiredSkipped += 1;
          continue;
        }
        if (startMs < fromMs || startMs > toMs) continue;

        const home = ev.homeTeam.trim();
        const away = ev.awayTeam.trim();
        const league = String(ev.league || cfg.sport).trim();
        if (isSimulatedOrEsoccer(league, home, away)) continue;

        const evMarketsRaw = marketsByEvent.get(ev.eventId) || [];
        const markets: NormalizedMarketLine[] = [];
        const comboOffers: NormalizedComboOffer[] = [];
        const startIso = new Date(startMs).toISOString();
        const evId = String(ev.eventId);

        for (const mk of evMarketsRaw) {
          const outs = outcomesByMarket.get(mk.marketId) || [];
          if (outs.length < 2) continue;
          const mLow = mk.name.toLowerCase();
          if (/half|quarter|period|inning|corner|card|booking|team(?!s to score)|player|home|away|\bby\b/i.test(mLow)) {
            continue;
          }

          if (
            mLow.includes("win/draw/win") ||
            mLow.includes("match winner") ||
            mLow.includes("head to head") ||
            mLow.includes("money line")
          ) {
            let h = 0;
            let d = 0;
            let a = 0;
            for (const o of outs) {
              const on = o.name.toLowerCase();
              if (on === "draw" || on === "x") d = o.odds;
              else if (teamsMatch(o.name, home) || on === "1" || on === "home") h = o.odds;
              else if (teamsMatch(o.name, away) || on === "2" || on === "away") a = o.odds;
            }
            if ((h <= 1.01 || a <= 1.01) && outs.length === 2 && d === 0) {
              h = outs[0].odds;
              a = outs[1].odds;
            }
            if (h <= 1.01 || a <= 1.01) continue;

            const mOuts: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: h }];
            if (d > 1.01) mOuts.push({ key: "draw", label: "Draw (X)", odds: d });
            mOuts.push({ key: "away", label: "Away (2)", odds: a });
            addMarketLineUnique(markets, { market: "h2h", period: "FT", line: "", outcomes: mOuts });

            if (cfg.sport === "Football") {
              const base = {
                bookmaker: "Betway Zambia",
                eventId: evId,
                sport: cfg.sport,
                home,
                away,
                competition: league,
                startTime: startIso,
                period: "FT" as const,
                family: "RESULT" as const,
                rawMarket: `Betway ZM ${mk.name}`,
              };
              comboOffers.push(
                { ...base, id: `bwzm:${evId}:1`, selection: "1", odds: h, rawSelection: home },
                { ...base, id: `bwzm:${evId}:2`, selection: "2", odds: a, rawSelection: away }
              );
              if (d > 1.01) {
                comboOffers.push({ ...base, id: `bwzm:${evId}:X`, selection: "X", odds: d, rawSelection: "Draw" });
              }
            }
          } else if (cfg.sport === "Football" && mLow.includes("double chance")) {
            for (const o of outs) {
              const on = o.name.toLowerCase();
              let sel: ComboSelection | undefined;
              if (on === "1x" || (on.includes("draw") && teamsMatch(o.name.replace(/draw|or/gi, ""), home))) {
                sel = "1X";
              } else if (on === "x2" || (on.includes("draw") && teamsMatch(o.name.replace(/draw|or/gi, ""), away))) {
                sel = "X2";
              } else if (on === "12" || (!on.includes("draw") && teamsMatch(o.name, home) && teamsMatch(o.name, away))) {
                sel = "12";
              }
              if (sel) {
                comboOffers.push({
                  id: `bwzm:${evId}:DC:${sel}`,
                  bookmaker: "Betway Zambia",
                  eventId: evId,
                  sport: cfg.sport,
                  home,
                  away,
                  competition: league,
                  startTime: startIso,
                  period: "FT",
                  family: "DC",
                  selection: sel,
                  odds: o.odds,
                  rawMarket: `Betway ZM ${mk.name}`,
                  rawSelection: o.name,
                });
              }
            }
          } else if (mLow.includes("both teams to score")) {
            const yesO = outs.find((o) => /^yes$/i.test(o.name));
            const noO = outs.find((o) => /^no$/i.test(o.name));
            if (yesO && noO) {
              addMarketLineUnique(markets, {
                market: "btts",
                period: "FT",
                line: "",
                outcomes: [
                  { key: "yes", label: "BTTS Yes", odds: yesO.odds },
                  { key: "no", label: "BTTS No", odds: noO.odds },
                ],
              });
              if (cfg.sport === "Football") {
                const base = {
                  bookmaker: "Betway Zambia",
                  eventId: evId,
                  sport: cfg.sport,
                  home,
                  away,
                  competition: league,
                  startTime: startIso,
                  period: "FT" as const,
                  family: "BTTS" as const,
                  rawMarket: `Betway ZM ${mk.name}`,
                };
                comboOffers.push(
                  { ...base, id: `bwzm:${evId}:BTTS:YES`, selection: "YES", odds: yesO.odds, rawSelection: "Yes" },
                  { ...base, id: `bwzm:${evId}:BTTS:NO`, selection: "NO", odds: noO.odds, rawSelection: "No" }
                );
              }
            }
          } else if (mLow.includes("draw no bet")) {
            const hO = outs.find((o) => teamsMatch(o.name, home) || o.name === "1");
            const aO = outs.find((o) => teamsMatch(o.name, away) || o.name === "2");
            if (hO && aO) {
              addMarketLineUnique(markets, {
                market: "dnb",
                period: "FT",
                line: "",
                outcomes: [
                  { key: "home_dnb", label: "Home (DNB)", odds: hO.odds },
                  { key: "away_dnb", label: "Away (DNB)", odds: aO.odds },
                ],
              });
              if (cfg.sport === "Football") {
                const base = {
                  bookmaker: "Betway Zambia",
                  eventId: evId,
                  sport: cfg.sport,
                  home,
                  away,
                  competition: league,
                  startTime: startIso,
                  period: "FT" as const,
                  family: "DNB" as const,
                  rawMarket: `Betway ZM ${mk.name}`,
                };
                comboOffers.push(
                  { ...base, id: `bwzm:${evId}:DNB:1`, selection: "1", odds: hO.odds, rawSelection: hO.name },
                  { ...base, id: `bwzm:${evId}:DNB:2`, selection: "2", odds: aO.odds, rawSelection: aO.name }
                );
              }
            }
          } else if (mLow.includes("total") && mk.handicap !== null && mk.handicap !== undefined) {
            const overO = outs.find((o) => /^over/i.test(o.name));
            const underO = outs.find((o) => /^under/i.test(o.name));
            if (overO && underO && Number.isFinite(Number(mk.handicap))) {
              const lineStr = formatLineNumber(Number(mk.handicap));
              addMarketLineUnique(markets, {
                market: "totals",
                period: "FT",
                line: lineStr,
                outcomes: [
                  { key: "over", label: `Over ${lineStr}`, odds: overO.odds },
                  { key: "under", label: `Under ${lineStr}`, odds: underO.odds },
                ],
              });
            }
          }
        }

        if (markets.length === 0 && comboOffers.length === 0) continue;
        events.push({
          book: "Betway Zambia",
          bookSlug: "betway_zm",
          region: "zambia",
          sport: cfg.sport,
          league,
          home,
          away,
          startsAt: startIso,
          startsAtMs: startMs,
          markets,
          comboOffers,
        });
      }
    } catch (err) {
      errors.push(`${cfg.sport}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  return { events, expiredSkipped, error: errors[0] };
}

// ============================================================================
// 5. FORTEBET UGANDA (11 SPORTS · MATCH-FIRST TWO-PASS · DEEP MARKETS)
// ============================================================================

export interface ForteBetCandidate {
  eventId: string;
  sportId: string;
  sport: string;
  league: string;
  home: string;
  away: string;
  startMs: number;
}

export async function fetchForteBetPrelist(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{
  candidates: ForteBetCandidate[];
  marketList: Record<string, unknown>;
  expiredSkipped: number;
  error?: string;
}> {
  const candidates: ForteBetCandidate[] = [];
  let expiredSkipped = 0;
  try {
    const payload = (await fetchJsonWithTimeout(
      "https://mobile.fortebet.ug/api/web/v1/offer/full-prematch-en",
      undefined,
      10_000
    )) as { data?: Record<string, Record<string, unknown>> };

    const data = payload?.data || {};
    const sportsMap = data.sport || {};
    const categoriesMap = data.category || {};
    const tournamentsMap = data.tournament || {};
    const competitorsMap = data.competitors || {};
    const marketList = (data.market_list || {}) as Record<string, unknown>;

    for (const [id, raw] of Object.entries(data.event || {})) {
      const ev = raw as { tournamentId?: unknown; competitors?: unknown[]; startTs?: string };
      const tourn = (tournamentsMap[String(ev.tournamentId)] || {}) as { name?: string; categoryId?: unknown };
      const cat = (categoriesMap[String(tourn.categoryId)] || {}) as { name?: string; sportId?: unknown };
      const sportObj = (sportsMap[String(cat.sportId)] || {}) as { name?: string };
      const sport = normalizeSportAlias(String(sportObj.name || ""));
      if (sportFilter && !sportFilter.has(sport.toLowerCase())) continue;

      const compIds = Array.isArray(ev.competitors) ? ev.competitors : [];
      const home = String(((competitorsMap[String(compIds[0])] || {}) as { name?: string }).name || "").trim();
      const away = String(((competitorsMap[String(compIds[1])] || {}) as { name?: string }).name || "").trim();
      if (!home || !away || !ev.startTs) continue;
      const startMs = Date.parse(ev.startTs);
      if (!Number.isFinite(startMs)) continue;
      if (startMs <= nowMs) {
        expiredSkipped += 1;
        continue;
      }
      if (startMs < fromMs || startMs > toMs) continue;
      const league = String(tourn.name || cat.name || sport);
      if (isSimulatedOrEsoccer(league, home, away)) continue;

      candidates.push({
        eventId: id,
        sportId: String(cat.sportId || ""),
        sport,
        league,
        home,
        away,
        startMs,
      });
    }

    return { candidates, marketList, expiredSkipped };
  } catch (err) {
    return {
      candidates,
      marketList: {},
      expiredSkipped,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchForteBetDetails(
  candidates: ForteBetCandidate[],
  marketList: Record<string, unknown>,
  matcher?: CandidateMatchFn
): Promise<NormalizedBookEvent[]> {
  const events: NormalizedBookEvent[] = [];
  const bounded = selectMatchPrioritizedCandidates(candidates, 120, matcher);
  let consecutiveErrors = 0;

  await mapLimit(bounded, 8, async (cand) => {
    if (consecutiveErrors >= 5) return;
    try {
      const detail = (await fetchJsonWithTimeout(
        `https://mobile.fortebet.ug/api/web/v1/offer/event_detail?offerMode=prematch&lang=en&id_event=${encodeURIComponent(
          cand.eventId
        )}`,
        undefined,
        7_000
      )) as {
        data?: {
          markets?: Record<
            string,
            { marketId?: unknown; specifiers?: string; odds?: Record<string, { locked?: number; outcomeId?: unknown; odds?: number }> }
          >;
        };
      };
      consecutiveErrors = 0;

      const defs = (marketList[cand.sportId] || {}) as Record<
        string,
        { name?: string; template?: string; outcome?: Record<string, { name?: string; short?: string }> }
      >;
      const markets: NormalizedMarketLine[] = [];
      const comboOffers: NormalizedComboOffer[] = [];
      const startsAt = new Date(cand.startMs).toISOString();

      for (const [mObjId, mk] of Object.entries(detail?.data?.markets || {})) {
        const def = defs[String(mk.marketId)] || {};
        const rawName = String(def.name || "").replace(/\s+/g, " ").trim();
        const lowName = rawName.toLowerCase();
        const specStr = String(mk.specifiers || "");
        const specMatch = specStr.match(/total=([0-9.]+)/);
        const totalLine = specMatch ? Number.parseFloat(specMatch[1]) : undefined;
        const period: MarketPeriod = /1st half|first half/i.test(lowName) ? "H1" : "FT";

        if (/2nd half|quarter|period\b|corner|card|team|exact|correct|margin/i.test(lowName)) {
          continue;
        }

        const openOdds = Object.values(mk.odds || {}).filter(
          (o) => Number(o.locked ?? 0) === 0 && Number(o.odds) > 1.01
        );
        if (!openOdds.length) continue;

        if (
          rawName === "Full Time Result" ||
          rawName === "1st Half Result" ||
          /^(match winner|1st half winner|winner|moneyline)/i.test(lowName)
        ) {
          let h = 0;
          let d = 0;
          let a = 0;
          for (const o of openOdds) {
            const label = String(
              def.outcome?.[String(o.outcomeId)]?.short ||
                def.outcome?.[String(o.outcomeId)]?.name ||
                ""
            ).trim();
            const price = roundOdds(Number(o.odds));
            if (label === "1" || label === cand.home) h = price;
            else if (label === "X" || /^draw$/i.test(label)) d = price;
            else if (label === "2" || label === cand.away) a = price;
            else if (cand.sport === "Football" && (label === "1X" || label === "12" || label === "X2")) {
              comboOffers.push({
                id: `forte:${cand.eventId}:${mObjId}:DC:${label}`,
                bookmaker: "ForteBet",
                eventId: cand.eventId,
                sport: cand.sport,
                home: cand.home,
                away: cand.away,
                competition: cand.league,
                startTime: startsAt,
                period,
                family: "DC",
                selection: label as ComboSelection,
                odds: price,
                rawMarket: `ForteBet ${rawName}`,
                rawSelection: label,
              });
            }
          }
          if (h > 1.01 && a > 1.01) {
            const outs: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: h }];
            if (d > 1.01) outs.push({ key: "draw", label: "Draw (X)", odds: d });
            outs.push({ key: "away", label: "Away (2)", odds: a });
            addMarketLineUnique(markets, { market: "h2h", period, line: "", outcomes: outs });

            if (cand.sport === "Football") {
              const base = {
                bookmaker: "ForteBet",
                eventId: cand.eventId,
                sport: cand.sport,
                home: cand.home,
                away: cand.away,
                competition: cand.league,
                startTime: startsAt,
                period,
                family: "RESULT" as const,
                rawMarket: `ForteBet ${rawName}`,
              };
              comboOffers.push(
                { ...base, id: `forte:${cand.eventId}:${mObjId}:1`, selection: "1", odds: h, rawSelection: "1" },
                { ...base, id: `forte:${cand.eventId}:${mObjId}:2`, selection: "2", odds: a, rawSelection: "2" }
              );
              if (d > 1.01) {
                comboOffers.push({ ...base, id: `forte:${cand.eventId}:${mObjId}:X`, selection: "X", odds: d, rawSelection: "X" });
              }
            }
          }
        } else if (
          totalLine !== undefined &&
          /^(match goals|1st half goals|match points|1st half points|match sets|match games)/i.test(lowName)
        ) {
          let over = 0;
          let under = 0;
          for (const o of openOdds) {
            const label = String(
              def.outcome?.[String(o.outcomeId)]?.short ||
                def.outcome?.[String(o.outcomeId)]?.name ||
                ""
            ).toLowerCase();
            const price = roundOdds(Number(o.odds));
            if (label.includes("over")) over = price;
            if (label.includes("under")) under = price;
          }
          if (over > 1.01 && under > 1.01) {
            const lineStr = formatLineNumber(totalLine);
            addMarketLineUnique(markets, {
              market: "totals",
              period,
              line: lineStr,
              outcomes: [
                { key: "over", label: `Over ${lineStr}`, odds: over },
                { key: "under", label: `Under ${lineStr}`, odds: under },
              ],
            });
            if (cand.sport === "Football") {
              const base = {
                bookmaker: "ForteBet",
                eventId: cand.eventId,
                sport: cand.sport,
                home: cand.home,
                away: cand.away,
                competition: cand.league,
                startTime: startsAt,
                period,
                family: "TOTAL" as const,
                line: totalLine,
                rawMarket: `ForteBet ${rawName}`,
              };
              comboOffers.push(
                { ...base, id: `forte:${cand.eventId}:${mObjId}:O`, selection: "OVER", odds: over, rawSelection: `Over ${lineStr}` },
                { ...base, id: `forte:${cand.eventId}:${mObjId}:U`, selection: "UNDER", odds: under, rawSelection: `Under ${lineStr}` }
              );
            }
          }
        } else if (rawName === "Both Teams to Score") {
          let yesOdds = 0;
          let noOdds = 0;
          for (const o of openOdds) {
            const label = String(
              def.outcome?.[String(o.outcomeId)]?.short ||
                def.outcome?.[String(o.outcomeId)]?.name ||
                ""
            ).toLowerCase();
            const price = roundOdds(Number(o.odds));
            if (label === "yes") yesOdds = price;
            if (label === "no") noOdds = price;
          }
          if (yesOdds > 1.01 && noOdds > 1.01) {
            addMarketLineUnique(markets, {
              market: "btts",
              period: "FT",
              line: "",
              outcomes: [
                { key: "yes", label: "BTTS Yes", odds: yesOdds },
                { key: "no", label: "BTTS No", odds: noOdds },
              ],
            });
            if (cand.sport === "Football") {
              const base = {
                bookmaker: "ForteBet",
                eventId: cand.eventId,
                sport: cand.sport,
                home: cand.home,
                away: cand.away,
                competition: cand.league,
                startTime: startsAt,
                period: "FT" as const,
                family: "BTTS" as const,
                rawMarket: "ForteBet Both Teams to Score",
              };
              comboOffers.push(
                { ...base, id: `forte:${cand.eventId}:${mObjId}:BTTS:yes`, selection: "YES", odds: yesOdds, rawSelection: "yes" },
                { ...base, id: `forte:${cand.eventId}:${mObjId}:BTTS:no`, selection: "NO", odds: noOdds, rawSelection: "no" }
              );
            }
          }
        } else if (rawName === "Draw no Bet") {
          let hOdds = 0;
          let aOdds = 0;
          for (const o of openOdds) {
            const label = String(
              def.outcome?.[String(o.outcomeId)]?.short ||
                def.outcome?.[String(o.outcomeId)]?.name ||
                ""
            ).trim();
            const price = roundOdds(Number(o.odds));
            if (label === "1" || label === cand.home) hOdds = price;
            else if (label === "2" || label === cand.away) aOdds = price;
          }
          if (hOdds > 1.01 && aOdds > 1.01) {
            addMarketLineUnique(markets, {
              market: "dnb",
              period: "FT",
              line: "",
              outcomes: [
                { key: "home_dnb", label: "Home (DNB)", odds: hOdds },
                { key: "away_dnb", label: "Away (DNB)", odds: aOdds },
              ],
            });
            if (cand.sport === "Football") {
              const base = {
                bookmaker: "ForteBet",
                eventId: cand.eventId,
                sport: cand.sport,
                home: cand.home,
                away: cand.away,
                competition: cand.league,
                startTime: startsAt,
                period: "FT" as const,
                family: "DNB" as const,
                rawMarket: "ForteBet Draw no Bet",
              };
              comboOffers.push(
                { ...base, id: `forte:${cand.eventId}:${mObjId}:DNB:1`, selection: "1", odds: hOdds, rawSelection: "1" },
                { ...base, id: `forte:${cand.eventId}:${mObjId}:DNB:2`, selection: "2", odds: aOdds, rawSelection: "2" }
              );
            }
          }
        } else if (
          /asian handicap/i.test(lowName) &&
          !specStr.includes(":") &&
          openOdds.length === 2
        ) {
          const hcpMatch = specStr.match(/hcp=([+-]?[0-9.]+)/);
          if (!hcpMatch) continue;
          const hLine = Number.parseFloat(hcpMatch[1]);
          if (!Number.isFinite(hLine)) continue;
          let hOdds = 0;
          let aOdds = 0;
          for (const o of openOdds) {
            const label = String(
              def.outcome?.[String(o.outcomeId)]?.short ||
                def.outcome?.[String(o.outcomeId)]?.name ||
                ""
            ).trim();
            const price = roundOdds(Number(o.odds));
            if (label === "1" || label.startsWith("1 ") || label === cand.home) hOdds = price;
            else if (label === "2" || label.startsWith("2 ") || label === cand.away) aOdds = price;
          }
          if (hOdds > 1.01 && aOdds > 1.01) {
            const aLine = hLine === 0 ? 0 : -hLine;
            addMarketLineUnique(markets, {
              market: "spreads",
              period,
              line: formatLineNumber(hLine),
              outcomes: [
                { key: "home_ah", label: `Home AH ${formatSignedLine(hLine)}`, odds: hOdds },
                { key: "away_ah", label: `Away AH ${formatSignedLine(aLine)}`, odds: aOdds },
              ],
            });
          }
        }
      }

      if (markets.length > 0 || comboOffers.length > 0) {
        events.push({
          book: "ForteBet",
          bookSlug: "fortebet",
          region: "global",
          sport: cand.sport,
          league: cand.league,
          home: cand.home,
          away: cand.away,
          startsAt,
          startsAtMs: cand.startMs,
          markets,
          comboOffers,
        });
      }
    } catch {
      consecutiveErrors += 1;
    }
  });

  return events;
}

export async function fetchForteBetEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>,
  matcher?: CandidateMatchFn
): Promise<{ events: NormalizedBookEvent[]; expiredSkipped: number; error?: string }> {
  const pre = await fetchForteBetPrelist(fromMs, toMs, nowMs, sportFilter);
  if (pre.error && pre.candidates.length === 0) {
    return { events: [], expiredSkipped: pre.expiredSkipped, error: pre.error };
  }
  const events = await fetchForteBetDetails(pre.candidates, pre.marketList, matcher);
  return { events, expiredSkipped: pre.expiredSkipped, error: pre.error };
}

// ============================================================================
// 6. MELBET (MULTI-SPORT count=1000 · GE FULL MARKETS · MATCH-FIRST)
// ============================================================================

export interface MelbetCandidate {
  id: string;
  sport: string;
  league: string;
  home: string;
  away: string;
  startMs: number;
  baselineRows?: MelbetZipRow[];
}

interface MelbetZipRow {
  G?: number;
  T?: number;
  P?: number | null;
  C?: number;
  CV?: string;
}

const MELBET_SPORTS: Array<{ id: number; sport: string }> = [
  { id: 1, sport: "Football" },
  { id: 3, sport: "Basketball" },
  { id: 4, sport: "Tennis" },
  { id: 2, sport: "Ice Hockey" },
  { id: 6, sport: "Volleyball" },
  { id: 10, sport: "Table Tennis" },
  { id: 8, sport: "Handball" },
  { id: 13, sport: "American Football" },
  { id: 66, sport: "Cricket" },
];

function parseMelbetRowsIntoEvent(
  cand: MelbetCandidate,
  rows: MelbetZipRow[]
): NormalizedBookEvent | null {
  if (!rows.length) return null;
  const { sport, home, away, league, startMs, id: evId } = cand;
  const startsAt = new Date(startMs).toISOString();
  const markets: NormalizedMarketLine[] = [];
  const comboOffers: NormalizedComboOffer[] = [];

  // Group 1: Main 1X2 / 2-Way Result
  const g1 = rows.filter((r) => r.G === 1 && (r.P === undefined || r.P === null));
  const t1 = g1.find((r) => r.T === 1 && Number(r.CV ?? r.C) > 1.01);
  const t2 = g1.find((r) => r.T === 2 && Number(r.CV ?? r.C) > 1.01);
  const t3 = g1.find((r) => r.T === 3 && Number(r.CV ?? r.C) > 1.01);
  if (t1 && t3) {
    const hOdds = roundOdds(Number(t1.CV ?? t1.C));
    const dOdds = t2 ? roundOdds(Number(t2.CV ?? t2.C)) : 0;
    const aOdds = roundOdds(Number(t3.CV ?? t3.C));
    const outs: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: hOdds }];
    if (dOdds > 1.01) outs.push({ key: "draw", label: "Draw (X)", odds: dOdds });
    outs.push({ key: "away", label: "Away (2)", odds: aOdds });
    addMarketLineUnique(markets, { market: "h2h", period: "FT", line: "", outcomes: outs });

    if (sport === "Football") {
      const base = {
        bookmaker: "Melbet",
        eventId: evId,
        sport,
        home,
        away,
        competition: league,
        startTime: startsAt,
        period: "FT" as const,
        family: "RESULT" as const,
        rawMarket: "Melbet G1 1X2",
      };
      comboOffers.push(
        { ...base, id: `mel:${evId}:1`, selection: "1", odds: hOdds, rawSelection: "1" },
        { ...base, id: `mel:${evId}:2`, selection: "2", odds: aOdds, rawSelection: "2" }
      );
      if (dOdds > 1.01) {
        comboOffers.push({ ...base, id: `mel:${evId}:X`, selection: "X", odds: dOdds, rawSelection: "X" });
      }
    }
  } else if (t1 && t2 && !t3) {
    const hOdds = roundOdds(Number(t1.CV ?? t1.C));
    const aOdds = roundOdds(Number(t2.CV ?? t2.C));
    addMarketLineUnique(markets, {
      market: "h2h",
      period: "FT",
      line: "",
      outcomes: [
        { key: "home", label: "Home (1)", odds: hOdds },
        { key: "away", label: "Away (2)", odds: aOdds },
      ],
    });
  }

  // Group 101: 2-Way Winner Including Overtime (Basketball, Ice Hockey, etc.)
  if (!markets.some((m) => m.market === "h2h" && m.outcomes.length === 2)) {
    const g101 = rows.filter((r) => r.G === 101 && (r.P === undefined || r.P === null));
    const o1 = g101.find((r) => r.T === 401 && Number(r.CV ?? r.C) > 1.01);
    const o2 = g101.find((r) => r.T === 402 && Number(r.CV ?? r.C) > 1.01);
    if (o1 && o2) {
      addMarketLineUnique(markets, {
        market: "h2h",
        period: "FT",
        line: "",
        outcomes: [
          { key: "home", label: "Home (1)", odds: roundOdds(Number(o1.CV ?? o1.C)) },
          { key: "away", label: "Away (2)", odds: roundOdds(Number(o2.CV ?? o2.C)) },
        ],
      });
    }
  }

  // Group 8: Double Chance (Football combos)
  if (sport === "Football") {
    for (const r of rows.filter((x) => x.G === 8 && Number(x.CV ?? x.C) > 1.01)) {
      const sel: ComboSelection | undefined =
        r.T === 4 ? "1X" : r.T === 5 ? "12" : r.T === 6 ? "X2" : undefined;
      if (sel) {
        comboOffers.push({
          id: `mel:${evId}:DC:${sel}`,
          bookmaker: "Melbet",
          eventId: evId,
          sport,
          home,
          away,
          competition: league,
          startTime: startsAt,
          period: "FT",
          family: "DC",
          selection: sel,
          odds: roundOdds(Number(r.CV ?? r.C)),
          rawMarket: "Melbet G8 Double Chance",
          rawSelection: sel,
        });
      }
    }
  }

  // Group 2: Asian Handicap / Point Spread across ALL sports (T=7 Home P, T=8 Away -P)
  const hcpHome = new Map<number, number>();
  const hcpAway = new Map<number, number>();
  for (const r of rows.filter((x) => x.G === 2 && Number(x.CV ?? x.C) > 1.01)) {
    const line = r.P === undefined || r.P === null ? 0 : Number(r.P);
    if (!Number.isFinite(line)) continue;
    const odds = roundOdds(Number(r.CV ?? r.C));
    if (r.T === 7) hcpHome.set(line, odds);
    if (r.T === 8) hcpAway.set(line, odds);
  }
  for (const [hLine, hOdds] of hcpHome) {
    const expectedAwayLine = hLine === 0 ? 0 : -hLine;
    const aOdds = hcpAway.get(expectedAwayLine);
    if (!aOdds) continue;
    addMarketLineUnique(markets, {
      market: "spreads",
      period: "FT",
      line: formatLineNumber(hLine),
      outcomes: [
        { key: "home_ah", label: `Home AH ${formatSignedLine(hLine)}`, odds: hOdds },
        { key: "away_ah", label: `Away AH ${formatSignedLine(expectedAwayLine)}`, odds: aOdds },
      ],
    });
    if (sport === "Football") {
      const base = {
        bookmaker: "Melbet",
        eventId: evId,
        sport,
        home,
        away,
        competition: league,
        startTime: startsAt,
        period: "FT" as const,
        family: "AH" as const,
        rawMarket: "Melbet G2 Handicap",
      };
      comboOffers.push(
        { ...base, id: `mel:${evId}:AH:1:${hLine}`, selection: "1", line: hLine, odds: hOdds, rawSelection: `1 ${hLine}` },
        { ...base, id: `mel:${evId}:AH:2:${expectedAwayLine}`, selection: "2", line: expectedAwayLine, odds: aOdds, rawSelection: `2 ${expectedAwayLine}` }
      );
    }
  }

  // Group 17: Totals across ALL sports (T=9 Over, T=10 Under)
  const totalsByLine = new Map<number, { over?: number; under?: number }>();
  for (const r of rows.filter((x) => x.G === 17 && x.P !== undefined && x.P !== null && Number(x.CV ?? x.C) > 1.01)) {
    const ln = Number(r.P);
    if (!Number.isFinite(ln)) continue;
    const cur = totalsByLine.get(ln) || {};
    if (r.T === 9) cur.over = roundOdds(Number(r.CV ?? r.C));
    if (r.T === 10) cur.under = roundOdds(Number(r.CV ?? r.C));
    totalsByLine.set(ln, cur);
  }
  for (const [ln, vals] of totalsByLine) {
    if (vals.over && vals.under) {
      const lnStr = formatLineNumber(ln);
      addMarketLineUnique(markets, {
        market: "totals",
        period: "FT",
        line: lnStr,
        outcomes: [
          { key: "over", label: `Over ${lnStr}`, odds: vals.over },
          { key: "under", label: `Under ${lnStr}`, odds: vals.under },
        ],
      });
      if (sport === "Football") {
        comboOffers.push(
          {
            id: `mel:${evId}:O:${lnStr}`,
            bookmaker: "Melbet",
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startsAt,
            period: "FT",
            family: "TOTAL",
            selection: "OVER",
            line: ln,
            odds: vals.over,
            rawMarket: "Melbet G17 Total",
            rawSelection: `Over ${lnStr}`,
          },
          {
            id: `mel:${evId}:U:${lnStr}`,
            bookmaker: "Melbet",
            eventId: evId,
            sport,
            home,
            away,
            competition: league,
            startTime: startsAt,
            period: "FT",
            family: "TOTAL",
            selection: "UNDER",
            line: ln,
            odds: vals.under,
            rawMarket: "Melbet G17 Total",
            rawSelection: `Under ${lnStr}`,
          }
        );
      }
    }
  }

  // Group 19: BTTS (T=180 Yes, T=181 No; MUST have P null/undefined to skip G19 P=2 compound rows!)
  const bttsRows = rows.filter(
    (x) => x.G === 19 && (x.P === undefined || x.P === null) && Number(x.CV ?? x.C) > 1.01
  );
  const bttsYes = bttsRows.find((r) => r.T === 180);
  const bttsNo = bttsRows.find((r) => r.T === 181);
  if (bttsYes && bttsNo) {
    const yOdds = roundOdds(Number(bttsYes.CV ?? bttsYes.C));
    const nOdds = roundOdds(Number(bttsNo.CV ?? bttsNo.C));
    addMarketLineUnique(markets, {
      market: "btts",
      period: "FT",
      line: "",
      outcomes: [
        { key: "yes", label: "BTTS Yes", odds: yOdds },
        { key: "no", label: "BTTS No", odds: nOdds },
      ],
    });
    if (sport === "Football") {
      const base = {
        bookmaker: "Melbet",
        eventId: evId,
        sport,
        home,
        away,
        competition: league,
        startTime: startsAt,
        period: "FT" as const,
        family: "BTTS" as const,
        rawMarket: "Melbet G19 BTTS",
      };
      comboOffers.push(
        { ...base, id: `mel:${evId}:BTTS:YES`, selection: "YES", odds: yOdds, rawSelection: "YES" },
        { ...base, id: `mel:${evId}:BTTS:NO`, selection: "NO", odds: nOdds, rawSelection: "NO" }
      );
    }
  }

  if (markets.length === 0 && comboOffers.length === 0) return null;
  return {
    book: "Melbet",
    bookSlug: "melbet",
    region: "global",
    sport,
    league,
    home,
    away,
    startsAt,
    startsAtMs: startMs,
    markets,
    comboOffers,
  };
}

export async function fetchMelbetPrelist(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{ candidates: MelbetCandidate[]; expiredSkipped: number; error?: string }> {
  const candidates: MelbetCandidate[] = [];
  let expiredSkipped = 0;
  const errors: string[] = [];
  const seenIds = new Set<string>();

  try {
    const tsFrom = Math.floor(Math.max(fromMs, nowMs) / 1000);
    const tsTo = Math.floor(toMs / 1000);
    const activeSports = MELBET_SPORTS.filter(
      (s) => !sportFilter || sportFilter.has(s.sport.toLowerCase())
    );
    const targetParams = activeSports.length > 0 ? activeSports.map((s) => `&sports=${s.id}`) : [""];

    await mapLimit(targetParams, 4, async (sportParam) => {
      try {
        const listUrl = `https://melbet.mobi/service-api/LineFeed/Asia/AsiaGetGames?lng=en${sportParam}&count=1000&tsFrom=${tsFrom}&tsTo=${tsTo}`;
        const listPayload = (await fetchJsonWithTimeout(listUrl, undefined, 10_000)) as {
          Value?: Array<{
            I?: number;
            SN?: string;
            O1?: string;
            O2?: string;
            TN?: string;
            S?: number;
            E?: MelbetZipRow[];
          }>;
        };

        const games = Array.isArray(listPayload?.Value) ? listPayload.Value : [];
        for (const g of games) {
          if (!g.I || !g.O1 || !g.O2 || !g.S) continue;
          const idStr = String(g.I);
          if (seenIds.has(idStr)) continue;
          seenIds.add(idStr);

          const startMs = g.S * 1000;
          if (startMs <= nowMs) {
            expiredSkipped += 1;
            continue;
          }
          if (startMs < fromMs || startMs > toMs) continue;
          const sport = normalizeSportAlias(g.SN || "");
          if (sportFilter && !sportFilter.has(sport.toLowerCase())) continue;
          const league = String(g.TN || sport);
          if (isSimulatedOrEsoccer(league, g.O1, g.O2)) continue;
          candidates.push({
            id: idStr,
            sport,
            league,
            home: g.O1.trim(),
            away: g.O2.trim(),
            startMs,
            baselineRows: Array.isArray(g.E) && g.E.length > 0 ? g.E : undefined,
          });
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    });

    return {
      candidates,
      expiredSkipped,
      error: candidates.length === 0 && errors.length > 0 ? errors[0] : undefined,
    };
  } catch (err) {
    return {
      candidates,
      expiredSkipped,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchMelbetDetails(
  candidates: MelbetCandidate[],
  matcher?: CandidateMatchFn
): Promise<NormalizedBookEvent[]> {
  const eventsById = new Map<string, NormalizedBookEvent>();
  const bounded = selectMatchPrioritizedCandidates(candidates, 150, matcher);
  let consecutiveMelbetErrors = 0;

  await mapLimit(bounded, 8, async (cand) => {
    if (consecutiveMelbetErrors >= 5) return;
    try {
      const gz = (await fetchJsonWithTimeout(
        `https://melbet.mobi/service-api/LineFeed/GetGameZip?lng=en&id=${encodeURIComponent(
          cand.id
        )}&isSubGames=true&GroupEvents=true&allMarkets=true`,
        undefined,
        7_500
      )) as {
        Value?: {
          E?: MelbetZipRow[];
          GE?: Array<{ G?: number; E?: MelbetZipRow[][] | MelbetZipRow[] }>;
        };
      };
      consecutiveMelbetErrors = 0;

      const flatGeRows: MelbetZipRow[] = [];
      for (const grp of gz?.Value?.GE || []) {
        const inner = grp?.E;
        if (!Array.isArray(inner)) continue;
        for (const item of inner) {
          if (Array.isArray(item)) {
            for (const sub of item) {
              if (sub && typeof sub === "object") flatGeRows.push(sub);
            }
          } else if (item && typeof item === "object") {
            flatGeRows.push(item);
          }
        }
      }
      const baseRows = Array.isArray(gz?.Value?.E) ? gz.Value.E : cand.baselineRows || [];
      const rows = flatGeRows.length > 0 ? flatGeRows : baseRows;
      const ev = parseMelbetRowsIntoEvent(cand, rows);
      if (ev) eventsById.set(cand.id, ev);
    } catch {
      consecutiveMelbetErrors += 1;
    }
  });

  // Preserve full Pass-1 coverage for any remaining in-range candidates that already carry AsiaGetGames E odds
  for (const cand of candidates) {
    if (eventsById.has(cand.id) || !cand.baselineRows?.length) continue;
    const ev = parseMelbetRowsIntoEvent(cand, cand.baselineRows);
    if (ev) eventsById.set(cand.id, ev);
  }

  return Array.from(eventsById.values());
}

export async function fetchMelbetEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>,
  matcher?: CandidateMatchFn
): Promise<{ events: NormalizedBookEvent[]; expiredSkipped: number; error?: string }> {
  const pre = await fetchMelbetPrelist(fromMs, toMs, nowMs, sportFilter);
  if (pre.error && pre.candidates.length === 0) {
    return { events: [], expiredSkipped: pre.expiredSkipped, error: pre.error };
  }
  const events = await fetchMelbetDetails(pre.candidates, matcher);
  return { events, expiredSkipped: pre.expiredSkipped, error: pre.error };
}

// ============================================================================
// 7. 1WIN REAL-TIME GATEWAY + ENGINE.IO WEBSOCKET COLLECTOR (MATCH-FIRST)
// ============================================================================

export interface OneWinDiscoveredMatch {
  id: string;
  sport: string;
  league: string;
  home: string;
  away: string;
  startMs: number;
}

async function collectOneWinWsOdds(
  matchIds: string[],
  timeoutMs = 6_000
): Promise<Map<string, Array<{ name?: string; oddsList?: Array<{ name?: string; outcome?: string; cf?: number; status?: number }> }>>> {
  const output = new Map<
    string,
    Array<{ name?: string; oddsList?: Array<{ name?: string; outcome?: string; cf?: number; status?: number }> }>
  >();
  if (!matchIds.length || typeof globalThis.WebSocket !== "function") return output;

  await new Promise<void>((resolve) => {
    const ws = new globalThis.WebSocket(
      "wss://api-gateway.top-parser.com/push-server-v2/?Language=en-001&externalPartnerId=44ba10e5-7df2-47ab-a44d-dc93803c7a6e&EIO=4&transport=websocket"
    );
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      resolve();
    }, timeoutMs);

    ws.onerror = () => {
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      resolve();
    };
    ws.onclose = () => {
      clearTimeout(timer);
      resolve();
    };

    ws.onmessage = (ev) => {
      const msg = String(ev.data ?? "");
      if (msg === "2") {
        ws.send("3");
        return;
      }
      if (msg.startsWith("0")) {
        ws.send("40");
        return;
      }
      if (msg.startsWith("40")) {
        for (let i = 0; i < matchIds.length; i += 25) {
          const batch = matchIds.slice(i, i + 25);
          ws.send(
            "42" +
              JSON.stringify([
                "subscribe",
                {
                  messageType: "subscribe-match-odds",
                  data: { matchIds: batch, isBaseOddsGroups: false },
                },
              ])
          );
        }
        return;
      }
      if (!msg.startsWith("42")) return;
      try {
        const parsed = JSON.parse(msg.slice(2)) as [
          string,
          { data?: { matchId?: string | number; oddsGroups?: Array<{ name?: string; oddsList?: Array<{ name?: string; outcome?: string; cf?: number; status?: number }> }> } }
        ];
        const data = parsed?.[1]?.data;
        const mId = String(data?.matchId ?? "");
        if (mId && Array.isArray(data?.oddsGroups)) {
          output.set(mId, data.oddsGroups);
          if (output.size >= matchIds.length) {
            clearTimeout(timer);
            try {
              ws.close();
            } catch {}
            resolve();
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };
  });

  return output;
}

export async function fetchOneWinPrelist(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>
): Promise<{
  discovered: OneWinDiscoveredMatch[];
  totalDiscoveredInRange: number;
  expiredSkipped: number;
  error?: string;
}> {
  const discovered: OneWinDiscoveredMatch[] = [];
  let totalDiscoveredInRange = 0;
  let expiredSkipped = 0;

  try {
    const sportsRes = (await fetchJsonWithTimeout(
      "https://api-gateway.top-parser.com/sports/get-many",
      {
        method: "POST",
        headers: ONEWIN_HEADERS,
        body: JSON.stringify({ service: "prematch", excludeSportType: "polybet" }),
      },
      8_000
    )) as { result?: { items?: Array<{ activeMatchesCount?: number; sport?: { id?: number; name?: string; isEsport?: boolean } }> } };

    const activeSports = (sportsRes?.result?.items || [])
      .filter((x) => !x.sport?.isEsport && (x.activeMatchesCount ?? 0) > 0 && x.sport?.id)
      .sort((a, b) => (b.activeMatchesCount ?? 0) - (a.activeMatchesCount ?? 0))
      .map((x) => ({
        id: Number(x.sport!.id),
        sport: normalizeSportAlias(String(x.sport!.name || "")),
        count: Number(x.activeMatchesCount ?? 200),
      }))
      .filter((s) => !sportFilter || sportFilter.has(s.sport.toLowerCase()))
      .slice(0, 20);

    await mapLimit(activeSports, 4, async (s) => {
      try {
        const res = (await fetchJsonWithTimeout(
          "https://api-gateway.top-parser.com/matches/get-many",
          {
            method: "POST",
            headers: ONEWIN_HEADERS,
            body: JSON.stringify({
              service: "prematch",
              sportId: s.id,
              limit: Math.min(1000, Math.max(250, s.count + 25)),
              excludeSportType: "polybet",
            }),
          },
          8_000
        )) as {
          result?: {
            items?: Array<{
              id?: number | string;
              startAt?: number;
              dateOfMatch?: string;
              homeTeam?: { name?: string };
              awayTeam?: { name?: string };
              tournament?: { name?: string };
            }>;
          };
        };

        for (const item of res?.result?.items || []) {
          const id = String(item.id ?? "");
          const home = String(item.homeTeam?.name || "").trim();
          const away = String(item.awayTeam?.name || "").trim();
          if (!id || !home || !away) continue;
          const startMs =
            typeof item.startAt === "number"
              ? item.startAt > 1e12
                ? item.startAt
                : item.startAt * 1000
              : item.dateOfMatch
              ? Date.parse(item.dateOfMatch)
              : Number.NaN;
          if (!Number.isFinite(startMs)) continue;
          if (startMs <= nowMs) {
            expiredSkipped += 1;
            continue;
          }
          if (startMs < fromMs || startMs > toMs) continue;
          const league = String(item.tournament?.name || s.sport);
          if (isSimulatedOrEsoccer(league, home, away)) continue;
          totalDiscoveredInRange += 1;
          discovered.push({ id, sport: s.sport, league, home, away, startMs });
        }
      } catch {
        // Ignore single sport glitch
      }
    });

    return { discovered, totalDiscoveredInRange, expiredSkipped };
  } catch (err) {
    return {
      discovered,
      totalDiscoveredInRange,
      expiredSkipped,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function parseOneWinWsGroups(
  d: OneWinDiscoveredMatch,
  groups: Array<{ name?: string; oddsList?: Array<{ name?: string; outcome?: string; cf?: number; status?: number }> }>
): NormalizedBookEvent | null {
  if (!groups || !groups.length) return null;
  const startsAt = new Date(d.startMs).toISOString();
  const markets: NormalizedMarketLine[] = [];
  const comboOffers: NormalizedComboOffer[] = [];

  for (const g of groups) {
    const gName = String(g.name || "").trim();
    const low = gName.toLowerCase();
    if (
      /corner|card|shot|foul|offside|yellow|red|next goal|last team|first team|exact|correct|odd\/even|even\/odd|2nd half|quarter|\b1st period\b|\b2nd period\b|\b3rd period\b|\b1st set\b|\b2nd set\b|\b3rd set\b|\b4th set\b|\b5th set\b|period\.|set\.|interval|early payout|and both|and total|to win |player|who make|race to|highest scoring|total from|result from/.test(
        low
      )
    ) {
      continue;
    }
    const activeOdds = (g.oddsList || []).filter((o) => Number(o.status ?? 0) === 1 && Number(o.cf) > 1.01);
    if (!activeOdds.length) continue;
    const period: MarketPeriod = /^((1st|first)\s+half)\b/i.test(low) ? "H1" : "FT";

    if (/^(full\s+time\s+result|match\s+winner|winner(\s*\(incl\.?\s*ot\))?|1x2|(1st|first)\s+half\.?\s*(result|winner))$/i.test(low)) {
      const one = activeOdds.find((o) => String(o.outcome).toLowerCase() === "1");
      const cross = activeOdds.find((o) => String(o.outcome).toLowerCase() === "x");
      const two = activeOdds.find((o) => String(o.outcome).toLowerCase() === "2");
      if (one?.cf && two?.cf) {
        const outs: NormalizedMarketLine["outcomes"] = [{ key: "home", label: "Home (1)", odds: roundOdds(one.cf) }];
        if (cross?.cf) outs.push({ key: "draw", label: "Draw (X)", odds: roundOdds(cross.cf) });
        outs.push({ key: "away", label: "Away (2)", odds: roundOdds(two.cf) });
        addMarketLineUnique(markets, { market: "h2h", period, line: "", outcomes: outs });

        if (d.sport === "Football") {
          const base = {
            bookmaker: "1win",
            eventId: d.id,
            sport: d.sport,
            home: d.home,
            away: d.away,
            competition: d.league,
            startTime: startsAt,
            period,
            family: "RESULT" as const,
            rawMarket: `1win ${gName}`,
          };
          comboOffers.push(
            { ...base, id: `1w:${d.id}:${period}:1`, selection: "1", odds: roundOdds(one.cf), rawSelection: "1" },
            { ...base, id: `1w:${d.id}:${period}:2`, selection: "2", odds: roundOdds(two.cf), rawSelection: "2" }
          );
          if (cross?.cf) {
            comboOffers.push({ ...base, id: `1w:${d.id}:${period}:X`, selection: "X", odds: roundOdds(cross.cf), rawSelection: "X" });
          }
        }
      }
    } else if (d.sport === "Football" && /^((1st|first)\s+half\.?\s+)?double\s+chance$/i.test(low)) {
      for (const o of activeOdds) {
        const outUpper = String(o.outcome || "").toUpperCase();
        if (outUpper === "1X" || outUpper === "X2" || outUpper === "12") {
          comboOffers.push({
            id: `1w:${d.id}:${period}:DC:${outUpper}`,
            bookmaker: "1win",
            eventId: d.id,
            sport: d.sport,
            home: d.home,
            away: d.away,
            competition: d.league,
            startTime: startsAt,
            period,
            family: "DC",
            selection: outUpper as ComboSelection,
            odds: roundOdds(Number(o.cf)),
            rawMarket: `1win ${gName}`,
            rawSelection: outUpper,
          });
        }
      }
    } else if (/^((1st|first)\s+half\.?\s+)?total(\s*\(incl\.?\s*ot\))?$/i.test(low)) {
      const byLine = new Map<string, { over?: number; under?: number }>();
      for (const o of activeOdds) {
        const outLow = String(o.outcome || "").toLowerCase();
        const m = String(o.name || "").match(/([0-9]+(?:\.[0-9]+)?)/);
        if (!m) continue;
        const lnNum = Number.parseFloat(m[1]);
        if (!Number.isFinite(lnNum)) continue;
        const ln = formatLineNumber(lnNum);
        const cur = byLine.get(ln) || {};
        if (outLow === "over") cur.over = roundOdds(Number(o.cf));
        if (outLow === "under") cur.under = roundOdds(Number(o.cf));
        byLine.set(ln, cur);
      }
      for (const [lnStr, pair] of byLine) {
        if (pair.over && pair.under) {
          const lnNum = Number.parseFloat(lnStr);
          addMarketLineUnique(markets, {
            market: "totals",
            period,
            line: lnStr,
            outcomes: [
              { key: "over", label: `Over ${lnStr}`, odds: pair.over },
              { key: "under", label: `Under ${lnStr}`, odds: pair.under },
            ],
          });
          if (d.sport === "Football") {
            comboOffers.push(
              {
                id: `1w:${d.id}:${period}:O:${lnStr}`,
                bookmaker: "1win",
                eventId: d.id,
                sport: d.sport,
                home: d.home,
                away: d.away,
                competition: d.league,
                startTime: startsAt,
                period,
                family: "TOTAL",
                selection: "OVER",
                line: lnNum,
                odds: pair.over,
                rawMarket: `1win ${gName}`,
                rawSelection: `Over ${lnStr}`,
              },
              {
                id: `1w:${d.id}:${period}:U:${lnStr}`,
                bookmaker: "1win",
                eventId: d.id,
                sport: d.sport,
                home: d.home,
                away: d.away,
                competition: d.league,
                startTime: startsAt,
                period,
                family: "TOTAL",
                selection: "UNDER",
                line: lnNum,
                odds: pair.under,
                rawMarket: `1win ${gName}`,
                rawSelection: `Under ${lnStr}`,
              }
            );
          }
        }
      }
    } else if (/^((1st|first)\s+half\.?\s+)?(asian\s+)?handicap(\s*\(incl\.?\s*ot\))?$/i.test(low)) {
      if (activeOdds.some((o) => String(o.outcome || "").toLowerCase() === "x")) continue;
      const homeLines = new Map<number, number>();
      const awayLines = new Map<number, number>();
      for (const o of activeOdds) {
        const out = String(o.outcome || "").trim();
        const m = String(o.name || "").match(/([+-]?\d+(?:\.\d+)?)\s*\)?\s*$/);
        if ((out === "1" || out === "2") && m) {
          const ln = Number.parseFloat(m[1]);
          const price = roundOdds(Number(o.cf));
          if (out === "1") homeLines.set(ln, price);
          if (out === "2") awayLines.set(ln, price);
          if (d.sport === "Football") {
            comboOffers.push({
              id: `1w:${d.id}:${period}:AH:${out}:${ln}`,
              bookmaker: "1win",
              eventId: d.id,
              sport: d.sport,
              home: d.home,
              away: d.away,
              competition: d.league,
              startTime: startsAt,
              period,
              family: "AH",
              selection: out as ComboSelection,
              line: ln,
              odds: price,
              rawMarket: `1win ${gName}`,
              rawSelection: String(o.name || ""),
            });
          }
        }
      }
      for (const [hLine, hOdds] of homeLines) {
        const expectedAway = hLine === 0 ? 0 : -hLine;
        const aOdds = awayLines.get(expectedAway);
        if (!aOdds) continue;
        addMarketLineUnique(markets, {
          market: "spreads",
          period,
          line: formatLineNumber(hLine),
          outcomes: [
            { key: "home_ah", label: `Home AH ${formatSignedLine(hLine)}`, odds: hOdds },
            { key: "away_ah", label: `Away AH ${formatSignedLine(expectedAway)}`, odds: aOdds },
          ],
        });
      }
    } else if (/^((1st|first)\s+half\.?\s+)?both\s+teams\s+to\s+score$/i.test(low)) {
      let yesOdds = 0;
      let noOdds = 0;
      for (const o of activeOdds) {
        const outLow = String(o.outcome || o.name || "").toLowerCase();
        if (outLow === "yes") yesOdds = roundOdds(Number(o.cf));
        if (outLow === "no") noOdds = roundOdds(Number(o.cf));
      }
      if (yesOdds > 1.01 && noOdds > 1.01) {
        addMarketLineUnique(markets, {
          market: "btts",
          period,
          line: "",
          outcomes: [
            { key: "yes", label: "BTTS Yes", odds: yesOdds },
            { key: "no", label: "BTTS No", odds: noOdds },
          ],
        });
        if (d.sport === "Football") {
          const base = {
            bookmaker: "1win",
            eventId: d.id,
            sport: d.sport,
            home: d.home,
            away: d.away,
            competition: d.league,
            startTime: startsAt,
            period,
            family: "BTTS" as const,
            rawMarket: `1win ${gName}`,
          };
          comboOffers.push(
            { ...base, id: `1w:${d.id}:${period}:BTTS:yes`, selection: "YES", odds: yesOdds, rawSelection: "yes" },
            { ...base, id: `1w:${d.id}:${period}:BTTS:no`, selection: "NO", odds: noOdds, rawSelection: "no" }
          );
        }
      }
    } else if (/^((1st|first)\s+half\.?\s+)?draw\s+no\s+bet$/i.test(low)) {
      const p1 = activeOdds.find((o) => String(o.outcome || "").trim() === "1");
      const p2 = activeOdds.find((o) => String(o.outcome || "").trim() === "2");
      if (p1?.cf && p2?.cf) {
        const hOdds = roundOdds(Number(p1.cf));
        const aOdds = roundOdds(Number(p2.cf));
        addMarketLineUnique(markets, {
          market: "dnb",
          period,
          line: "",
          outcomes: [
            { key: "home_dnb", label: "Home (DNB)", odds: hOdds },
            { key: "away_dnb", label: "Away (DNB)", odds: aOdds },
          ],
        });
        if (d.sport === "Football") {
          const base = {
            bookmaker: "1win",
            eventId: d.id,
            sport: d.sport,
            home: d.home,
            away: d.away,
            competition: d.league,
            startTime: startsAt,
            period,
            family: "DNB" as const,
            rawMarket: `1win ${gName}`,
          };
          comboOffers.push(
            { ...base, id: `1w:${d.id}:${period}:DNB:1`, selection: "1", odds: hOdds, rawSelection: "1" },
            { ...base, id: `1w:${d.id}:${period}:DNB:2`, selection: "2", odds: aOdds, rawSelection: "2" }
          );
        }
      }
    }
  }

  if (markets.length === 0 && comboOffers.length === 0) return null;
  return {
    book: "1win",
    bookSlug: "onewin_rw",
    region: "rwanda",
    sport: d.sport,
    league: d.league,
    home: d.home,
    away: d.away,
    startsAt,
    startsAtMs: d.startMs,
    markets,
    comboOffers,
  };
}

export async function fetchOneWinDetails(
  discovered: OneWinDiscoveredMatch[],
  matcher?: CandidateMatchFn
): Promise<NormalizedBookEvent[]> {
  const events: NormalizedBookEvent[] = [];
  const bounded = selectMatchPrioritizedCandidates(discovered, 180, matcher);
  if (!bounded.length) return events;

  const wsOdds = await collectOneWinWsOdds(
    bounded.map((d) => d.id),
    6_500
  );

  for (const d of bounded) {
    const groups = wsOdds.get(d.id);
    if (!groups) continue;
    const ev = parseOneWinWsGroups(d, groups);
    if (ev) events.push(ev);
  }

  return events;
}

export async function fetchOneWinLiveEvents(
  fromMs: number,
  toMs: number,
  nowMs: number,
  sportFilter?: Set<string>,
  matcher?: CandidateMatchFn
): Promise<{ events: NormalizedBookEvent[]; totalDiscoveredInRange: number; expiredSkipped: number; error?: string }> {
  const pre = await fetchOneWinPrelist(fromMs, toMs, nowMs, sportFilter);
  if (pre.error && pre.discovered.length === 0) {
    return { events: [], totalDiscoveredInRange: 0, expiredSkipped: pre.expiredSkipped, error: pre.error };
  }
  const events = await fetchOneWinDetails(pre.discovered, matcher);
  return {
    events,
    totalDiscoveredInRange: pre.totalDiscoveredInRange,
    expiredSkipped: pre.expiredSkipped,
    error: pre.error,
  };
}

// ============================================================================
// 8. FIRECRAWL MARKDOWN SPORTSBOOK PARSER + OPTIONAL THE ODDS API V4
// ============================================================================

export function parseFirecrawlSportsbookMarkdown(
  markdown: string,
  meta: { book: string; bookSlug: string; region: "zambia" | "rwanda" | "global"; defaultSport?: string },
  fromMs: number,
  toMs: number,
  nowMs: number
): NormalizedBookEvent[] {
  if (!markdown || markdown.trim().length < 20) return [];

  const events: NormalizedBookEvent[] = [];
  const defaultSport = meta.defaultSport || "Football";
  const defaultStartMs = Math.min(toMs, Math.max(fromMs, nowMs + 60 * 60_000));
  const lines = markdown.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const seenEvents = new Set<string>();

  const cleanTeam = (s: string) =>
    s
      .replace(/^\|+|\|+$/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`#]/g, "")
      .trim();

  const extractOddsTokens = (s: string): number[] => {
    const matches = s.match(/(?<![\d.])([1-9]\d?\.\d{2,3})(?![\d.])/g) || [];
    return matches.map((m) => Number.parseFloat(m)).filter((n) => Number.isFinite(n) && n > 1.01 && n <= 50);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Pattern 1: Markdown table or delimited row containing "Team A vs Team B" / "Team A - Team B" + 2 or 3 odds
    const cleanRow = line.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "");
    const matchupMatch = cleanRow.match(/([A-Za-z0-9][A-Za-z0-9 .'-]{2,40}?)\s+(?:vs\.?|v|-)\s+([A-Za-z0-9][A-Za-z0-9 .'-]{2,40})(?:\s|\||$)/i);
    if (matchupMatch) {
      const home = cleanTeam(matchupMatch[1]);
      const away = cleanTeam(matchupMatch[2].split("|")[0]);
      if (home.length >= 2 && away.length >= 2 && !isSimulatedOrEsoccer(defaultSport, home, away)) {
        // Look on current line and next 5 lines for decimal odds
        const windowStr = lines.slice(i, Math.min(lines.length, i + 6)).join(" ");
        const odds = extractOddsTokens(line).length >= 2 ? extractOddsTokens(line) : extractOddsTokens(windowStr);
        if (odds.length >= 2) {
          const dedupKey = `${normalizeTeamName(home)}|${normalizeTeamName(away)}`;
          if (!seenEvents.has(dedupKey)) {
            seenEvents.add(dedupKey);
            const outs: NormalizedMarketLine["outcomes"] =
              odds.length >= 3
                ? [
                    { key: "home", label: "Home (1)", odds: roundOdds(odds[0]) },
                    { key: "draw", label: "Draw (X)", odds: roundOdds(odds[1]) },
                    { key: "away", label: "Away (2)", odds: roundOdds(odds[2]) },
                  ]
                : [
                    { key: "home", label: "Home (1)", odds: roundOdds(odds[0]) },
                    { key: "away", label: "Away (2)", odds: roundOdds(odds[1]) },
                  ];
            events.push({
              book: meta.book,
              bookSlug: meta.bookSlug,
              region: meta.region,
              sport: defaultSport,
              league: `${meta.book} Web`,
              home,
              away,
              startsAt: new Date(defaultStartMs).toISOString(),
              startsAtMs: defaultStartMs,
              markets: [{ market: "h2h", period: "FT", line: "", outcomes: outs }],
            });
          }
        }
      }
      continue;
    }

    // Pattern 2: Stacked block — two adjacent lines with team names followed closely by 2 or 3 decimal odds
    if (i + 2 < lines.length && /^[A-Za-z][A-Za-z0-9 .'-]{2,36}$/.test(cleanTeam(line))) {
      const nextTeam = cleanTeam(lines[i + 1]);
      if (
        /^[A-Za-z][A-Za-z0-9 .'-]{2,36}$/.test(nextTeam) &&
        !/^(home|draw|away|over|under|winner|result|1|x|2)$/i.test(cleanTeam(line)) &&
        !/^(home|draw|away|over|under|winner|result|1|x|2)$/i.test(nextTeam)
      ) {
        const trailing = lines.slice(i + 2, Math.min(lines.length, i + 7)).join(" ");
        const odds = extractOddsTokens(trailing);
        if (odds.length >= 2) {
          const home = cleanTeam(line);
          const away = nextTeam;
          const dedupKey = `${normalizeTeamName(home)}|${normalizeTeamName(away)}`;
          if (!seenEvents.has(dedupKey) && !isSimulatedOrEsoccer(defaultSport, home, away)) {
            seenEvents.add(dedupKey);
            const outs: NormalizedMarketLine["outcomes"] =
              odds.length >= 3
                ? [
                    { key: "home", label: "Home (1)", odds: roundOdds(odds[0]) },
                    { key: "draw", label: "Draw (X)", odds: roundOdds(odds[1]) },
                    { key: "away", label: "Away (2)", odds: roundOdds(odds[2]) },
                  ]
                : [
                    { key: "home", label: "Home (1)", odds: roundOdds(odds[0]) },
                    { key: "away", label: "Away (2)", odds: roundOdds(odds[1]) },
                  ];
            events.push({
              book: meta.book,
              bookSlug: meta.bookSlug,
              region: meta.region,
              sport: defaultSport,
              league: `${meta.book} Web`,
              home,
              away,
              startsAt: new Date(defaultStartMs).toISOString(),
              startsAtMs: defaultStartMs,
              markets: [{ market: "h2h", period: "FT", line: "", outcomes: outs }],
            });
            i += 2;
          }
        }
      }
    }
  }

  return events;
}

export function normalizeOddsApiEvents(
  rawEvents: unknown[],
  fromMs: number,
  toMs: number,
  nowMs: number
): { events: NormalizedBookEvent[]; expiredSkipped: number } {
  const events: NormalizedBookEvent[] = [];
  let expiredSkipped = 0;

  for (const raw of rawEvents) {
    const ev = raw as {
      sport_title?: string;
      sport_key?: string;
      commence_time?: string;
      home_team?: string;
      away_team?: string;
      bookmakers?: Array<{
        key?: string;
        title?: string;
        markets?: Array<{
          key?: string;
          outcomes?: Array<{ name?: string; price?: number; point?: number }>;
        }>;
      }>;
    };
    if (!ev?.commence_time || !ev.home_team || !ev.away_team || !Array.isArray(ev.bookmakers)) continue;
    const startMs = Date.parse(ev.commence_time);
    if (!Number.isFinite(startMs)) continue;
    if (startMs <= nowMs) {
      expiredSkipped += 1;
      continue;
    }
    if (startMs < fromMs || startMs > toMs) continue;

    const sport = normalizeSportAlias(ev.sport_key || ev.sport_title || "Football");

    for (const bm of ev.bookmakers) {
      if (!bm?.title || !Array.isArray(bm.markets)) continue;
      const mks: NormalizedMarketLine[] = [];
      for (const mk of bm.markets) {
        if (mk.key === "h2h" && Array.isArray(mk.outcomes)) {
          const homeO = mk.outcomes.find((o) => teamsMatch(o.name || "", ev.home_team!));
          const awayO = mk.outcomes.find((o) => teamsMatch(o.name || "", ev.away_team!));
          const drawO = mk.outcomes.find((o) => /^(draw|x)$/i.test(String(o.name || "").trim()));
          if (!homeO?.price || !awayO?.price || homeO.price <= 1.01 || awayO.price <= 1.01) continue;
          const outs: NormalizedMarketLine["outcomes"] = [
            { key: "home", label: "Home (1)", odds: roundOdds(homeO.price) },
          ];
          if (drawO?.price && drawO.price > 1.01) {
            outs.push({ key: "draw", label: "Draw (X)", odds: roundOdds(drawO.price) });
          }
          outs.push({ key: "away", label: "Away (2)", odds: roundOdds(awayO.price) });
          addMarketLineUnique(mks, { market: "h2h", period: "FT", line: "", outcomes: outs });
        } else if (mk.key === "totals" && Array.isArray(mk.outcomes)) {
          const overO = mk.outcomes.find((o) => /^over$/i.test(String(o.name || "")) && o.point !== undefined);
          const underO = mk.outcomes.find((o) => /^under$/i.test(String(o.name || "")) && o.point !== undefined);
          if (overO?.price && underO?.price && overO.price > 1.01 && underO.price > 1.01 && overO.point !== undefined) {
            const lineStr = formatLineNumber(overO.point);
            addMarketLineUnique(mks, {
              market: "totals",
              period: "FT",
              line: lineStr,
              outcomes: [
                { key: "over", label: `Over ${lineStr}`, odds: roundOdds(overO.price) },
                { key: "under", label: `Under ${lineStr}`, odds: roundOdds(underO.price) },
              ],
            });
          }
        } else if (mk.key === "spreads" && Array.isArray(mk.outcomes)) {
          const homeO = mk.outcomes.find((o) => teamsMatch(o.name || "", ev.home_team!) && o.point !== undefined);
          const awayO = mk.outcomes.find((o) => teamsMatch(o.name || "", ev.away_team!) && o.point !== undefined);
          if (
            homeO?.price &&
            awayO?.price &&
            homeO.price > 1.01 &&
            awayO.price > 1.01 &&
            homeO.point !== undefined &&
            awayO.point !== undefined &&
            Math.abs(homeO.point + awayO.point) <= 0.001
          ) {
            addMarketLineUnique(mks, {
              market: "spreads",
              period: "FT",
              line: formatLineNumber(homeO.point),
              outcomes: [
                { key: "home_ah", label: `Home AH ${formatSignedLine(homeO.point)}`, odds: roundOdds(homeO.price) },
                { key: "away_ah", label: `Away AH ${formatSignedLine(awayO.point)}`, odds: roundOdds(awayO.price) },
              ],
            });
          }
        }
      }
      if (mks.length > 0) {
        events.push({
          book: bm.title,
          bookSlug: bm.key || bm.title.toLowerCase().replace(/\s+/g, "_"),
          region: "global",
          sport,
          league: ev.sport_title || sport,
          home: ev.home_team,
          away: ev.away_team,
          startsAt: new Date(startMs).toISOString(),
          startsAtMs: startMs,
          markets: mks,
        });
      }
    }
  }

  return { events, expiredSkipped };
}

// ============================================================================
// 9. TOKEN-INDEXED CROSS-BOOK MATCHER + COMBO & STANDARD ENGINE
// ============================================================================

interface MatchedGroup {
  sport: string;
  league: string;
  home: string;
  away: string;
  startsAt: string;
  startsAtMs: number;
  region: "zambia" | "rwanda" | "global";
  entries: Array<{ event: NormalizedBookEvent; reversed: boolean }>;
}

export function orientStandardMarket(mk: NormalizedMarketLine, reversed: boolean): NormalizedMarketLine {
  const period = mk.period || "FT";
  if (!reversed) return mk.period ? mk : { ...mk, period };
  if (mk.market === "h2h") {
    return {
      ...mk,
      period,
      outcomes: mk.outcomes.map((o) =>
        o.key === "home"
          ? { key: "away", label: "Away (2)", odds: o.odds }
          : o.key === "away"
          ? { key: "home", label: "Home (1)", odds: o.odds }
          : o
      ),
    };
  }
  if (mk.market === "dnb") {
    return {
      ...mk,
      period,
      outcomes: mk.outcomes.map((o) =>
        o.key === "home_dnb"
          ? { key: "away_dnb", label: "Away (DNB)", odds: o.odds }
          : o.key === "away_dnb"
          ? { key: "home_dnb", label: "Home (DNB)", odds: o.odds }
          : o
      ),
    };
  }
  if (mk.market === "spreads") {
    const parsedLine = Number.parseFloat(mk.line);
    const flippedLine = Number.isFinite(parsedLine) ? (parsedLine === 0 ? 0 : -parsedLine) : undefined;
    const flippedLineStr = flippedLine !== undefined ? String(flippedLine) : mk.line;
    return {
      ...mk,
      period,
      line: flippedLineStr,
      outcomes: mk.outcomes.map((o) => {
        if (o.key === "home_ah") {
          const ptsMatch = o.label.match(/([+-]?\d+(?:\.\d+)?)\s*$/);
          const pts = ptsMatch ? ptsMatch[1] : "";
          return { key: "away_ah", label: pts ? `Away AH ${pts}` : "Away AH", odds: o.odds };
        }
        if (o.key === "away_ah") {
          const ptsMatch = o.label.match(/([+-]?\d+(?:\.\d+)?)\s*$/);
          const pts = ptsMatch ? ptsMatch[1] : "";
          return { key: "home_ah", label: pts ? `Home AH ${pts}` : "Home AH", odds: o.odds };
        }
        return o;
      }),
    };
  }
  return mk.period ? mk : { ...mk, period };
}

function orientLiveCombo(offer: NormalizedComboOffer, reversed: boolean): NormalizedComboOffer {
  if (!reversed) return offer;
  const map: Partial<Record<ComboSelection, ComboSelection>> = {
    "1": "2",
    "2": "1",
    "1X": "X2",
    X2: "1X",
  };
  return {
    ...offer,
    home: offer.away,
    away: offer.home,
    selection: map[offer.selection] ?? offer.selection,
  };
}

export function matchEventsAndFindArbs(
  bookEvents: NormalizedBookEvent[],
  scannedAt: string
): {
  matchedGroupsCount: number;
  positive: ArbOpportunity[];
  combos: ArbOpportunity[];
  middles: ArbOpportunity[];
  near: ArbOpportunity[];
  nearItems: NearArbItem[];
} {
  const groups: MatchedGroup[] = [];
  const tokenIndex = new Map<string, MatchedGroup[]>();
  const sportFallback = new Map<string, MatchedGroup[]>();

  for (const ev of bookEvents) {
    const tokens = Array.from(new Set([...teamTokens(ev.home), ...teamTokens(ev.away)]));
    let candidateGroups: MatchedGroup[] = [];
    if (tokens.length > 0) {
      const seenGroupSet = new Set<MatchedGroup>();
      for (const tok of tokens) {
        const list = tokenIndex.get(`${ev.sport}|${tok}`);
        if (!list) continue;
        for (const g of list) {
          if (!seenGroupSet.has(g)) {
            seenGroupSet.add(g);
            candidateGroups.push(g);
          }
        }
      }
    } else {
      candidateGroups = sportFallback.get(ev.sport) || [];
    }

    let found: MatchedGroup | undefined;
    let isReversed = false;
    for (const g of candidateGroups) {
      const orient = eventsMatchPair(
        g.home,
        g.away,
        g.league,
        g.startsAtMs,
        ev.home,
        ev.away,
        ev.league,
        ev.startsAtMs
      );
      if (orient) {
        found = g;
        isReversed = orient === "reversed";
        break;
      }
    }

    if (found) {
      if (!found.entries.some((e) => e.event.book === ev.book)) {
        found.entries.push({ event: ev, reversed: isReversed });
      }
    } else {
      const nextGroup: MatchedGroup = {
        sport: ev.sport,
        league: ev.league,
        home: ev.home,
        away: ev.away,
        startsAt: ev.startsAt,
        startsAtMs: ev.startsAtMs,
        region: ev.region,
        entries: [{ event: ev, reversed: false }],
      };
      groups.push(nextGroup);
      for (const tok of tokens) {
        const key = `${ev.sport}|${tok}`;
        const list = tokenIndex.get(key) || [];
        list.push(nextGroup);
        tokenIndex.set(key, list);
      }
      const spList = sportFallback.get(ev.sport) || [];
      spList.push(nextGroup);
      sportFallback.set(ev.sport, spList);
    }
  }

  const multiBookGroups = groups.filter((g) => g.entries.length >= 2);
  const positive: ArbOpportunity[] = [];
  const combos: ArbOpportunity[] = [];
  const middles: ArbOpportunity[] = [];
  const near: ArbOpportunity[] = [];
  const nearItems: NearArbItem[] = [];

  let seq = 1;
  for (const g of multiBookGroups) {
    const bucketMap = new Map<
      string,
      Array<{ book: string; region: "zambia" | "rwanda" | "global"; marketLine: NormalizedMarketLine }>
    >();
    const allComboOffers: NormalizedComboOffer[] = [];

    for (const entry of g.entries) {
      for (const mk of entry.event.markets) {
        const orientedMk = orientStandardMarket(mk, entry.reversed);
        const period = orientedMk.period || "FT";
        const key = `${period}|${orientedMk.market}|${orientedMk.line}|${orientedMk.outcomes.length}`;
        const list = bucketMap.get(key) || [];
        list.push({ book: entry.event.book, region: entry.event.region, marketLine: orientedMk });
        bucketMap.set(key, list);
      }
      if (g.sport === "Football") {
        for (const co of entry.event.comboOffers || []) {
          allComboOffers.push(orientLiveCombo(co, entry.reversed));
        }
      }
    }

    // Standard 2-way / 3-way markets across books (FT and 1H isolated by period)
    for (const offers of bucketMap.values()) {
      if (offers.length < 2) continue;
      const sampleOutcomes = offers[0].marketLine.outcomes;
      const market = offers[0].marketLine.market;
      const period = offers[0].marketLine.period || "FT";
      const line = offers[0].marketLine.line;

      const bestLegs: ArbLeg[] = [];
      let plausible = true;

      for (let i = 0; i < sampleOutcomes.length; i++) {
        const outcomeKey = sampleOutcomes[i].key;
        const outcomeLabel = sampleOutcomes[i].label;
        let bestOdds = 0;
        let bestBook = "";
        let minOutcomeOdds = Number.POSITIVE_INFINITY;
        let maxOutcomeOdds = 0;

        for (const off of offers) {
          const matchOut = off.marketLine.outcomes.find((o) => o.key === outcomeKey);
          if (!matchOut || !Number.isFinite(matchOut.odds) || matchOut.odds <= 1.01) continue;
          if (matchOut.odds < minOutcomeOdds) minOutcomeOdds = matchOut.odds;
          if (matchOut.odds > maxOutcomeOdds) maxOutcomeOdds = matchOut.odds;
          if (matchOut.odds > bestOdds) {
            bestOdds = matchOut.odds;
            bestBook = off.book;
          }
        }

        if (!bestBook || bestOdds <= 1.01) {
          plausible = false;
          break;
        }
        if (maxOutcomeOdds / Math.max(1.01, minOutcomeOdds) > 3.0) {
          plausible = false;
          break;
        }

        bestLegs.push({
          book: bestBook,
          outcome: period === "H1" ? `1H ${outcomeLabel}` : outcomeLabel,
          period,
          odds: bestOdds,
        });
      }

      if (!plausible || bestLegs.length !== sampleOutcomes.length) continue;
      const distinctBooks = Array.from(new Set(bestLegs.map((l) => l.book)));
      if (distinctBooks.length < 2) continue;

      const invSum = bestLegs.reduce((acc, l) => acc + 1 / l.odds, 0);
      const booksumPct = Math.round(invSum * 10000) / 100;
      const arbPct = Math.round((1 / invSum - 1) * 10000) / 100;

      const eventName = `${g.home} vs ${g.away}`;
      const flagReason = detectFlagReason(g.league, eventName, arbPct);
      const tier: ArbTier =
        arbPct > 0
          ? flagReason
            ? "flagged"
            : arbPct < 0.3
            ? "marginal"
            : "credible"
          : "marginal";

      const region: "zambia" | "rwanda" | "global" = offers.some((o) => o.region === "rwanda")
        ? "rwanda"
        : offers.some((o) => o.region === "zambia")
        ? "zambia"
        : "global";

      const baseMarketLabel =
        market === "h2h"
          ? bestLegs.length === 3
            ? "1X2"
            : "Moneyline (2-way)"
          : market === "spreads"
          ? "Asian Handicap"
          : market === "totals"
          ? "Over/Under"
          : market === "btts"
          ? "Both Teams To Score"
          : "Draw No Bet";

      const marketLabel = period === "H1" ? `1st Half ${baseMarketLabel}` : baseMarketLabel;
      const comboTag =
        market === "spreads"
          ? `${marketLabel} (${line})`
          : market === "btts" || market === "dnb" || period === "H1"
          ? marketLabel
          : baseMarketLabel;

      const opp: ArbOpportunity = {
        id: `live-${seq++}`,
        region,
        tier,
        arbPct,
        booksumPct,
        sport: g.sport,
        league: g.league,
        event: eventName,
        startsAt: g.startsAt,
        market: marketLabel,
        line,
        books: distinctBooks,
        legs: bestLegs,
        source: "live",
        isExpired: false,
        scannedAt,
        flagReason,
        comboTag,
        classification: arbPct > 0 ? "VERIFIED_GUARANTEED_ARBITRAGE" : "NEAR_ARB",
      };

      if (arbPct > 0) {
        positive.push(opp);
      } else if (arbPct >= -4.5) {
        near.push(opp);
        const legMap: Record<string, number> = {};
        const bookMap: Record<string, string> = {};
        for (const l of bestLegs) {
          legMap[l.outcome] = l.odds;
          bookMap[l.outcome] = l.book;
        }
        nearItems.push({
          type: opp.market + (opp.line ? ` (${opp.line})` : ""),
          home: g.home,
          away: g.away,
          sport: g.sport,
          when: g.startsAt,
          legs: legMap,
          leg_books: bookMap,
          booksum_pct: booksumPct,
          profit_pct: arbPct,
          books: distinctBooks,
          startsAt: g.startsAt,
          source: "live",
        });
      }
    }

    // Deeper cross-market combos + middles (Football score-state matrix verified)
    if (g.sport === "Football" && allComboOffers.length >= 2) {
      const region: "zambia" | "rwanda" | "global" = g.entries.some((e) => e.event.region === "rwanda")
        ? "rwanda"
        : g.entries.some((e) => e.event.region === "zambia")
        ? "zambia"
        : "global";
      const deep = evaluateLiveComboOffersForEvent(allComboOffers, {
        sport: g.sport,
        league: g.league,
        event: `${g.home} vs ${g.away}`,
        startsAt: g.startsAt,
        scannedAt,
        region,
      });
      for (const c of deep.combos) {
        combos.push(c);
      }
      for (const m of deep.middles) {
        middles.push(m);
      }
    }
  }

  // Merge standard positive arbs + verified combos (deduplicating identical book/market pairs regardless of leg order)
  const mergedPositive = [...positive];
  const seenKeys = new Set(
    positive.map(
      (p) =>
        `${p.event}|${p.books.slice().sort().join(",")}|${p.legs
          .map((l) => l.odds)
          .slice()
          .sort((a, b) => a - b)
          .join(",")}`
    )
  );
  for (const c of combos) {
    const k = `${c.event}|${c.books.slice().sort().join(",")}|${c.legs
      .map((l) => l.odds)
      .slice()
      .sort((a, b) => a - b)
      .join(",")}`;
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      mergedPositive.push(c);
    }
  }

  mergedPositive.sort((a, b) => b.arbPct - a.arbPct);
  combos.sort((a, b) => b.arbPct - a.arbPct);
  middles.sort((a, b) => b.arbPct - a.arbPct);
  near.sort((a, b) => b.arbPct - a.arbPct);
  nearItems.sort((a, b) => b.profit_pct - a.profit_pct);

  return {
    matchedGroupsCount: multiBookGroups.length,
    positive: mergedPositive,
    combos,
    middles: middles.slice(0, 40),
    near: near.slice(0, 60),
    nearItems: nearItems.slice(0, 40),
  };
}

function countMarkets(events: NormalizedBookEvent[]): number {
  let count = 0;
  for (const ev of events) {
    count += ev.markets.length;
  }
  return count;
}

export async function runLiveScan(options: LiveScanOptions = {}): Promise<LiveScanResult> {
  const nowMs = options.nowMs ?? Date.now();
  const scannedAt = new Date(nowMs).toISOString();
  const { fromDate, toDate, fromMs, toMs } = resolveDateRange(options.fromDate, options.toDate, nowMs);

  const sportFilter =
    options.sports && options.sports.length > 0
      ? new Set(options.sports.map((s) => s.toLowerCase()))
      : undefined;

  // PASS 1: Run all full-feed sources + cheap pre-lists concurrently
  const [pinnacleRes, kambiResults, betwayRes, betPawaPre, fortePre, melbetPre, oneWinPre] = await Promise.all([
    fetchPinnacleEvents(fromMs, toMs, nowMs, sportFilter),
    Promise.all(KAMBI_BRANDS.map((b) => fetchKambiBrandEvents(b, fromMs, toMs, nowMs, sportFilter))),
    fetchBetwayZmEvents(fromMs, toMs, nowMs, sportFilter),
    fetchBetPawaZmPrelist(fromMs, toMs, nowMs, sportFilter),
    fetchForteBetPrelist(fromMs, toMs, nowMs, sportFilter),
    fetchMelbetPrelist(fromMs, toMs, nowMs, sportFilter),
    fetchOneWinPrelist(fromMs, toMs, nowMs, sportFilter),
  ]);

  // Build shared cross-book fixture reference index across all Pass-1 books
  const lightFixtures: LightFixtureRef[] = [];
  for (const ev of pinnacleRes.events) {
    lightFixtures.push({ bookSlug: "pinnacle", sport: ev.sport, league: ev.league, home: ev.home, away: ev.away, startMs: ev.startsAtMs });
  }
  for (let i = 0; i < kambiResults.length; i++) {
    for (const ev of kambiResults[i].events) {
      lightFixtures.push({
        bookSlug: KAMBI_BRANDS[i].slug,
        sport: ev.sport,
        league: ev.league,
        home: ev.home,
        away: ev.away,
        startMs: ev.startsAtMs,
      });
    }
  }
  for (const ev of betwayRes.events) {
    lightFixtures.push({ bookSlug: "betway_zm", sport: ev.sport, league: ev.league, home: ev.home, away: ev.away, startMs: ev.startsAtMs });
  }
  for (const ev of betPawaPre.events) {
    lightFixtures.push({ bookSlug: "betpawa_zm", sport: ev.sport, league: ev.league, home: ev.home, away: ev.away, startMs: ev.startsAtMs });
  }
  for (const c of fortePre.candidates) {
    lightFixtures.push({ bookSlug: "fortebet", sport: c.sport, league: c.league, home: c.home, away: c.away, startMs: c.startMs });
  }
  for (const c of melbetPre.candidates) {
    lightFixtures.push({ bookSlug: "melbet", sport: c.sport, league: c.league, home: c.home, away: c.away, startMs: c.startMs });
  }
  for (const d of oneWinPre.discovered) {
    lightFixtures.push({ bookSlug: "onewin_rw", sport: d.sport, league: d.league, home: d.home, away: d.away, startMs: d.startMs });
  }

  const kambiAllTargets: Array<{ event: NormalizedBookEvent; eventId: string; brandCfg: (typeof KAMBI_BRANDS)[number] }> = [];
  kambiResults.forEach((r) => {
    for (const [ev, ref] of r.eventRefs) {
      kambiAllTargets.push({ event: ev, eventId: ref.eventId, brandCfg: ref.brandCfg });
    }
  });
  const kambiSlugs = new Set(KAMBI_BRANDS.map((b) => b.slug));

  // PASS 2: Deep match-first per-event fetches concurrently
  const [forteEvents, melbetEvents, oneWinEvents] = await Promise.all([
    fetchForteBetDetails(fortePre.candidates, fortePre.marketList, buildCandidateMatcher(lightFixtures, "fortebet")),
    fetchMelbetDetails(melbetPre.candidates, buildCandidateMatcher(lightFixtures, "melbet")),
    fetchOneWinDetails(oneWinPre.discovered, buildCandidateMatcher(lightFixtures, "onewin_rw")),
    enrichBetPawaZmDetails(betPawaPre.events, betPawaPre.eventIdMap, buildCandidateMatcher(lightFixtures, "betpawa_zm")),
    enrichKambiMatchedEvents(kambiAllTargets, buildCandidateMatcher(lightFixtures, kambiSlugs)),
  ]);

  const allEvents: NormalizedBookEvent[] = [
    ...pinnacleRes.events,
    ...betwayRes.events,
    ...betPawaPre.events,
    ...forteEvents,
    ...melbetEvents,
    ...oneWinEvents,
  ];
  let expiredFilteredOut =
    pinnacleRes.expiredSkipped +
    betwayRes.expiredSkipped +
    betPawaPre.expiredSkipped +
    fortePre.expiredSkipped +
    melbetPre.expiredSkipped +
    oneWinPre.expiredSkipped;

  const warnings: string[] = [];
  const sources: LiveScanBookSummary[] = [];

  sources.push({
    slug: "pinnacle",
    name: "Pinnacle",
    eventsInRange: pinnacleRes.events.length,
    sportsCovered: new Set(pinnacleRes.events.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(pinnacleRes.events),
    status: pinnacleRes.error ? "partial" : "ok",
    creditsUsed: 0,
    note:
      pinnacleRes.error ||
      `${pinnacleRes.events.length} events · ${countMarkets(pinnacleRes.events)} lines (FT+1H ML / AH / O/U across ${new Set(pinnacleRes.events.map((e) => e.sport)).size} sports)`,
  });
  if (pinnacleRes.error) warnings.push(`Pinnacle partial: ${pinnacleRes.error}`);

  KAMBI_BRANDS.forEach((b, idx) => {
    const r = kambiResults[idx];
    allEvents.push(...r.events);
    expiredFilteredOut += r.expiredSkipped;
    const mkCount = countMarkets(r.events);
    sources.push({
      slug: b.slug,
      name: b.name,
      eventsInRange: r.events.length,
      sportsCovered: new Set(r.events.map((e) => e.sport)).size,
      marketsExtracted: mkCount,
      status: r.error ? "partial" : "ok",
      creditsUsed: 0,
      note:
        r.error ||
        `${r.events.length} events · ${mkCount} lines across ${new Set(r.events.map((e) => e.sport)).size} sports`,
    });
    if (r.error) warnings.push(`${b.name} partial: ${r.error}`);
  });

  sources.push({
    slug: "betpawa_zm",
    name: "BetPawa Zambia",
    eventsInRange: betPawaPre.events.length,
    sportsCovered: new Set(betPawaPre.events.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(betPawaPre.events),
    status: betPawaPre.error && betPawaPre.events.length === 0 ? "error" : betPawaPre.error ? "partial" : "ok",
    creditsUsed: 0,
    note:
      betPawaPre.error ||
      `${betPawaPre.events.length} ZM live events · ${countMarkets(betPawaPre.events)} lines (1X2 / DC / BTTS / DNB / O/U / AH / 1H)`,
  });
  if (betPawaPre.error) warnings.push(`BetPawa Zambia note: ${betPawaPre.error}`);

  sources.push({
    slug: "betway_zm",
    name: "Betway Zambia",
    eventsInRange: betwayRes.events.length,
    sportsCovered: new Set(betwayRes.events.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(betwayRes.events),
    status: betwayRes.error && betwayRes.events.length === 0 ? "error" : betwayRes.error ? "partial" : "ok",
    creditsUsed: 0,
    note:
      betwayRes.error ||
      `${betwayRes.events.length} ZM live events · ${countMarkets(betwayRes.events)} lines across ${new Set(betwayRes.events.map((e) => e.sport)).size} sports`,
  });
  if (betwayRes.error) warnings.push(`Betway Zambia note: ${betwayRes.error}`);

  sources.push({
    slug: "fortebet",
    name: "ForteBet",
    eventsInRange: forteEvents.length,
    sportsCovered: new Set(forteEvents.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(forteEvents),
    status: fortePre.error && forteEvents.length === 0 ? "error" : "ok",
    creditsUsed: 0,
    note:
      fortePre.error ||
      `${forteEvents.length}/${fortePre.candidates.length} match-prioritized events · ${countMarkets(forteEvents)} lines (FT+1H / DC / BTTS / DNB / O/U)`,
  });
  if (fortePre.error) warnings.push(`ForteBet error: ${fortePre.error}`);

  sources.push({
    slug: "melbet",
    name: "Melbet",
    eventsInRange: melbetEvents.length,
    sportsCovered: new Set(melbetEvents.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(melbetEvents),
    status: melbetPre.error && melbetEvents.length === 0 ? "error" : "ok",
    creditsUsed: 0,
    note:
      melbetPre.error ||
      `${melbetEvents.length}/${melbetPre.candidates.length} match-prioritized events · ${countMarkets(melbetEvents)} lines (ML+OT / AH / O/U / BTTS / DC)`,
  });
  if (melbetPre.error) warnings.push(`Melbet error: ${melbetPre.error}`);

  sources.push({
    slug: "onewin_rw",
    name: "1win (WS Live)",
    eventsInRange: oneWinEvents.length || oneWinPre.totalDiscoveredInRange,
    sportsCovered: new Set(oneWinEvents.map((e) => e.sport)).size,
    marketsExtracted: countMarkets(oneWinEvents),
    status: oneWinPre.error ? "error" : oneWinEvents.length > 0 ? "ok" : "partial",
    creditsUsed: 0,
    note:
      oneWinPre.error ||
      `${oneWinEvents.length} WS-priced (${oneWinPre.totalDiscoveredInRange} in range · ${countMarkets(oneWinEvents)} lines)`,
  });
  if (oneWinPre.error) warnings.push(`1win WS note: ${oneWinPre.error}`);

  let creditsUsed = 0;
  if (Array.isArray(options.oddsApiEvents) && options.oddsApiEvents.length > 0) {
    const oa = normalizeOddsApiEvents(options.oddsApiEvents, fromMs, toMs, nowMs);
    allEvents.push(...oa.events);
    expiredFilteredOut += oa.expiredSkipped;
    sources.push({
      slug: "odds_api_v4",
      name: "The Odds API v4",
      eventsInRange: oa.events.length,
      sportsCovered: new Set(oa.events.map((e) => e.sport)).size,
      marketsExtracted: countMarkets(oa.events),
      status: "ok",
      creditsUsed: 1,
      note: `${oa.events.length} upstream events merged for ${fromDate}..${toDate}`,
    });
  }

  if (options.useFirecrawl && options.firecrawlScrape) {
    const fcResults = await mapLimit(FIRECRAWL_TARGETS, 2, async (target) => {
      try {
        const fc = await options.firecrawlScrape!(target.url);
        const parsed =
          fc.ok && fc.markdown
            ? parseFirecrawlSportsbookMarkdown(
                fc.markdown,
                { book: target.name.replace(" (Firecrawl)", ""), bookSlug: target.slug, region: target.region, defaultSport: target.defaultSport },
                fromMs,
                toMs,
                nowMs
              )
            : [];
        return { target, fc, parsed };
      } catch {
        return { target, fc: { ok: false, creditsCharged: 0 }, parsed: [] as NormalizedBookEvent[] };
      }
    });

    for (const item of fcResults) {
      const charged = item.fc.creditsCharged || 0;
      creditsUsed += charged;
      allEvents.push(...item.parsed);
      sources.push({
        slug: item.target.slug,
        name: item.target.name,
        eventsInRange: item.parsed.length,
        sportsCovered: new Set(item.parsed.map((e) => e.sport)).size,
        marketsExtracted: countMarkets(item.parsed),
        status: item.fc.ok ? "ok" : "skipped",
        creditsUsed: charged,
        note: item.fc.ok
          ? `${item.parsed.length} parsed matches from ${item.fc.markdown?.length || 0} markdown chars (${charged} cr)`
          : "Skipped/unavailable",
      });
    }
  }

  const matched = matchEventsAndFindArbs(allEvents, scannedAt);

  // Build sports & market coverage telemetry
  const sportsCounts: Record<string, number> = {};
  const marketCoverage: LiveScanMarketCoverage = {
    h2h: 0,
    totals: 0,
    spreads: 0,
    btts: 0,
    dnb: 0,
    firstHalf: 0,
  };
  for (const ev of allEvents) {
    sportsCounts[ev.sport] = (sportsCounts[ev.sport] || 0) + 1;
    for (const mk of ev.markets) {
      if (mk.market === "h2h") marketCoverage.h2h += 1;
      else if (mk.market === "totals") marketCoverage.totals += 1;
      else if (mk.market === "spreads") marketCoverage.spreads += 1;
      else if (mk.market === "btts") marketCoverage.btts += 1;
      else if (mk.market === "dnb") marketCoverage.dnb += 1;
      if (mk.period === "H1") marketCoverage.firstHalf += 1;
    }
  }
  const sportsBreakdown = Object.fromEntries(
    Object.entries(sportsCounts).sort((a, b) => b[1] - a[1])
  );

  return {
    meta: {
      scannedAt,
      fromDate,
      toDate,
      totalEventsInRange: allEvents.length,
      matchedEvents: matched.matchedGroupsCount,
      expiredFilteredOut,
      positiveArbCount: matched.positive.length,
      comboArbCount: matched.combos.length,
      middleCount: matched.middles.length,
      nearArbCount: matched.near.length,
      creditsUsed,
      sources,
      warnings,
      sportsBreakdown,
      marketCoverage,
    },
    opportunities: matched.positive,
    comboOpportunities: matched.combos,
    middleOpportunities: matched.middles,
    nearOpportunities: matched.near,
    nearItems: matched.nearItems,
  };
}
