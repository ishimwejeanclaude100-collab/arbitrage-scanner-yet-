import { useMemo, useState, type ReactNode } from "react";
import { Code2, Search } from "lucide-react";
import type { NearArbItem, ScanReportDoc } from "../types.ts";

interface ReportsPanelProps {
  reports: ScanReportDoc[];
  nearArbs: {
    generated: string;
    near: NearArbItem[];
    valueZone: NearArbItem[];
    scanStats: Record<string, number>;
    winnerbetSweep: Record<string, { chars: number; match_rows: number }>;
  } | null;
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="rounded bg-[#0a1128] px-1.5 py-0.5 font-mono text-[11px] text-[#edbb00]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function MarkdownView({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (line.startsWith("# ")) {
      blocks.push(
        <h3 key={i} className="text-base font-bold text-white border-b border-white/10 pb-2 mt-2">
          {renderInlineBold(line.slice(2))}
        </h3>
      );
      i += 1;
    } else if (line.startsWith("## ")) {
      blocks.push(
        <h4 key={i} className="text-sm font-bold text-[#edbb00] mt-4">
          {renderInlineBold(line.slice(3))}
        </h4>
      );
      i += 1;
    } else if (line.startsWith("### ")) {
      blocks.push(
        <h5 key={i} className="text-xs font-bold text-slate-200 mt-3">
          {renderInlineBold(line.slice(4))}
        </h5>
      );
      i += 1;
    } else if (line.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s:-]+\|/.test(l))
        .map((l) =>
          l
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim())
        );
      if (rows.length > 0) {
        const [header, ...body] = rows;
        blocks.push(
          <div key={`tbl-${i}`} className="overflow-x-auto border border-white/10 rounded-md my-3">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#0d1530] text-[11px] font-semibold text-slate-300 border-b border-white/10">
                <tr>
                  {header.map((cell, ci) => (
                    <th key={ci} className="px-3 py-2">
                      {renderInlineBold(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {body.map((r, ri) => (
                  <tr key={ri} className="hover:bg-[#172246]/50">
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-slate-200">
                        {renderInlineBold(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    } else if (line.trimStart().startsWith("- ") || line.trimStart().startsWith("* ")) {
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].trimStart().startsWith("- ") || lines[i].trimStart().startsWith("* "))
      ) {
        items.push(lines[i].trimStart().slice(2));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-xs text-slate-300">
          {items.map((item, li) => (
            <li key={li}>{renderInlineBold(item)}</li>
          ))}
        </ul>
      );
    } else {
      const paraLines: string[] = [line.trim()];
      i += 1;
      while (i < lines.length) {
        const next = lines[i];
        const trimmed = next.trim();
        if (
          !trimmed ||
          trimmed.startsWith("# ") ||
          trimmed.startsWith("## ") ||
          trimmed.startsWith("### ") ||
          trimmed.startsWith("|") ||
          trimmed.startsWith("- ") ||
          trimmed.startsWith("* ")
        ) {
          break;
        }
        paraLines.push(trimmed);
        i += 1;
      }
      blocks.push(
        <p key={`p-${i}`} className="text-xs text-slate-300 leading-relaxed">
          {renderInlineBold(paraLines.join(" "))}
        </p>
      );
    }
  }

  return <div className="space-y-2">{blocks}</div>;
}

export function ReportsPanel({ reports, nearArbs }: ReportsPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(reports[0]?.id || "");
  const [nearQuery, setNearQuery] = useState<string>("");
  const [showRaw, setShowRaw] = useState<boolean>(false);

  const activeReport =
    reports.find((r) => r.id === selectedId) || reports[0] || null;

  const filteredNear = useMemo(() => {
    const items = nearArbs?.near || [];
    const q = nearQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.home.toLowerCase().includes(q) ||
        item.away.toLowerCase().includes(q) ||
        item.sport.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.books.some((b) => b.toLowerCase().includes(q))
    );
  }, [nearArbs, nearQuery]);

  return (
    <div className="space-y-6">
      {nearArbs && (
        <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
            <div>
              <h2 className="text-base font-bold text-white">Tightest Near-Arb &amp; Value Ledger</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {nearArbs.generated
                  ? `Snapshot ${new Date(nearArbs.generated).toLocaleString()} · Close-margin cross-book pairs`
                  : "Tightest cross-book booksums"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {Object.keys(nearArbs.scanStats).length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
                  {Object.entries(nearArbs.scanStats).map(([k, v], idx) => (
                    <span key={k} className="flex items-center gap-1.5">
                      {idx > 0 && <span className="text-slate-600">·</span>}
                      <span className="capitalize">{k.replace(/([A-Z])/g, " $1").trim()}:</span>
                      <strong className="text-[#edbb00]">{v}</strong>
                    </span>
                  ))}
                </div>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Filter near-arbs by team, sport, or bookmaker"
                  placeholder="Filter near-arbs..."
                  value={nearQuery}
                  onChange={(e) => setNearQuery(e.target.value)}
                  className="rounded-md border border-white/15 bg-[#0a1128] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:border-[#edbb00] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredNear.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-[#0d1530] text-[11px] font-semibold text-slate-300">
                    <th className="px-5 py-2.5">Matchup</th>
                    <th className="px-4 py-2.5">Sport · Market</th>
                    <th className="px-4 py-2.5">Bookmaker Pricing</th>
                    <th className="px-5 py-2.5 text-right">Booksum / Edge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredNear.map((item, idx) => (
                    <tr
                      key={`${item.home}-${item.away}-${item.type}-${idx}`}
                      className="hover:bg-[#172246]/60 transition-colors"
                    >
                      <td className="px-5 py-3 align-top">
                        <div className="font-semibold text-white">
                          {item.home} vs {item.away}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                          {item.when}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top text-slate-300">
                        {item.sport} · {item.type}
                      </td>
                      <td className="px-4 py-3 align-top font-mono tabular-nums text-slate-200">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {Object.entries(item.legs).map(([outcome, odds]) => (
                            <span key={outcome}>
                              {outcome}:{" "}
                              <strong className="text-[#edbb00]">{odds}</strong>{" "}
                              <span className="text-slate-400">@{item.leg_books[outcome]}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-[#edbb00]">{item.booksum_pct}%</div>
                        <div className="text-[11px] text-slate-400">{item.profit_pct}%</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-6 py-8 text-center text-xs text-slate-300">
              {nearQuery ? "No near-arbs match your filter." : "No near-arb records loaded."}
            </div>
          )}
        </section>
      )}

      <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <h2 className="text-base font-bold text-white">Regional Scan Archive Reports</h2>
          <div className="flex flex-wrap items-center gap-2">
            {reports.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  activeReport?.id === r.id
                    ? "bg-[#004d98] text-white"
                    : "border border-white/15 bg-[#0a1128] text-slate-300 hover:text-white"
                }`}
              >
                {r.region.toUpperCase()} · {r.date}
              </button>
            ))}
            {activeReport && (
              <button
                type="button"
                onClick={() => setShowRaw((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showRaw ? "Formatted" : "Raw MD"}
              </button>
            )}
          </div>
        </div>

        {activeReport ? (
          <div className="p-5 overflow-x-auto bg-[#0d1530]">
            {showRaw ? (
              <pre className="whitespace-pre-wrap text-xs font-mono text-slate-200 leading-relaxed">
                {activeReport.markdown}
              </pre>
            ) : (
              <MarkdownView markdown={activeReport.markdown} />
            )}
          </div>
        ) : (
          <div className="p-6 text-center text-xs text-slate-400">
            No archived reports available.
          </div>
        )}
      </section>
    </div>
  );
}
