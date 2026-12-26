import { INSTRUMENT_SPECS, formatPrice } from '../config/instruments';
import { formatDualTimestamp } from '../services/riskEngine';
import type {
  MarketAnalysisResult,
  OverlayVisibility,
  RiskCalculation,
  TradeIdea,
} from '../types';

export interface RenderedScreenshot {
  dataUrl: string;
  base64: string;
  mimeType: 'image/png';
  thumbnailDataUrl: string;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load chart image for rendering.'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawPricePill(
  ctx: CanvasRenderingContext2D,
  rightEdgeX: number,
  y: number,
  label: string,
  bgColor: string,
  textColor = '#041016'
) {
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  const paddingX = 9;
  const h = 23;
  const tw = ctx.measureText(label).width;
  const w = tw + paddingX * 2;
  const x = rightEdgeX - w - 6;
  const topY = Math.max(6, Math.min(y - h / 2, ctx.canvas.height - h - 6));

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = bgColor;
  drawRoundedRect(ctx, x, topY, w, h, 4);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + paddingX, topY + h / 2 + 0.5);
}

/**
 * Resolves normalized Y coordinates for Entry / SL / TP1 / TP2.
 * Falls back to proportional mapping when prices were edited manually or AI omitted Y coords.
 */
function resolvePositionYNorms(
  idea: TradeIdea
): { entryY: number; slY: number; tp1Y: number; tp2Y: number } | null {
  if (idea.action === 'NO_TRADE') return null;
  const hasPrices =
    idea.entryPrice !== null &&
    idea.stopLossPrice !== null &&
    idea.tp1Price !== null &&
    idea.tp2Price !== null;

  if (hasPrices) {
    const e = idea.entryPrice as number;
    const s = idea.stopLossPrice as number;
    const t1 = idea.tp1Price as number;
    const t2 = idea.tp2Price as number;
    const minP = Math.min(e, s, t1, t2);
    const maxP = Math.max(e, s, t1, t2);
    const range = maxP - minP;
    if (range > 0) {
      // If AI supplied Y coords AND price hasn't shifted to manual, respect them;
      // otherwise map strictly proportionally to price levels so edited levels update cleanly.
      const aiValid =
        idea.priceSource !== 'MANUAL_CONFIRMED' &&
        typeof idea.entryYNorm === 'number' &&
        typeof idea.slYNorm === 'number' &&
        typeof idea.tp1YNorm === 'number' &&
        typeof idea.tp2YNorm === 'number';
      if (aiValid) {
        return {
          entryY: Math.max(0.06, Math.min(0.92, idea.entryYNorm as number)),
          slY: Math.max(0.06, Math.min(0.92, idea.slYNorm as number)),
          tp1Y: Math.max(0.06, Math.min(0.92, idea.tp1YNorm as number)),
          tp2Y: Math.max(0.06, Math.min(0.92, idea.tp2YNorm as number)),
        };
      }
      const padTop = 0.14;
      const padBot = 0.82;
      const yFor = (p: number) => padTop + ((maxP - p) / range) * (padBot - padTop);
      return {
        entryY: yFor(e),
        slY: yFor(s),
        tp1Y: yFor(t1),
        tp2Y: yFor(t2),
      };
    }
  }
  return null;
}

