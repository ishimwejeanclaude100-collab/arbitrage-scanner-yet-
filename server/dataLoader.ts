import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  ArbLeg,
  ArbOpportunity,
  ArbTier,
  BookmakerInfo,
  MarketRegion,
  NearArbItem,
  ScanReportDoc,
} from "../src/types.ts";

const ROOT = process.cwd();

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

async function readTextSafe(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf-8");
  } catch {
    return null;
  }
}

async function readJsonSafe<T>(filePath: string, fallback: T): Promise<T> {
  const raw = await readTextSafe(filePath);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function parseCsv(filePath: string): Promise<Array<Record<string, string>>> {
  const rawText = await readTextSafe(filePath);
  const raw = (rawText || "").trim();
  if (!raw) return [];
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = values[i] ?? "";
    });
    return row;
  });
}

function normalizeSportLabel(sport: string): string {
  const s = sport.trim().toLowerCase();
  const map: Record<string, string> = {
    soccer: "Football",
    football: "Football",
    basketball: "Basketball",
    tennis: "Tennis",
    cricket: "Cricket",
    volleyball: "Volleyball",
    handball: "Handball",
    icehockey: "Ice Hockey",
    "ice hockey": "Ice Hockey",
    americanfootball: "American Football",
    "american football": "American Football",
    rugbyunion: "Rugby Union",
    boxing: "Boxing",
  };
  return map[s] ?? (sport.trim() || "Other");
}

function parseZambiaLegs(legsStr: string): ArbLeg[] {
  // Format: "pinnacle home@5.48 | pinnacle draw@4.67 | betpawa_zm away@5.04"
  return legsStr
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(\S+)\s+(.+?)@([\d.]+)$/);
      if (!m) {
        return { book: "unknown", outcome: part, odds: 1.0 };
      }
      return {
        book: m[1],
        outcome: m[2].trim(),
        odds: Number.parseFloat(m[3]),
      };
    });
}

function parseRwandaLegs(legsStr: string): ArbLeg[] {
  // Format: "1 1.87@1win + 2 5.1@Gorilla Games"
  return legsStr
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(.+?)\s+([\d.]+)@(.+)$/);
      if (!m) {
        return { book: "unknown", outcome: part, odds: 1.0 };
      }
      return {
        outcome: m[1].trim(),
        odds: Number.parseFloat(m[2]),
        book: m[3].trim(),
      };
    });
}

function computeBooksum(legs: ArbLeg[]): number {
  const valid = legs.filter((l) => l.odds > 1);
  if (valid.length === 0) return 100;
  const inv = valid.reduce((acc, l) => acc + 1 / l.odds, 0);
  return Math.round(inv * 10000) / 100;
}

function normalizeTimestamp(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  // Handle "2026-12-08 14:00:00+00:00"
  const isoCandidate = trimmed.includes(" ") && !trimmed.includes("T") ? trimmed.replace(" ", "T") : trimmed;
  const ms = Date.parse(isoCandidate);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : trimmed;
}

function resolveRwandaWindowIso(windowLabel: string): string {
  const w = (windowLabel || "").trim().toLowerCase();
  // Baseline scan date for reports/rwanda-scan-2026-12-08/arb_findings.csv is 2026-12-08
  if (w === "today") return "2026-12-08T23:59:59.000Z";
  if (w === "tomorrow") return "2026-12-09T21:00:00.000Z";
  if (w === "later") return "2026-12-10T21:00:00.000Z";
  return normalizeTimestamp(windowLabel);
}

export function isTimestampExpired(isoOrDate: string, nowMs = Date.now()): boolean {
  const ms = Date.parse(isoOrDate);
  if (!Number.isFinite(ms)) return false;
  return ms <= nowMs;
}

export async function loadZambiaArbs(root = ROOT, nowMs = Date.now()): Promise<ArbOpportunity[]> {
  const rows = await parseCsv(path.join(root, "reports/zambia-scan-2026-12-08/arbs.csv"));
  return rows.map((row, idx) => {
    const legs = parseZambiaLegs(row.legs || "");
    const tier = (["credible", "flagged", "marginal"].includes(row.category)
      ? row.category
      : "flagged") as ArbTier;
    const startsAt = normalizeTimestamp(row.starts_at_utc || "");
    const expired = isTimestampExpired(startsAt, nowMs);
    return {
      id: `zm-${idx + 1}`,
      region: "zambia",
      tier,
      arbPct: Number.parseFloat(row.arb_pct || "0"),
      booksumPct: computeBooksum(legs),
      sport: normalizeSportLabel(row.sport || ""),
      league: row.league || "",
      event: row.event || "",
      startsAt,
      market: row.market || "h2h",
      line: row.line || "",
      books: (row.books || "").split("+").map((b) => b.trim()).filter(Boolean),
      legs,
      source: "historical",
      isExpired: expired,
      scannedAt: "2026-12-08T14:00:00.000Z",
      flagReason: expired ? "Expired kickoff — historical 2026-12-08 snapshot" : undefined,
    };
  });
}

