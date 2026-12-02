/**
 * miniprogram/core/chart-renderer.js
 * 跨端共享的原生 Canvas 2D 代谢曲线绘制引擎（兼容微信小程序 Canvas 2D 与标准 HTML5 Canvas）
 *
 * 色彩规范：
 * - 画布卡片底色：暖奶油白 #FFFDF9
 * - 主文字与刻度：深咖色 #2C1A12 / 次级 #7A6254
 * - 代谢曲线：琥珀色 #D97706（过去实线，未来虚线）
 * - 不确定区间：仅在 curve.hasUncertaintyBand 为 true 时绘制浅琥珀色透明带
 */

'use strict';

const THEME = {
  bg: '#FFFDF9',
  grid: '#EFE6DA',
  axisText: '#7A6254',
  strongText: '#2C1A12',
  amber: '#D97706',
  amberDeep: '#B45309',
  amberSoft: 'rgba(217, 119, 6, 0.15)',
  amberBand: 'rgba(217, 119, 6, 0.16)',
  amberBandStroke: 'rgba(217, 119, 6, 0.32)',
  nowLine: 'rgba(180, 83, 9, 0.35)',
  sleepLine: 'rgba(92, 67, 52, 0.45)',
  uncountedMarker: '#9C8577',
  tooltipBg: '#2C1A12',
  tooltipText: '#FAF6F0',
  tooltipAccent: '#FBBF24'
};

/**
 * 计算绘图内边距与坐标映射函数
 */
function getChartLayout(width, height, fontScale = 1) {
  const padLeft = Math.round(42 * fontScale);
  const padRight = 14;
  const padTop = Math.round(30 * fontScale);
  const padBottom = Math.round(30 * fontScale);
  const plotWidth = Math.max(40, width - padLeft - padRight);
  const plotHeight = Math.max(40, height - padTop - padBottom);

  return {
    padLeft,
    padRight,
    padTop,
    padBottom,
    plotWidth,
    plotHeight
  };
}

/**
 * 将触摸事件相对于画布左上角的 x 坐标转换为 [0, 1] 曲线时间比例
 */
function touchXToRatio(x, width, fontScale = 1) {
  const layout = getChartLayout(width, 220, fontScale);
  return Math.max(0, Math.min(1, (x - layout.padLeft) / layout.plotWidth));
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * 在 2D 上下文绘制完整代谢曲线
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} params - { width, height, curve, activeScrub, fontScale }
 */
