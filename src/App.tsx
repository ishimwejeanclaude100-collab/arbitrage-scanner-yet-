import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import type {
  ArbOpportunity,
  ArbTier,
  BookmakerInfo,
  DataSourceKind,
  HealthResponse,
  LiveScanMeta,
  MarketRegion,
  NearArbItem,
  ScanReportDoc,
} from "./types.ts";

const BookmakersPanel = lazy(() =>
  import("./components/BookmakersPanel.tsx").then((m) => ({ default: m.BookmakersPanel }))
);
const CalculatorPanel = lazy(() =>
  import("./components/CalculatorPanel.tsx").then((m) => ({ default: m.CalculatorPanel }))
);
const ManualScanPanel = lazy(() =>
  import("./components/ManualScanPanel.tsx").then((m) => ({ default: m.ManualScanPanel }))
);
const ReportsPanel = lazy(() =>
  import("./components/ReportsPanel.tsx").then((m) => ({ default: m.ReportsPanel }))
);
const AiAdvisorPanel = lazy(() =>
  import("./components/AiAdvisorPanel.tsx").then((m) => ({ default: m.AiAdvisorPanel }))
);

type TabId = "opportunities" | "manual" | "calculator" | "bookmakers" | "reports" | "ai";
type MarketModeFilter =
  | "all"
  | "combo"
  | "standard"
  | "totals"
  | "spreads"
  | "btts-dnb"
  | "h1"
  | "middles";

interface ArbitrageApiResponse {
  count: number;
  stake: number;
  source: string;
  includeExpired: boolean;
  lastLiveScan: LiveScanMeta | null;
  sports: string[];
  opportunities: ArbOpportunity[];
}

interface ReportsApiResponse {
  reports: ScanReportDoc[];
  nearArbs: {
    generated: string;
    near: NearArbItem[];
    valueZone: NearArbItem[];
    scanStats: Record<string, number>;
    winnerbetSweep: Record<string, { chars: number; match_rows: number }>;
  };
}

const PAGE_SIZE = 40;