export async function renderAlertScreenshot(params: {
  analysis: MarketAnalysisResult;
  tradeIdea?: TradeIdea;
  riskCalc?: RiskCalculation | null;
  visibility: OverlayVisibility;
}): Promise<RenderedScreenshot> {
  const { analysis, visibility, riskCalc = null } = params;
  const idea = params.tradeIdea || analysis.tradeIdea;

  const img = await loadImage(analysis.sourceImageDataUrl);
  const maxWidth = 1600;
  const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
  const chartW = Math.round(img.naturalWidth * scale);
  const chartH = Math.round(img.naturalHeight * scale);
  const stripH = Math.max(54, Math.round(chartW * 0.042));

  const canvas = document.createElement('canvas');
  canvas.width = chartW;
  canvas.height = chartH + stripH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // 1. Original chart image
  ctx.drawImage(img, 0, 0, chartW, chartH);

  // Subtle edge vignette for contrast
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, chartW, chartH);

  // 2. Active Overlay Layers
  if (visibility.fvg) {
    for (const fvg of analysis.overlays.fvgBoxes) {
      const x = fvg.xStartNorm * chartW;
      const w = Math.max(40, (fvg.xEndNorm - fvg.xStartNorm) * chartW);
      const yTop = fvg.yTopNorm * chartH;
      const h = Math.max(12, (fvg.yBottomNorm - fvg.yTopNorm) * chartH);
      const isBull = fvg.direction === 'BULLISH';

      ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.16)' : 'rgba(244, 63, 94, 0.16)';
      ctx.fillRect(x, yTop, w, h);
      ctx.strokeStyle = isBull ? 'rgba(52, 211, 153, 0.75)' : 'rgba(251, 113, 133, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x, yTop, w, h);

      // 50% CE dashed line
      const ceY = fvg.ceYNorm * chartH;
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = isBull ? '#6ee7b7' : '#fda4af';
      ctx.beginPath();
      ctx.moveTo(x, ceY);
      ctx.lineTo(x + w, ceY);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = isBull ? '#a7f3d0' : '#fecdd3';
      ctx.fillText(`${fvg.label} (50% CE)`, x + 6, yTop + 14);
    }
  }

  if (visibility.orderFlow) {
    for (const item of analysis.overlays.orderFlow) {
      const x = item.xStartNorm * chartW;
      const w = Math.max(40, (item.xEndNorm - item.xStartNorm) * chartW);
      const yTop = item.yTopNorm * chartH;
      const h = (item.yBottomNorm - item.yTopNorm) * chartH;
      const isBull = item.direction === 'BULLISH';

      if (item.kind === 'OB') {
        ctx.fillStyle = isBull ? 'rgba(56, 189, 248, 0.16)' : 'rgba(251, 191, 36, 0.16)';
        ctx.fillRect(x, yTop, w, Math.max(14, h));
        ctx.strokeStyle = isBull ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, yTop, w, Math.max(14, h));
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = isBull ? '#7dd3fc' : '#fde68a';
        ctx.fillText(item.label, x + 6, yTop + 14);
      } else {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = isBull ? '#38bdf8' : '#fbbf24';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, yTop);
        ctx.lineTo(x + w, yTop);
        ctx.stroke();
        ctx.restore();
        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        ctx.fillStyle = isBull ? '#38bdf8' : '#fbbf24';
        ctx.fillText(item.label, x + 4, yTop - 6);
      }
    }
  }

  if (visibility.msnr) {
    for (const lvl of analysis.overlays.msnrLevels) {
      const y = lvl.yNorm * chartH;
      const color =
        lvl.kind === 'RESISTANCE'
          ? 'rgba(251, 113, 133, 0.8)'
          : lvl.kind === 'SUPPORT'
            ? 'rgba(52, 211, 153, 0.8)'
            : 'rgba(148, 163, 184, 0.7)';
      ctx.save();
      ctx.setLineDash(lvl.fresh ? [] : [8, 6]);
      ctx.strokeStyle = color;
      ctx.lineWidth = lvl.fresh ? 2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(chartW - 118, y);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = color;
      const priceSuffix = lvl.price !== null ? ` • ${formatPrice(analysis.pair, lvl.price)}` : '';
      ctx.fillText(`${lvl.label}${lvl.fresh ? ' [FRESH]' : ''}${priceSuffix}`, 24, y - 6);
    }
  }

  if (visibility.liquidity) {
    for (const sweep of analysis.overlays.liquiditySweeps) {
      const x1 = sweep.xStartNorm * chartW;
      const x2 = sweep.xEndNorm * chartW;
      const y = sweep.yNorm * chartH;
      const color = sweep.side === 'BSL' ? '#f59e0b' : '#2dd4bf';
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(7, 9, 13, 0.82)';
      drawRoundedRect(ctx, x1, y + 4, 108, 18, 3);
      ctx.fill();
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = color;
      ctx.fillText(`⚡ ${sweep.label}`, x1 + 6, y + 17);
    }
  }

  // 3. TradingView-Style Position Box (Entry -> TP2 green/teal, Entry -> SL red)
  const yNorms = resolvePositionYNorms(idea);
  if (visibility.positionBox && yNorms) {
    const entryY = yNorms.entryY * chartH;
    const slY = yNorms.slY * chartH;
    const tp1Y = yNorms.tp1Y * chartH;
    const tp2Y = yNorms.tp2Y * chartH;

    const boxLeft = Math.round(chartW * 0.56);
    const boxRight = Math.round(chartW * 0.86);
    const boxW = boxRight - boxLeft;

    // Shaded Profit Zone (Entry -> TP2)
    const profitTop = Math.min(entryY, tp2Y);
    const profitH = Math.abs(tp2Y - entryY);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
    ctx.fillRect(boxLeft, profitTop, boxW, profitH);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxLeft, profitTop, boxW, profitH);

    // Shaded Risk Zone (Entry -> SL)
    const riskTop = Math.min(entryY, slY);
    const riskH = Math.abs(slY - entryY);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.24)';
    ctx.fillRect(boxLeft, riskTop, boxW, riskH);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxLeft, riskTop, boxW, riskH);

    // Bold horizontal execution lines extending toward right price pills
    const drawLevelLine = (y: number, color: string, width: number, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(boxLeft - 24, y);
      ctx.lineTo(chartW - 4, y);
      ctx.stroke();
      ctx.restore();
    };

    drawLevelLine(tp2Y, '#10b981', 2.4);
    drawLevelLine(tp1Y, '#2dd4bf', 2.0, true);
    drawLevelLine(entryY, '#38bdf8', 2.8);
    drawLevelLine(slY, '#f43f5e', 2.4);

    // Right-edge high-contrast price pills
    drawPricePill(
      ctx,
      chartW,
      tp2Y,
      `TP2 ${formatPrice(analysis.pair, idea.tp2Price)}`,
      '#10b981',
      '#03150e'
    );
    drawPricePill(
      ctx,
      chartW,
      tp1Y,
      `TP1 (50%+BE) ${formatPrice(analysis.pair, idea.tp1Price)}`,
      '#2dd4bf',
      '#041816'
    );
    drawPricePill(
      ctx,
      chartW,
      entryY,
      `${idea.executionType} ${formatPrice(analysis.pair, idea.entryPrice)}`,
      '#38bdf8',
      '#04121d'
    );
    drawPricePill(
      ctx,
      chartW,
      slY,
      `SL ${formatPrice(analysis.pair, idea.stopLossPrice)}`,
      '#f43f5e',
      '#ffffff'
    );

    // Compact badge inside Profit Zone showing R:R
    const rr2Text = riskCalc
      ? `R:R 1:${riskCalc.rrTp2.toFixed(2)}`
      : idea.estimatedRR_tp2
        ? `R:R 1:${idea.estimatedRR_tp2.toFixed(2)}`
        : '';
    if (rr2Text && profitH > 26) {
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.fillStyle = '#d1fae5';
      ctx.textAlign = 'left';
      ctx.fillText(rr2Text, boxLeft + 8, profitTop + 18);
    }
  }

  // Top-right confidence & grade watermark
  const gradeColor =
    analysis.confluenceGrade === 'A+'
      ? '#10b981'
      : analysis.confluenceGrade === 'A'
        ? '#38bdf8'
        : '#f59e0b';
  ctx.fillStyle = 'rgba(7, 9, 13, 0.88)';
  drawRoundedRect(ctx, chartW - 210, 12, 198, 34, 6);
  ctx.fill();
  ctx.strokeStyle = gradeColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillStyle = gradeColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `GRADE ${analysis.confluenceGrade}  •  ${analysis.confidence}% CONF`,
    chartW - 111,
    29
  );

  // 4. Compact Bottom Telemetry Strip
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, chartH, chartW, stripH);
  ctx.strokeStyle = idea.action === 'BUY' ? '#10b981' : idea.action === 'SELL' ? '#f43f5e' : '#475569';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, chartH);
  ctx.lineTo(chartW, chartH);
  ctx.stroke();

  const spec = INSTRUMENT_SPECS[analysis.pair];
  const lotsText = riskCalc ? `${riskCalc.recommendedLots.toFixed(2)} Lots` : '— Lots';
  const rrText = riskCalc
    ? `1:${riskCalc.rrTp1.toFixed(2)} / 1:${riskCalc.rrTp2.toFixed(2)}`
    : `1:${idea.estimatedRR_tp2?.toFixed(2) ?? '—'}`;
  const slText = riskCalc ? `${riskCalc.slPips} ${spec.pipLabel}` : '—';
  const timeText = formatDualTimestamp(analysis.analyzedAt);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const midY = chartH + stripH / 2;

  ctx.font = 'bold 14px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f8fafc';
  const leftSummary = `${analysis.pair} • ${analysis.timeframe} • GRADE ${analysis.confluenceGrade} • ${idea.executionType} • ${lotsText} • SL ${slText} • R:R ${rrText} • ${timeText}`;
  ctx.fillText(leftSummary, 18, midY);

  // Right-side Price Source Badge
  const badgeText =
    idea.priceSource === 'MANUAL_CONFIRMED'
      ? 'MANUAL CONFIRMED'
      : idea.priceSource === 'LIVE_FEED'
        ? 'LIVE FEED'
        : 'AXIS ESTIMATE';
  const badgeColor =
    idea.priceSource === 'MANUAL_CONFIRMED'
      ? '#10b981'
      : idea.priceSource === 'LIVE_FEED'
        ? '#38bdf8'
        : '#f59e0b';

  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  const badgeW = ctx.measureText(badgeText).width + 20;
  const badgeX = chartW - badgeW - 14;
  ctx.fillStyle = badgeColor;
  drawRoundedRect(ctx, badgeX, midY - 12, badgeW, 24, 5);
  ctx.fill();
  ctx.fillStyle = '#05080c';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, badgeX + badgeW / 2, midY + 0.5);

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] || '';

  // Compact thumbnail for localStorage Alert History
  const thumbCanvas = document.createElement('canvas');
  const thumbW = 320;
  const thumbH = Math.round((canvas.height / canvas.width) * thumbW);
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  const tctx = thumbCanvas.getContext('2d');
  if (tctx) tctx.drawImage(canvas, 0, 0, thumbW, thumbH);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.7);

  return {
    dataUrl,
    base64,
    mimeType: 'image/png',
    thumbnailDataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}