function renderMetabolismCanvas(ctx, params) {
  const { width, height, curve, activeScrub = null, fontScale = 1 } = params;
  if (!ctx || !curve || width <= 0 || height <= 0) return;

  const layout = getChartLayout(width, height, fontScale);
  const { padLeft, padTop, plotWidth, plotHeight } = layout;
  const yMax = Math.max(50, curve.yAxisMaxMg || 200);
  const durationMs = Math.max(1, curve.endMs - curve.startMs);

  const toX = (ts) => padLeft + ((ts - curve.startMs) / durationMs) * plotWidth;
  const toY = (mg) => padTop + plotHeight - (Math.max(0, Math.min(yMax, mg)) / yMax) * plotHeight;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = THEME.bg;
  ctx.fillRect(0, 0, width, height);

  const labelFontPx = Math.round(10.5 * fontScale);
  ctx.font = `${labelFontPx}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;

  // 1. 绘制横向毫克网格线与纵轴刻度
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i += 1) {
    const mgVal = Math.round((yMax / yTicks) * i);
    const y = toY(mgVal);
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotWidth, y);
    ctx.stroke();

    ctx.fillStyle = THEME.axisText;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${mgVal}`, padLeft - 6, y);
  }

  // 左上角单位标注
  ctx.fillStyle = THEME.axisText;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('mg', 6, 6);

  // 2. 横轴时间刻度（30h 每 6h 一格；48h 每 8h 一格；窄屏自动精简防重叠）
  const stepHours = curve.spanHours === 48 ? (width < 340 ? 12 : 8) : 6;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let h = 0; h <= curve.spanHours; h += stepHours) {
    const ts = curve.startMs + h * 3600 * 1000;
    const x = toX(ts);
    ctx.beginPath();
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    ctx.moveTo(x, padTop + plotHeight);
    ctx.lineTo(x, padTop + plotHeight + 4);
    ctx.stroke();

    const dayIdx = Math.floor(h / 24);
    const clockH = String(h % 24).padStart(2, '0');
    let text = `${clockH}:00`;
    if (dayIdx === 1) text = h === 24 ? '次日00' : `次${clockH}时`;
    if (dayIdx === 2) text = '48h';

    // 防止最左与最右刻度在大字号或窄屏下超出画布边缘
    const edgeMargin = Math.round(22 * fontScale);
    const safeX = Math.max(padLeft + 12, Math.min(width - edgeMargin, x));
    ctx.fillStyle = THEME.axisText;
    ctx.fillText(text, safeX, padTop + plotHeight + 6);
  }

  // 3. 绘制可选睡觉时间参考线
  if (curve.sleepMarker) {
    const sx = toX(curve.sleepMarker.timestampMs);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = THEME.sleepLine;
    ctx.lineWidth = 1.2;
    ctx.moveTo(sx, padTop);
    ctx.lineTo(sx, padTop + plotHeight);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = THEME.axisText;
    ctx.textAlign = sx > padLeft + plotWidth * 0.78 ? 'right' : 'left';
    ctx.textBaseline = 'top';
    const offset = sx > padLeft + plotWidth * 0.78 ? -4 : 4;
    ctx.fillText(`睡 ${Math.round(curve.sleepMarker.remainingMg)}mg`, sx + offset, padTop + 2);
    ctx.restore();
  }

  // 4. 仅在来源/估算区间支持时绘制不确定区间色带
  if (curve.hasUncertaintyBand && curve.points.length > 1) {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < curve.points.length; i += 1) {
      const pt = curve.points[i];
      const high = pt.rangeMg ? pt.rangeMg[1] : pt.remainingMg;
      const x = toX(pt.timestampMs);
      const y = toY(high);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = curve.points.length - 1; i >= 0; i -= 1) {
      const pt = curve.points[i];
      const low = pt.rangeMg ? pt.rangeMg[0] : pt.remainingMg;
      ctx.lineTo(toX(pt.timestampMs), toY(low));
    }
    ctx.closePath();
    ctx.fillStyle = THEME.amberBand;
    ctx.fill();
    ctx.restore();
  }

  // 5. 过去实线段下方柔和琥珀渐变面积填充 + 实线绘制
  if (curve.pastPoints.length > 1) {
    ctx.save();
    ctx.beginPath();
    curve.pastPoints.forEach((pt, idx) => {
      const x = toX(pt.timestampMs);
      const y = toY(pt.remainingMg);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    const lastPast = curve.pastPoints[curve.pastPoints.length - 1];
    ctx.lineTo(toX(lastPast.timestampMs), padTop + plotHeight);
    ctx.lineTo(toX(curve.pastPoints[0].timestampMs), padTop + plotHeight);
    ctx.closePath();

    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotHeight);
      grad.addColorStop(0, 'rgba(217, 119, 6, 0.20)');
      grad.addColorStop(1, 'rgba(217, 119, 6, 0.01)');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = THEME.amberSoft;
    }
    ctx.fill();

    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.strokeStyle = THEME.amber;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    curve.pastPoints.forEach((pt, idx) => {
      const x = toX(pt.timestampMs);
      const y = toY(pt.remainingMg);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 6. 未来预测段：严格使用虚线绘制
  if (curve.futurePoints.length > 1) {
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = THEME.amber;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    curve.futurePoints.forEach((pt, idx) => {
      const x = toX(pt.timestampMs);
      const y = toY(pt.remainingMg);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 7. 饮用时刻标记针（有效摄入为实心琥珀圆点，待补充未计入估算为空心灰咖圆点）
  for (const marker of curve.intakeMarkers || []) {
    const mx = toX(marker.timestampMs);
    const my = marker.countedInEstimate ? toY(marker.remainingAfterMg) : padTop + plotHeight - 6;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.arc(mx, my, 4, 0, Math.PI * 2);
    if (marker.countedInEstimate) {
      ctx.fillStyle = '#FFFDF9';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = THEME.amberDeep;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FAF6F0';
      ctx.fill();
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = THEME.uncountedMarker;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8. 当前时刻指示线与锚点（若当前时刻落在所选曲线窗口内）
  if (curve.nowMs >= curve.startMs && curve.nowMs <= curve.endMs) {
    const nx = toX(curve.nowMs);
    const nowPt = curve.pastPoints[curve.pastPoints.length - 1] || curve.futurePoints[0];
    const ny = nowPt ? toY(nowPt.remainingMg) : padTop + plotHeight;

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = THEME.nowLine;
    ctx.lineWidth = 1;
    ctx.moveTo(nx, padTop);
    ctx.lineTo(nx, padTop + plotHeight);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(217, 119, 6, 0.25)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(nx, ny, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = THEME.amberDeep;
    ctx.fill();
    ctx.restore();
  }

  // 9. 触摸悬浮准星与顶部自适应胶囊气泡（保证 320px 窄屏绝不溢出裁切）
  if (activeScrub) {
    const sx = toX(activeScrub.timestampMs);
    const sy = toY(activeScrub.remainingMg);

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.strokeStyle = THEME.strongText;
    ctx.lineWidth = 1.2;
    ctx.moveTo(sx, padTop);
    ctx.lineTo(sx, padTop + plotHeight);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fillStyle = THEME.amber;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFDF9';
    ctx.stroke();

    const statusTag = activeScrub.isFuture ? '预计' : '当时';
    const rangeSuffix = activeScrub.rangeMg
      ? ` (${Math.round(activeScrub.rangeMg[0])}-${Math.round(activeScrub.rangeMg[1])})`
      : '';
    const pillText = `${activeScrub.timeLabel} · ${statusTag} ${activeScrub.remainingMg} mg${rangeSuffix}`;

    ctx.font = `600 ${Math.round(11 * fontScale)}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
    const measuredW = typeof ctx.measureText === 'function'
      ? ctx.measureText(pillText).width
      : pillText.length * 7;
    const pillW = Math.min(width - 12, Math.ceil(measuredW + 18));
    const pillH = Math.round(22 * fontScale);
    const pillX = Math.max(6, Math.min(width - pillW - 6, sx - pillW / 2));
    const pillY = 4;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 11);
    ctx.fillStyle = THEME.tooltipBg;
    ctx.fill();

    ctx.fillStyle = THEME.tooltipText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2);
    ctx.restore();
  }

  ctx.restore();
}

module.exports = {
  THEME,
  getChartLayout,
  touchXToRatio,
  renderMetabolismCanvas
};
