export type InstrumentSymbol = 'EUR/USD' | 'GBP/USD' | 'USD/JPY' | 'XAU/USD';
export type Timeframe = 'M5' | 'M15' | 'H1' | 'H4' | 'D1';
export type TradeAction = 'BUY' | 'SELL' | 'NO_TRADE';
export type ExecutionType =
  | 'BUY LIMIT'
  | 'SELL LIMIT'
  | 'BUY STOP'
  | 'SELL STOP'
  | 'MARKET EXECUTION';
export type PriceSource = 'CHART_AXIS_ESTIMATE' | 'MANUAL_CONFIRMED' | 'LIVE_FEED';
export type ConfluenceGrade = 'A+' | 'A' | 'B' | 'C';
export type WhatsAppDeliveryMode = 'off' | 'review' | 'auto';
export type AlertStatus = 'sent' | 'blocked' | 'failed';
export type ActiveTab = 'overlay' | 'journal' | 'settings';

export interface MsnrLevel {
  label: string;
  price: number | null;
  yNorm: number; // 0..1 relative to chart image height
  kind: 'RESISTANCE' | 'SUPPORT' | 'EQ';
  fresh: boolean;
}

export interface LiquiditySweep {
  label: string;
  price: number | null;
  xStartNorm: number;
  xEndNorm: number;
  yNorm: number;
  side: 'BSL' | 'SSL';
}

export interface FvgBox {
  label: string;
  xStartNorm: number;
  xEndNorm: number;
  yTopNorm: number;
  yBottomNorm: number;
  ceYNorm: number; // 50% Consequent Encroachment
  direction: 'BULLISH' | 'BEARISH';
}

export interface OrderFlowAnnotation {
  label: string; // e.g., 'CHoCH', 'BOS', 'OB'
  kind: 'OB' | 'CHOCH' | 'BOS';
  xStartNorm: number;
  xEndNorm: number;
  yTopNorm: number;
  yBottomNorm: number;
  direction: 'BULLISH' | 'BEARISH';
}

export interface OverlayData {
  msnrLevels: MsnrLevel[];
  liquiditySweeps: LiquiditySweep[];
  fvgBoxes: FvgBox[];
  orderFlow: OrderFlowAnnotation[];
}

export interface OverlayVisibility {
  msnr: boolean;
  liquidity: boolean;
  fvg: boolean;
  orderFlow: boolean;
  positionBox: boolean;
}

export interface TradeIdea {
  action: TradeAction;
  executionType: ExecutionType;
  entryPrice: number | null;
  entryZoneLow: number | null;
  entryZoneHigh: number | null;
  stopLossPrice: number | null;
  tp1Price: number | null;
  tp2Price: number | null;
  estimatedRR_tp1: number | null;
  estimatedRR_tp2: number | null;
  priceSource: PriceSource;
  reasonSummary: string[];
  invalidationReason: string;
  // Normalized vertical coords (0..1) on source chart image for crisp Position Box drawing
  entryYNorm?: number | null;
  slYNorm?: number | null;
  tp1YNorm?: number | null;
  tp2YNorm?: number | null;
}

export interface MarketAnalysisResult {
  id: string;
  analyzedAt: string; // ISO
  pair: InstrumentSymbol;
  timeframe: Timeframe;
  confluenceGrade: ConfluenceGrade;
  confidence: number; // 0..100
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sessionLabel: string;
  priceAxisReadable: boolean;
  tradeIdea: TradeIdea;
  overlays: OverlayData;
  sourceImageDataUrl: string;
  analysisEngine: 'server_proxy' | 'browser_gemini' | 'demo';
}

export interface InstrumentSpec {
  symbol: InstrumentSymbol;
  label: string;
  pipSize: number; // price movement per 1 pip/point
  pipLabel: string; // 'pips' | 'pts'
  pipValuePerStandardLot: number; // USD value per pip for 1.00 lot
  decimals: number;
  entryBucketSize: number; // rounding bucket for dedupe fingerprint
  defaultPrice: number;
}

