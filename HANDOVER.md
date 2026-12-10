# Project Handover & Agent Continuity Guide

- **Repository**: `https://github.com/iranzdidier-byte/google-ai-arb-scanners-`
- **Branch**: `main`
- **Latest Commit**: `ba542cb` (feat: complete Inspector audit, robust cross-book scanner, combo engine, regression tests, and NVIDIA NIM AI Advisor integration)
- **Runtime Environment**: React 19 + Vite 8 + Tailwind CSS v4 + Node.js / Express backend (`server.ts`)

---

## 1. Executive Summary & Accomplishments
This repository has undergone a full **Inspector Mode** audit across all pipeline phases (Bookmaker Discovery -> Market/Odds Extraction & Trap Filtering -> Cross-Book Team Matching -> Arbitrage & Combo Math -> UI/API Reporting).
- **Zero-False-Positive Engine**: Strict division isolation (`senior` vs `women` vs `U19-U23` youth cohorts) and robust exonym/demonym team matching (`Eislöwen Dresden` <-> `Dresdner Eislowen`, `Landaluce M.` <-> `Martin Landaluce`).
- **Clean Extractor Guards**: Filtered out 1st-period, 1st-set, early-payout, and team-total traps across Pinnacle, Melbet, 1win, BetPawa ZM, Betway ZM, ForteBet, and Kambi white-label feeds.
- **NVIDIA NIM Integration**: Added a secure proxy endpoint (`/api/ai/chat`) and frontend UI (`AiAdvisorPanel.tsx`) enabling users to query high-performance models (Llama 3.1 70B, DeepSeek R1, Mistral Large 2) using their own NVIDIA API keys (`NVIDIA_API_KEY`).
- **Test Suite**: 100% passing test suite (`npx tsx --test tests/*.test.ts`) covering audit regressions, cross-market combos, deep multi-sport scrapers, and real-time live scanner range checks.

---

## 2. Codebase Structure
- `/server.ts`: Express server entry point mounting API routes (`/api/arbitrage`, `/api/scan`, `/api/ai/chat`, `/api/bookmakers`, `/api/reports`, `/api/research/*`) and Vite middleware.
- `/server/liveScanner.ts`: Multi-bookmaker live scraping, pagination, candidate matching, and cross-book arbitrage detection engine.
- `/server/comboEngine.ts`: Cross-market combo engine (AH + Totals, AH + 1X2, 49-state penalty vectorization, conditional middles).
- `/src/App.tsx`: Main React dashboard with tabbed views (Opportunities, Manual Scan, Dutching Calculator, Bookmakers, Scan Reports, NVIDIA NIM AI Advisor).
- `/src/components/AiAdvisorPanel.tsx`: AI Advisor chat interface for querying NVIDIA NIM models.
- `/tests/*.test.ts`: Node.js test runner test suites (`audit-regressions.test.ts`, `combo-engine.test.ts`, `deep-scanner.test.ts`, `live-scanner.test.ts`).

---

## 3. Instructions for Incoming AI Agents & Developers
1. **Verification**: Always run `npx --yes tsx --test tests/*.test.ts` followed by co-executed `compile_applet` and `lint_applet` before finalizing code changes.
2. **Environment Variables**: Reference `.env.example` for required and optional keys (`NVIDIA_API_KEY`, `APP_API_KEY`, `ODDS_API_KEY`, `FIRECRAWL_API_KEY`).
3. **Security**: Maintain fail-closed authorization checks (`hasValidAppKey`) and sanitize upstream errors to protect user secrets.
