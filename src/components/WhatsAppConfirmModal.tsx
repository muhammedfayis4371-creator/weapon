import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  RefreshCw,
  Send,
  Share2,
  X,
  XCircle,
} from 'lucide-react';
import { INSTRUMENT_SPECS } from '../config/instruments';
import { calculateTradeRisk, isPriceSanityValid } from '../services/riskEngine';
import { buildWhatsAppCaption } from '../services/whatsappRelay';
import { renderAlertScreenshot, type RenderedScreenshot } from '../utils/renderAlertScreenshot';
import type {
  ExecutionType,
  MarketAnalysisResult,
  OverlayVisibility,
  RiskSettings,
  TradeIdea,
} from '../types';

interface WhatsAppConfirmModalProps {
  open: boolean;
  analysis: MarketAnalysisResult;
  alertId: string;
  forceResend: boolean;
  riskSettings: RiskSettings;
  overlayVisibility: OverlayVisibility;
  relayConfigured: boolean;
  onCancel: () => void;
  onSend: (params: {
    updatedIdea: TradeIdea;
    rendered: RenderedScreenshot;
    caption: string;
    alertId: string;
    forceResend: boolean;
  }) => Promise<{ ok: boolean; error: string | null }>;
}

const EXECUTION_TYPES: ExecutionType[] = [
  'BUY LIMIT',
  'SELL LIMIT',
  'BUY STOP',
  'SELL STOP',
  'MARKET EXECUTION',
];

