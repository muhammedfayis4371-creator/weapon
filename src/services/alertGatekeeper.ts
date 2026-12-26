import { INSTRUMENT_SPECS } from '../config/instruments';
import {
  calculateTradeRisk,
  getCurrentSessionInfo,
  isDailyCircuitBreakerTripped,
  isPriceSanityValid,
} from './riskEngine';
import type {
  AlertHistoryEntry,
  ConfluenceGrade,
  GatekeeperCheck,
  GatekeeperResult,
  GatekeeperSettings,
  InstrumentSymbol,
  MarketAnalysisResult,
  RiskSettings,
  TradeAction,
  TradeIdea,
} from '../types';

const GRADE_RANK: Record<ConfluenceGrade, number> = {
  'A+': 4,
  A: 3,
  B: 2,
  C: 1,
};

/**
 * Deterministic fingerprint for duplicate/cooldown protection:
 * pair + timeframe + direction + roundedEntryBucket
 */
export function computeAlertFingerprint(
  pair: InstrumentSymbol,
  timeframe: string,
  direction: TradeAction,
  entryPrice: number | null
): string {
  const spec = INSTRUMENT_SPECS[pair];
  const bucket =
    entryPrice !== null && Number.isFinite(entryPrice)
      ? Math.round(entryPrice / spec.entryBucketSize) * spec.entryBucketSize
      : 0;
  const bucketStr = entryPrice !== null ? bucket.toFixed(spec.decimals) : 'NO_PRICE';
  return `${pair}|${timeframe}|${direction}|${bucketStr}`;
}

