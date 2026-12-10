import type { BookmakerInfo, MarketRegion } from "../types.ts";

interface BookmakersPanelProps {
  bookmakers: BookmakerInfo[];
  regionFilter: "all" | MarketRegion;
}

export function BookmakersPanel({ bookmakers, regionFilter }: BookmakersPanelProps) {
  const visible =
    regionFilter === "all"
      ? bookmakers
      : bookmakers.filter((b) => b.region === regionFilter);

  return (
    <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-4 px-5 py-4 border-b border-white/10">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight">
            Bookmaker Coverage Matrix
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Direct JSON gateways and structured DOM adapters paired with Firecrawl fallback on gated feeds.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-[#edbb00]">
          {visible.length} active feeds
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-slate-300">
          No bookmakers match the selected region scope.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 bg-[#0d1530] text-[11px] font-semibold text-slate-300">
                <th className="px-5 py-3">Bookmaker</th>
                <th className="px-4 py-3">Region</th>
                <th className="px-4 py-3">Capture Method</th>
                <th className="px-4 py-3 text-right">Events</th>
                <th className="px-4 py-3 text-right">Lines</th>
                <th className="px-4 py-3 text-right">Sports</th>
                <th className="px-5 py-3">Coverage Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {visible.map((b) => (
                <tr key={b.slug} className="hover:bg-[#172246]/70 transition-colors">
                  <td className="px-5 py-3.5 align-top">
                    <div className="font-semibold text-white whitespace-nowrap">{b.name}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">{b.slug}</div>
                  </td>
                  <td className="px-4 py-3.5 align-top whitespace-nowrap text-slate-200 font-medium capitalize">
                    {b.region} · {b.countryFlag}
                  </td>
                  <td className="px-4 py-3.5 align-top text-[#edbb00] font-medium">
                    {b.mode}
                  </td>
                  <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums text-white font-semibold">
                    {b.liveEventsInRange !== undefined
                      ? b.liveEventsInRange.toLocaleString()
                      : b.eventsCaptured.toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums text-slate-300">
                    {b.liveMarketsExtracted !== undefined
                      ? b.liveMarketsExtracted.toLocaleString()
                      : b.pricedMatches !== undefined
                      ? b.pricedMatches.toLocaleString()
                      : "—"}
                  </td>
                  <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums text-slate-200">
                    {b.sportsCovered}
                  </td>
                  <td className="px-5 py-3.5 align-top text-slate-300 max-w-md leading-relaxed">
                    {b.notes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