export async function loadRwandaArbs(root = ROOT, nowMs = Date.now()): Promise<ArbOpportunity[]> {
  const rows = await parseCsv(path.join(root, "reports/rwanda-scan-2026-12-08/arb_findings.csv"));
  return rows.map((row, idx) => {
    const legs = parseRwandaLegs(row.legs || "");
    const tier = (["credible", "flagged", "marginal"].includes(row.tier)
      ? row.tier
      : "flagged") as ArbTier;
    const books = Array.from(new Set(legs.map((l) => l.book)));
    const leagueParts = [row.t1, row.t2].filter((t) => t && t !== row.sport);
    const startsAt = resolveRwandaWindowIso(row.window || "");
    const expired = isTimestampExpired(startsAt, nowMs);
    return {
      id: `rw-${idx + 1}`,
      region: "rwanda",
      tier,
      arbPct: Number.parseFloat(row.arb_pct || "0"),
      booksumPct: Number.parseFloat(row.booksum_pct || "0") || computeBooksum(legs),
      sport: normalizeSportLabel(row.sport || ""),
      league: leagueParts.join(" / ") || row.sport || "",
      event: `${row.home} vs ${row.away}`,
      startsAt,
      window: row.window ? `${row.window} (from 2026-12-08)` : "",
      market: row.market || "2-way",
      line: "",
      books,
      legs,
      source: "historical",
      isExpired: expired,
      scannedAt: "2026-12-08T20:00:00.000Z",
      flagReason: expired ? "Expired window — historical 2026-12-08 snapshot" : undefined,
    };
  });
}

export async function loadNearArbs(root = ROOT): Promise<{
  generated: string;
  near: NearArbItem[];
  valueZone: NearArbItem[];
  scanStats: Record<string, number>;
  winnerbetSweep: Record<string, { chars: number; match_rows: number }>;
}> {
  const arbResPath = path.join(root, "rwanda-odds-scan/data/arb_results.json");
  const statsPath = path.join(root, "rwanda-odds-scan/data/scan_stats.json");
  const wbPath = path.join(root, "rwanda-odds-scan/data/winnerbet_sweep.json");

  const [arbRes, scanStats, winnerbetSweep] = await Promise.all([
    readJsonSafe<{
      generated?: string;
      near?: NearArbItem[];
      value_zone?: NearArbItem[];
    }>(arbResPath, {}),
    readJsonSafe<Record<string, number>>(statsPath, {}),
    readJsonSafe<Record<string, { chars: number; match_rows: number }>>(wbPath, {}),
  ]);

  return {
    generated: arbRes.generated || "",
    near: arbRes.near || [],
    valueZone: arbRes.value_zone || [],
    scanStats,
    winnerbetSweep,
  };
}

export async function loadReports(root = ROOT): Promise<ScanReportDoc[]> {
  const specs: Array<{
    id: string;
    title: string;
    region: MarketRegion;
    date: string;
    relPath: string;
  }> = [
    {
      id: "zambia-2026-12-08",
      title: "Zambia Odds Scan — Fresh Round-10 Run",
      region: "zambia",
      date: "2026-12-08",
      relPath: "reports/zambia-scan-2026-12-08/REPORT.md",
    },
    {
      id: "rwanda-2026-12-08",
      title: "Rwanda Wide Scan — All-Sports Evening Refresh",
      region: "rwanda",
      date: "2026-12-08",
      relPath: "reports/rwanda-scan-2026-12-08/REPORT.md",
    },
    {
      id: "rwanda-2026-12-07",
      title: "Rwanda Odds Scan — Initial 3-Book Baseline",
      region: "rwanda",
      date: "2026-12-07",
      relPath: "reports/rwanda-scan-2026-12-07/REPORT.md",
    },
  ];

  const loaded = await Promise.all(
    specs.map(async (s) => {
      const markdown = await readTextSafe(path.join(root, s.relPath));
      return markdown !== null
        ? {
            id: s.id,
            title: s.title,
            region: s.region,
            date: s.date,
            markdown,
          }
        : null;
    })
  );

  return loaded.filter((d): d is ScanReportDoc => d !== null);
}

