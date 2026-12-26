import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  MonitorPlay,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Upload,
  XCircle,
} from 'lucide-react';
import { INSTRUMENT_LIST, INSTRUMENT_SPECS, TIMEFRAME_LIST, formatPrice } from '../config/instruments';
import { renderAlertScreenshot, type RenderedScreenshot } from '../utils/renderAlertScreenshot';
import { getCurrentSessionInfo } from '../services/riskEngine';
import type {
  AppSettings,
  GatekeeperResult,
  InstrumentSymbol,
  MarketAnalysisResult,
  OverlayVisibility,
  Timeframe,
  WhatsAppDeliveryMode,
} from '../types';

interface OverlayLabViewProps {
  settings: AppSettings;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  pair: InstrumentSymbol;
  setPair: (p: InstrumentSymbol) => void;
  timeframe: Timeframe;
  setTimeframe: (tf: Timeframe) => void;
  analysis: MarketAnalysisResult | null;
  gatekeeper: GatekeeperResult | null;
  sourceImageDataUrl: string | null;
  isAnalyzing: boolean;
  analysisError: string | null;
  onImageLoaded: (dataUrl: string) => void;
  onRunAnalysis: (overrideDataUrl?: string) => void;
  onLoadDemoSetup: () => void;
  onOpenConfirmModal: (forceResend?: boolean) => void;
  // Live Screen Watch props
  liveStreamActive: boolean;
  autoWatchEnabled: boolean;
  watchCountdownSec: number;
  watchStatusNote: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  onStartScreenCapture: () => void;
  onStopScreenCapture: () => void;
  onToggleAutoWatch: (enabled: boolean) => void;
  onCaptureAndAnalyzeNow: () => void;
}

