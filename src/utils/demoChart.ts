import type { InstrumentSymbol, MarketAnalysisResult, Timeframe } from '../types';
import { getCurrentSessionInfo } from '../services/riskEngine';

interface DemoCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * Generates a clean, dark high-contrast TradingView-style candlestick chart PNG
 * complete with a legible right-hand price axis for instant end-to-end testing.
 */
export function buildDemoChartDataUrl(pair: InstrumentSymbol = 'XAU/USD'): string {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Base price band per pair
  const minP = pair === 'XAU/USD' ? 2618 : pair === 'USD/JPY' ? 148.6 : pair === 'GBP/USD' ? 1.258 : 1.076;
  const maxP = pair === 'XAU/USD' ? 2670 : pair === 'USD/JPY' ? 150.8 : pair === 'GBP/USD' ? 1.279 : 1.095;
  const decimals = pair === 'XAU/USD' ? 2 : pair === 'USD/JPY' ? 3 : 5;
  const span = maxP - minP;

  const plotLeft = 40;
  const plotRight = width - 108;
  const plotTop = 52;
  const plotBottom = height - 48;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  const yOf = (p: number) => plotTop + ((maxP - p) / span) * plotH;

  // Background
  ctx.fillStyle = '#0c1118';
  ctx.fillRect(0, 0, width, height);

  // Grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
  ctx.lineWidth = 1;
  ctx.font = '12px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';

  for (let i = 0; i <= 8; i++) {
    const p = minP + (span * i) / 8;
    const y = yOf(p);
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillText(p.toFixed(decimals), plotRight + 10, y + 4);
  }

  for (let i = 0; i <= 10; i++) {
    const x = plotLeft + (plotW * i) / 10;
    ctx.beginPath();
    ctx.moveTo(x, plotTop);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();
  }

  // Right price axis separator
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.beginPath();
  ctx.moveTo(plotRight, 0);
  ctx.lineTo(plotRight, height);
  ctx.stroke();

  // Header watermark
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px Inter, sans-serif';
  ctx.fillText(`${pair} · M15 · Institutional Liquidity Sweep + MSNR Demo`, plotLeft, 30);
  ctx.fillStyle = '#64748b';
  ctx.font = '12px "JetBrains Mono", monospace';
  ctx.fillText('DEMO CHART (WITH RIGHT-HAND PRICE AXIS)', plotLeft + 465, 30);

  // Deterministic bullish accumulation -> SSL sweep -> displacement -> FVG pullback sequence
  const normPath = [
    0.46, 0.44, 0.49, 0.45, 0.42, 0.39, 0.43, 0.40, 0.37, 0.35,
    0.38, 0.33, 0.31, 0.34, 0.29, 0.27, 0.22, 0.16, // liquidity sweep below 0.24
    0.26, 0.36, 0.44, 0.50, 0.54, 0.59, 0.62, 0.58, // strong displacement + CHoCH
    0.53, 0.49, 0.44, 0.40, 0.37, 0.35, 0.36, // clean pullback into OB/FVG
  ];

  const candles: DemoCandle[] = normPath.map((n, i) => {
    const prev = i === 0 ? n - 0.02 : normPath[i - 1];
    const open = minP + prev * span;
    const close = minP + n * span;
    const wickUp = (i === 24 ? 0.045 : 0.022 + ((i * 7) % 5) * 0.004) * span;
    const wickDn = (i === 17 ? 0.055 : 0.02 + ((i * 11) % 5) * 0.004) * span;
    return {
      open,
      close,
      high: Math.max(open, close) + wickUp,
      low: Math.min(open, close) - wickDn,
    };
  });

  const step = (plotW * 0.72) / candles.length;
  const bodyW = Math.max(6, step * 0.62);

  candles.forEach((c, idx) => {
    const cx = plotLeft + 24 + idx * step;
    const up = c.close >= c.open;
    const color = up ? '#10b981' : '#f43f5e';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;

    // Wick
    ctx.beginPath();
    ctx.moveTo(cx, yOf(c.high));
    ctx.lineTo(cx, yOf(c.low));
    ctx.stroke();

    // Body
    const yTop = yOf(Math.max(c.open, c.close));
    const yBot = yOf(Math.min(c.open, c.close));
    const h = Math.max(2, yBot - yTop);
    ctx.fillRect(cx - bodyW / 2, yTop, bodyW, h);
  });

  return canvas.toDataURL('image/png');
}

