import { INSTRUMENT_SPECS } from '../config/instruments';
import { getCurrentSessionInfo } from './riskEngine';
import type {
  ConfluenceGrade,
  ExecutionType,
  InstrumentSymbol,
  MarketAnalysisResult,
  OverlayData,
  Timeframe,
  TradeAction,
} from '../types';

export const SYSTEM_INSTRUCTION = `You are an institutional FX & Gold chart analyst performing strict MSNR (Malaysian SNR), Liquidity Sweep, Order Flow (CHoCH/BOS/OB), and FVG analysis.

CRITICAL PRICE-AXIS HONESTY RULE:
- Carefully inspect the right-hand vertical price axis on the chart image.
- If the right-hand price axis is cropped, blurry, missing, obscured, or unreadable, you MUST set "priceAxisReadable": false, set "entryPrice": null, "entryZoneLow": null, "entryZoneHigh": null, "stopLossPrice": null, "tp1Price": null, "tp2Price": null, and lower "confidence" below 55. NEVER invent, fabricate, or guess prices when the axis is unreadable.
- Always set "priceSource": "CHART_AXIS_ESTIMATE" when reading prices from the screenshot.

TRADE EXECUTION DISCIPLINE:
- Return "action": "BUY", "SELL", or "NO_TRADE". Prefer "NO_TRADE" if confluence is mixed or chop dominates.
- Return "executionType": "BUY LIMIT" | "SELL LIMIT" | "BUY STOP" | "SELL STOP" | "MARKET EXECUTION".
- For BUY setups: stopLossPrice < entryPrice < tp1Price <= tp2Price.
- For SELL setups: stopLossPrice > entryPrice > tp1Price >= tp2Price.
- tp1Price should target ~50% partial close + move SL to BE; tp2Price targets opposing HTF MSNR liquidity.
- Provide normalized vertical coordinates (0.0 at top edge of image, 1.0 at bottom edge of image) for entryYNorm, slYNorm, tp1YNorm, tp2YNorm and overlay shapes so visual overlays align accurately on the screenshot.
- "reasonSummary" must contain 4 to 5 concise, factual bullets explicitly covering:
  1) MSNR Level
  2) Liquidity Sweep
  3) Order Flow / CHoCH
  4) FVG / OB / Discount-Premium
  5) Macro Context
- "invalidationReason" must be one concise sentence stating the exact candle-close or structure break that kills the setup.

Return ONLY valid JSON matching the requested schema.`;

