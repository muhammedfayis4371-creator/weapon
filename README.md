# Daily Market Analysis Overlay + Automated WhatsApp Trade Alert Pipeline

A React + Vite + Tailwind CSS trading analysis desk paired with a security-first local Node.js/Express relay server for automated, high-confluence (`A+`) WhatsApp trade alerts.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure the local relay secrets (never committed):**
   Copy `server/.env.example` to `server/.env` and fill in your active provider (`meta_cloud`, `twilio`, or `custom_webhook`) and optional `GEMINI_API_KEY`.
3. **Run frontend + relay together:**
   ```bash
   npm run dev:full
   ```
   - Frontend: `http://127.0.0.1:5173` (proxies `/api` to `http://127.0.0.1:8787`)
   - Relay: `http://127.0.0.1:8787` (bound strictly to localhost)

## Key Features

- **Security-First Local Relay (`server/`):**
  - Strictly bound to `127.0.0.1`, restricted local CORS, optional `X-Relay-Secret` header check.
  - Zero secrets in frontend code, responses, or logs.
  - Supports **Meta Cloud API** (with 24-hour window detection + `META_TEMPLATE_NAME` fallback), **Twilio** (unguessable short-TTL `/media/:token` staging), and **Custom Webhook** (Bearer + HMAC-SHA256 `X-Webhook-Signature`).
  - MIME validation (`image/png` / `image/jpeg`), `5 MB` decoded payload cap, E.164 recipient check, in-memory dedupe/cooldown guard, and bounded exponential backoff (`429`/`5xx`, max 2 retries).
  - Optional server-side Gemini Vision proxy (`POST /api/analyze-chart`) so `GEMINI_API_KEY` stays out of browser `localStorage`.
- **Upgraded Gemini Vision Schema (`src/services/geminiAnalysis.ts`):**
  - Returns exact execution fields (`action`, `executionType`, `entryPrice`, `entryZoneLow`, `entryZoneHigh`, `stopLossPrice`, `tp1Price`, `tp2Price`, `estimatedRR_tp1`, `estimatedRR_tp2`, `priceSource`, 4–5 factual `reasonSummary` bullets, `invalidationReason`).
  - Explicitly sets `entryPrice: null` and lowers `confidence` when the right-hand price axis is cropped or unreadable.
- **Alert Gatekeeper (`src/services/alertGatekeeper.ts`):**
  - Enforces action, grade, confidence, R:R, BUY/SELL price geometry sanity, News Blackout, Daily Circuit Breaker, Daily Trade Cap, deterministic duplicate fingerprint cooldown, and exact lot sizing (rounded **down** to nearest `0.01`).
- **High-Contrast Annotated Screenshot Export (`src/utils/renderAlertScreenshot.ts`):**
  - Offscreen `<canvas>` up to `1600px` wide with MSNR, Liquidity Sweeps, FVG + 50% CE, Order Flow / OB / CHoCH, TradingView-style Position Box, right-edge price pills, and compact bottom telemetry strip.
- **Safe Delivery Defaults & UX:**
  - `Off` | `Review & Confirm` *(default)* | `Auto-Send Qualified Setups`.
  - Editable Pre-Send Confirmation Modal (live price snapping flips `priceSource` to `MANUAL_CONFIRMED`, live redraws preview + lot sizing + WhatsApp `*markdown*` caption, plus zero-backend `Share via Mobile Sheet` fallback).
  - Optional Live Screen Watch Mode (`getDisplayMedia`) with configurable `3/5/15m` countdown and big `Stop Watch` button.
  - Persistent Alert History Log (`Journal & Audit`) with one-click **`Promote to Trade Journal`**.
  - Floating PiP HUD badge (`WA: AUTO` / `WA: REVIEW` / `WA: OFF`) with dispatch highlight flash.

## Scripts

- `npm run dev` — Vite frontend only
- `npm run server` — Local Express relay only (`127.0.0.1:8787`)
- `npm run dev:full` — Runs Vite + relay together via `concurrently`
- `npm run typecheck` — TypeScript check
- `npm run build` — Production build (`tsc -b && vite build`)
