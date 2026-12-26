import { useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  History,
  ShieldBan,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatPrice } from '../config/instruments';
import type { AlertHistoryEntry, TradeJournalEntry } from '../types';

interface JournalAuditViewProps {
  alertHistory: AlertHistoryEntry[];
  journalEntries: TradeJournalEntry[];
  onPromoteToJournal: (entry: AlertHistoryEntry) => void;
  onUpdateJournalEntry: (id: string, patch: Partial<TradeJournalEntry>) => void;
  onDeleteJournalEntry: (id: string) => void;
  onClearAlertHistory: () => void;
  defaultSubTab?: 'alerts' | 'journal';
}

export function JournalAuditView({
  alertHistory,
  journalEntries,
  onPromoteToJournal,
  onUpdateJournalEntry,
  onDeleteJournalEntry,
  onClearAlertHistory,
  defaultSubTab = 'alerts',
}: JournalAuditViewProps) {
  const [subTab, setSubTab] = useState<'alerts' | 'journal'>(defaultSubTab);
  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'blocked' | 'failed'>('all');
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  const filteredAlerts =
    statusFilter === 'all'
      ? alertHistory
      : alertHistory.filter((a) => a.status === statusFilter);

  const closedTrades = journalEntries.filter((j) => j.outcome === 'WIN' || j.outcome === 'LOSS');
  const wins = closedTrades.filter((j) => j.outcome === 'WIN').length;
  const winRate = closedTrades.length ? Math.round((wins / closedTrades.length) * 100) : 0;
  const netPnl = journalEntries.reduce((acc, j) => acc + (j.pnlUsd ?? 0), 0);

  return (
    <div className="space-y-4">
      {/* Sub-tab header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-obsidian-700 bg-obsidian-900 p-3">
        <div className="flex items-center gap-1.5 rounded-lg border border-obsidian-700 bg-obsidian-850 p-1">
          <button
            onClick={() => setSubTab('alerts')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'alerts'
                ? 'bg-emerald-500 text-obsidian-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Alert History Log ({alertHistory.length})
          </button>
          <button
            onClick={() => setSubTab('journal')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'journal'
                ? 'bg-emerald-500 text-obsidian-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Trade Journal ({journalEntries.length})
          </button>
        </div>

        {subTab === 'alerts' ? (
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'sent', 'blocked', 'failed'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-mono uppercase transition ${
                  statusFilter === st
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-obsidian-700 bg-obsidian-850 text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
            {alertHistory.length > 0 && (
              <button
                onClick={onClearAlertHistory}
                className="inline-flex items-center gap-1 rounded-md border border-obsidian-700 bg-obsidian-850 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950/40"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-4 text-xs font-mono">
            <span className="text-slate-400">
              Win Rate: <strong className="text-slate-100">{winRate}%</strong>
            </span>
            <span className="text-slate-400">
              Net PnL:{' '}
              <strong className={netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {netPnl >= 0 ? '+' : ''}${netPnl.toFixed(2)}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Alert History Log */}
      {subTab === 'alerts' && (
        <div className="space-y-3">
          {filteredAlerts.length === 0 ? (
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 px-6 py-16 text-center text-sm text-slate-500">
              No {statusFilter === 'all' ? '' : statusFilter} alerts logged yet. Dispatched, gatekeeper-blocked, and failed WhatsApp alerts will appear here automatically.
            </div>
          ) : (
            filteredAlerts.map((entry) => {
              const badge =
                entry.status === 'sent'
                  ? {
                      icon: CheckCircle2,
                      classes: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
                      label: 'SENT',
                    }
                  : entry.status === 'blocked'
                    ? {
                        icon: ShieldBan,
                        classes: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
                        label: 'BLOCKED',
                      }
                    : {
                        icon: XCircle,
                        classes: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
                        label: 'FAILED',
                      };
              const Icon = badge.icon;

              return (
                <div
                  key={`${entry.alertId}-${entry.timestamp}`}
                  className="flex flex-col gap-3 rounded-xl border border-obsidian-700 bg-obsidian-900 p-3.5 md:flex-row"
                >
                  {entry.thumbnailDataUrl ? (
                    <button
                      onClick={() => setLightboxImg(entry.thumbnailDataUrl)}
                      className="shrink-0 overflow-hidden rounded-lg border border-obsidian-600 md:w-52"
                      title="Preview thumbnail"
                    >
                      <img
                        src={entry.thumbnailDataUrl}
                        alt={`${entry.pair} alert`}
                        className="h-32 w-full object-cover transition hover:scale-[1.02]"
                      />
                    </button>
                  ) : (
                    <div className="flex h-32 shrink-0 items-center justify-center rounded-lg border border-obsidian-700 bg-obsidian-850 text-[11px] font-mono text-slate-500 md:w-52">
                      No thumbnail
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-100">
                          {entry.pair} · {entry.timeframe}
                        </span>
                        <span className="rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                          {entry.executionType}
                        </span>
                        <span className="rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                          Grade {entry.grade} ({entry.confidence}%)
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-bold ${badge.classes}`}
                        >
                          <Icon className="h-3 w-3" />
                          {badge.label}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-300 sm:grid-cols-5">
                      <div>
                        <span className="text-slate-500">Entry:</span>{' '}
                        {formatPrice(entry.pair, entry.entryPrice)}
                      </div>
                      <div>
                        <span className="text-slate-500">SL:</span>{' '}
                        {formatPrice(entry.pair, entry.stopLossPrice)}
                      </div>
                      <div>
                        <span className="text-slate-500">TP1:</span>{' '}
                        {formatPrice(entry.pair, entry.tp1Price)}
                      </div>
                      <div>
                        <span className="text-slate-500">TP2:</span>{' '}
                        {formatPrice(entry.pair, entry.tp2Price)}
                      </div>
                      <div>
                        <span className="text-slate-500">Lots:</span>{' '}
                        {entry.lots !== null ? entry.lots.toFixed(2) : '—'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-obsidian-700 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
                      <span className="text-slate-500">Fingerprint:</span> {entry.fingerprint}
                      <span className="mx-2 text-obsidian-600">|</span>
                      <span className="text-slate-500">Source:</span> {entry.priceSource}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <p
                        className={`text-xs ${
                          entry.status === 'sent'
                            ? 'text-emerald-300'
                            : entry.status === 'blocked'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {entry.reasonOrError}
                      </p>

                      {entry.promotedToJournalId ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Promoted to Journal
                        </span>
                      ) : (
                        <button
                          onClick={() => onPromoteToJournal(entry)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          Promote to Trade Journal
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Trade Journal */}
      {subTab === 'journal' && (
        <div className="space-y-3">
          {journalEntries.length === 0 ? (
            <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 px-6 py-16 text-center text-sm text-slate-500">
              Your Trade Journal is empty. Open the Alert History Log and click &ldquo;Promote to Trade Journal&rdquo; on any setup to start tracking outcomes.
            </div>
          ) : (
            journalEntries.map((trade) => (
              <div
                key={trade.id}
                className="rounded-xl border border-obsidian-700 bg-obsidian-900 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-100">
                      {trade.pair} · {trade.timeframe}
                    </span>
                    <span className="rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                      {trade.executionType}
                    </span>
                    <span className="rounded bg-obsidian-800 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                      Grade {trade.grade}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {new Date(trade.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={trade.outcome}
                      onChange={(e) =>
                        onUpdateJournalEntry(trade.id, {
                          outcome: e.target.value as TradeJournalEntry['outcome'],
                        })
                      }
                      className="rounded-lg border border-obsidian-600 bg-obsidian-800 px-2.5 py-1 text-xs font-mono text-slate-100"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="WIN">WIN</option>
                      <option value="LOSS">LOSS</option>
                      <option value="BE">BREAKEVEN</option>
                      <option value="MISSED">MISSED</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="PnL $"
                      value={trade.pnlUsd ?? ''}
                      onChange={(e) =>
                        onUpdateJournalEntry(trade.id, {
                          pnlUsd: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-24 rounded-lg border border-obsidian-600 bg-obsidian-800 px-2 py-1 text-xs font-mono text-slate-100 tabular-nums"
                    />
                    <button
                      onClick={() => onDeleteJournalEntry(trade.id)}
                      className="rounded-lg border border-obsidian-700 p-1.5 text-slate-500 hover:border-rose-500/40 hover:text-rose-400"
                      title="Delete journal entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs font-mono text-slate-300 sm:grid-cols-6">
                  <div>
                    <span className="text-slate-500">Entry:</span>{' '}
                    {formatPrice(trade.pair, trade.entryPrice)}
                  </div>
                  <div>
                    <span className="text-slate-500">SL:</span>{' '}
                    {formatPrice(trade.pair, trade.stopLossPrice)}
                  </div>
                  <div>
                    <span className="text-slate-500">TP1:</span>{' '}
                    {formatPrice(trade.pair, trade.tp1Price)}
                  </div>
                  <div>
                    <span className="text-slate-500">TP2:</span>{' '}
                    {formatPrice(trade.pair, trade.tp2Price)}
                  </div>
                  <div>
                    <span className="text-slate-500">Lots:</span>{' '}
                    {trade.lots !== null ? trade.lots.toFixed(2) : '—'}
                  </div>
                  <div>
                    <span className="text-slate-500">R:R:</span>{' '}
                    {trade.rrTp2 !== null ? `1:${trade.rrTp2.toFixed(2)}` : '—'}
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={trade.notes}
                  onChange={(e) => onUpdateJournalEntry(trade.id, { notes: e.target.value })}
                  placeholder="Execution notes, emotions, spread slippage, HTF reaction..."
                  className="w-full rounded-lg border border-obsidian-700 bg-obsidian-850 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            ))
          )}
        </div>
      )}

      {/* Thumbnail Lightbox */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          onClick={() => setLightboxImg(null)}
        >
          <img
            src={lightboxImg}
            alt="Alert preview"
            className="max-h-[88vh] max-w-[92vw] rounded-xl border border-obsidian-600 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
