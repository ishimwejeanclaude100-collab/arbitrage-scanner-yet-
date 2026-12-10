import { useState } from "react";
import { Key, Send, Trash2 } from "lucide-react";
import type { ArbOpportunity } from "../types.ts";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface AiAdvisorPanelProps {
  opportunities: ArbOpportunity[];
}

const NVIDIA_MODELS = [
  { id: "meta/llama-3.1-70b-instruct", name: "Meta Llama 3.1 70B Instruct" },
  { id: "deepseek-ai/deepseek-r1", name: "DeepSeek R1 Reasoning" },
  { id: "mistralai/mistral-large-2-instruct", name: "Mistral Large 2" },
  { id: "meta/llama-3.1-8b-instruct", name: "Meta Llama 3.1 8B (Fast)" },
];

export function AiAdvisorPanel({ opportunities }: AiAdvisorPanelProps) {
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem("nvidia_api_key") || "");
  const [selectedModel, setSelectedModel] = useState<string>("meta/llama-3.1-70b-instruct");
  const [showKeyInput, setShowKeyInput] = useState<boolean>(!localStorage.getItem("nvidia_api_key"));
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "Ready to analyze live cross-book arbitrage feeds via NVIDIA NIM. Select a model above or ask for dutching breakdowns, booksum margin checks, or combo settlement risk review.",
    },
  ]);
  const [input, setInput] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  const saveApiKey = (val: string) => {
    setApiKey(val);
    localStorage.setItem("nvidia_api_key", val.trim());
  };

  const sendMessage = async (customPrompt?: string) => {
    const textToSend = customPrompt || input;
    if (!textToSend.trim() || loading) return;

    const userMsg: Message = { role: "user", content: textToSend };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    if (!customPrompt) setInput("");
    setLoading(true);
    setError("");

    try {
      const topOppsSummary = opportunities
        .slice(0, 10)
        .map(
          (o, idx) =>
            `${idx + 1}. [${o.sport}] ${o.event} (${o.league}) | Market: ${o.market} | Arb: ${o.arbPct.toFixed(
              2
            )}% | Profit: ${o.guaranteedProfit ?? 0} | Legs: ${o.legs
              .map((l) => `${l.book} (${l.outcome} @ ${l.odds})`)
              .join(" vs ")}`
        )
        .join("\n");

      const systemPrompt = `You are a quantitative sports arbitrage analyst. Top live arbitrage opportunities currently scanned:\n${topOppsSummary}\n\nProvide concise, accurate staking insights, booksum math checks, and settlement rule risk notes.`;

      const apiMessages = [
        { role: "system", content: systemPrompt },
        ...newMessages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          messages: apiMessages,
          apiKey: apiKey.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || json.error || "Failed to reach NVIDIA NIM proxy.");
      }

      const assistantReply =
        json.data?.choices?.[0]?.message?.content || "No response returned from model.";
      setMessages([...newMessages, { role: "assistant", content: assistantReply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="border border-white/10 bg-[#111a36] rounded-lg overflow-hidden flex flex-col h-[680px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
        <div>
          <h2 className="text-base font-bold text-white">NVIDIA NIM Quantitative Advisor</h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Direct NVIDIA NIM model switching with live scanned opportunities injected into context.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="nvidia-model-select" className="sr-only">
            NVIDIA NIM Model
          </label>
          <select
            id="nvidia-model-select"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="rounded-md border border-white/15 bg-[#0a1128] px-3 py-2 text-xs text-slate-100 focus:border-[#edbb00] focus:outline-none"
          >
            {NVIDIA_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowKeyInput(!showKeyInput)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
              apiKey
                ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                : "border-[#edbb00]/50 bg-[#edbb00]/10 text-[#edbb00]"
            }`}
          >
            <Key className="w-3.5 h-3.5" />
            {apiKey ? "API Key Saved" : "Configure API Key"}
          </button>
        </div>
      </div>

      {showKeyInput && (
        <div className="px-5 py-3 border-b border-white/10 bg-[#0d1530] flex flex-wrap items-center gap-3">
          <label htmlFor="nvidia-key-input" className="text-xs font-medium text-slate-300 shrink-0">
            NVIDIA Key
          </label>
          <input
            id="nvidia-key-input"
            type="password"
            value={apiKey}
            onChange={(e) => saveApiKey(e.target.value)}
            placeholder="Paste NVIDIA API Key (nvapi-...)"
            className="flex-1 min-w-[220px] rounded-md border border-white/15 bg-[#0a1128] px-3 py-1.5 text-xs font-mono text-white focus:border-[#edbb00] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowKeyInput(false)}
            className="rounded-md bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] px-3.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="px-5 py-2.5 border-b border-rose-500/30 bg-rose-950/40 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 bg-[#0d1530]/60">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            <div className="text-[11px] font-semibold text-slate-400 mb-1">
              {m.role === "user" ? "You" : "NVIDIA NIM Advisor"}
            </div>
            <div
              className={`max-w-[82%] rounded-md px-4 py-3 text-xs sm:text-sm leading-relaxed border ${
                m.role === "user"
                  ? "bg-[#004d98] border-[#005eb8] text-white"
                  : "bg-[#111a36] border-white/10 text-slate-100"
              }`}
            >
              <div className="whitespace-pre-wrap">{m.content}</div>
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs font-mono text-[#edbb00]">
            Querying {selectedModel}...
          </div>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-white/10 bg-[#111a36] space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => sendMessage("Analyze the top 3 most profitable arbitrage opportunities right now.")}
            className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] text-slate-200 px-3 py-1.5 whitespace-nowrap shrink-0"
          >
            Analyze Top 3 Arbs
          </button>
          <button
            type="button"
            onClick={() => sendMessage("What are the key settlement risks in cross-market football combos?")}
            className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] text-slate-200 px-3 py-1.5 whitespace-nowrap shrink-0"
          >
            Combo Settlement Risks
          </button>
          <button
            type="button"
            onClick={() => sendMessage("Suggest optimal stake sizing for multi-bookmaker dutching.")}
            className="rounded-md border border-white/15 bg-[#172246] hover:bg-[#004d98] text-slate-200 px-3 py-1.5 whitespace-nowrap shrink-0"
          >
            Bankroll Sizing
          </button>
          <button
            type="button"
            onClick={() => setMessages([messages[0]])}
            aria-label="Clear chat history"
            className="ml-auto inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-slate-400 hover:text-rose-400 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="ai-prompt-input" className="sr-only">
            Ask NVIDIA NIM Advisor
          </label>
          <input
            id="ai-prompt-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void sendMessage()}
            placeholder="Ask about arbs, booksums, settlement rules, or stake splits..."
            className="flex-1 rounded-md border border-white/15 bg-[#0a1128] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-400 focus:border-[#edbb00] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void sendMessage()}
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#edbb00] hover:bg-[#ffd026] text-[#0a1128] px-4 py-2.5 text-xs font-bold disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </div>
      </div>
    </section>
  );
}