export function getBookmakersRegistry(): BookmakerInfo[] {
  return [
    {
      slug: "pinnacle",
      name: "Pinnacle",
      region: "zambia",
      countryFlag: "INT",
      mode: "Deep JSON feed (free)",
      eventsCaptured: 831,
      sportsCovered: 10,
      notes: "International sharp reference; 801 fresh deep events in round-10 scan.",
    },
    {
      slug: "betpawa_zm",
      name: "BetPawa Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Live v4 JSON + per-match deep detail (free)",
      eventsCaptured: 580,
      sportsCovered: 8,
      notes: "Zero-credit live v4 feed across Football, Basketball & Tennis with 118-market per-match detail (1X2, DC, BTTS, DNB, Totals, AH, 1H).",
    },
    {
      slug: "stake",
      name: "Stake",
      region: "zambia",
      countryFlag: "INT",
      mode: "Deep JSON feed (free)",
      eventsCaptured: 439,
      sportsCovered: 8,
      notes: "412 deep feed events; parses 2-way basketball & spreads.",
    },
    {
      slug: "p888",
      name: "888sport",
      region: "zambia",
      countryFlag: "INT",
      mode: "Deep JSON feed (free)",
      eventsCaptured: 335,
      sportsCovered: 7,
      notes: "297 deep feed events; reliable totals & 3-way football pricing.",
    },
    {
      slug: "onexbet_zm",
      name: "1xBet Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Deep JSON feed (free)",
      eventsCaptured: 181,
      sportsCovered: 9,
      notes: "150 deep feed events; frequent SRL & BTTS pricing divergence.",
    },
    {
      slug: "betway_zm",
      name: "Betway Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Live BetBook REST JSON (free)",
      eventsCaptured: 220,
      sportsCovered: 8,
      notes: "Zero-credit BetBook REST API across Soccer, Basketball, Tennis, Volleyball, Cricket, Table Tennis, Darts & Ice Hockey.",
    },
    {
      slug: "meridianbet_zm",
      name: "Meridianbet Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Firecrawl HTML capture",
      eventsCaptured: 48,
      sportsCovered: 3,
      notes: "Live HTML capture of featured football & soccer pages.",
    },
    {
      slug: "supabets_zm",
      name: "Supabets Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Deep JSON + fallback snapshot",
      eventsCaptured: 44,
      sportsCovered: 4,
      notes: "Hybrid deep feed + bundled snapshot coverage floor.",
    },
    {
      slug: "premierbet_zm",
      name: "Premier Bet Zambia",
      region: "zambia",
      countryFlag: "ZM",
      mode: "Firecrawl HTML capture",
      eventsCaptured: 40,
      sportsCovered: 3,
      notes: "CF-gated homepage/sport capture with fallback coverage floor.",
    },
    {
      slug: "onewin_zm",
      name: "1win (Zambia Cross-Ref)",
      region: "zambia",
      countryFlag: "INT",
      mode: "Public gateway + Firecrawl",
      eventsCaptured: 40,
      sportsCovered: 6,
      notes: "Included in Zambia cross-book matches (Serie A, CAF CL, ATP Finals).",
    },
    {
      slug: "onewin_rw",
      name: "1win Rwanda",
      region: "rwanda",
      countryFlag: "RW",
      mode: "Free gateway JSON + WS + Firecrawl",
      eventsCaptured: 1154,
      pricedMatches: 498,
      sportsCovered: 23,
      notes: "Zero-credit gateway + Engine.IO WebSocket match-prioritized odds across 14+ active sports.",
    },
    {
      slug: "gorilla_rw",
      name: "Gorilla Games",
      region: "rwanda",
      countryFlag: "RW",
      mode: "Free BetConstruct DOM + Firecrawl",
      eventsCaptured: 753,
      pricedMatches: 753,
      sportsCovered: 19,
      notes: "753 priced matches across 19 sports; supports Firecrawl capture refresh.",
    },
    {
      slug: "winnerbet_rw",
      name: "Winnerbet RW (winner.rw)",
      region: "rwanda",
      countryFlag: "RW",
      mode: "Firecrawl WAF bypass",
      eventsCaptured: 232,
      pricedMatches: 232,
      sportsCovered: 12,
      notes: "All 17 sport tabs swept; Firecrawl markdown parser extracts 1X2/O/U lines directly into live matching.",
    },
    {
      slug: "fortebet",
      name: "ForteBet",
      region: "global",
      countryFlag: "UG",
      mode: "Match-first prematch + detail JSON (free)",
      eventsCaptured: 900,
      sportsCovered: 11,
      notes: "Two-pass zero-credit feed covering 1X2, DC, DNB, BTTS, and FT/1H Totals across 11 sports.",
    },
    {
      slug: "melbet",
      name: "Melbet",
      region: "global",
      countryFlag: "INT",
      mode: "Match-first LineFeed + GetGameZip GE (free)",
      eventsCaptured: 1000,
      sportsCovered: 10,
      notes: "Two-pass multi-sport feed unlocking OT Moneyline, Asian Handicap, Totals, BTTS & DC across Football, Basketball, Tennis, Ice Hockey & Volleyball.",
    },
  ];
}