export function OverlayLabView({
  settings,
  onUpdateSettings,
  pair,
  setPair,
  timeframe,
  setTimeframe,
  analysis,
  gatekeeper,
  sourceImageDataUrl,
  isAnalyzing,
  analysisError,
  onImageLoaded,
  onRunAnalysis,
  onLoadDemoSetup,
  onOpenConfirmModal,
  liveStreamActive,
  autoWatchEnabled,
  watchCountdownSec,
  watchStatusNote,
  videoRef,
  onStartScreenCapture,
  onStopScreenCapture,
  onToggleAutoWatch,
  onCaptureAndAnalyzeNow,
}: OverlayLabViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rendered, setRendered] = useState<RenderedScreenshot | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const session = getCurrentSessionInfo();
  const spec = INSTRUMENT_SPECS[pair];

  useEffect(() => {
    let active = true;
    if (!analysis) {
      setRendered(null);
      return;
    }
    setRenderError(null);
    renderAlertScreenshot({
      analysis,
      riskCalc: gatekeeper?.riskCalc ?? null,
      visibility: settings.overlayVisibility,
    })
      .then((res) => {
        if (active) setRendered(res);
      })
      .catch((err) => {
        if (active) setRenderError(err instanceof Error ? err.message : 'Canvas render failed.');
      });
    return () => {
      active = false;
    };
  }, [analysis, gatekeeper?.riskCalc, settings.overlayVisibility]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImageLoaded(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleLayer = (key: keyof OverlayVisibility) => {
    onUpdateSettings((prev) => ({
      ...prev,
      overlayVisibility: {
        ...prev.overlayVisibility,
        [key]: !prev.overlayVisibility[key],
      },
    }));
  };

  const handleDeliveryModeChange = (mode: WhatsAppDeliveryMode) => {
    onUpdateSettings((prev) => ({ ...prev, deliveryMode: mode }));
  };

  const handleDownloadPng = () => {
    if (!rendered || !analysis) return;
    const a = document.createElement('a');
    a.href = rendered.dataUrl;
    a.download = `${analysis.pair.replace('/', '')}-${analysis.timeframe}-${analysis.confluenceGrade}-${analysis.id}.png`;
    a.click();
  };

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const blockedOnlyByCooldown = Boolean(
    gatekeeper &&
      !gatekeeper.eligible &&
      gatekeeper.checks.every(
        (c) => c.passed || c.name === 'Duplicate Cooldown Guard'
      )
  );

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-3.5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Instrument selector */}
            <select
              value={pair}
              onChange={(e) => setPair(e.target.value as InstrumentSymbol)}
              className="rounded-lg border border-obsidian-600 bg-obsidian-800 px-3 py-1.5 text-sm font-mono font-semibold text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {INSTRUMENT_LIST.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>

            {/* Timeframe selector */}
            <div className="flex overflow-hidden rounded-lg border border-obsidian-600 bg-obsidian-800">
              {TIMEFRAME_LIST.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1.5 text-xs font-mono font-semibold transition ${
                    timeframe === tf
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <span className="hidden rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-mono text-slate-400 md:inline-flex">
              {session.name} · {session.istText}
            </span>
          </div>

          {/* WhatsApp Delivery Mode Quick Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-obsidian-600 bg-obsidian-850 p-0.5">
              {(
                [
                  { id: 'off', label: 'WA Off' },
                  { id: 'review', label: 'Review & Confirm' },
                  { id: 'auto', label: 'Auto-Send' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => handleDeliveryModeChange(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    settings.deliveryMode === opt.id
                      ? opt.id === 'auto'
                        ? 'bg-emerald-500 text-obsidian-950 font-semibold'
                        : opt.id === 'review'
                          ? 'bg-sky-500 text-obsidian-950 font-semibold'
                          : 'bg-slate-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {settings.deliveryMode === 'auto' && (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>Auto-Send active:</strong> Qualified setups dispatch immediately. Always verify chart-axis estimates against your live broker bid/ask spread before placing orders.
            </span>
          </div>
        )}

        {/* Action buttons */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-obsidian-700/80 pt-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-obsidian-600 bg-obsidian-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:bg-obsidian-700 transition"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Chart
          </button>

          {!liveStreamActive ? (
            <button
              onClick={onStartScreenCapture}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition"
            >
              <MonitorPlay className="h-3.5 w-3.5" />
              Live Screen Capture
            </button>
          ) : (
            <button
              onClick={onStopScreenCapture}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-500 transition shadow-md"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Watch
            </button>
          )}

          <button
            onClick={onLoadDemoSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Demo A+ Setup
          </button>

          <button
            onClick={() => onRunAnalysis()}
            disabled={!sourceImageDataUrl || isAnalyzing}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45 transition"
          >
            {isAnalyzing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            {isAnalyzing ? 'Analyzing Chart…' : 'Analyze Chart'}
          </button>
        </div>
      </div>

      {/* Live Screen Watch Bar (only visible during active getDisplayMedia session) */}
      {liveStreamActive && (
        <div className="rounded-xl border border-sky-500/40 bg-obsidian-900 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-14 w-24 rounded-md border border-obsidian-600 bg-black object-cover"
              />
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  Live Screen Stream Active
                </div>
                <p className="mt-0.5 text-[11px] font-mono text-slate-400">
                  {watchStatusNote || 'Ready to capture frames for analysis.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-obsidian-600 bg-obsidian-800 px-2.5 py-1.5 text-xs font-medium text-slate-200">
                <input
                  type="checkbox"
                  checked={autoWatchEnabled}
                  onChange={(e) => onToggleAutoWatch(e.target.checked)}
                  className="accent-emerald-500"
                />
                Auto-Scan Watch
              </label>

              <select
                value={settings.watch.intervalMinutes}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    watch: { intervalMinutes: Number(e.target.value) as 3 | 5 | 15 },
                  }))
                }
                className="rounded-lg border border-obsidian-600 bg-obsidian-800 px-2.5 py-1.5 text-xs font-mono text-slate-200"
              >
                <option value={3}>Every 3m</option>
                <option value={5}>Every 5m</option>
                <option value={15}>Every 15m</option>
              </select>

              {autoWatchEnabled && (
                <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-mono font-bold text-amber-300 tabular-nums">
                  Next scan: {formatCountdown(watchCountdownSec)}
                </span>
              )}

              <button
                onClick={onCaptureAndAnalyzeNow}
                disabled={isAnalyzing}
                className="rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 transition"
              >
                Scan Now
              </button>

              <button
                onClick={onStopScreenCapture}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-500 transition"
              >
                Stop Watch
              </button>
            </div>
          </div>
        </div>
      )}

      {analysisError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/50 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>{analysisError}</div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Left: Annotated High-Contrast Chart */}
        <div className="space-y-3 xl:col-span-8">
          <div className="overflow-hidden rounded-xl border border-obsidian-700 bg-obsidian-900 shadow-lg">
            {/* Layer toggles bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-700 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <Eye className="h-3.5 w-3.5" />
                  Layers
                </span>
                {(
                  [
                    { key: 'msnr', label: 'MSNR' },
                    { key: 'liquidity', label: 'Liquidity' },
                    { key: 'fvg', label: 'FVG + 50% CE' },
                    { key: 'orderFlow', label: 'OB / CHoCH' },
                    { key: 'positionBox', label: 'Position Box' },
                  ] as const
                ).map((layer) => (
                  <button
                    key={layer.key}
                    onClick={() => toggleLayer(layer.key)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-mono font-medium transition ${
                      settings.overlayVisibility[layer.key]
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-obsidian-600 bg-obsidian-800 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {layer.label}
                  </button>
                ))}
              </div>

              {analysis && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleDownloadPng}
                    disabled={!rendered}
                    className="inline-flex items-center gap-1 rounded-md border border-obsidian-600 bg-obsidian-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-obsidian-700 disabled:opacity-40 transition"
                  >
                    <Download className="h-3 w-3" />
                    PNG
                  </button>
                  <button
                    onClick={() => onOpenConfirmModal(false)}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-obsidian-950 hover:bg-emerald-400 transition"
                  >
                    <Send className="h-3 w-3" />
                    Send to WhatsApp
                  </button>
                </div>
              )}
            </div>

            {/* Canvas / Chart Area */}
            <div className="flex min-h-[380px] items-center justify-center bg-obsidian-950 p-2">
              {rendered ? (
                <img
                  src={rendered.dataUrl}
                  alt="Annotated trade setup"
                  className="max-h-[600px] w-full rounded-lg border border-obsidian-700 object-contain"
                />
              ) : sourceImageDataUrl ? (
                <img
                  src={sourceImageDataUrl}
                  alt="Uploaded chart awaiting analysis"
                  className="max-h-[540px] w-full rounded-lg border border-obsidian-700 object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                  <div className="rounded-2xl border border-obsidian-700 bg-obsidian-900 p-4">
                    <Sparkles className="h-8 w-8 text-emerald-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-100">
                      Load a chart to inspect confluence overlays
                    </h3>
                    <p className="mt-1 max-w-md text-xs text-slate-400">
                      Upload a TradingView/MT5 screenshot (include the right-hand price axis), start Live Screen Capture, or try a demo A+ setup to test the WhatsApp alert pipeline end-to-end.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-obsidian-600 bg-obsidian-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-obsidian-700"
                    >
                      Upload Screenshot
                    </button>
                    <button
                      onClick={onLoadDemoSetup}
                      className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-obsidian-950 hover:bg-emerald-400"
                    >
                      Load Demo A+ Setup
                    </button>
                  </div>
                </div>
              )}
            </div>
            {renderError && (
              <div className="border-t border-rose-500/30 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-300">
                {renderError}
              </div>
            )}
          </div>

          {/* Rationale & Invalidation */}
          {analysis && (
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Institutional Trade Rationale
                </h3>
                <span className="rounded-md bg-obsidian-800 px-2 py-0.5 text-[11px] font-mono text-slate-300">
                  Engine: {analysis.analysisEngine.replace('_', ' ')}
                </span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-200">
                {analysis.tradeIdea.reasonSummary.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                <strong className="text-rose-300">Invalidation: </strong>
                {analysis.tradeIdea.invalidationReason}
              </div>
            </div>
          )}
        </div>

        {/* Right Sidebar: Gatekeeper + Execution Card */}
        <div className="space-y-4 xl:col-span-4">
          {/* Execution Summary Card */}
          <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Execution Card
              </h3>
              {analysis && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono font-bold ${
                    analysis.tradeIdea.action === 'BUY'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : analysis.tradeIdea.action === 'SELL'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {analysis.tradeIdea.executionType}
                </span>
              )}
            </div>

            {!analysis ? (
              <p className="mt-3 text-xs text-slate-500">
                Run an analysis or load the demo setup to populate exact Entry / SL / TP execution fields.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile
                    label="Grade"
                    value={analysis.confluenceGrade}
                    accent={analysis.confluenceGrade === 'A+' ? 'emerald' : 'sky'}
                  />
                  <StatTile
                    label="Confidence"
                    value={`${analysis.confidence}%`}
                    accent={analysis.confidence >= settings.gatekeeper.minConfidence ? 'emerald' : 'amber'}
                  />
                  <StatTile
                    label="Entry"
                    value={formatPrice(analysis.pair, analysis.tradeIdea.entryPrice)}
                    accent="sky"
                  />
                  <StatTile
                    label={`Stop Loss (${gatekeeper?.riskCalc ? `${gatekeeper.riskCalc.slPips} ${spec.pipLabel}` : '—'})`}
                    value={formatPrice(analysis.pair, analysis.tradeIdea.stopLossPrice)}
                    accent="rose"
                  />
                  <StatTile
                    label="TP1 (50% + BE)"
                    value={formatPrice(analysis.pair, analysis.tradeIdea.tp1Price)}
                    accent="teal"
                  />
                  <StatTile
                    label="TP2 (HTF Target)"
                    value={formatPrice(analysis.pair, analysis.tradeIdea.tp2Price)}
                    accent="emerald"
                  />
                </div>

                <div className="rounded-lg border border-obsidian-700 bg-obsidian-850 p-2.5 text-xs font-mono">
                  <div className="flex justify-between py-0.5 text-slate-300">
                    <span>R:R (TP1 / TP2)</span>
                    <strong className="text-emerald-300 tabular-nums">
                      {gatekeeper?.riskCalc
                        ? `1:${gatekeeper.riskCalc.rrTp1.toFixed(2)} / 1:${gatekeeper.riskCalc.rrTp2.toFixed(2)}`
                        : '—'}
                    </strong>
                  </div>
                  <div className="flex justify-between py-0.5 text-slate-300">
                    <span>Recommended Lots</span>
                    <strong className="text-slate-100 tabular-nums">
                      {gatekeeper?.riskCalc
                        ? `${gatekeeper.riskCalc.recommendedLots.toFixed(2)} lots`
                        : '—'}
                    </strong>
                  </div>
                  <div className="flex justify-between py-0.5 text-slate-300">
                    <span>Dollar Risk</span>
                    <strong className="text-amber-300 tabular-nums">
                      {gatekeeper?.riskCalc
                        ? `$${gatekeeper.riskCalc.dollarRisk.toFixed(2)}`
                        : '—'}
                    </strong>
                  </div>
                  <div className="flex justify-between border-t border-obsidian-700 pt-1.5 mt-1 text-[11px] text-slate-400">
                    <span>Price Source</span>
                    <span
                      className={`font-semibold ${
                        analysis.tradeIdea.priceSource === 'MANUAL_CONFIRMED'
                          ? 'text-emerald-400'
                          : analysis.tradeIdea.priceSource === 'LIVE_FEED'
                            ? 'text-sky-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {analysis.tradeIdea.priceSource}
                    </span>
                  </div>
                </div>

                {!analysis.priceAxisReadable && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      Right-hand price axis was unreadable. Gemini returned <code>entryPrice: null</code> safely — click <strong>Send to WhatsApp</strong> to manually enter live broker quotes.
                    </span>
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={() => onOpenConfirmModal(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-obsidian-950 hover:bg-emerald-400 transition"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Review & Send WhatsApp
                  </button>
                  {blockedOnlyByCooldown && (
                    <button
                      onClick={() => onOpenConfirmModal(true)}
                      className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition"
                      title="Bypass duplicate cooldown guard"
                    >
                      Force Resend
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Alert Gatekeeper Card */}
          <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-4 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Alert Gatekeeper
              </h3>
              {gatekeeper && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono font-bold ${
                    gatekeeper.eligible
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {gatekeeper.eligible ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <ShieldAlert className="h-3 w-3" />
                  )}
                  {gatekeeper.eligible ? 'ELIGIBLE' : 'HELD BACK'}
                </span>
              )}
            </div>

            {!gatekeeper ? (
              <p className="mt-3 text-xs text-slate-500">
                Every analysis is verified against grade, confidence, R:R, price geometry, risk caps, and dedupe cooldown before WhatsApp dispatch.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {gatekeeper.checks.map((chk) => (
                  <div
                    key={chk.name}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                      chk.passed
                        ? 'border-obsidian-700 bg-obsidian-850/70'
                        : 'border-rose-500/40 bg-rose-950/35'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span className={chk.passed ? 'text-slate-200' : 'text-rose-200'}>
                        {chk.name}
                      </span>
                      {chk.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400" />
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[10.5px] text-slate-400 break-words">
                      {chk.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: 'emerald' | 'sky' | 'rose' | 'teal' | 'amber';
}) {
  const accentColor = {
    emerald: 'text-emerald-300',
    sky: 'text-sky-300',
    rose: 'text-rose-300',
    teal: 'text-teal-300',
    amber: 'text-amber-300',
  }[accent];

  return (
    <div className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${accentColor}`}>{value}</div>
    </div>
  );
}