export const ANALYSIS_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: [
    'confluenceGrade',
    'confidence',
    'bias',
    'priceAxisReadable',
    'tradeIdea',
    'overlays',
  ],
  properties: {
    confluenceGrade: { type: 'STRING', enum: ['A+', 'A', 'B', 'C'] },
    confidence: { type: 'NUMBER' },
    bias: { type: 'STRING', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
    priceAxisReadable: { type: 'BOOLEAN' },
    tradeIdea: {
      type: 'OBJECT',
      required: [
        'action',
        'executionType',
        'entryPrice',
        'entryZoneLow',
        'entryZoneHigh',
        'stopLossPrice',
        'tp1Price',
        'tp2Price',
        'estimatedRR_tp1',
        'estimatedRR_tp2',
        'priceSource',
        'reasonSummary',
        'invalidationReason',
      ],
      properties: {
        action: { type: 'STRING', enum: ['BUY', 'SELL', 'NO_TRADE'] },
        executionType: {
          type: 'STRING',
          enum: ['BUY LIMIT', 'SELL LIMIT', 'BUY STOP', 'SELL STOP', 'MARKET EXECUTION'],
        },
        entryPrice: { type: 'NUMBER', nullable: true },
        entryZoneLow: { type: 'NUMBER', nullable: true },
        entryZoneHigh: { type: 'NUMBER', nullable: true },
        stopLossPrice: { type: 'NUMBER', nullable: true },
        tp1Price: { type: 'NUMBER', nullable: true },
        tp2Price: { type: 'NUMBER', nullable: true },
        estimatedRR_tp1: { type: 'NUMBER', nullable: true },
        estimatedRR_tp2: { type: 'NUMBER', nullable: true },
        priceSource: {
          type: 'STRING',
          enum: ['CHART_AXIS_ESTIMATE', 'MANUAL_CONFIRMED', 'LIVE_FEED'],
        },
        reasonSummary: { type: 'ARRAY', items: { type: 'STRING' } },
        invalidationReason: { type: 'STRING' },
        entryYNorm: { type: 'NUMBER', nullable: true },
        slYNorm: { type: 'NUMBER', nullable: true },
        tp1YNorm: { type: 'NUMBER', nullable: true },
        tp2YNorm: { type: 'NUMBER', nullable: true },
      },
    },
    overlays: {
      type: 'OBJECT',
      properties: {
        msnrLevels: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              price: { type: 'NUMBER', nullable: true },
              yNorm: { type: 'NUMBER' },
              kind: { type: 'STRING', enum: ['RESISTANCE', 'SUPPORT', 'EQ'] },
              fresh: { type: 'BOOLEAN' },
            },
          },
        },
        liquiditySweeps: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              price: { type: 'NUMBER', nullable: true },
              xStartNorm: { type: 'NUMBER' },
              xEndNorm: { type: 'NUMBER' },
              yNorm: { type: 'NUMBER' },
              side: { type: 'STRING', enum: ['BSL', 'SSL'] },
            },
          },
        },
        fvgBoxes: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              xStartNorm: { type: 'NUMBER' },
              xEndNorm: { type: 'NUMBER' },
              yTopNorm: { type: 'NUMBER' },
              yBottomNorm: { type: 'NUMBER' },
              ceYNorm: { type: 'NUMBER' },
              direction: { type: 'STRING', enum: ['BULLISH', 'BEARISH'] },
            },
          },
        },
        orderFlow: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              kind: { type: 'STRING', enum: ['OB', 'CHOCH', 'BOS'] },
              xStartNorm: { type: 'NUMBER' },
              xEndNorm: { type: 'NUMBER' },
              yTopNorm: { type: 'NUMBER' },
              yBottomNorm: { type: 'NUMBER' },
              direction: { type: 'STRING', enum: ['BULLISH', 'BEARISH'] },
            },
          },
        },
      },
    },
  },
};

function numOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function clamp01(v: unknown, fallback = 0.5): number {
  const n = numOrNull(v);
  if (n === null) return fallback;
  return Math.max(0.02, Math.min(0.96, n));
}

function normalizeGrade(raw: unknown): ConfluenceGrade {
  if (raw === 'A+' || raw === 'A' || raw === 'B' || raw === 'C') return raw;
  return 'C';
}

function normalizeAction(raw: unknown): TradeAction {
  if (raw === 'BUY' || raw === 'SELL' || raw === 'NO_TRADE') return raw;
  return 'NO_TRADE';
}

function normalizeExecution(raw: unknown, action: TradeAction): ExecutionType {
  const valid: ExecutionType[] = [
    'BUY LIMIT',
    'SELL LIMIT',
    'BUY STOP',
    'SELL STOP',
    'MARKET EXECUTION',
  ];
  if (typeof raw === 'string' && valid.includes(raw as ExecutionType)) {
    return raw as ExecutionType;
  }
  return action === 'SELL' ? 'SELL LIMIT' : 'BUY LIMIT';
}

function extractBase64Parts(dataUrl: string): { mimeType: string; cleanBase64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    return { mimeType: 'image/png', cleanBase64: dataUrl };
  }
  return { mimeType: match[1], cleanBase64: match[2] };
}

function safeParseJson(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(trimmed) as Record<string, unknown>;
}