export function WhatsAppConfirmModal({
  open,
  analysis,
  alertId,
  forceResend,
  riskSettings,
  overlayVisibility,
  relayConfigured,
  onCancel,
  onSend,
}: WhatsAppConfirmModalProps) {
  const [draftIdea, setDraftIdea] = useState<TradeIdea>(analysis.tradeIdea);
  const [caption, setCaption] = useState('');
  const [captionDirty, setCaptionDirty] = useState(false);
  const [rendered, setRendered] = useState<RenderedScreenshot | null>(null);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const spec = INSTRUMENT_SPECS[analysis.pair];

  useEffect(() => {
    if (open) {
      setDraftIdea({ ...analysis.tradeIdea });
      setCaptionDirty(false);
      setFeedback(null);
      setSending(false);
    }
  }, [open, analysis.id, alertId]);

  const liveRisk = useMemo(
    () =>
      calculateTradeRisk({
        pair: analysis.pair,
        action: draftIdea.action,
        entryPrice: draftIdea.entryPrice,
        stopLossPrice: draftIdea.stopLossPrice,
        tp1Price: draftIdea.tp1Price,
        tp2Price: draftIdea.tp2Price,
        riskSettings,
      }),
    [analysis.pair, draftIdea, riskSettings]
  );

  const sanity = useMemo(
    () =>
      isPriceSanityValid(
        draftIdea.action,
        draftIdea.entryPrice,
        draftIdea.stopLossPrice,
        draftIdea.tp1Price,
        draftIdea.tp2Price
      ),
    [draftIdea]
  );

  // Auto-update caption when edited prices/execution change (until user manually edits caption text)
  useEffect(() => {
    if (!open || captionDirty) return;
    setCaption(
      buildWhatsAppCaption({
        analysis,
        tradeIdea: draftIdea,
        riskCalc: liveRisk,
        alertId,
      })
    );
  }, [open, analysis, draftIdea, liveRisk, alertId, captionDirty]);

  // Live redraw preview PNG whenever draftIdea or overlayVisibility changes
  useEffect(() => {
    if (!open) return;
    let active = true;
    renderAlertScreenshot({
      analysis,
      tradeIdea: draftIdea,
      riskCalc: liveRisk,
      visibility: overlayVisibility,
    })
      .then((res) => {
        if (active) setRendered(res);
      })
      .catch(() => {
        if (active) setRendered(null);
      });
    return () => {
      active = false;
    };
  }, [open, analysis, draftIdea, liveRisk, overlayVisibility]);

  if (!open) return null;

  const updatePriceField = (
    field: 'entryPrice' | 'stopLossPrice' | 'tp1Price' | 'tp2Price',
    raw: string
  ) => {
    const val = raw.trim() === '' ? null : Number(raw);
    setDraftIdea((prev) => ({
      ...prev,
      [field]: val !== null && Number.isFinite(val) ? val : null,
      priceSource: 'MANUAL_CONFIRMED',
    }));
  };

  const handleExecutionChange = (nextExec: ExecutionType) => {
    setDraftIdea((prev) => {
      const action =
        nextExec.startsWith('BUY')
          ? 'BUY'
          : nextExec.startsWith('SELL')
            ? 'SELL'
            : prev.action;
      return {
        ...prev,
        executionType: nextExec,
        action,
        priceSource: 'MANUAL_CONFIRMED',
      };
    });
  };

  const handlePrimarySend = async () => {
    if (!rendered) return;
    setSending(true);
    setFeedback(null);
    const res = await onSend({
      updatedIdea: draftIdea,
      rendered,
      caption,
      alertId,
      forceResend,
    });
    setSending(false);
    if (res.ok) {
      setFeedback({ ok: true, text: 'Trade alert dispatched to WhatsApp!' });
      setTimeout(onCancel, 850);
    } else {
      setFeedback({ ok: false, text: res.error || 'Failed to dispatch alert.' });
    }
  };

  const handleMobileShare = async () => {
    if (!rendered) return;
    try {
      const blob = await (await fetch(rendered.dataUrl)).blob();
      const file = new File([blob], `${analysis.pair.replace('/', '')}-${alertId}.png`, {
        type: 'image/png',
      });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${analysis.pair} ${analysis.timeframe} Alert`,
          text: caption,
        });
        setFeedback({ ok: true, text: 'Shared via system share sheet.' });
        return;
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
    }

    // Fallback for desktop browsers: download PNG + copy caption
    const a = document.createElement('a');
    a.href = rendered.dataUrl;
    a.download = `${analysis.pair.replace('/', '')}-${analysis.timeframe}-${alertId}.png`;
    a.click();
    try {
      await navigator.clipboard.writeText(caption);
      setFeedback({
        ok: true,
        text: 'PNG downloaded & formatted caption copied to clipboard — paste into WhatsApp!',
      });
    } catch {
      setFeedback({
        ok: true,
        text: 'PNG downloaded. Copy the caption on the right and paste into WhatsApp.',
      });
    }
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setFeedback({ ok: true, text: 'Caption copied to clipboard.' });
    } catch {
      setFeedback({ ok: false, text: 'Clipboard access blocked.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm md:p-6">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-obsidian-600 bg-obsidian-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-obsidian-700 px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-100">
                Confirm WhatsApp Trade Alert
              </h2>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                  draftIdea.priceSource === 'MANUAL_CONFIRMED'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {draftIdea.priceSource}
              </span>
              {forceResend && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-300">
                  FORCE RESEND
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono text-slate-400">
              {analysis.pair} • {analysis.timeframe} • Grade {analysis.confluenceGrade} • Alert ID{' '}
              {alertId}
            </p>
          </div>
          <button
            onClick={onCancel}
            className="rounded-lg border border-obsidian-700 p-1.5 text-slate-400 hover:bg-obsidian-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left: Live Rendered Annotated Screenshot */}
          <div className="space-y-3 lg:col-span-7">
            <div className="overflow-hidden rounded-xl border border-obsidian-700 bg-obsidian-950 p-2">
              {rendered ? (
                <img
                  src={rendered.dataUrl}
                  alt="Annotated WhatsApp preview"
                  className="max-h-[420px] w-full rounded-lg object-contain"
                />
              ) : (
                <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                  Rendering high-contrast screenshot…
                </div>
              )}
            </div>

            {/* Inline Quick-Snap Price Overrides */}
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-850 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Snap Prices to Exact MT5 / TradingView Quote
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  Editing flips source to <strong className="text-emerald-400">MANUAL_CONFIRMED</strong>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="space-y-1 sm:col-span-1">
                  <span className="text-[10px] uppercase text-slate-500">Execution</span>
                  <select
                    value={draftIdea.executionType}
                    onChange={(e) => handleExecutionChange(e.target.value as ExecutionType)}
                    className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2 py-1.5 font-mono text-[11px] text-slate-100"
                  >
                    {EXECUTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <PriceInput
                  label="Entry"
                  value={draftIdea.entryPrice}
                  step={spec.pipSize}
                  accent="sky"
                  onChange={(v) => updatePriceField('entryPrice', v)}
                />
                <PriceInput
                  label="Stop Loss"
                  value={draftIdea.stopLossPrice}
                  step={spec.pipSize}
                  accent="rose"
                  onChange={(v) => updatePriceField('stopLossPrice', v)}
                />
                <PriceInput
                  label="TP1 (50%+BE)"
                  value={draftIdea.tp1Price}
                  step={spec.pipSize}
                  accent="teal"
                  onChange={(v) => updatePriceField('tp1Price', v)}
                />
                <PriceInput
                  label="TP2 (HTF)"
                  value={draftIdea.tp2Price}
                  step={spec.pipSize}
                  accent="emerald"
                  onChange={(v) => updatePriceField('tp2Price', v)}
                />
              </div>

              {/* Live recalculated risk strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-obsidian-700 pt-2 text-[11px] font-mono">
                <span className="text-slate-300">
                  SL:{' '}
                  <strong className="text-rose-300">
                    {liveRisk ? `${liveRisk.slPips} ${spec.pipLabel}` : '—'}
                  </strong>
                </span>
                <span className="text-slate-300">
                  R:R:{' '}
                  <strong className="text-emerald-300">
                    {liveRisk
                      ? `1:${liveRisk.rrTp1.toFixed(2)} / 1:${liveRisk.rrTp2.toFixed(2)}`
                      : '—'}
                  </strong>
                </span>
                <span className="text-slate-300">
                  Risk:{' '}
                  <strong className="text-amber-300">
                    {liveRisk ? `$${liveRisk.dollarRisk.toFixed(2)}` : '—'}
                  </strong>
                </span>
                <span className="text-slate-300">
                  Lot Size:{' '}
                  <strong className="text-slate-100">
                    {liveRisk ? `${liveRisk.recommendedLots.toFixed(2)}` : '—'}
                  </strong>
                </span>
              </div>

              {!sanity.valid && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{sanity.detail}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Editable WhatsApp Caption */}
          <div className="flex flex-col space-y-2 lg:col-span-5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                WhatsApp Caption (*Markdown*)
              </label>
              <div className="flex items-center gap-2">
                {captionDirty && (
                  <button
                    onClick={() => setCaptionDirty(false)}
                    className="text-[11px] font-mono text-sky-400 hover:underline"
                  >
                    Reset Auto
                  </button>
                )}
                <button
                  onClick={handleCopyCaption}
                  className="inline-flex items-center gap-1 rounded border border-obsidian-600 bg-obsidian-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-obsidian-700"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
            </div>

            <textarea
              value={caption}
              onChange={(e) => {
                setCaptionDirty(true);
                setCaption(e.target.value);
              }}
              className="min-h-[340px] flex-1 resize-none rounded-xl border border-obsidian-600 bg-obsidian-950 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>{caption.length} / 1024 chars (WhatsApp media caption limit)</span>
              {!relayConfigured && (
                <span className="text-amber-400">
                  Relay not configured — use Mobile Share or Settings
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="space-y-2 border-t border-obsidian-700 bg-obsidian-950/60 px-5 py-3.5">
          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                feedback.ok
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              onClick={handleMobileShare}
              disabled={!rendered}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-45 transition"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share via Mobile Sheet
            </button>

            <div className="flex items-center gap-2">
              <button
                onClick={onCancel}
                className="rounded-lg border border-obsidian-600 bg-obsidian-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-obsidian-700"
              >
                Cancel
              </button>
              <button
                onClick={handlePrimarySend}
                disabled={sending || !rendered || !sanity.valid}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-5 py-2 text-xs font-bold text-obsidian-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45 transition"
              >
                {sending ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {sending ? 'Sending…' : 'Send to WhatsApp'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceInput({
  label,
  value,
  step,
  accent,
  onChange,
}: {
  label: string;
  value: number | null;
  step: number;
  accent: 'sky' | 'rose' | 'teal' | 'emerald';
  onChange: (raw: string) => void;
}) {
  const focusCls = {
    sky: 'focus:border-sky-400 text-sky-200',
    rose: 'focus:border-rose-400 text-rose-200',
    teal: 'focus:border-teal-400 text-teal-200',
    emerald: 'focus:border-emerald-400 text-emerald-200',
  }[accent];

  return (
    <label className="space-y-1">
      <span className="text-[10px] uppercase text-slate-500">{label}</span>
      <input
        type="number"
        step={step}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2 py-1.5 font-mono text-xs tabular-nums focus:outline-none ${focusCls}`}
      />
    </label>
  );
}