function addDaysUtc(baseDateStr: string, days: number): string {
  const ms = Date.parse(`${baseDateStr}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return baseDateStr;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

function formatKickoff(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso || "Upcoming";
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export default function App() {
  const todayUtc = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [activeTab, setActiveTab] = useState<TabId>("opportunities");
  const [region, setRegion] = useState<"all" | MarketRegion>("all");
  const [dataSource, setDataSource] = useState<DataSourceKind>("live");
  const [fromDate, setFromDate] = useState<string>(todayUtc);
  const [toDate, setToDate] = useState<string>(todayUtc);
  const [includeNear, setIncludeNear] = useState<boolean>(false);
  const [includeExpired, setIncludeExpired] = useState<boolean>(false);
  const [tier, setTier] = useState<"all" | ArbTier>("all");
  const [marketMode, setMarketMode] = useState<MarketModeFilter>("all");
  const [sport, setSport] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [minPct, setMinPct] = useState<string>("0");
  const [stake, setStake] = useState<number>(1000);
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  const [opportunities, setOpportunities] = useState<ArbOpportunity[]>([]);
  const [sportsList, setSportsList] = useState<string[]>([]);
  const [lastLiveScan, setLastLiveScan] = useState<LiveScanMeta | null>(null);
  const [bookmakers, setBookmakers] = useState<BookmakerInfo[]>([]);
  const [reportsData, setReportsData] = useState<ReportsApiResponse | null>(null);
  const [selectedForCalc, setSelectedForCalc] = useState<ArbOpportunity | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [scanNotice, setScanNotice] = useState<string>("");
  const [errorNotice, setErrorNotice] = useState<string>("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const loadAuxData = useCallback(async (signal?: AbortSignal) => {
    try {
      const [bmRes, repRes] = await Promise.all([
        fetch("/api/bookmakers", { signal }),
        fetch("/api/reports", { signal }),
      ]);
      if (bmRes.ok) {
        const bmJson = await bmRes.json();
        setBookmakers(bmJson.bookmakers || []);
      }
      if (repRes.ok) {
        const repJson: ReportsApiResponse = await repRes.json();
        setReportsData(repJson);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setErrorNotice("Failed to load bookmaker coverage or scan reports.");
    }
  }, []);

  const fetchArbitrage = useCallback(
    async (signal?: AbortSignal, includeNearOverride?: boolean) => {
      setLoading(true);
      setErrorNotice("");
      try {
        const useNear = includeNearOverride ?? includeNear;
        const effectiveMinPct = useNear && Number(minPct || "0") >= 0 ? "-5" : minPct || "0";
        const params = new URLSearchParams({
          region,
          source: dataSource,
          from: fromDate,
          to: toDate,
          include_near: String(useNear),
          include_expired: String(includeExpired),
          tier,
          market_mode: marketMode,
          sport,
          min_pct: effectiveMinPct,
          stake: String(Math.max(1, stake || 1000)),
        });
        if (search.trim()) params.set("q", search.trim());

        const res = await fetch(`/api/arbitrage?${params.toString()}`, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: ArbitrageApiResponse = await res.json();
        setOpportunities(json.opportunities || []);
        setVisibleCount(PAGE_SIZE);
        setSportsList(json.sports || []);
        if (json.lastLiveScan) setLastLiveScan(json.lastLiveScan);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorNotice("Unable to load arbitrage opportunities from backend.");
      } finally {
        setLoading(false);
      }
    },
    [
      region,
      dataSource,
      fromDate,
      toDate,
      includeNear,
      includeExpired,
      tier,
      marketMode,
      sport,
      search,
      minPct,
      stake,
    ]
  );

  const runFreshLiveScan = useCallback(
    async (scanFrom = fromDate, scanTo = toDate, force = true) => {
      setScanning(true);
      setErrorNotice("");
      setScanNotice("");
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            from: scanFrom,
            to: scanTo,
            force,
            useFirecrawl: false,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          ok: boolean;
          meta: LiveScanMeta;
          positiveCount: number;
          comboCount?: number;
          middleCount?: number;
          nearCount: number;
        };
        setLastLiveScan(data.meta);
        setDataSource("live");
        const showNear = data.positiveCount === 0 && data.nearCount > 0;
        if (showNear) {
          setIncludeNear(true);
        }
        setScanNotice(
          `Live scan (${data.meta.fromDate}${
            data.meta.toDate !== data.meta.fromDate ? ` to ${data.meta.toDate}` : ""
          }): ${data.meta.totalEventsInRange} active events · ${
            data.meta.matchedEvents
          } cross-book matches · ${data.positiveCount} verified arbs (${
            data.comboCount || 0
          } combos, ${data.middleCount || 0} middles)`
        );
        await Promise.all([
          fetchArbitrage(undefined, showNear ? true : undefined),
          loadAuxData(),
        ]);
      } catch {
        setErrorNotice(
          "Live odds scan failed. Verify network connectivity or switch to 2026-12-08 Archive."
        );
      } finally {
        setScanning(false);
      }
    },
    [fromDate, toDate, fetchArbitrage, loadAuxData]
  );

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const healthRes = await fetch("/api/health", { signal: controller.signal });
        if (healthRes.ok) {
          const health = (await healthRes.json()) as HealthResponse;
          const meta = health.lastLiveScan;
          const ageMs = meta?.scannedAt ? Date.now() - Date.parse(meta.scannedAt) : Infinity;
          if (meta && meta.fromDate === todayUtc && ageMs < 60_000) {
            setLastLiveScan(meta);
            if (meta.positiveArbCount === 0 && meta.nearArbCount > 0) {
              setIncludeNear(true);
            }
            return;
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
      if (!controller.signal.aborted) {
        void runFreshLiveScan(todayUtc, todayUtc, false);
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchArbitrage(controller.signal);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fetchArbitrage]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAuxData(controller.signal);
    return () => controller.abort();
  }, [loadAuxData]);

  const applyPreset = (daysSpan: number) => {
    const nextFrom = todayUtc;
    const nextTo = addDaysUtc(todayUtc, daysSpan);
    setFromDate(nextFrom);
    setToDate(nextTo);
    void runFreshLiveScan(nextFrom, nextTo, true);
  };

  const resetOpportunityFilters = () => {
    setTier("all");
    setMarketMode("all");
    setSport("all");
    setSearch("");
    setMinPct(includeNear ? "-5" : "0");
    setRegion("all");
  };

  const hasActiveFilters =
    tier !== "all" ||
    marketMode !== "all" ||
    sport !== "all" ||
    search.trim().length > 0 ||
    region !== "all" ||
    (minPct !== "0" && minPct !== "-5");

  const summary = useMemo(() => {
    const positive = opportunities.filter((o) => o.arbPct > 0);
    const credible = positive.filter((o) => o.tier === "credible");
    const flagged = positive.filter((o) => o.tier === "flagged");
    const bestCredible = credible.reduce((max, o) => (o.arbPct > max ? o.arbPct : max), 0);
    return {
      total: opportunities.length,
      credible: credible.length,
      flagged: flagged.length,
      bestCredible,
    };
  }, [opportunities]);

  const openInCalculator = (opp: ArbOpportunity) => {
    setSelectedForCalc(opp);
    setActiveTab("calculator");
  };

  const visibleOpportunities = useMemo(
    () => opportunities.slice(0, visibleCount),
    [opportunities, visibleCount]
  );

  const navItems: Array<{ id: TabId; label: string }> = [
    { id: "opportunities", label: "Opportunities" },
    { id: "manual", label: "Manual Scan" },
    { id: "calculator", label: "Calculator" },
    { id: "bookmakers", label: "Bookmakers" },
    { id: "reports", label: "Reports" },
    { id: "ai", label: "AI Advisor" },
  ];

  const regionOptions: Array<{ id: "all" | MarketRegion; label: string }> = [
    { id: "all", label: "All Markets" },
    { id: "zambia", label: "Zambia" },
    { id: "rwanda", label: "Rwanda" },
    { id: "global", label: "Global" },
  ];

  const formatRegionLabel = (value: string) => {
    const match = regionOptions.find((opt) => opt.id === value);
    return match ? match.label : value.charAt(0).toUpperCase() + value.slice(1);
  };

  return (
    <div className="min-h-screen bg-[#0a1128] text-slate-100 flex flex-col">
      {/* FC Barcelona Blaugrana & Gold Architectural Header Rule */}
      <div className="grid grid-cols-3 h-1 w-full shrink-0" aria-hidden="true">
        <div className="bg-[#004d98]" />
        <div className="bg-[#a50044]" />
        <div className="bg-[#edbb00]" />
      </div>

      {/* Strict 3-Zone Top Bar */}
      <header className="border-b border-white/10 bg-[#0d1530] sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab("opportunities")}
            className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 text-left"
          >
            BLAUGRANA ARB
          </button>

          <nav
            className="hidden md:flex items-center gap-6 lg:gap-7 h-full"
            role="tablist"
            aria-label="Primary workspace navigation"
          >
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-full flex items-center text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? "border-[#edbb00] text-white"
                      : "border-transparent text-slate-300 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void runFreshLiveScan(fromDate, toDate, true)}
              disabled={scanning}
              className="rounded-md bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] px-3.5 sm:px-4 py-2 text-xs font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {scanning ? "Scanning..." : "Scan Live Odds"}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Scrollable Tab Navigation */}
      <nav
        className="md:hidden border-b border-white/10 bg-[#0d1530] px-4 flex items-center gap-5 overflow-x-auto"
        role="tablist"
        aria-label="Mobile workspace navigation"
      >
        {navItems.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? "border-[#edbb00] text-white"
                  : "border-transparent text-slate-300 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Main Enterprise Workspace Grid */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 flex flex-col lg:flex-row gap-4 lg:gap-6 items-start">
        {/* Mobile Scope & Controls Disclosure */}
        <button
          type="button"
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
          aria-expanded={mobileFiltersOpen}
          className="lg:hidden w-full flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#111a36] px-4 py-2.5 text-xs font-semibold text-white"
        >
          <span className="flex items-center gap-2 truncate">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#edbb00] shrink-0" />
            <span className="truncate">
              Scope &amp; Feeds · {formatRegionLabel(region)} ·{" "}
              {dataSource === "live" ? "Live Fresh" : "Archive"}
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-300 shrink-0 transition-transform ${
              mobileFiltersOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {/* Left Control Rail */}
        <aside
          className={`${
            mobileFiltersOpen ? "block" : "hidden"
          } lg:block w-full lg:w-72 shrink-0 border border-white/10 bg-[#111a36] rounded-lg divide-y divide-white/10 overflow-hidden`}
          aria-label="Scanner scope and feed controls"
        >
          {/* Region Selector */}
          <div className="p-4 space-y-2.5">
            <div className="text-xs font-bold text-white">Market Region</div>
            <div
              className="grid grid-cols-2 gap-1.5"
              role="group"
              aria-label="Market region filter"
            >
              {regionOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={region === opt.id}
                  onClick={() => setRegion(opt.id)}
                  className={`rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    region === opt.id
                      ? "bg-[#004d98] text-white"
                      : "bg-[#0d1530] border border-white/10 text-slate-300 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Data Source & Inclusion Toggles */}
          <div className="p-4 space-y-3">
            <div className="text-xs font-bold text-white">Feed Mode</div>
            <div
              className="grid grid-cols-2 gap-1.5"
              role="group"
              aria-label="Data source mode"
            >
              <button
                type="button"
                aria-pressed={dataSource === "live"}
                onClick={() => {
                  setDataSource("live");
                  setIncludeExpired(false);
                }}
                className={`rounded-md px-2.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  dataSource === "live"
                    ? "bg-[#004d98] text-white"
                    : "bg-[#0d1530] border border-white/10 text-slate-300 hover:text-white"
                }`}
              >
                Live Fresh
              </button>
              <button
                type="button"
                aria-pressed={dataSource === "historical"}
                onClick={() => setDataSource("historical")}
                className={`rounded-md px-2.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  dataSource === "historical"
                    ? "bg-[#a50044] text-white"
                    : "bg-[#0d1530] border border-white/10 text-slate-300 hover:text-white"
                }`}
              >
                Archive
              </button>
            </div>

            {dataSource === "live" ? (
              <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includeNear}
                  onChange={(e) => setIncludeNear(e.target.checked)}
                  className="accent-[#edbb00] w-4 h-4 rounded"
                />
                Include Near-Arbs
              </label>
            ) : (
              <label className="flex items-center gap-2.5 text-xs text-[#edbb00] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includeExpired}
                  onChange={(e) => setIncludeExpired(e.target.checked)}
                  className="accent-[#edbb00] w-4 h-4 rounded"
                />
                Show Expired Matches
              </label>
            )}
          </div>

          {/* Calendar Date Range */}
          <div className="p-4 space-y-3">
            <div className="text-xs font-bold text-white">Kickoff Window</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="from-date-input" className="block text-[11px] text-slate-400 mb-1">
                  From
                </label>
                <input
                  id="from-date-input"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#0a1128] px-2 py-1.5 text-[11px] font-mono tabular-nums text-white focus:border-[#edbb00] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="to-date-input" className="block text-[11px] text-slate-400 mb-1">
                  To
                </label>
                <input
                  id="to-date-input"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#0a1128] px-2 py-1.5 text-[11px] font-mono tabular-nums text-white focus:border-[#edbb00] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(0)}
                className={`flex-1 rounded-md border px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap ${
                  fromDate === todayUtc && toDate === todayUtc
                    ? "border-[#edbb00] bg-[#edbb00]/15 text-[#edbb00]"
                    : "border-white/10 bg-[#0d1530] text-slate-300 hover:text-white"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applyPreset(1)}
                className={`flex-1 rounded-md border px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap ${
                  fromDate === todayUtc && toDate === addDaysUtc(todayUtc, 1)
                    ? "border-[#edbb00] bg-[#edbb00]/15 text-[#edbb00]"
                    : "border-white/10 bg-[#0d1530] text-slate-300 hover:text-white"
                }`}
              >
                +2 Days
              </button>
              <button
                type="button"
                onClick={() => applyPreset(3)}
                className={`flex-1 rounded-md border px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap ${
                  fromDate === todayUtc && toDate === addDaysUtc(todayUtc, 3)
                    ? "border-[#edbb00] bg-[#edbb00]/15 text-[#edbb00]"
                    : "border-white/10 bg-[#0d1530] text-slate-300 hover:text-white"
                }`}
              >
                +4 Days
              </button>
            </div>
          </div>

          {/* Total Stake Budget */}
          <div className="p-4 space-y-2">
            <label htmlFor="global-stake-input" className="block text-xs font-bold text-white">
              Total Stake Budget (ZMW / RWF)
            </label>
            <input
              id="global-stake-input"
              type="number"
              min={10}
              step={50}
              value={stake}
              onChange={(e) => setStake(Math.max(10, Number.parseFloat(e.target.value) || 1000))}
              className="w-full rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-sm font-mono tabular-nums font-bold text-[#edbb00] focus:border-[#edbb00] focus:outline-none"
            />
          </div>

          {/* Live Feed Health Summary */}
          {lastLiveScan && (
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white">Live Bookmaker Feeds</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {lastLiveScan.sources.length} books
                </span>
              </div>
              <div className="divide-y divide-white/10">
                {lastLiveScan.sources.map((src) => (
                  <div
                    key={src.slug}
                    title={src.note || src.name}
                    className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="text-slate-200 truncate">{src.name}</span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      <span
                        className={
                          src.status === "ok"
                            ? "text-emerald-400"
                            : src.status === "partial"
                            ? "text-[#edbb00]"
                            : "text-slate-500"
                        }
                      >
                        {src.eventsInRange}
                      </span>
                      {src.marketsExtracted !== undefined && src.marketsExtracted > 0
                        ? ` · ${src.marketsExtracted.toLocaleString()}L`
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Primary Viewport */}
        <main className="flex-1 min-w-0 w-full space-y-5">
          {errorNotice && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-100 flex items-center justify-between gap-3"
            >
              <span>{errorNotice}</span>
              <button
                type="button"
                onClick={() => setErrorNotice("")}
                className="text-rose-200 hover:text-white font-semibold whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {scanNotice && (
            <div className="rounded-lg border border-[#004d98] bg-[#004d98]/20 px-4 py-3 text-xs text-slate-100 flex items-center justify-between gap-3">
              <span>{scanNotice}</span>
              <button
                type="button"
                onClick={() => setScanNotice("")}
                className="text-[#edbb00] hover:text-white font-semibold whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === "opportunities" && (
            <div className="space-y-5">
              {/* Single-Container 4-Column KPI Strip */}
              <section
                aria-label="Live scan summary metrics"
                className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-white/10 border border-white/10 bg-[#111a36] rounded-lg overflow-hidden"
              >
                <div className="p-4">
                  <div className="text-xs text-slate-400">Active Opportunities</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-white mt-1">
                    {summary.total}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">Credible Live Arbs</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-emerald-400 mt-1">
                    {summary.credible}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">Flagged / Verify</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-[#edbb00] mt-1">
                    {summary.flagged}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-400">Best Credible ROI</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-[#edbb00] mt-1">
                    +{summary.bestCredible.toFixed(2)}%
                  </div>
                </div>
              </section>

              {/* Market Coverage Metadata Strip */}
              {lastLiveScan && (
                <div className="text-xs text-slate-300 font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 px-1">
                  <div>
                    Scanned {formatKickoff(lastLiveScan.scannedAt)} ·{" "}
                    {lastLiveScan.totalEventsInRange} active events ·{" "}
                    {lastLiveScan.matchedEvents} matched pairs ·{" "}
                    {lastLiveScan.expiredFilteredOut} expired skipped
                  </div>
                  {lastLiveScan.marketCoverage && (
                    <div className="text-slate-400">
                      H2H {lastLiveScan.marketCoverage.h2h.toLocaleString()} · Totals{" "}
                      {lastLiveScan.marketCoverage.totals.toLocaleString()} · Spreads{" "}
                      {lastLiveScan.marketCoverage.spreads.toLocaleString()} · BTTS{" "}
                      {lastLiveScan.marketCoverage.btts.toLocaleString()} · DNB{" "}
                      {lastLiveScan.marketCoverage.dnb.toLocaleString()} · 1H{" "}
                      {lastLiveScan.marketCoverage.firstHalf.toLocaleString()}
                    </div>
                  )}
                </div>
              )}

              {/* Search & Filter Row */}
              <div className="border border-white/10 bg-[#111a36] rounded-lg p-3 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Search opportunities by team, league, bookmaker, or market"
                    placeholder="Search team, league, bookmaker, or market..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#0a1128] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-[#edbb00] focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter by credibility tier"
                  value={tier}
                  onChange={(e) => setTier(e.target.value as "all" | ArbTier)}
                  className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
                >
                  <option value="all">All Tiers</option>
                  <option value="credible">Credible Only</option>
                  <option value="flagged">Flagged Only</option>
                  <option value="marginal">Marginal / Near</option>
                </select>

                <select
                  aria-label="Filter by market type"
                  value={marketMode}
                  onChange={(e) => setMarketMode(e.target.value as MarketModeFilter)}
                  className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
                >
                  <option value="all">All Market Types</option>
                  <option value="standard">Standard 2/3-Way Only</option>
                  <option value="totals">Totals (Over/Under)</option>
                  <option value="spreads">Spreads / Asian Handicap</option>
                  <option value="btts-dnb">BTTS &amp; Draw No Bet</option>
                  <option value="h1">1st Half (1H)</option>
                  <option value="combo">Cross-Market Combos Only</option>
                  <option value="middles">Conditional Middles</option>
                </select>

                <select
                  aria-label="Filter by sport"
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
                >
                  <option value="all">All Sports</option>
                  {sportsList.map((s) => (
                    <option key={s} value={s.toLowerCase()}>
                      {s}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5">
                  <label htmlFor="min-pct-filter" className="text-xs text-slate-400">
                    Min %
                  </label>
                  <input
                    id="min-pct-filter"
                    type="number"
                    step="0.5"
                    value={minPct}
                    onChange={(e) => setMinPct(e.target.value)}
                    className="w-16 rounded-md border border-white/15 bg-[#0a1128] px-2.5 py-2 text-xs font-mono tabular-nums text-white focus:border-[#edbb00] focus:outline-none"
                  />
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetOpportunityFilters}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0d1530] hover:bg-[#172246] px-3 py-2 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>

              {/* Opportunities Ledger */}
              {loading || scanning ? (
                <div className="border border-white/10 bg-[#111a36] rounded-lg p-12 text-center text-xs text-slate-300">
                  {scanning
                    ? `Scanning real-time odds for ${fromDate} to ${toDate}...`
                    : "Loading arbitrage scan records..."}
                </div>
              ) : opportunities.length === 0 ? (
                <div className="border border-white/10 bg-[#111a36] rounded-lg p-10 text-center space-y-4">
                  <p className="text-sm text-slate-200">
                    No matching arbitrage opportunities found for{" "}
                    <strong className="font-mono tabular-nums text-white">
                      {fromDate}
                      {toDate !== fromDate ? ` -> ${toDate}` : ""}
                    </strong>
                    {lastLiveScan ? ` across ${lastLiveScan.matchedEvents} matched live fixtures` : ""}.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5">
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetOpportunityFilters}
                        className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        Reset Filters
                      </button>
                    )}
                    {dataSource === "live" && !includeNear && (
                      <>
                        <button
                          type="button"
                          onClick={() => setIncludeNear(true)}
                          className="rounded-md bg-[#004d98] hover:bg-[#005eb8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                        >
                          Show Tightest Near-Arbs
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPreset(3)}
                          className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                        >
                          Scan Next 4 Days
                        </button>
                      </>
                    )}
                    {dataSource === "live" && (
                      <button
                        type="button"
                        onClick={() => {
                          setDataSource("historical");
                          setIncludeExpired(true);
                        }}
                        className="rounded-md bg-[#a50044] hover:bg-[#c20050] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        View Archive
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("manual")}
                      className="rounded-md bg-[#edbb00] hover:bg-[#ffd026] px-4 py-2 text-xs font-bold text-[#0a1128] whitespace-nowrap"
                    >
                      Open Manual Scan
                    </button>
                  </div>
                </div>
              ) : (
                <section className="border border-white/10 bg-[#111a36] rounded-lg divide-y divide-white/10 overflow-hidden">
                  {visibleOpportunities.map((opp) => (
                    <article
                      key={opp.id}
                      className={`p-5 transition-colors space-y-3 ${
                        opp.isExpired ? "bg-rose-950/20" : "hover:bg-[#172246]/45"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          {/* Zero-Pill Typographic Metadata Line */}
                          <div className="text-[11px] font-medium text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span
                              className={
                                opp.tier === "credible"
                                  ? "text-emerald-400 font-semibold"
                                  : opp.tier === "flagged"
                                  ? "text-[#edbb00] font-semibold"
                                  : "text-slate-300 font-semibold"
                              }
                            >
                              {opp.tier === "credible"
                                ? "Credible"
                                : opp.tier === "flagged"
                                ? "Flagged — Verify"
                                : opp.arbPct <= 0
                                ? "Near-Arb"
                                : "Marginal"}
                            </span>
                            {opp.isExpired && (
                              <>
                                <span>·</span>
                                <span className="text-rose-400 font-semibold">Expired</span>
                              </>
                            )}
                            <span>·</span>
                            <span>{formatRegionLabel(opp.region)}</span>
                            <span>·</span>
                            <span>{opp.source === "live" ? "Live" : "Archive"}</span>
                            <span>·</span>
                            <span>{opp.sport}</span>
                            <span>·</span>
                            <span>{opp.league}</span>
                            {opp.comboTag && (
                              <>
                                <span>·</span>
                                <span className="text-[#edbb00]">{opp.comboTag}</span>
                              </>
                            )}
                          </div>

                          <h3 className="text-base font-bold text-white leading-snug">
                            {opp.event}
                          </h3>

                          <div className="text-xs text-slate-300 font-mono tabular-nums">
                            {opp.market}
                            {opp.line ? ` (${opp.line})` : ""} · {formatKickoff(opp.startsAt)}
                            {opp.window ? ` (${opp.window})` : ""}
                          </div>

                          {opp.flagReason && (
                            <div className="text-xs text-[#edbb00]">Note: {opp.flagReason}</div>
                          )}
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right font-mono tabular-nums">
                            <div
                              className={`text-xl font-bold ${
                                opp.arbPct > 0 ? "text-emerald-400" : "text-[#edbb00]"
                              }`}
                            >
                              {opp.arbPct > 0
                                ? `+${opp.arbPct.toFixed(2)}%`
                                : `${opp.arbPct.toFixed(2)}%`}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Sum {opp.booksumPct.toFixed(2)}% ·{" "}
                              {(opp.guaranteedProfit || 0) >= 0 ? "Profit +" : "Edge "}
                              {(opp.guaranteedProfit || 0).toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => openInCalculator(opp)}
                            aria-label={`Open ${opp.event} in calculator`}
                            className="inline-flex items-center gap-1 rounded-md bg-[#004d98] hover:bg-[#005eb8] text-white px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
                          >
                            Dutch
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Legs Split Grid */}
                      <div
                        className={`grid grid-cols-1 border border-white/10 rounded-md bg-[#0d1530] ${
                          opp.legs.length <= 2
                            ? "sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/10"
                            : opp.legs.length === 3
                            ? "md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/10"
                            : "sm:grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-white/10"
                        }`}
                      >
                        {opp.legs.map((leg, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{leg.outcome}</div>
                              <div className="text-[11px] text-slate-400 truncate">{leg.book}</div>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <div className="text-[#edbb00] font-bold">
                                @{leg.odds.toFixed(3)}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Stake{" "}
                                {(leg.stake || 0).toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {opp.proof && (
                        <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-emerald-400">
                            {opp.proof.outcomeSpaceSize} score states verified
                          </span>
                          {opp.proof.minimumState && (
                            <span>
                              · Min payout score {opp.proof.minimumState[0]}-
                              {opp.proof.minimumState[1]}
                            </span>
                          )}
                          {opp.proof.overlapStates && opp.proof.overlapStates.length > 0 && (
                            <span className="text-[#edbb00]">
                              · Overlap:{" "}
                              {opp.proof.overlapStates
                                .slice(0, 6)
                                .map(([h, a]) => `${h}-${a}`)
                                .join(", ")}
                            </span>
                          )}
                        </div>
                      )}
                    </article>
                  ))}

                  {visibleCount < opportunities.length && (
                    <div className="p-4 flex justify-center bg-[#0d1530]">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                        className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] px-5 py-2 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        Show More ({opportunities.length - visibleCount} remaining)
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="border border-white/10 bg-[#111a36] rounded-lg p-12 text-center text-xs text-slate-300">
                Loading workspace module...
              </div>
            }
          >
            {activeTab === "manual" && (
              <ManualScanPanel defaultStake={stake} onOpenInCalculator={openInCalculator} />
            )}

            {activeTab === "calculator" && (
              <CalculatorPanel initialOpportunity={selectedForCalc} defaultStake={stake} />
            )}

            {activeTab === "bookmakers" && (
              <BookmakersPanel bookmakers={bookmakers} regionFilter={region} />
            )}

            {activeTab === "reports" && (
              <ReportsPanel
                reports={reportsData?.reports || []}
                nearArbs={reportsData?.nearArbs || null}
              />
            )}

            {activeTab === "ai" && <AiAdvisorPanel opportunities={opportunities} />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
