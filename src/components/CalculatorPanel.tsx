import { useEffect, useState } from "react";
import { Check, Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { calculateDutching } from "../lib/arbitrage.ts";
import type { ArbOpportunity } from "../types.ts";

interface CalculatorLegInput {
  id: string;
  outcome: string;
  book: string;
  odds: string;
}

interface CalculatorPanelProps {
  initialOpportunity: ArbOpportunity | null;
  defaultStake: number;
}

const DEFAULT_LEGS_3WAY: CalculatorLegInput[] = [
  { id: "1", outcome: "Home (1)", book: "Pinnacle", odds: "2.15" },
  { id: "2", outcome: "Draw (X)", book: "Unibet (Kambi)", odds: "3.75" },
  { id: "3", outcome: "Away (2)", book: "BetRivers (Kambi)", odds: "4.05" },
];

const DEFAULT_LEGS_2WAY: CalculatorLegInput[] = [
  { id: "1", outcome: "Over 2.5", book: "1win", odds: "2.08" },
  { id: "2", outcome: "Under 2.5", book: "Pinnacle", odds: "2.02" },
];

const DEFAULT_TITLE = "Custom 3-Way (1X2) Arbitrage Template";

export function CalculatorPanel({
  initialOpportunity,
  defaultStake,
}: CalculatorPanelProps) {
  const [stake, setStake] = useState<string>(String(defaultStake));
  const [legs, setLegs] = useState<CalculatorLegInput[]>(DEFAULT_LEGS_3WAY);
  const [title, setTitle] = useState<string>(DEFAULT_TITLE);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    setStake(String(defaultStake));
  }, [defaultStake]);

  useEffect(() => {
    if (!initialOpportunity) return;
    setTitle(`${initialOpportunity.event} (${initialOpportunity.market})`);
    setLegs(
      initialOpportunity.legs.map((l, idx) => ({
        id: String(idx + 1),
        outcome: l.outcome,
        book: l.book,
        odds: String(l.odds),
      }))
    );
  }, [initialOpportunity]);

  const numericStake = Math.max(1, Number.parseFloat(stake) || 1000);
  const result = calculateDutching(
    legs.map((l) => ({
      outcome: l.outcome || "Selection",
      book: l.book || "Bookmaker",
      odds: Number.parseFloat(l.odds),
    })),
    numericStake
  );

  const addLeg = () => {
    setLegs((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        outcome: `Leg ${prev.length + 1}`,
        book: "Bookmaker",
        odds: "2.00",
      },
    ]);
  };

  const removeLeg = (id: string) => {
    if (legs.length <= 2) return;
    setLegs((prev) => prev.filter((l) => l.id !== id));
  };

  const updateLeg = (id: string, field: keyof CalculatorLegInput, val: string) => {
    setLegs((prev) =>
      prev.map((l) => (l.id === id ? { ...l, [field]: val } : l))
    );
  };

  const handleCopySplit = async () => {
    const lines = [
      `${title} | Stake: ${numericStake} | Sum: ${result.booksumPct.toFixed(2)}% | ROI: ${
        result.arbPct > 0 ? "+" : ""
      }${result.arbPct.toFixed(2)}%`,
      ...result.legs.map(
        (l) =>
          `- ${l.outcome} @ ${l.book} (${l.odds.toFixed(3)}): Stake ${l.stake.toFixed(
            2
          )} -> Return ${l.payout.toFixed(2)}`
      ),
      `Guaranteed Payout: ${result.guaranteedPayout.toFixed(2)} (Net ${
        result.guaranteedProfit >= 0 ? "+" : ""
      }${result.guaranteedProfit.toFixed(2)})`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-7 border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white">Dutching Stake Allocator</h2>
            <p className="text-xs text-slate-300 mt-0.5 truncate">{title}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTitle("Custom 2-Way (O/U or ML) Template");
                setLegs(DEFAULT_LEGS_2WAY);
              }}
              className="border border-white/15 bg-[#172246] hover:bg-[#004d98] text-slate-100 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              2-Way Preset
            </button>
            <button
              type="button"
              onClick={() => {
                setTitle(DEFAULT_TITLE);
                setLegs(DEFAULT_LEGS_3WAY);
              }}
              className="inline-flex items-center gap-1.5 border border-white/15 bg-[#172246] hover:bg-[#004d98] text-slate-100 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset 3-Way
            </button>
            <button
              type="button"
              onClick={addLeg}
              className="inline-flex items-center gap-1.5 bg-[#004d98] hover:bg-[#005eb8] text-white rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Leg
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-white/10">
            <div>
              <label
                htmlFor="calc-total-stake"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Total Stake Budget (ZMW / RWF)
              </label>
              <input
                id="calc-total-stake"
                type="number"
                min="1"
                step="10"
                value={stake}
                onChange={(e) => setStake(e.target.value)}
                className="w-56 rounded-md border border-white/15 bg-[#0a1128] px-3.5 py-2 text-sm font-mono tabular-nums text-white focus:border-[#edbb00] focus:outline-none"
              />
            </div>
            <p className="text-xs text-slate-400">
              Weighted by inverse odds to equalize worst-case net payout.
            </p>
          </div>

          <div className="divide-y divide-white/10 border border-white/10 rounded-md overflow-hidden bg-[#0d1530]">
            {legs.map((leg, idx) => (
              <div
                key={leg.id}
                className="grid grid-cols-12 gap-3 items-end p-3.5"
              >
                <div className="col-span-12 sm:col-span-4">
                  <label
                    htmlFor={`calc-outcome-${leg.id}`}
                    className="block text-[11px] font-medium text-slate-400 mb-1"
                  >
                    Outcome {idx + 1}
                  </label>
                  <input
                    id={`calc-outcome-${leg.id}`}
                    type="text"
                    value={leg.outcome}
                    onChange={(e) => updateLeg(leg.id, "outcome", e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#0a1128] px-2.5 py-1.5 text-xs text-white focus:border-[#edbb00] focus:outline-none"
                  />
                </div>
                <div className="col-span-6 sm:col-span-4">
                  <label
                    htmlFor={`calc-book-${leg.id}`}
                    className="block text-[11px] font-medium text-slate-400 mb-1"
                  >
                    Bookmaker
                  </label>
                  <input
                    id={`calc-book-${leg.id}`}
                    type="text"
                    value={leg.book}
                    onChange={(e) => updateLeg(leg.id, "book", e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#0a1128] px-2.5 py-1.5 text-xs text-white focus:border-[#edbb00] focus:outline-none"
                  />
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <label
                    htmlFor={`calc-odds-${leg.id}`}
                    className="block text-[11px] font-medium text-slate-400 mb-1"
                  >
                    Decimal Odds
                  </label>
                  <input
                    id={`calc-odds-${leg.id}`}
                    type="number"
                    step="0.01"
                    min="1.01"
                    value={leg.odds}
                    onChange={(e) => updateLeg(leg.id, "odds", e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#0a1128] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#edbb00] font-semibold focus:border-[#edbb00] focus:outline-none"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeLeg(leg.id)}
                    disabled={legs.length <= 2}
                    aria-label={`Remove leg ${idx + 1} (${leg.outcome})`}
                    className="p-2 rounded-md text-slate-400 hover:text-rose-400 hover:bg-white/5 disabled:opacity-30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="lg:col-span-5 border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <h3 className="text-base font-bold text-white">Equalized Payout Summary</h3>
          <button
            type="button"
            onClick={() => void handleCopySplit()}
            disabled={result.legs.length === 0}
            className="inline-flex items-center gap-1.5 bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] rounded-md px-3.5 py-1.5 text-xs font-bold disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Split
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 divide-x divide-y divide-white/10 border-b border-white/10 bg-[#0d1530]">
          <div className="p-4">
            <div className="text-xs text-slate-400">Cross-Book Sum</div>
            <div className="text-xl font-mono tabular-nums font-bold text-white mt-1">
              {result.booksumPct.toFixed(2)}%
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-400">
              {result.isArb ? "Arbitrage ROI (Positive)" : "Edge (Negative / Hold)"}
            </div>
            <div
              className={`text-xl font-mono tabular-nums font-bold mt-1 ${
                result.isArb ? "text-emerald-400" : "text-[#edbb00]"
              }`}
            >
              {result.arbPct > 0 ? `+${result.arbPct.toFixed(2)}%` : `${result.arbPct.toFixed(2)}%`}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-400">Min Guaranteed Payout</div>
            <div className="text-lg font-mono tabular-nums font-bold text-white mt-1">
              {result.guaranteedPayout.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-400">Worst-Case Net Profit</div>
            <div
              className={`text-lg font-mono tabular-nums font-bold mt-1 ${
                result.guaranteedProfit >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {result.guaranteedProfit >= 0 ? "+" : ""}
              {result.guaranteedProfit.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-3">
          <div className="text-xs font-semibold text-slate-300">Recommended Stakes per Leg</div>
          <div className="divide-y divide-white/10 border border-white/10 rounded-md bg-[#0d1530]">
            {result.legs.map((l, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">
                    {l.outcome} <span className="font-normal text-slate-400">· {l.book}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                    Odds {l.odds.toFixed(3)} · Implied {l.impliedPct.toFixed(2)}%
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-[#edbb00] font-bold">
                    Stake {l.stake.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Returns {l.payout.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
