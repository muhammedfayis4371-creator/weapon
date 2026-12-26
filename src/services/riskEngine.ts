import { INSTRUMENT_SPECS } from '../config/instruments';
import type {
  InstrumentSymbol,
  RiskCalculation,
  RiskSettings,
  TradeAction,
} from '../types';

/**
 * Pure risk & lot-sizing engine.
 * Always rounds recommended lot size DOWN to nearest 0.01 so actual risk never exceeds target.
 */
export function calculateTradeRisk(params: {
  pair: InstrumentSymbol;
  action: TradeAction;
  entryPrice: number | null;
  stopLossPrice: number | null;
  tp1Price: number | null;
  tp2Price: number | null;
  riskSettings: RiskSettings;
}): RiskCalculation | null {
  const { pair, action, entryPrice, stopLossPrice, tp1Price, tp2Price, riskSettings } = params;
  if (action === 'NO_TRADE') return null;
  if (
    entryPrice === null ||
    stopLossPrice === null ||
    tp1Price === null ||
    tp2Price === null ||
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(stopLossPrice) ||
    !Number.isFinite(tp1Price) ||
    !Number.isFinite(tp2Price)
  ) {
    return null;
  }

  const spec = INSTRUMENT_SPECS[pair];
  const slDistance = Math.abs(entryPrice - stopLossPrice);
  const tp1Distance = Math.abs(tp1Price - entryPrice);
  const tp2Distance = Math.abs(tp2Price - entryPrice);

  if (slDistance <= 0) return null;

  const slPips = roundTo(slDistance / spec.pipSize, 1);
  const tp1Pips = roundTo(tp1Distance / spec.pipSize, 1);
  const tp2Pips = roundTo(tp2Distance / spec.pipSize, 1);

  const rrTp1 = roundTo(tp1Distance / slDistance, 2);
  const rrTp2 = roundTo(tp2Distance / slDistance, 2);

  const targetDollarRisk = Math.max(
    0,
    (riskSettings.accountBalanceUsd * riskSettings.riskPercentPerTrade) / 100
  );

  // Raw lots = targetRisk / (slPips * pipValuePerStandardLot)
  const rawLots =
    slPips > 0 && spec.pipValuePerStandardLot > 0
      ? targetDollarRisk / (slPips * spec.pipValuePerStandardLot)
      : 0;

  // Strictly round DOWN to nearest 0.01
  const recommendedLots = Math.max(0, Math.floor(rawLots * 100 + 1e-9) / 100);
  const actualDollarRisk = roundTo(
    recommendedLots * slPips * spec.pipValuePerStandardLot,
    2
  );

  return {
    slPips,
    tp1Pips,
    tp2Pips,
    dollarRisk: actualDollarRisk > 0 ? actualDollarRisk : roundTo(targetDollarRisk, 2),
    recommendedLots,
    rrTp1,
    rrTp2,
    potentialProfitTp1: roundTo(recommendedLots * tp1Pips * spec.pipValuePerStandardLot * 0.5, 2),
    potentialProfitTp2: roundTo(recommendedLots * tp2Pips * spec.pipValuePerStandardLot, 2),
  };
}

export function isPriceSanityValid(
  action: TradeAction,
  entry: number | null,
  sl: number | null,
  tp1: number | null,
  tp2: number | null
): { valid: boolean; detail: string } {
  if (action === 'NO_TRADE') {
    return { valid: false, detail: 'Action is NO_TRADE — no directional price geometry.' };
  }
  const vals = [entry, sl, tp1, tp2];
  if (vals.some((v) => v === null || !Number.isFinite(v) || v <= 0)) {
    return {
      valid: false,
      detail: 'One or more required prices (Entry / SL / TP1 / TP2) are null or non-positive.',
    };
  }
  const e = entry as number;
  const s = sl as number;
  const t1 = tp1 as number;
  const t2 = tp2 as number;

  if (action === 'BUY') {
    const ok = s < e && e < t1 && t1 <= t2;
    return {
      valid: ok,
      detail: ok
        ? `BUY geometry OK (SL ${s} < Entry ${e} < TP1 ${t1} <= TP2 ${t2})`
        : `Invalid BUY geometry: need SL < Entry < TP1 <= TP2 (got SL=${s}, E=${e}, TP1=${t1}, TP2=${t2})`,
    };
  }

  const ok = s > e && e > t1 && t1 >= t2;
  return {
    valid: ok,
    detail: ok
      ? `SELL geometry OK (SL ${s} > Entry ${e} > TP1 ${t1} >= TP2 ${t2})`
      : `Invalid SELL geometry: need SL > Entry > TP1 >= TP2 (got SL=${s}, E=${e}, TP1=${t1}, TP2=${t2})`,
  };
}

export function isDailyCircuitBreakerTripped(risk: RiskSettings): {
  tripped: boolean;
  maxLossUsd: number;
} {
  const maxLossUsd = roundTo((risk.accountBalanceUsd * risk.dailyMaxLossPercent) / 100, 2);
  return {
    tripped: maxLossUsd > 0 && risk.realizedLossTodayUsd >= maxLossUsd,
    maxLossUsd,
  };
}

export interface SessionInfo {
  name: string;
  isAsianChop: boolean;
  isKillzone: boolean;
  utcText: string;
  istText: string;
}

export function getCurrentSessionInfo(date = new Date()): SessionInfo {
  const utcHour = date.getUTCHours() + date.getUTCMinutes() / 60;
  let name = 'Off-Hours Transition';
  let isAsianChop = false;
  let isKillzone = false;

  if (utcHour >= 0 && utcHour < 7) {
    name = 'Asian Session (Low Vol)';
    isAsianChop = true;
  } else if (utcHour >= 7 && utcHour < 12) {
    name = 'London Killzone';
    isKillzone = true;
  } else if (utcHour >= 12 && utcHour < 16) {
    name = 'London / NY Overlap';
    isKillzone = true;
  } else if (utcHour >= 16 && utcHour < 20) {
    name = 'New York PM';
  } else {
    name = 'Late NY / Rollover';
    isAsianChop = true;
  }

  const utcText = date.toISOString().slice(11, 16) + ' UTC';
  const istDate = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const istText = istDate.toISOString().slice(11, 16) + ' IST';

  return { name, isAsianChop, isKillzone, utcText, istText };
}

export function formatDualTimestamp(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return `${ist.toISOString().slice(11, 16)} IST / ${d.toISOString().slice(11, 16)} GMT`;
}

export function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}
