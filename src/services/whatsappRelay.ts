import { INSTRUMENT_SPECS, formatPrice } from '../config/instruments';
import { formatDualTimestamp } from './riskEngine';
import type {
  InstrumentSymbol,
  MarketAnalysisResult,
  RiskCalculation,
  TradeIdea,
  WhatsAppRelayStatus,
} from '../types';

export interface SendTradeAlertPayload {
  imageBase64: string;
  mimeType: 'image/png' | 'image/jpeg';
  caption: string;
  tradePayload: {
    pair: InstrumentSymbol;
    timeframe: string;
    grade: string;
    confidence: number;
    action: string;
    executionType: string;
    entryPrice: number | null;
    stopLossPrice: number | null;
    tp1Price: number | null;
    tp2Price: number | null;
    rrTp1: number | null;
    rrTp2: number | null;
    lots: number | null;
    dollarRisk: number | null;
    slPips: number | null;
    priceSource: string;
    fingerprint: string;
  };
  alertId: string;
  forceResend?: boolean;
}

export interface RelayDispatchResponse {
  ok: boolean;
  providerMessageId: string | null;
  usedTemplateFallback?: boolean;
  sentAt: string | null;
  error: string | null;
}

function relayHeaders(sharedSecret?: string): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (sharedSecret?.trim()) {
    headers['X-Relay-Secret'] = sharedSecret.trim();
  }
  return headers;
}

export async function fetchRelayStatus(sharedSecret?: string): Promise<WhatsAppRelayStatus> {
  try {
    const res = await fetch('/api/whatsapp/status', {
      method: 'GET',
      headers: sharedSecret?.trim() ? { 'X-Relay-Secret': sharedSecret.trim() } : undefined,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return {
        reachable: true,
        configured: false,
        provider: 'unknown',
        hasRecipient: false,
        hasTemplateFallback: false,
        hasPublicMediaBase: false,
        relaySecretRequired: res.status === 401,
        geminiServerConfigured: false,
        lastSentAt: null,
        error: errData?.error || `Relay returned HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    return {
      reachable: true,
      configured: Boolean(data.configured),
      provider: String(data.provider || 'meta_cloud'),
      hasRecipient: Boolean(data.hasRecipient),
      hasTemplateFallback: Boolean(data.hasTemplateFallback),
      hasPublicMediaBase: Boolean(data.hasPublicMediaBase),
      relaySecretRequired: Boolean(data.relaySecretRequired),
      geminiServerConfigured: Boolean(data.geminiServerConfigured),
      lastSentAt: data.lastSentAt || null,
    };
  } catch {
    return {
      reachable: false,
      configured: false,
      provider: 'offline',
      hasRecipient: false,
      hasTemplateFallback: false,
      hasPublicMediaBase: false,
      relaySecretRequired: false,
      geminiServerConfigured: false,
      lastSentAt: null,
      error: 'Local relay offline. Start it with "npm run dev:full" or "npm run server".',
    };
  }
}

export async function sendTradeAlertViaRelay(
  payload: SendTradeAlertPayload,
  sharedSecret?: string
): Promise<RelayDispatchResponse> {
  try {
    const res = await fetch('/api/whatsapp/send-trade-alert', {
      method: 'POST',
      headers: relayHeaders(sharedSecret),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        providerMessageId: null,
        sentAt: null,
        error: data?.error || `Relay request failed (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      providerMessageId: data.providerMessageId || null,
      usedTemplateFallback: Boolean(data.usedTemplateFallback),
      sentAt: data.sentAt || new Date().toISOString(),
      error: null,
    };
  } catch {
    return {
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: 'Cannot reach local relay at /api/whatsapp/send-trade-alert. Is npm run server running?',
    };
  }
}

export async function sendTestAlertViaRelay(
  sharedSecret?: string
): Promise<RelayDispatchResponse> {
  try {
    const res = await fetch('/api/whatsapp/test', {
      method: 'POST',
      headers: relayHeaders(sharedSecret),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        providerMessageId: null,
        sentAt: null,
        error: data?.error || `Test alert failed (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      providerMessageId: data.providerMessageId || null,
      usedTemplateFallback: Boolean(data.usedTemplateFallback),
      sentAt: data.sentAt || new Date().toISOString(),
      error: null,
    };
  } catch {
    return {
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: 'Cannot reach local relay. Start it with "npm run dev:full".',
    };
  }
}

export function buildWhatsAppCaption(params: {
  analysis: MarketAnalysisResult;
  tradeIdea: TradeIdea;
  riskCalc: RiskCalculation | null;
  alertId: string;
}): string {
  const { analysis, tradeIdea, riskCalc, alertId } = params;
  const spec = INSTRUMENT_SPECS[analysis.pair];
  const arrow = tradeIdea.action === 'BUY' ? '🟢' : tradeIdea.action === 'SELL' ? '🔴' : '⚪';

  const zoneText =
    tradeIdea.entryZoneLow !== null && tradeIdea.entryZoneHigh !== null
      ? ` (${formatPrice(analysis.pair, tradeIdea.entryZoneLow)}–${formatPrice(
          analysis.pair,
          tradeIdea.entryZoneHigh
        )})`
      : '';

  const rr1 = riskCalc ? riskCalc.rrTp1.toFixed(2) : tradeIdea.estimatedRR_tp1?.toFixed(2) ?? '—';
  const rr2 = riskCalc ? riskCalc.rrTp2.toFixed(2) : tradeIdea.estimatedRR_tp2?.toFixed(2) ?? '—';
  const slLabel = riskCalc ? `${riskCalc.slPips} ${spec.pipLabel}` : '—';
  const sizingLine = riskCalc
    ? `${riskCalc.recommendedLots.toFixed(2)} lots | $${riskCalc.dollarRisk.toFixed(2)} risk (${slLabel})`
    : 'Verify SL / account risk';

  const bullets =
    tradeIdea.reasonSummary.length > 0
      ? tradeIdea.reasonSummary.slice(0, 5).map((b) => `• ${b.replace(/^•\s*/, '')}`).join('\n')
      : '• High-confluence structure alignment.';

  const lines = [
    `${arrow} *${analysis.pair} • ${analysis.timeframe} | GRADE ${analysis.confluenceGrade}*`,
    `*Execution:* ${tradeIdea.executionType}`,
    `*Entry:* ${formatPrice(analysis.pair, tradeIdea.entryPrice)}${zoneText}`,
    `*SL:* ${formatPrice(analysis.pair, tradeIdea.stopLossPrice)} (${slLabel})`,
    `*TP1 (50%+BE):* ${formatPrice(analysis.pair, tradeIdea.tp1Price)} (1:${rr1})`,
    `*TP2 (HTF):* ${formatPrice(analysis.pair, tradeIdea.tp2Price)} (1:${rr2})`,
    `*R:R:* 1:${rr1} / 1:${rr2}`,
    `*Sizing:* ${sizingLine}`,
    `*Session:* ${analysis.sessionLabel} (${formatDualTimestamp(analysis.analyzedAt)})`,
    `*Confidence:* ${analysis.confidence}%`,
    '',
    `*Reason for Trade:*`,
    bullets,
    '',
    `*Invalidation:* ${tradeIdea.invalidationReason}`,
    `*Price Source:* ${tradeIdea.priceSource}`,
    `*Alert ID:* ${alertId}`,
  ];

  // WhatsApp image caption max length is 1024 chars
  const joined = lines.join('\n');
  return joined.length > 1024 ? joined.slice(0, 1021) + '...' : joined;
}