export interface RiskCalculation {
  slPips: number;
  tp1Pips: number;
  tp2Pips: number;
  dollarRisk: number;
  recommendedLots: number; // rounded DOWN to nearest 0.01
  rrTp1: number;
  rrTp2: number;
  potentialProfitTp1: number;
  potentialProfitTp2: number;
}

export interface GatekeeperCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface GatekeeperResult {
  eligible: boolean;
  fingerprint: string;
  checks: GatekeeperCheck[];
  blockingReasons: string[];
  riskCalc: RiskCalculation | null;
}

export interface GatekeeperSettings {
  minGrade: 'A+' | 'A';
  minConfidence: number;
  minRR: number;
  cooldownMinutes: number;
  pauseDuringNewsBlackout: boolean;
  pauseDuringAsianChop: boolean;
}

export interface RiskSettings {
  accountBalanceUsd: number;
  riskPercentPerTrade: number;
  dailyMaxTrades: number;
  dailyMaxLossPercent: number;
  tradesTakenToday: number;
  realizedLossTodayUsd: number;
  newsBlackoutActive: boolean;
  newsBlackoutNote: string;
}

export interface WatchSettings {
  intervalMinutes: 3 | 5 | 15;
}

export interface AppSettings {
  deliveryMode: WhatsAppDeliveryMode;
  geminiApiKeyLocal: string; // optional fallback only if server proxy is not configured
  geminiModel: string;
  relaySharedSecret: string;
  gatekeeper: GatekeeperSettings;
  risk: RiskSettings;
  watch: WatchSettings;
  overlayVisibility: OverlayVisibility;
}

export interface WhatsAppRelayStatus {
  reachable: boolean;
  configured: boolean;
  provider: string;
  hasRecipient: boolean;
  hasTemplateFallback: boolean;
  hasPublicMediaBase: boolean;
  relaySecretRequired: boolean;
  geminiServerConfigured: boolean;
  lastSentAt: string | null;
  error?: string;
}

export interface AlertHistoryEntry {
  alertId: string;
  timestamp: string;
  pair: InstrumentSymbol;
  timeframe: Timeframe;
  action: TradeAction;
  executionType: ExecutionType;
  grade: ConfluenceGrade;
  confidence: number;
  fingerprint: string;
  status: AlertStatus;
  reasonOrError: string;
  providerMessageId?: string | null;
  usedTemplateFallback?: boolean;
  priceSource: PriceSource;
  entryPrice: number | null;
  stopLossPrice: number | null;
  tp1Price: number | null;
  tp2Price: number | null;
  rrTp2: number | null;
  lots: number | null;
  dollarRisk: number | null;
  slPips: number | null;
  caption: string;
  reasonSummary: string[];
  invalidationReason: string;
  thumbnailDataUrl: string;
  promotedToJournalId?: string;
}

export interface TradeJournalEntry {
  id: string;
  createdAt: string;
  sourceAlertId?: string;
  pair: InstrumentSymbol;
  timeframe: Timeframe;
  action: TradeAction;
  executionType: ExecutionType;
  grade: ConfluenceGrade;
  confidence: number;
  entryPrice: number | null;
  stopLossPrice: number | null;
  tp1Price: number | null;
  tp2Price: number | null;
  lots: number | null;
  dollarRisk: number | null;
  rrTp2: number | null;
  priceSource: PriceSource;
  outcome: 'OPEN' | 'WIN' | 'LOSS' | 'BE' | 'MISSED';
  pnlUsd: number | null;
  notes: string;
  thumbnailDataUrl?: string;
}

export interface LastDispatchedBanner {
  pair: InstrumentSymbol;
  timeframe: Timeframe;
  action: TradeAction;
  sentAt: string;
  alertId: string;
}
