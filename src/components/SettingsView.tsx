import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { isDailyCircuitBreakerTripped } from '../services/riskEngine';
import { sendTestAlertViaRelay } from '../services/whatsappRelay';
import type { AppSettings, WhatsAppDeliveryMode, WhatsAppRelayStatus } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  relayStatus: WhatsAppRelayStatus;
  onRefreshRelayStatus: () => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  relayStatus,
  onRefreshRelayStatus,
}: SettingsViewProps) {
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const breaker = isDailyCircuitBreakerTripped(settings.risk);

  const handleTestAlert = async () => {
    setTesting(true);
    setTestMessage(null);
    const res = await sendTestAlertViaRelay(settings.relaySharedSecret);
    setTesting(false);
    if (res.ok) {
      setTestMessage({
        ok: true,
        text: `Test Alert OK! Delivered via ${relayStatus.provider}${
          res.usedTemplateFallback ? ' (used template fallback)' : ''
        }${res.providerMessageId ? ` • ID: ${res.providerMessageId}` : ''}`,
      });
      onRefreshRelayStatus();
    } else {
      setTestMessage({ ok: false, text: res.error || 'Test alert failed.' });
    }
  };

  const setDeliveryMode = (mode: WhatsAppDeliveryMode) => {
    onUpdateSettings((prev) => ({ ...prev, deliveryMode: mode }));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* 1. WhatsApp Relay Status & Delivery Mode */}
      <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {relayStatus.reachable ? (
              <Wifi className="h-4 w-4 text-emerald-400" />
            ) : (
              <WifiOff className="h-4 w-4 text-rose-400" />
            )}
            <h2 className="text-sm font-bold text-slate-100">WhatsApp Relay & Provider Status</h2>
          </div>
          <button
            onClick={onRefreshRelayStatus}
            className="inline-flex items-center gap-1 rounded-lg border border-obsidian-600 bg-obsidian-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-obsidian-700"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <StatusPill
            label="Relay Server"
            ok={relayStatus.reachable}
            value={relayStatus.reachable ? 'Connected (127.0.0.1)' : 'Offline'}
          />
          <StatusPill
            label="Active Provider"
            ok={relayStatus.configured}
            value={relayStatus.provider}
          />
          <StatusPill
            label="Recipient Number"
            ok={relayStatus.hasRecipient}
            value={relayStatus.hasRecipient ? 'Configured in .env' : 'Not set'}
          />
          <StatusPill
            label="Template Fallback"
            ok={relayStatus.hasTemplateFallback}
            value={
              relayStatus.hasTemplateFallback
                ? 'Configured'
                : 'Not configured'
            }
          />
        </div>

        {relayStatus.error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            {relayStatus.error}
          </div>
        )}

        {/* Meta 24-hour customer-care window reminder card */}
        <div className="rounded-lg border border-sky-500/35 bg-sky-950/30 p-3 text-xs text-sky-100 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-sky-300">
            <Clock className="h-3.5 w-3.5" />
            Meta 24-Hour Free-Form Media Window
          </div>
          <p className="text-[11px] leading-relaxed text-sky-200/90">
            Meta Cloud API only delivers free-form chart images within 24 hours of your last incoming message to the Business number. Send a quick &ldquo;hi&rdquo; from your WhatsApp phone daily to keep the window open, or set <code className="rounded bg-black/30 px-1">META_TEMPLATE_NAME</code> in <code className="rounded bg-black/30 px-1">server/.env</code> for automatic fallback.
          </p>
          <div className="pt-1 font-mono text-[11px]">
            Status:{' '}
            {relayStatus.hasTemplateFallback ? (
              <span className="font-bold text-emerald-300">Template Fallback Configured ✓</span>
            ) : (
              <span className="text-amber-300">No fallback template set</span>
            )}
          </div>
        </div>

        {/* Optional shared relay secret */}
        <div className="space-y-1">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Optional Relay Shared Secret (X-Relay-Secret)
          </label>
          <input
            type="password"
            value={settings.relaySharedSecret}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, relaySharedSecret: e.target.value }))
            }
            placeholder="Only needed if RELAY_SHARED_SECRET is set in server/.env"
            className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-2 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {/* Delivery Mode Selector */}
        <div className="space-y-2 border-t border-obsidian-700 pt-3">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            WhatsApp Delivery Mode
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'off', title: 'Off', desc: 'No alerts sent' },
                { id: 'review', title: 'Review & Confirm', desc: 'Safe default modal' },
                { id: 'auto', title: 'Auto-Send', desc: 'Instant A+ dispatch' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setDeliveryMode(opt.id)}
                className={`rounded-lg border p-2.5 text-left transition ${
                  settings.deliveryMode === opt.id
                    ? opt.id === 'auto'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                      : 'border-sky-500 bg-sky-500/15 text-sky-200'
                    : 'border-obsidian-700 bg-obsidian-850 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold">{opt.title}</div>
                <div className="text-[10.5px] opacity-80">{opt.desc}</div>
              </button>
            ))}
          </div>
          {settings.deliveryMode === 'auto' && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                Verify chart-axis estimates against live broker spread and slippage before placing real orders.
              </span>
            </div>
          )}
        </div>

        {/* Test Connectivity Button */}
        <div className="flex flex-wrap items-center gap-3 border-t border-obsidian-700 pt-3">
          <button
            onClick={handleTestAlert}
            disabled={testing || !relayStatus.reachable}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-obsidian-950 hover:bg-emerald-400 disabled:opacity-45 transition"
          >
            {testing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send Test Alert
          </button>
          {relayStatus.lastSentAt && (
            <span className="font-mono text-[11px] text-slate-400">
              Last sent: {new Date(relayStatus.lastSentAt).toLocaleString()}
            </span>
          )}
        </div>

        {testMessage && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
              testMessage.ok
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
            }`}
          >
            {testMessage.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{testMessage.text}</span>
          </div>
        )}
      </div>

      {/* 2. Gatekeeper Thresholds + Risk Engine + Gemini Proxy */}
      <div className="space-y-4">
        <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-slate-100">Alert Gatekeeper Thresholds</h2>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Min Confluence Grade</span>
              <select
                value={settings.gatekeeper.minGrade}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    gatekeeper: {
                      ...prev.gatekeeper,
                      minGrade: e.target.value as 'A+' | 'A',
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-2 font-mono text-slate-100"
              >
                <option value="A+">A+ Only (Default)</option>
                <option value="A">A or A+</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Min Confidence (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={settings.gatekeeper.minConfidence}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    gatekeeper: {
                      ...prev.gatekeeper,
                      minConfidence: Math.max(50, Math.min(99, Number(e.target.value) || 80)),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-2 font-mono text-slate-100 tabular-nums"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] text-slate-400">Min R:R (TP2)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="0.1"
                  min={1}
                  max={10}
                  value={settings.gatekeeper.minRR}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      gatekeeper: {
                        ...prev.gatekeeper,
                        minRR: Math.max(1, Number(e.target.value) || 2.0),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-2.5 py-2 font-mono text-slate-100 tabular-nums"
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      gatekeeper: { ...prev.gatekeeper, minRR: 2.0 },
                    }))
                  }
                  className={`rounded-md border px-2 py-2 font-mono text-[10px] font-bold ${
                    settings.gatekeeper.minRR === 2.0
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'border-obsidian-600 text-slate-400'
                  }`}
                >
                  2.0+
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      gatekeeper: { ...prev.gatekeeper, minRR: 3.0 },
                    }))
                  }
                  className={`rounded-md border px-2 py-2 font-mono text-[10px] font-bold ${
                    settings.gatekeeper.minRR === 3.0
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'border-obsidian-600 text-slate-400'
                  }`}
                >
                  3.0+
                </button>
              </div>
            </div>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Cooldown (Minutes)</span>
              <input
                type="number"
                min={5}
                max={720}
                value={settings.gatekeeper.cooldownMinutes}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    gatekeeper: {
                      ...prev.gatekeeper,
                      cooldownMinutes: Math.max(5, Number(e.target.value) || 60),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-2 font-mono text-slate-100 tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-2 pt-1 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={settings.gatekeeper.pauseDuringNewsBlackout}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    gatekeeper: {
                      ...prev.gatekeeper,
                      pauseDuringNewsBlackout: e.target.checked,
                    },
                  }))
                }
                className="accent-emerald-500"
              />
              Pause alerts during High-Impact News Blackout window
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={settings.gatekeeper.pauseDuringAsianChop}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    gatekeeper: {
                      ...prev.gatekeeper,
                      pauseDuringAsianChop: e.target.checked,
                    },
                  }))
                }
                className="accent-emerald-500"
              />
              Pause auto-alerts / scans during thin Asian chop hours
            </label>
          </div>
        </div>

        {/* Risk & Sizing Engine */}
        <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-100">Risk & Sizing Engine</h2>
            {breaker.tripped && (
              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-mono font-bold text-rose-300">
                CIRCUIT BREAKER TRIPPED
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Account Balance (USD)</span>
              <input
                type="number"
                value={settings.risk.accountBalanceUsd}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: {
                      ...prev.risk,
                      accountBalanceUsd: Math.max(0, Number(e.target.value) || 0),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-1.5 font-mono text-slate-100 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Risk per Trade (%)</span>
              <input
                type="number"
                step="0.1"
                value={settings.risk.riskPercentPerTrade}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: {
                      ...prev.risk,
                      riskPercentPerTrade: Math.max(0.1, Number(e.target.value) || 1),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-1.5 font-mono text-slate-100 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Daily Trade Cap</span>
              <input
                type="number"
                min={1}
                value={settings.risk.dailyMaxTrades}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: {
                      ...prev.risk,
                      dailyMaxTrades: Math.max(1, Number(e.target.value) || 3),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-1.5 font-mono text-slate-100 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Daily Max Loss (%)</span>
              <input
                type="number"
                step="0.5"
                value={settings.risk.dailyMaxLossPercent}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: {
                      ...prev.risk,
                      dailyMaxLossPercent: Math.max(0.5, Number(e.target.value) || 3),
                    },
                  }))
                }
                className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-1.5 font-mono text-slate-100 tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-obsidian-700 bg-obsidian-850 px-3 py-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-amber-200">
              <input
                type="checkbox"
                checked={settings.risk.newsBlackoutActive}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: { ...prev.risk, newsBlackoutActive: e.target.checked },
                  }))
                }
                className="accent-amber-500"
              />
              High-Impact News Blackout Active
            </label>
            <button
              onClick={() =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: {
                    ...prev.risk,
                    tradesTakenToday: 0,
                    realizedLossTodayUsd: 0,
                  },
                }))
              }
              className="rounded border border-obsidian-600 px-2 py-0.5 text-[11px] font-mono text-slate-300 hover:bg-obsidian-700"
            >
              Reset Daily Counters ({settings.risk.tradesTakenToday}/{settings.risk.dailyMaxTrades})
            </button>
          </div>
        </div>

        {/* Gemini Vision Key Isolation */}
        <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold text-slate-100">Gemini Vision Engine</h2>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-mono font-bold ${
                relayStatus.geminiServerConfigured
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-obsidian-800 text-slate-400'
              }`}
            >
              {relayStatus.geminiServerConfigured
                ? 'SERVER PROXY ACTIVE'
                : 'LOCAL FALLBACK MODE'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Recommended: store <code className="rounded bg-obsidian-800 px-1">GEMINI_API_KEY</code> inside <code className="rounded bg-obsidian-800 px-1">server/.env</code> so no API key ever touches browser storage.
          </p>
          {!relayStatus.geminiServerConfigured && (
            <input
              type="password"
              value={settings.geminiApiKeyLocal}
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, geminiApiKeyLocal: e.target.value }))
              }
              placeholder="Optional browser fallback Gemini API key (AIza...)"
              className="w-full rounded-lg border border-obsidian-600 bg-obsidian-850 px-3 py-2 text-xs font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          )}
        </div>
      </div>
    </div>
  );
}

function StatusPill({
  label,
  ok,
  value,
}: {
  label: string;
  ok: boolean;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-200">
        <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-500'}`} />
        <span className="truncate">{value}</span>
      </div>
    </div>
  );
}
