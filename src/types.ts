export type MarketRegion = "zambia" | "rwanda" | "global";
export type ArbTier = "credible" | "flagged" | "marginal";
export type DataSourceKind = "live" | "historical" | "manual";

export type MarketPeriod = "FT" | "H1";
export type MarketFamily = "RESULT" | "DC" | "AH" | "BTTS" | "TOTAL" | "DNB";
export type ComboScanMode = "standard" | "middles" | "ah-ft" | "ah-h1" | "all";
export type OpportunityClassification =
  | "VERIFIED_GUARANTEED_ARBITRAGE"
  | "VERIFIED_PROFITABLE_MIDDLE"
  | "NEAR_ARB";

export interface ArbLeg {
  book: string;
  outcome: string;
  odds: number;
  marketFamily?: MarketFamily;
  period?: MarketPeriod;
  line?: number;
  rawMarket?: string;
  rawSelection?: string;
  derivedRule?: string;
  stake?: number;
  payout?: number;
  impliedPct?: number;
}

export interface ArbProofDetails {
  outcomeSpaceSize: number;
  minimumState?: [number, number];
  uncoveredStates?: [number, number][];
  overlapStates?: [number, number][];
  pushRefundExposure?: boolean;
  settlementAssumptions: string[];
}

export interface ArbOpportunity {
  id: string;
  region: MarketRegion;
  tier: ArbTier;
  arbPct: number;
  booksumPct: number;
  sport: string;
  league: string;
  event: string;
  startsAt: string;
  window?: string;
  market: string;
  line: string;
  books: string[];
  legs: ArbLeg[];
  source?: DataSourceKind;
  isExpired?: boolean;
  scannedAt?: string;
  flagReason?: string;
  comboTag?: string;
  classification?: OpportunityClassification;
  scope?: "cross_book" | "within_book";
  middleRoiPct?: number;
  proof?: ArbProofDetails;
  dutchedTotalStake?: number;
  guaranteedPayout?: number;
  guaranteedProfit?: number;
}

export interface LiveScanBookSummary {
  slug: string;
  name: string;
  eventsInRange: number;
  sportsCovered: number;
  marketsExtracted?: number;
  status: "ok" | "partial" | "skipped" | "error";
  creditsUsed: number;
  note?: string;
}

export interface LiveScanMarketCoverage {
  h2h: number;
  totals: number;
  spreads: number;
  btts: number;
  dnb: number;
  firstHalf: number;
}

export interface LiveScanMeta {
  scannedAt: string;
  fromDate: string;
  toDate: string;
  totalEventsInRange: number;
  matchedEvents: number;
  expiredFilteredOut: number;
  positiveArbCount: number;
  comboArbCount: number;
  middleCount: number;
  nearArbCount: number;
  creditsUsed: number;
  sources: LiveScanBookSummary[];
  warnings: string[];
  sportsBreakdown?: Record<string, number>;
  marketCoverage?: LiveScanMarketCoverage;
}

export interface ManualSnapshotProfile {
  bookmaker: string;
  filename: string;
  byteSize: number;
  sha256: string;
  eventCount: number;
  rawMarketCount: number;
  normalizedOfferCount: number;
  rejectionReasons: Record<string, number>;
}

export interface ManualEventMatch {
  leftBook: string;
  rightBook: string;
  home: string;
  away: string;
  competition: string;
  startTime?: string;
  orientation: "direct" | "reversed";
  timeDifferenceSeconds: number;
}

export interface ManualScanSummary {
  matchedEvents: number;
  reversedEvents: number;
  normalizedOffers: number;
  candidatesEvaluated: number;
  verifiedArbs: number;
  crossMarketCombos: number;
  verifiedMiddles: number;
  verifiedAhFullTime: number;
  verifiedAhFirstHalf: number;
  rejectionBreakdown: Record<string, number>;
}

export interface ManualScanResult {
  id: string;
  createdAt: string;
  modes: ComboScanMode[];
  profiles: ManualSnapshotProfile[];
  eventMatches: ManualEventMatch[];
  summary: ManualScanSummary;
  arbitrages: ArbOpportunity[];
  middles: ArbOpportunity[];
  ahFullTimeArbs: ArbOpportunity[];
  ahFirstHalfArbs: ArbOpportunity[];
  rejectedSamples: Array<{ bookmaker: string; eventId: string; market: string; reason: string }>;
  markdown: string;
}

export interface CompoundingScheduleItem {
  sequence: number;
  opportunityId: string;
  event: string;
  competition: string;
  startTime: string;
  gapFromPreviousMinutes: number | null;
  type: string;
  bookmaker: string;
  legs: Array<{
    book: string;
    market: string;
    selection: string;
    odds: number;
    stake: number;
    payout: number;
  }>;
  booksumPct: number;
  profitPct: number;
  bankroll: number;
  minimumPayout: number;
  profit: number;
  payoutVariancePct: number;
}

export interface CompoundingScheduleResult {
  scheduleMode: Exclude<ComboScanMode, "all">;
  returnBasis: "guaranteed_minimum" | "conditional_overlap";
  capital: number;
  finalBank: number;
  totalRoiPct: number;
  multiplier: number;
  minimumGapMinutes: number;
  schedule: CompoundingScheduleItem[];
  rejected: Record<string, number>;
  notes: string[];
  text: string;
  csv: string;
}

export interface BookmakerInfo {
  slug: string;
  name: string;
  region: MarketRegion;
  countryFlag: string;
  mode: string;
  eventsCaptured: number;
  pricedMatches?: number;
  sportsCovered: number;
  notes: string;
  liveEventsInRange?: number;
  liveMarketsExtracted?: number;
  lastScannedAt?: string;
}

export interface NearArbItem {
  type: string;
  home: string;
  away: string;
  sport: string;
  when: string;
  legs: Record<string, number>;
  leg_books: Record<string, string>;
  booksum_pct: number;
  profit_pct: number;
  books: string[];
  startsAt?: string;
  source?: DataSourceKind;
}

export interface ScanReportDoc {
  id: string;
  title: string;
  region: MarketRegion;
  date: string;
  markdown: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  datasets: {
    liveArbs: number;
    liveNearArbs: number;
    zambiaArbs: number;
    rwandaArbs: number;
    nearArbs: number;
    reports: number;
  };
  lastLiveScan?: LiveScanMeta | null;
  providerConfig: {
    oddsApiConfigured: boolean;
    oddsApiBaseUrl: string;
    firecrawlConfigured: boolean;
    exaConfigured: boolean;
    appKeyConfigured: boolean;
    regions: string[];
    markets: string[];
  };
}

export interface DutchingResult {
  booksumPct: number;
  arbPct: number;
  isArb: boolean;
  totalStake: number;
  guaranteedPayout: number;
  guaranteedProfit: number;
  legs: Array<{
    outcome: string;
    book: string;
    odds: number;
    impliedPct: number;
    stake: number;
    payout: number;
  }>;
}