export function createDemoAnalysisResult(
  pair: InstrumentSymbol = 'XAU/USD',
  timeframe: Timeframe = 'M15'
): MarketAnalysisResult {
  const imageUrl = buildDemoChartDataUrl(pair);
  const session = getCurrentSessionInfo();

  const presets = {
    'XAU/USD': {
      entry: 2636.4,
      zoneLow: 2635.2,
      zoneHigh: 2637.6,
      sl: 2628.9,
      tp1: 2648.4,
      tp2: 2662.0,
      entryY: 0.635,
      slY: 0.77,
      tp1Y: 0.42,
      tp2Y: 0.18,
    },
    'EUR/USD': {
      entry: 1.08285,
      zoneLow: 1.0824,
      zoneHigh: 1.0833,
      sl: 1.0801,
      tp1: 1.0872,
      tp2: 1.0921,
      entryY: 0.635,
      slY: 0.77,
      tp1Y: 0.42,
      tp2Y: 0.18,
    },
    'GBP/USD': {
      entry: 1.2656,
      zoneLow: 1.265,
      zoneHigh: 1.2662,
      sl: 1.2625,
      tp1: 1.2704,
      tp2: 1.2758,
      entryY: 0.635,
      slY: 0.77,
      tp1Y: 0.42,
      tp2Y: 0.18,
    },
    'USD/JPY': {
      entry: 149.39,
      zoneLow: 149.32,
      zoneHigh: 149.46,
      sl: 149.06,
      tp1: 149.9,
      tp2: 150.48,
      entryY: 0.635,
      slY: 0.77,
      tp1Y: 0.42,
      tp2Y: 0.18,
    },
  };

  const p = presets[pair];
  const rr1 = Number((Math.abs(p.tp1 - p.entry) / Math.abs(p.entry - p.sl)).toFixed(2));
  const rr2 = Number((Math.abs(p.tp2 - p.entry) / Math.abs(p.entry - p.sl)).toFixed(2));

  return {
    id: `DEMO-${Date.now().toString(36).toUpperCase()}`,
    analyzedAt: new Date().toISOString(),
    pair,
    timeframe,
    confluenceGrade: 'A+',
    confidence: 88,
    bias: 'BULLISH',
    sessionLabel: session.name,
    priceAxisReadable: true,
    sourceImageDataUrl: imageUrl,
    analysisEngine: 'demo',
    tradeIdea: {
      action: 'BUY',
      executionType: 'BUY LIMIT',
      entryPrice: p.entry,
      entryZoneLow: p.zoneLow,
      entryZoneHigh: p.zoneHigh,
      stopLossPrice: p.sl,
      tp1Price: p.tp1,
      tp2Price: p.tp2,
      estimatedRR_tp1: rr1,
      estimatedRR_tp2: rr2,
      priceSource: 'CHART_AXIS_ESTIMATE',
      entryYNorm: p.entryY,
      slYNorm: p.slY,
      tp1YNorm: p.tp1Y,
      tp2YNorm: p.tp2Y,
      reasonSummary: [
        'MSNR Level: Fresh HTF H4 body-close support held after deep wick test.',
        'Liquidity Sweep: Asian sell-side lows purged cleanly with aggressive rejection wick.',
        'Order Flow / CHoCH: Bullish displacement closed above internal lower-high (CHoCH confirmed).',
        'FVG / Discount: Pullback aligns with 50% CE of bullish FVG inside discount OTE zone.',
        'Macro Context: Risk-on session momentum favoring continuation into opposing BSL pool.',
      ],
      invalidationReason: `A full ${timeframe} candle body close below ${p.sl} invalidates the bullish MSNR defense and OB structure.`,
    },
    overlays: {
      msnrLevels: [
        { label: 'HTF MSNR Resistance', price: p.tp2, yNorm: p.tp2Y, kind: 'RESISTANCE', fresh: true },
        { label: 'Internal EQ / TP1', price: p.tp1, yNorm: p.tp1Y, kind: 'EQ', fresh: false },
        { label: 'Fresh MSNR Support', price: p.entry, yNorm: p.entryY, kind: 'SUPPORT', fresh: true },
      ],
      liquiditySweeps: [
        {
          label: 'SSL Sweep',
          price: p.sl,
          xStartNorm: 0.14,
          xEndNorm: 0.42,
          yNorm: 0.81,
          side: 'SSL',
        },
      ],
      fvgBoxes: [
        {
          label: 'Bullish FVG',
          xStartNorm: 0.4,
          xEndNorm: 0.72,
          yTopNorm: 0.56,
          yBottomNorm: 0.67,
          ceYNorm: 0.615,
          direction: 'BULLISH',
        },
      ],
      orderFlow: [
        {
          label: 'Bullish OB',
          kind: 'OB',
          xStartNorm: 0.34,
          xEndNorm: 0.68,
          yTopNorm: 0.66,
          yBottomNorm: 0.74,
          direction: 'BULLISH',
        },
        {
          label: 'CHoCH',
          kind: 'CHOCH',
          xStartNorm: 0.36,
          xEndNorm: 0.58,
          yTopNorm: 0.46,
          yBottomNorm: 0.46,
          direction: 'BULLISH',
        },
      ],
    },
  };
}
