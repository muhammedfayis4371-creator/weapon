import { BellRing, Radio, ShieldOff, Zap } from 'lucide-react';
import type { LastDispatchedBanner, WhatsAppDeliveryMode } from '../types';

interface FloatingPipHudProps {
  deliveryMode: WhatsAppDeliveryMode;
  relayConnected: boolean;
  isWatching: boolean;
  lastDispatched: LastDispatchedBanner | null;
  flashActive: boolean;
  onClickHistory: () => void;
}

export function FloatingPipHud({
  deliveryMode,
  relayConnected,
  isWatching,
  lastDispatched,
  flashActive,
  onClickHistory,
}: FloatingPipHudProps) {
  const chipConfig =
    deliveryMode === 'auto'
      ? {
          label: 'WA: AUTO',
          icon: Zap,
          classes: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
        }
      : deliveryMode === 'review'
        ? {
            label: 'WA: REVIEW',
            icon: BellRing,
            classes: 'bg-sky-500/20 text-sky-300 border-sky-500/50',
          }
        : {
            label: 'WA: OFF',
            icon: ShieldOff,
            classes: 'bg-slate-800 text-slate-400 border-slate-700',
          };

  const Icon = chipConfig.icon;
  const lastTimeText = lastDispatched
    ? new Date(lastDispatched.sentAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div
      className={`fixed bottom-4 right-4 z-40 flex flex-col items-end gap-1.5 select-none ${
        flashActive ? 'animate-alert-flash rounded-xl' : ''
      }`}
    >
      {lastDispatched && (
        <button
          onClick={onClickHistory}
          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-mono backdrop-blur-md transition ${
            flashActive
              ? 'border-emerald-400 bg-emerald-950/90 text-emerald-200'
              : 'border-obsidian-600 bg-obsidian-900/90 text-slate-300 hover:border-emerald-500/40'
          }`}
          title="View in Alert History Log"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              lastDispatched.action === 'BUY' ? 'bg-emerald-400' : 'bg-rose-400'
            }`}
          />
          <span>
            Last: <strong>{lastDispatched.pair}</strong> {lastDispatched.timeframe} ·{' '}
            {lastDispatched.action} · {lastTimeText}
          </span>
        </button>
      )}

      <div className="flex items-center gap-2 rounded-full border border-obsidian-600 bg-obsidian-900/95 px-3 py-1.5 shadow-2xl backdrop-blur-md">
        <span
          className={`h-2 w-2 rounded-full ${
            relayConnected ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-rose-500'
          }`}
          title={relayConnected ? 'Local relay connected' : 'Local relay offline'}
        />
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono font-semibold tracking-wide ${chipConfig.classes}`}
        >
          <Icon className="h-3 w-3" />
          {chipConfig.label}
        </span>
        {isWatching && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-mono font-semibold text-amber-300">
            <Radio className="h-3 w-3 animate-pulse" />
            LIVE
          </span>
        )}
      </div>
    </div>
  );
}
