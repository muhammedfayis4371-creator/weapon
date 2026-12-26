import type {
  AlertHistoryEntry,
  AppSettings,
  TradeJournalEntry,
} from '../types';

const KEYS = {
  settings: 'dma_overlay_settings_v1',
  alerts: 'dma_overlay_alert_history_v1',
  journal: 'dma_overlay_trade_journal_v1',
  dayStamp: 'dma_overlay_day_stamp_v1',
};

const MAX_ALERT_HISTORY = 80;
const MAX_JOURNAL_ENTRIES = 200;

export const DEFAULT_SETTINGS: AppSettings = {
  deliveryMode: 'review', // Safe default: Review & Confirm
  geminiApiKeyLocal: '',
  geminiModel: 'gemini-2.5-flash',
  relaySharedSecret: '',
  gatekeeper: {
    minGrade: 'A+',
    minConfidence: 80,
    minRR: 2.0,
    cooldownMinutes: 60,
    pauseDuringNewsBlackout: true,
    pauseDuringAsianChop: false,
  },
  risk: {
    accountBalanceUsd: 10000,
    riskPercentPerTrade: 1.0,
    dailyMaxTrades: 3,
    dailyMaxLossPercent: 3.0,
    tradesTakenToday: 0,
    realizedLossTodayUsd: 0,
    newsBlackoutActive: false,
    newsBlackoutNote: '',
  },
  watch: {
    intervalMinutes: 5,
  },
  overlayVisibility: {
    msnr: true,
    liquidity: true,
    fvg: true,
    orderFlow: true,
    positionBox: true,
  },
};

function todayUtcStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      gatekeeper: { ...DEFAULT_SETTINGS.gatekeeper, ...(parsed.gatekeeper || {}) },
      risk: { ...DEFAULT_SETTINGS.risk, ...(parsed.risk || {}) },
      watch: { ...DEFAULT_SETTINGS.watch, ...(parsed.watch || {}) },
      overlayVisibility: {
        ...DEFAULT_SETTINGS.overlayVisibility,
        ...(parsed.overlayVisibility || {}),
      },
    };

    // Reset daily counters cleanly on a new UTC trading day
    const savedDay = localStorage.getItem(KEYS.dayStamp);
    const today = todayUtcStamp();
    if (savedDay !== today) {
      merged.risk.tradesTakenToday = 0;
      merged.risk.realizedLossTodayUsd = 0;
      localStorage.setItem(KEYS.dayStamp, today);
      saveSettings(merged);
    }

    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
    localStorage.setItem(KEYS.dayStamp, todayUtcStamp());
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadAlertHistory(): AlertHistoryEntry[] {
  try {
    const raw = localStorage.getItem(KEYS.alerts);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAlertHistory(entries: AlertHistoryEntry[]): void {
  const trimmed = entries.slice(0, MAX_ALERT_HISTORY);
  try {
    localStorage.setItem(KEYS.alerts, JSON.stringify(trimmed));
  } catch {
    // If quota exceeded due to thumbnails, strip oldest thumbnails and retry once
    const compacted = trimmed.map((item, idx) =>
      idx > 15 ? { ...item, thumbnailDataUrl: '' } : item
    );
    try {
      localStorage.setItem(KEYS.alerts, JSON.stringify(compacted));
    } catch {
      // Ignore
    }
  }
}

export function loadJournalEntries(): TradeJournalEntry[] {
  try {
    const raw = localStorage.getItem(KEYS.journal);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveJournalEntries(entries: TradeJournalEntry[]): void {
  try {
    localStorage.setItem(KEYS.journal, JSON.stringify(entries.slice(0, MAX_JOURNAL_ENTRIES)));
  } catch {
    // Ignore
  }
}