export function evaluateAlertGatekeeper(params: {
  analysis: MarketAnalysisResult;
  tradeIdeaOverride?: TradeIdea;
  gatekeeperSettings: GatekeeperSettings;
  riskSettings: RiskSettings;
  alertHistory: AlertHistoryEntry[];
  forceResend?: boolean;
  nowMs?: number;
}): GatekeeperResult {
  const {
    analysis,
    tradeIdeaOverride,
    gatekeeperSettings,
    riskSettings,
    alertHistory,
    forceResend = false,
    nowMs = Date.now(),
  } = params;

  const idea = tradeIdeaOverride || analysis.tradeIdea;
  const checks: GatekeeperCheck[] = [];
  const blockingReasons: string[] = [];

  const pushCheck = (name: string, passed: boolean, detail: string) => {
    checks.push({ name, passed, detail });
    if (!passed) blockingReasons.push(`${name}: ${detail}`);
  };

  // Rule 1: Directional action check (never NO_TRADE)
  const actionValid = idea.action === 'BUY' || idea.action === 'SELL';
  pushCheck(
    'Trade Action',
    actionValid,
    actionValid
      ? `${idea.action} (${idea.executionType})`
      : 'Action is NO_TRADE — waiting for clear direction.'
  );

  // Rule 2: Confluence Grade threshold
  const gradePass =
    GRADE_RANK[analysis.confluenceGrade] >= GRADE_RANK[gatekeeperSettings.minGrade];
  pushCheck(
    'Confluence Grade',
    gradePass,
    `Grade ${analysis.confluenceGrade} vs required ${gatekeeperSettings.minGrade}+`
  );

  // Rule 3: Minimum confidence threshold
  const confPass = analysis.confidence >= gatekeeperSettings.minConfidence;
  pushCheck(
    'Confidence Threshold',
    confPass,
    `${analysis.confidence}% vs minimum ${gatekeeperSettings.minConfidence}%`
  );

  // Rule 4: Risk calculation + Logical Price Sanity Check (Rule 5)
  const sanity = isPriceSanityValid(
    idea.action,
    idea.entryPrice,
    idea.stopLossPrice,
    idea.tp1Price,
    idea.tp2Price
  );
  pushCheck('Price Geometry Sanity', sanity.valid, sanity.detail);

  const riskCalc = calculateTradeRisk({
    pair: analysis.pair,
    action: idea.action,
    entryPrice: idea.entryPrice,
    stopLossPrice: idea.stopLossPrice,
    tp1Price: idea.tp1Price,
    tp2Price: idea.tp2Price,
    riskSettings,
  });

  // Rule 4b: Minimum R:R to TP2
  const rrTp2 = riskCalc ? riskCalc.rrTp2 : idea.estimatedRR_tp2 ?? 0;
  const rrPass = rrTp2 >= gatekeeperSettings.minRR;
  pushCheck(
    'Reward-to-Risk (TP2)',
    rrPass,
    `1:${rrTp2.toFixed(2)} vs minimum 1:${gatekeeperSettings.minRR.toFixed(2)}`
  );

  // Rule 6: Risk & Timing Guards
  const newsBlocked = gatekeeperSettings.pauseDuringNewsBlackout && riskSettings.newsBlackoutActive;
  pushCheck(
    'News Blackout Guard',
    !newsBlocked,
    newsBlocked
      ? `Active High-Impact News Blackout${riskSettings.newsBlackoutNote ? ` (${riskSettings.newsBlackoutNote})` : ''}`
      : 'Clear — no active news blackout.'
  );

  const breaker = isDailyCircuitBreakerTripped(riskSettings);
  pushCheck(
    'Daily Circuit Breaker',
    !breaker.tripped,
    breaker.tripped
      ? `Tripped: $${riskSettings.realizedLossTodayUsd.toFixed(2)} lost ≥ $${breaker.maxLossUsd.toFixed(2)} cap.`
      : `OK ($${riskSettings.realizedLossTodayUsd.toFixed(2)} / $${breaker.maxLossUsd.toFixed(2)} daily loss limit).`
  );

  const capExceeded = riskSettings.tradesTakenToday >= riskSettings.dailyMaxTrades;
  pushCheck(
    'Daily Trade Cap',
    !capExceeded,
    capExceeded
      ? `Cap reached: ${riskSettings.tradesTakenToday}/${riskSettings.dailyMaxTrades} trades today.`
      : `${riskSettings.tradesTakenToday}/${riskSettings.dailyMaxTrades} trades used today.`
  );

  if (gatekeeperSettings.pauseDuringAsianChop) {
    const session = getCurrentSessionInfo(new Date(nowMs));
    pushCheck(
      'Session Volatility Filter',
      !session.isAsianChop,
      session.isAsianChop
        ? `Paused during ${session.name}.`
        : `Active high-volume window: ${session.name}.`
    );
  }

  // Rule 7: Duplicate Fingerprint & Cooldown
  const fingerprint = computeAlertFingerprint(
    analysis.pair,
    analysis.timeframe,
    idea.action,
    idea.entryPrice
  );
  const cooldownMs = gatekeeperSettings.cooldownMinutes * 60 * 1000;
  const recentDuplicate = alertHistory.find(
    (entry) =>
      entry.status === 'sent' &&
      entry.fingerprint === fingerprint &&
      nowMs - new Date(entry.timestamp).getTime() < cooldownMs
  );

  const dedupePass = forceResend || !recentDuplicate;
  const minsAgo = recentDuplicate
    ? Math.max(0, Math.round((nowMs - new Date(recentDuplicate.timestamp).getTime()) / 60000))
    : 0;
  pushCheck(
    'Duplicate Cooldown Guard',
    dedupePass,
    dedupePass
      ? forceResend && recentDuplicate
        ? 'Force Resend enabled — bypassing cooldown.'
        : `Unique fingerprint (${fingerprint}).`
      : `Already dispatched ${minsAgo}m ago (cooldown ${gatekeeperSettings.cooldownMinutes}m).`
  );

  // Rule 8: Lot size / sizing verification
  const spec = INSTRUMENT_SPECS[analysis.pair];
  const sizingPass = Boolean(riskCalc && riskCalc.slPips > 0 && riskCalc.recommendedLots >= 0.01);
  pushCheck(
    'Position Sizing Check',
    sizingPass,
    riskCalc
      ? `SL ${riskCalc.slPips} ${spec.pipLabel} | Risk $${riskCalc.dollarRisk.toFixed(2)} | Lot ${riskCalc.recommendedLots.toFixed(2)}${
          riskCalc.recommendedLots < 0.01 ? ' (below 0.01 min lot)' : ''
        }`
      : 'Cannot compute SL distance & lot size without valid Entry/SL.'
  );

  return {
    eligible: blockingReasons.length === 0,
    fingerprint,
    checks,
    blockingReasons,
    riskCalc,
  };
}