export async function analyzeChartWithGemini(params: {
  imageDataUrl: string;
  pair: InstrumentSymbol;
  timeframe: Timeframe;
  preferServerProxy: boolean;
  relaySharedSecret?: string;
  localApiKey?: string;
  model?: string;
}): Promise<MarketAnalysisResult> {
  const {
    imageDataUrl,
    pair,
    timeframe,
    preferServerProxy,
    relaySharedSecret,
    localApiKey,
    model = 'gemini-2.5-flash',
  } = params;

  const { mimeType, cleanBase64 } = extractBase64Parts(imageDataUrl);
  const spec = INSTRUMENT_SPECS[pair];
  const session = getCurrentSessionInfo();
  const prompt = `Analyze this ${pair} (${timeframe}) chart screenshot.
Expected price decimal precision: ${spec.decimals} decimals (approx typical level near ${spec.defaultPrice}).
Current session context: ${session.name} (${session.utcText} / ${session.istText}).
Verify the right-hand price axis is clearly readable before outputting any numeric price. If cropped or blurry, set priceAxisReadable=false, entryPrice=null, and lower confidence below 55.`;

  let rawJsonText = '';
  let engine: MarketAnalysisResult['analysisEngine'] = 'server_proxy';

  if (preferServerProxy) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (relaySharedSecret?.trim()) headers['X-Relay-Secret'] = relaySharedSecret.trim();

    const res = await fetch('/api/analyze-chart', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        imageBase64: cleanBase64,
        mimeType,
        prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        responseSchema: ANALYSIS_RESPONSE_SCHEMA,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Server Gemini proxy failed (HTTP ${res.status})`);
    }
    rawJsonText = String(data.text || '');
    engine = 'server_proxy';
  } else {
    const key = (localApiKey || '').trim();
    if (!key) {
      throw new Error(
        'No Gemini API key configured. Set GEMINI_API_KEY in server/.env (recommended) or add a local key in Settings.'
      );
    }
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(key)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: cleanBase64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
          responseSchema: ANALYSIS_RESPONSE_SCHEMA,
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gemini API failed (HTTP ${res.status})`);
    }
    rawJsonText =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') ||
      '';
    engine = 'browser_gemini';
  }

  const parsed = safeParseJson(rawJsonText);
  const rawIdea = (parsed.tradeIdea || {}) as Record<string, unknown>;
  const rawOverlays = (parsed.overlays || {}) as Record<string, unknown>;

  const priceAxisReadable = parsed.priceAxisReadable !== false;
  const action = normalizeAction(rawIdea.action);
  const rawEntry = priceAxisReadable ? numOrNull(rawIdea.entryPrice) : null;
  const rawConfidence = numOrNull(parsed.confidence) ?? 0;

  const overlays: OverlayData = {
    msnrLevels: Array.isArray(rawOverlays.msnrLevels)
      ? rawOverlays.msnrLevels.map((l: Record<string, unknown>) => ({
          label: String(l.label || 'MSNR'),
          price: priceAxisReadable ? numOrNull(l.price) : null,
          yNorm: clamp01(l.yNorm, 0.5),
          kind:
            l.kind === 'RESISTANCE' || l.kind === 'SUPPORT' || l.kind === 'EQ'
              ? l.kind
              : 'EQ',
          fresh: Boolean(l.fresh),
        }))
      : [],
    liquiditySweeps: Array.isArray(rawOverlays.liquiditySweeps)
      ? rawOverlays.liquiditySweeps.map((s: Record<string, unknown>) => ({
          label: String(s.label || 'Sweep'),
          price: priceAxisReadable ? numOrNull(s.price) : null,
          xStartNorm: clamp01(s.xStartNorm, 0.2),
          xEndNorm: clamp01(s.xEndNorm, 0.5),
          yNorm: clamp01(s.yNorm, 0.5),
          side: s.side === 'BSL' ? 'BSL' : 'SSL',
        }))
      : [],
    fvgBoxes: Array.isArray(rawOverlays.fvgBoxes)
      ? rawOverlays.fvgBoxes.map((b: Record<string, unknown>) => {
          const yTop = clamp01(b.yTopNorm, 0.45);
          const yBot = clamp01(b.yBottomNorm, 0.55);
          return {
            label: String(b.label || 'FVG'),
            xStartNorm: clamp01(b.xStartNorm, 0.4),
            xEndNorm: clamp01(b.xEndNorm, 0.7),
            yTopNorm: Math.min(yTop, yBot),
            yBottomNorm: Math.max(yTop, yBot),
            ceYNorm: clamp01(b.ceYNorm, (yTop + yBot) / 2),
            direction: b.direction === 'BEARISH' ? 'BEARISH' : 'BULLISH',
          };
        })
      : [],
    orderFlow: Array.isArray(rawOverlays.orderFlow)
      ? rawOverlays.orderFlow.map((o: Record<string, unknown>) => {
          const yTop = clamp01(o.yTopNorm, 0.5);
          const yBot = clamp01(o.yBottomNorm, 0.58);
          return {
            label: String(o.label || 'OB'),
            kind: o.kind === 'CHOCH' || o.kind === 'BOS' || o.kind === 'OB' ? o.kind : 'OB',
            xStartNorm: clamp01(o.xStartNorm, 0.35),
            xEndNorm: clamp01(o.xEndNorm, 0.65),
            yTopNorm: Math.min(yTop, yBot),
            yBottomNorm: Math.max(yTop, yBot),
            direction: o.direction === 'BEARISH' ? 'BEARISH' : 'BULLISH',
          };
        })
      : [],
  };

  const entry = rawEntry;
  const sl = priceAxisReadable ? numOrNull(rawIdea.stopLossPrice) : null;
  const tp1 = priceAxisReadable ? numOrNull(rawIdea.tp1Price) : null;
  const tp2 = priceAxisReadable ? numOrNull(rawIdea.tp2Price) : null;

  let rr1 = numOrNull(rawIdea.estimatedRR_tp1);
  let rr2 = numOrNull(rawIdea.estimatedRR_tp2);
  if (entry !== null && sl !== null && Math.abs(entry - sl) > 0) {
    if (tp1 !== null) rr1 = Number((Math.abs(tp1 - entry) / Math.abs(entry - sl)).toFixed(2));
    if (tp2 !== null) rr2 = Number((Math.abs(tp2 - entry) / Math.abs(entry - sl)).toFixed(2));
  }

  return {
    id: `AL-${Date.now().toString(36).toUpperCase()}`,
    analyzedAt: new Date().toISOString(),
    pair,
    timeframe,
    confluenceGrade: normalizeGrade(parsed.confluenceGrade),
    confidence: Math.max(0, Math.min(100, Math.round(priceAxisReadable ? rawConfidence : Math.min(rawConfidence, 50)))),
    bias:
      parsed.bias === 'BULLISH' || parsed.bias === 'BEARISH' || parsed.bias === 'NEUTRAL'
        ? parsed.bias
        : 'NEUTRAL',
    sessionLabel: session.name,
    priceAxisReadable,
    sourceImageDataUrl: imageDataUrl,
    analysisEngine: engine,
    tradeIdea: {
      action,
      executionType: normalizeExecution(rawIdea.executionType, action),
      entryPrice: entry,
      entryZoneLow: priceAxisReadable ? numOrNull(rawIdea.entryZoneLow) : null,
      entryZoneHigh: priceAxisReadable ? numOrNull(rawIdea.entryZoneHigh) : null,
      stopLossPrice: sl,
      tp1Price: tp1,
      tp2Price: tp2,
      estimatedRR_tp1: rr1,
      estimatedRR_tp2: rr2,
      priceSource:
        rawIdea.priceSource === 'MANUAL_CONFIRMED' || rawIdea.priceSource === 'LIVE_FEED'
          ? rawIdea.priceSource
          : 'CHART_AXIS_ESTIMATE',
      reasonSummary: Array.isArray(rawIdea.reasonSummary)
        ? rawIdea.reasonSummary.map((r) => String(r)).slice(0, 5)
        : [],
      invalidationReason: String(
        rawIdea.invalidationReason || 'Candle close beyond invalidation structure breaks thesis.'
      ),
      entryYNorm: numOrNull(rawIdea.entryYNorm),
      slYNorm: numOrNull(rawIdea.slYNorm),
      tp1YNorm: numOrNull(rawIdea.tp1YNorm),
      tp2YNorm: numOrNull(rawIdea.tp2YNorm),
    },
    overlays,
  };
}
