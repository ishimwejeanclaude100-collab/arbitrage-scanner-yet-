import { useState, type ChangeEvent } from "react";
import { ArrowUpRight, Download, Play, Plus, Trash2, Upload } from "lucide-react";
import type {
  ArbOpportunity,
  ComboScanMode,
  CompoundingScheduleResult,
  ManualScanResult,
} from "../types.ts";

interface ManualSnapshotInput {
  id: string;
  filename: string;
  bookmaker: string;
  content: string;
}

interface ManualScanPanelProps {
  defaultStake: number;
  onOpenInCalculator: (opp: ArbOpportunity) => void;
}

type ResultTab = "standard" | "middles" | "ah-ft" | "ah-h1" | "diagnostics";

const MODE_LABELS: Array<{ id: Exclude<ComboScanMode, "all">; label: string; hint: string }> = [
  { id: "standard", label: "Standard & Combos", hint: "AH/DC/BTTS/TOTAL cross-market combos" },
  { id: "middles", label: "Conditional Middles", hint: "Simultaneous win overlap states" },
  { id: "ah-ft", label: "Derived AH·FT", hint: "Full-time +AH + DC 1X parity" },
  { id: "ah-h1", label: "Derived AH·1H", hint: "First-half +AH + DC 1X parity" },
];

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ManualScanPanel({ defaultStake, onOpenInCalculator }: ManualScanPanelProps) {
  const [files, setFiles] = useState<ManualSnapshotInput[]>([]);
  const [pasteBookmaker, setPasteBookmaker] = useState<string>("auto");
  const [pasteFilename, setPasteFilename] = useState<string>("scraped_snapshot.json");
  const [pasteContent, setPasteContent] = useState<string>("");
  const [selectedModes, setSelectedModes] = useState<Array<Exclude<ComboScanMode, "all">>>([
    "standard",
    "middles",
    "ah-ft",
    "ah-h1",
  ]);
  const [running, setRunning] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [result, setResult] = useState<ManualScanResult | null>(null);
  const [resultTab, setResultTab] = useState<ResultTab>("standard");

  const [capital, setCapital] = useState<number>(defaultStake || 1000);
  const [maxMatches, setMaxMatches] = useState<number>(8);
  const [scheduleMode, setScheduleMode] = useState<Exclude<ComboScanMode, "all">>("standard");
  const [buildingSchedule, setBuildingSchedule] = useState<boolean>(false);
  const [scheduleResult, setScheduleResult] = useState<CompoundingScheduleResult | null>(null);

  const toggleMode = (mode: Exclude<ComboScanMode, "all">) => {
    setSelectedModes((prev) =>
      prev.includes(mode)
        ? prev.length > 1
          ? prev.filter((m) => m !== mode)
          : prev
        : [...prev, mode]
    );
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    setErrorMsg("");
    try {
      const loaded = await Promise.all(
        picked.slice(0, 10 - files.length).map(async (f, idx) => ({
          id: `${Date.now()}-${idx}-${f.name}`,
          filename: f.name,
          bookmaker: pasteBookmaker,
          content: await f.text(),
        }))
      );
      setFiles((prev) => [...prev, ...loaded].slice(0, 10));
    } catch {
      setErrorMsg("Failed to read uploaded JSON snapshot file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleAddPasted = () => {
    if (!pasteContent.trim()) {
      setErrorMsg("Paste valid JSON content before staging a snapshot.");
      return;
    }
    try {
      JSON.parse(pasteContent);
    } catch {
      setErrorMsg("Pasted text is not valid JSON.");
      return;
    }
    setErrorMsg("");
    setFiles((prev) =>
      [
        ...prev,
        {
          id: `${Date.now()}-paste`,
          filename: pasteFilename.trim() || "pasted_snapshot.json",
          bookmaker: pasteBookmaker,
          content: pasteContent,
        },
      ].slice(0, 10)
    );
    setPasteContent("");
  };

  const executeScan = async (
    targetFiles = files,
    modesToRun: ComboScanMode[] = selectedModes
  ) => {
    if (!targetFiles.length) {
      setErrorMsg("Upload or paste at least one scraped JSON file (or load the built-in sample).");
      return;
    }
    setRunning(true);
    setErrorMsg("");
    setScheduleResult(null);
    try {
      const res = await fetch("/api/manual-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: targetFiles.map((f) => ({
            filename: f.filename,
            bookmaker: f.bookmaker,
            content: f.content,
          })),
          modes: modesToRun,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        result?: ManualScanResult;
        error?: string;
        message?: string;
      };
      if (!res.ok || !json.result) {
        setErrorMsg(json.message || json.error || `HTTP ${res.status}`);
        return;
      }
      setResult(json.result);
      if (json.result.arbitrages.length > 0) setResultTab("standard");
      else if (json.result.middles.length > 0) setResultTab("middles");
      else if (json.result.ahFullTimeArbs.length > 0) setResultTab("ah-ft");
      else setResultTab("diagnostics");
    } catch {
      setErrorMsg("Deep combo scan request failed.");
    } finally {
      setRunning(false);
    }
  };

  const loadSampleAndRun = async () => {
    setErrorMsg("");
    setRunning(true);
    setScheduleResult(null);
    try {
      const sampleRes = await fetch("/api/manual-scan/sample");
      if (!sampleRes.ok) throw new Error(`HTTP ${sampleRes.status}`);
      const sampleJson = (await sampleRes.json()) as {
        files: Array<{ filename: string; bookmaker: string; content: string }>;
      };
      const staged = sampleJson.files.map((f, i) => ({
        id: `sample-${i}`,
        filename: f.filename,
        bookmaker: f.bookmaker,
        content: f.content,
      }));
      setFiles(staged);
      await executeScan(staged, selectedModes);
    } catch {
      setErrorMsg("Could not load built-in multi-book sample snapshots.");
      setRunning(false);
    }
  };

  const handleBuildSchedule = async () => {
    if (!result) return;
    setBuildingSchedule(true);
    setErrorMsg("");
    try {
      const pool =
        scheduleMode === "middles"
          ? result.middles
          : scheduleMode === "ah-ft"
          ? result.ahFullTimeArbs
          : scheduleMode === "ah-h1"
          ? result.ahFirstHalfArbs
          : result.arbitrages;
      const res = await fetch("/api/manual-scan/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          capital: Math.max(1, capital || 1000),
          maxMatches,
          scheduleMode,
          opportunities: pool,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        schedule?: CompoundingScheduleResult;
        error?: string;
      };
      if (!res.ok || !json.schedule) {
        setErrorMsg(json.error || `Schedule build failed (HTTP ${res.status})`);
        return;
      }
      setScheduleResult(json.schedule);
    } catch {
      setErrorMsg("Failed to build compounding schedule.");
    } finally {
      setBuildingSchedule(false);
    }
  };

  const renderOpportunityRow = (opp: ArbOpportunity) => {
    const isMiddle = opp.classification === "VERIFIED_PROFITABLE_MIDDLE";
    return (
      <article key={opp.id} className="p-5 hover:bg-[#172246]/50 transition-colors space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] font-medium text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={isMiddle ? "text-[#edbb00] font-semibold" : "text-emerald-400 font-semibold"}>
                {isMiddle ? "Conditional Overlap" : "Guaranteed Min Return"}
              </span>
              <span>·</span>
              <span>{opp.scope === "within_book" ? "Within Book" : "Cross-Book"}</span>
              {opp.comboTag && (
                <>
                  <span>·</span>
                  <span className="text-slate-200">{opp.comboTag}</span>
                </>
              )}
              <span>·</span>
              <span>{opp.league}</span>
              <span>·</span>
              <span>
                {opp.market}
                {opp.line ? ` (${opp.line})` : ""}
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums text-slate-300">{opp.startsAt}</span>
            </div>

            <h4 className="text-sm sm:text-base font-bold text-white">{opp.event}</h4>

            {opp.flagReason && (
              <div className="text-xs text-[#edbb00]">Note: {opp.flagReason}</div>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right font-mono tabular-nums">
              <div className={`text-lg font-bold ${isMiddle ? "text-[#edbb00]" : "text-emerald-400"}`}>
                +{opp.arbPct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-slate-400">
                Booksum {opp.booksumPct.toFixed(2)}%
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenInCalculator(opp)}
              aria-label={`Open ${opp.event} in calculator`}
              className="inline-flex items-center gap-1 rounded-md bg-[#004d98] hover:bg-[#005eb8] text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Dutch
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/10 border border-white/10 rounded-md bg-[#0d1530]">
          {opp.legs.map((leg, i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-white truncate">{leg.outcome}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {leg.book} {leg.rawMarket ? `· ${leg.rawMarket}` : ""}
                </div>
                {leg.derivedRule && (
                  <div className="text-[10px] font-mono text-[#edbb00] mt-0.5 truncate">
                    {leg.derivedRule}
                  </div>
                )}
              </div>
              <div className="font-mono tabular-nums text-[#edbb00] font-bold shrink-0">
                @{leg.odds.toFixed(3)}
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
                · Worst-case score {opp.proof.minimumState[0]}-{opp.proof.minimumState[1]}
              </span>
            )}
            {opp.proof.overlapStates && opp.proof.overlapStates.length > 0 && (
              <span className="text-[#edbb00]">
                · Overlap scores:{" "}
                {opp.proof.overlapStates
                  .slice(0, 6)
                  .map(([h, a]) => `${h}-${a}`)
                  .join(", ")}
                {opp.proof.overlapStates.length > 6 ? "..." : ""}
              </span>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Intake & Proof Workbench */}
      <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white">
              Manual Snapshot &amp; Cross-Market Combo Scanner
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Ingests Winner, 1win, 1xBet, ForteBet, and Melbet JSON exports. Verifies exhaustive goal states and auto-aligns reversed fixtures.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSampleAndRun()}
            disabled={running}
            className="rounded-md bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] px-4 py-2 text-xs font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Load Sample &amp; Scan
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5 text-[#edbb00]" />
                Upload JSON Snapshot
                <input
                  type="file"
                  accept=".json,application/json"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2">
                <label htmlFor="manual-bookmaker-select" className="text-xs text-slate-400">
                  Bookmaker
                </label>
                <select
                  id="manual-bookmaker-select"
                  value={pasteBookmaker}
                  onChange={(e) => setPasteBookmaker(e.target.value)}
                  className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="winner">Winner.rw</option>
                  <option value="1win">1win</option>
                  <option value="1xbet">1xBet</option>
                  <option value="fortebet">ForteBet</option>
                  <option value="melbet">Melbet</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">
                Staged Snapshots ({files.length}/10)
              </div>
              {files.length === 0 ? (
                <div className="rounded-md border border-dashed border-white/15 bg-[#0d1530] p-5 text-center text-xs text-slate-400">
                  No JSON snapshots staged yet. Upload files, paste JSON payload, or click Load Sample &amp; Scan.
                </div>
              ) : (
                <div className="divide-y divide-white/10 border border-white/10 rounded-md bg-[#0d1530] max-h-44 overflow-y-auto">
                  {files.map((f) => (
                    <div key={f.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                      <div className="truncate">
                        <span className="font-mono text-white">{f.filename}</span>
                        <span className="text-[#edbb00] ml-2">· {f.bookmaker}</span>
                        <span className="text-slate-400 ml-2">
                          · {(f.content.length / 1024).toFixed(1)} KB
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                        className="text-slate-400 hover:text-rose-400 p-1"
                        aria-label={`Remove ${f.filename}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2">
              <label htmlFor="paste-snapshot-filename" className="sr-only">
                Pasted snapshot filename
              </label>
              <input
                id="paste-snapshot-filename"
                type="text"
                value={pasteFilename}
                onChange={(e) => setPasteFilename(e.target.value)}
                placeholder="snapshot_name.json"
                className="flex-1 rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs font-mono text-white focus:border-[#edbb00] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddPasted}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#004d98] hover:bg-[#005eb8] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Stage Paste
              </button>
            </div>
            <label htmlFor="paste-snapshot-json" className="sr-only">
              Pasted scraped JSON content
            </label>
            <textarea
              id="paste-snapshot-json"
              rows={5}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder='Paste scraped JSON array or object (e.g. {"bookmaker":"winner","events":[...]})'
              className="w-full rounded-md border border-white/15 bg-[#0a1128] p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-[#edbb00] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-white/10 bg-[#0d1530]">
          <div className="flex flex-wrap gap-2">
            {MODE_LABELS.map((m) => {
              const active = selectedModes.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleMode(m.id)}
                  title={m.hint}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                    active
                      ? "border-[#004d98] bg-[#004d98] text-white"
                      : "border-white/15 bg-[#0a1128] text-slate-300 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void executeScan()}
            disabled={running || files.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] px-4 py-2 text-xs font-bold disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? "Evaluating Proofs..." : "Run Deep Combo Scan"}
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="px-5 py-2.5 border-t border-rose-500/40 bg-rose-950/40 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </section>

      {result && (
        <>
          {/* Flat Summary Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-white/10 border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
            <div className="p-4">
              <div className="text-xs text-slate-400">Matched Fixtures</div>
              <div className="text-xl font-mono tabular-nums font-bold text-white mt-1">
                {result.summary.matchedEvents}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-400">Reversed Flips</div>
              <div className="text-xl font-mono tabular-nums font-bold text-slate-200 mt-1">
                {result.summary.reversedEvents}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-400">Verified Arbs</div>
              <div className="text-xl font-mono tabular-nums font-bold text-emerald-400 mt-1">
                {result.summary.verifiedArbs}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-400">Cross-Market Combos</div>
              <div className="text-xl font-mono tabular-nums font-bold text-[#edbb00] mt-1">
                {result.summary.crossMarketCombos}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-400">Profitable Middles</div>
              <div className="text-xl font-mono tabular-nums font-bold text-[#edbb00] mt-1">
                {result.summary.verifiedMiddles}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-400">Derived AH·FT / 1H</div>
              <div className="text-xl font-mono tabular-nums font-bold text-white mt-1">
                {result.summary.verifiedAhFullTime} / {result.summary.verifiedAhFirstHalf}
              </div>
            </div>
          </section>

          {/* Sub-Tabs & Ledger */}
          <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
            <div
              className="flex flex-wrap items-center gap-6 px-5 border-b border-white/10 bg-[#0d1530]"
              role="tablist"
              aria-label="Manual scan result categories"
            >
              {(
                [
                  { id: "standard", label: `Standard & Combos (${result.arbitrages.length})` },
                  { id: "middles", label: `Conditional Middles (${result.middles.length})` },
                  { id: "ah-ft", label: `Derived AH·FT (${result.ahFullTimeArbs.length})` },
                  { id: "ah-h1", label: `Derived AH·1H (${result.ahFirstHalfArbs.length})` },
                  { id: "diagnostics", label: "Alignments & Rejections" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={resultTab === t.id}
                  onClick={() => setResultTab(t.id)}
                  className={`py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    resultTab === t.id
                      ? "border-[#edbb00] text-white"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {resultTab === "standard" && (
              <div className="divide-y divide-white/10">
                {result.arbitrages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No verified standard or cross-market guaranteed arbitrages found.
                  </div>
                ) : (
                  result.arbitrages.map(renderOpportunityRow)
                )}
              </div>
            )}

            {resultTab === "middles" && (
              <div className="divide-y divide-white/10">
                {result.middles.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No conditional overlap middles found in these snapshots.
                  </div>
                ) : (
                  result.middles.map(renderOpportunityRow)
                )}
              </div>
            )}

            {resultTab === "ah-ft" && (
              <div className="divide-y divide-white/10">
                {result.ahFullTimeArbs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No Derived Full-Time +AH paired against DC 1X opportunities found.
                  </div>
                ) : (
                  result.ahFullTimeArbs.map(renderOpportunityRow)
                )}
              </div>
            )}

            {resultTab === "ah-h1" && (
              <div className="divide-y divide-white/10">
                {result.ahFirstHalfArbs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No Derived 1st-Half +AH paired against 1H DC 1X opportunities found.
                  </div>
                ) : (
                  result.ahFirstHalfArbs.map(renderOpportunityRow)
                )}
              </div>
            )}

            {resultTab === "diagnostics" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
                <div className="p-5 space-y-4">
                  <h3 className="text-xs font-bold text-white">Snapshot Ingestion Profiles</h3>
                  <div className="divide-y divide-white/10 border border-white/10 rounded-md bg-[#0d1530]">
                    {result.profiles.map((p, idx) => (
                      <div key={idx} className="p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            {p.bookmaker} ({p.filename})
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">sha256:{p.sha256}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {p.eventCount} events · {p.rawMarketCount} raw markets ·{" "}
                          <span className="text-emerald-400">{p.normalizedOfferCount} normalized offers</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <h3 className="text-xs font-bold text-white pt-2">
                    Cross-Book Alignments ({result.eventMatches.length})
                  </h3>
                  <div className="divide-y divide-white/10 border border-white/10 rounded-md bg-[#0d1530] max-h-56 overflow-y-auto">
                    {result.eventMatches.map((m, idx) => (
                      <div key={idx} className="flex items-center justify-between px-3 py-2 text-xs">
                        <div>
                          <div className="text-white font-medium">
                            {m.home} vs {m.away}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {m.leftBook} ↔ {m.rightBook} · Δ{m.timeDifferenceSeconds}s
                          </div>
                        </div>
                        <span className="text-[11px] font-mono uppercase text-[#edbb00]">
                          {m.orientation}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <h3 className="text-xs font-bold text-white">
                    Candidate Proof Rejections ({result.summary.candidatesEvaluated} pairs)
                  </h3>
                  <div className="divide-y divide-white/10 border border-white/10 rounded-md bg-[#0d1530]">
                    {Object.entries(result.summary.rejectionBreakdown).length === 0 ? (
                      <div className="p-3 text-xs text-slate-400">Zero candidate rejections recorded.</div>
                    ) : (
                      Object.entries(result.summary.rejectionBreakdown).map(([reason, count]) => (
                        <div key={reason} className="flex items-center justify-between px-3 py-2 text-xs">
                          <span className="font-mono text-slate-300">{reason}</span>
                          <span className="font-mono tabular-nums text-[#edbb00] font-bold">{count}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Compounding Schedule Builder */}
          <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
              <div>
                <h3 className="text-base font-bold text-white">
                  Sequential Compounding Schedule Builder
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Chains future non-overlapping verified opportunities with a 60-minute buffer and whole-unit payout parity gate.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <label className="flex items-center gap-2 rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5">
                  <span className="text-slate-400">Bank</span>
                  <input
                    type="number"
                    min={10}
                    value={capital}
                    onChange={(e) => setCapital(Math.max(1, Number(e.target.value) || 1000))}
                    className="w-20 bg-transparent font-mono tabular-nums font-bold text-[#edbb00] focus:outline-none text-right"
                  />
                </label>

                <label className="flex items-center gap-2 rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5">
                  <span className="text-slate-400">Max</span>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={maxMatches}
                    onChange={(e) => setMaxMatches(Math.min(15, Math.max(1, Number(e.target.value) || 8)))}
                    className="w-12 bg-transparent font-mono tabular-nums font-bold text-white focus:outline-none text-right"
                  />
                </label>

                <select
                  aria-label="Schedule mode"
                  value={scheduleMode}
                  onChange={(e) => setScheduleMode(e.target.value as Exclude<ComboScanMode, "all">)}
                  className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
                >
                  <option value="standard">Standard &amp; Combos</option>
                  <option value="ah-ft">Derived AH·FT</option>
                  <option value="ah-h1">Derived AH·1H</option>
                  <option value="middles">Conditional Middles</option>
                </select>

                <button
                  type="button"
                  onClick={() => void handleBuildSchedule()}
                  disabled={buildingSchedule}
                  className="rounded-md bg-[#004d98] hover:bg-[#005eb8] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {buildingSchedule ? "Building..." : "Build Schedule"}
                </button>
              </div>
            </div>

            {scheduleResult && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-300">
                    <span>
                      Initial: <strong className="text-white">{scheduleResult.capital.toLocaleString()}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Final:{" "}
                      <strong className="text-emerald-400">{scheduleResult.finalBank.toLocaleString()}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      ROI:{" "}
                      <strong className="text-[#edbb00]">
                        +{scheduleResult.totalRoiPct.toFixed(2)}% ({scheduleResult.multiplier.toFixed(4)}x)
                      </strong>
                    </span>
                    <span>· Basis: {scheduleResult.returnBasis}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `compounding-schedule-${scheduleResult.scheduleMode}.csv`,
                          scheduleResult.csv,
                          "text/csv;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `compounding-schedule-${scheduleResult.scheduleMode}.txt`,
                          scheduleResult.text,
                          "text/plain;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export TXT
                    </button>
                  </div>
                </div>

                {scheduleResult.schedule.length === 0 ? (
                  <div className="rounded-md border border-white/10 bg-[#0d1530] p-4 text-xs text-slate-300">
                    No sequential future legs met the 60-minute gap &amp; parity gates.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-white/10 rounded-md">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#0d1530] text-[11px] font-semibold text-slate-300 border-b border-white/10">
                        <tr>
                          <th className="px-4 py-2.5">#</th>
                          <th className="px-4 py-2.5">Fixture &amp; Gap</th>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-4 py-2.5">Legs (Stake)</th>
                          <th className="px-4 py-2.5 text-right">Bankroll</th>
                          <th className="px-4 py-2.5 text-right">Min Payout</th>
                          <th className="px-4 py-2.5 text-right">Parity Δ%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10 bg-[#0a1128]/50">
                        {scheduleResult.schedule.map((item) => (
                          <tr key={item.sequence}>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-300">
                              {item.sequence}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-white">{item.event}</div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                {item.startTime}
                                {item.gapFromPreviousMinutes !== null
                                  ? ` · +${item.gapFromPreviousMinutes}m gap`
                                  : ""}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-slate-300">{item.type}</td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-[11px] text-slate-200">
                              {item.legs.map((l, idx) => (
                                <div key={idx}>
                                  {l.book} {l.selection} @{l.odds} ({l.stake.toLocaleString()})
                                </div>
                              ))}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-white">
                              {item.bankroll.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400 font-bold">
                              {item.minimumPayout.toLocaleString()} (+{item.profit.toLocaleString()})
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                              {item.payoutVariancePct.toFixed(3)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
