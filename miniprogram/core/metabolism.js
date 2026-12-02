/**
 * miniprogram/core/metabolism.js
 * 一阶消除叠加咖啡因代谢纯函数模块
 *
 * 核心公式：
 *   R(t) = Σ D_i × 2^(-(t - t_i) / H)，仅累加 t_i <= t 且具备有效数值的记录
 *
 * 严格约束：
 * - 不模拟胃肠道吸收峰，将每次饮用简化为 t_i 时刻一次摄入，结果明确定义为「预计剩余量」而非血液浓度
 * - 缺失含量（caffeineMg === null）的记录允许保存与展示，但严禁按 0 处理，单独统计为 uncountedCount
 * - 包含此前日期的跨午夜残留；午夜仅切换「今日摄入量」，绝不清空体内剩余量
 * - 不确定区间仅在活跃记录自身携带来源/估算区间 caffeineRangeMg 时计算展示，绝不统一虚构百分比误差
 */

'use strict';

const {
  MS_PER_MINUTE,
  MS_PER_HOUR,
  getDayBoundsMs,
  parseLocalDateTimeMs,
  formatRelativeCurveTime,
  getCurrentUtcOffsetMinutes
} = require('./time');

const DEFAULT_HALF_LIFE_HOURS = 5;
const MIN_HALF_LIFE_HOURS = 2;
const MAX_HALF_LIFE_HOURS = 10;
const RESIDUAL_LOOKBACK_DAYS = 7; // 168h，在最大 H=10h 下经历 16.8 个半衰期，残留 < 0.001%

function round1(val) {
  return Math.round(val * 10) / 10;
}

function sanitizeHalfLife(halfLifeHours) {
  const num = Number(halfLifeHours);
  if (!Number.isFinite(num)) return DEFAULT_HALF_LIFE_HOURS;
  if (num < MIN_HALF_LIFE_HOURS) return MIN_HALF_LIFE_HOURS;
  if (num > MAX_HALF_LIFE_HOURS) return MAX_HALF_LIFE_HOURS;
  return round1(num);
}

/**
 * 计算单条饮用记录对应的实际摄入毫克数 D_i 与合理区间
 */
function calculateActualDose({ baseCaffeineMg, baseRangeMg = null, servings = 1, consumedRatio = 1 }) {
  const s = Number(servings);
  const r = Number(consumedRatio);
  if (!Number.isFinite(s) || s <= 0) {
    throw new Error(`饮用份数必须大于 0: ${servings}`);
  }
  if (!Number.isFinite(r) || r <= 0 || r > 1) {
    throw new Error(`饮用杯量比例必须在 (0, 1] 范围内: ${consumedRatio}`);
  }

  if (baseCaffeineMg === null || baseCaffeineMg === undefined || baseCaffeineMg === '') {
    return {
      caffeineMg: null,
      caffeineRangeMg: null,
      countedInEstimate: false
    };
  }

  const baseNum = Number(baseCaffeineMg);
  if (!Number.isFinite(baseNum) || baseNum < 0) {
    throw new Error(`非法的咖啡因毫克数: ${baseCaffeineMg}`);
  }

  const multiplier = s * r;
  const doseMg = round1(baseNum * multiplier);

  let rangeMg = null;
  if (
    Array.isArray(baseRangeMg) &&
    baseRangeMg.length === 2 &&
    Number.isFinite(baseRangeMg[0]) &&
    Number.isFinite(baseRangeMg[1]) &&
    baseRangeMg[1] > baseRangeMg[0]
  ) {
    rangeMg = [round1(baseRangeMg[0] * multiplier), round1(baseRangeMg[1] * multiplier)];
  }

  return {
    caffeineMg: doseMg,
    caffeineRangeMg: rangeMg,
    countedInEstimate: true
  };
}

/**
 * 计算单次剂量在经过 elapsedMs 后的消除因子与剩余量
 */
function decayDose(doseMg, elapsedMs, halfLifeHours) {
  if (elapsedMs < 0 || doseMg === null || doseMg === undefined) return 0;
  if (elapsedMs === 0) return doseMg;
  const elapsedHours = elapsedMs / MS_PER_HOUR;
  return doseMg * Math.pow(2, -elapsedHours / halfLifeHours);
}

/**
 * 计算任意时刻 targetTimeMs 的预计剩余咖啡因毫克数
 * @param {Array} records - 摄入记录列表
 * @param {number} targetTimeMs - 目标时刻毫秒时间戳
 * @param {number} halfLifeHours - 半衰期（小时，默认 5）
 */
function calculateRemainingAt(records, targetTimeMs, halfLifeHours = DEFAULT_HALF_LIFE_HOURS) {
  const H = sanitizeHalfLife(halfLifeHours);
  let sumMid = 0;
  let sumMin = 0;
  let sumMax = 0;
  let hasSupportedRange = false;
  let activeCount = 0;
  let uncountedPastCount = 0;
  let futureRecordCount = 0;

  for (const rec of records || []) {
    if (!rec || typeof rec.consumedAt !== 'number' || !Number.isFinite(rec.consumedAt)) {
      continue;
    }
    if (rec.consumedAt > targetTimeMs) {
      futureRecordCount += 1;
      continue;
    }

    if (rec.caffeineMg === null || rec.caffeineMg === undefined || rec.countedInEstimate === false) {
      uncountedPastCount += 1;
      continue;
    }

    const dose = Number(rec.caffeineMg);
    if (!Number.isFinite(dose) || dose < 0) continue;

    const elapsedMs = targetTimeMs - rec.consumedAt;
    const remMid = decayDose(dose, elapsedMs, H);
    sumMid += remMid;

    if (remMid >= 0.05) {
      activeCount += 1;
    }

    if (
      Array.isArray(rec.caffeineRangeMg) &&
      rec.caffeineRangeMg.length === 2 &&
      Number.isFinite(rec.caffeineRangeMg[0]) &&
      Number.isFinite(rec.caffeineRangeMg[1]) &&
      rec.caffeineRangeMg[1] > rec.caffeineRangeMg[0]
    ) {
      const remMin = decayDose(rec.caffeineRangeMg[0], elapsedMs, H);
      const remMax = decayDose(rec.caffeineRangeMg[1], elapsedMs, H);
      sumMin += remMin;
      sumMax += remMax;
      if (remMax - remMin >= 0.5) {
        hasSupportedRange = true;
      }
    } else {
      sumMin += remMid;
      sumMax += remMid;
    }
  }

  const remainingMg = round1(sumMid);
  const rangeMg = hasSupportedRange ? [round1(sumMin), round1(sumMax)] : null;

  return {
    remainingMg,
    rangeMg,
    halfLifeHours: H,
    activeCount,
    uncountedPastCount,
    futureRecordCount
  };
}

/**
 * 解析所选作息日的睡觉时刻毫秒时间戳：
 * - 若睡觉时间设置在 00:00–05:59（凌晨入睡习惯），归入该作息日的「次日凌晨」窗口（dayStartMs + 24h + HH:mm）
 * - 若睡觉时间设置在 06:00–23:59，归入当日 HH:mm
 */
function resolveSleepTimestampMs(dateStr, sleepTimeStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  if (!sleepTimeStr || !/^\d{2}:\d{2}$/.test(sleepTimeStr)) {
    return null;
  }
  const [hh] = sleepTimeStr.split(':').map(Number);
  const baseMs = parseLocalDateTimeMs(dateStr, sleepTimeStr, utcOffsetMinutes);
  const targetMs = hh < 6 ? baseMs + 24 * MS_PER_HOUR : baseMs;
  const { startMs } = getDayBoundsMs(dateStr, utcOffsetMinutes);
  return {
    targetMs,
    label: formatRelativeCurveTime(targetMs, startMs, utcOffsetMinutes)
  };
}

/**
 * 计算所选日期的综合指标（今日摄入量、跨午夜残留量、当前预计剩余量、睡前预计剩余量）
 */
function calculateDailySummary(records, dateStr, nowMs, settings = {}) {
  const utcOffset = settings.utcOffsetMinutes !== undefined
    ? settings.utcOffsetMinutes
    : getCurrentUtcOffsetMinutes(new Date(nowMs));
  const H = sanitizeHalfLife(settings.halfLifeHours);
  const { startMs, endMs } = getDayBoundsMs(dateStr, utcOffset);

  let dailyIntakeSum = 0;
  let dailyMinSum = 0;
  let dailyMaxSum = 0;
  let hasDailyRange = false;
  let countedTodayCount = 0;
  let uncountedTodayCount = 0;

  const priorRecords = [];
  const todayRecords = [];

  for (const rec of records || []) {
    if (!rec || typeof rec.consumedAt !== 'number') continue;
    if (rec.consumedAt < startMs) {
      priorRecords.push(rec);
    } else if (rec.consumedAt >= startMs && rec.consumedAt < endMs && rec.consumedAt <= nowMs) {
      todayRecords.push(rec);
      if (rec.caffeineMg === null || rec.caffeineMg === undefined || rec.countedInEstimate === false) {
        uncountedTodayCount += 1;
      } else {
        const d = Number(rec.caffeineMg);
        dailyIntakeSum += d;
        countedTodayCount += 1;
        if (
          Array.isArray(rec.caffeineRangeMg) &&
          rec.caffeineRangeMg.length === 2 &&
          rec.caffeineRangeMg[1] > rec.caffeineRangeMg[0]
        ) {
          dailyMinSum += rec.caffeineRangeMg[0];
          dailyMaxSum += rec.caffeineRangeMg[1];
          hasDailyRange = true;
        } else {
          dailyMinSum += d;
          dailyMaxSum += d;
        }
      }
    }
  }

  const current = calculateRemainingAt(records, nowMs, H);
  const carryoverAtDayStart = calculateRemainingAt(priorRecords, startMs, H);
  const carryoverAtNow = calculateRemainingAt(priorRecords, nowMs, H);

  let sleepPrediction = null;
  if (settings.sleepTime) {
    const sleepResolved = resolveSleepTimestampMs(dateStr, settings.sleepTime, utcOffset);
    if (sleepResolved) {
      const atSleep = calculateRemainingAt(records, sleepResolved.targetMs, H);
      sleepPrediction = {
        sleepTime: settings.sleepTime,
        displayTimeLabel: sleepResolved.label,
        targetMs: sleepResolved.targetMs,
        remainingMg: atSleep.remainingMg,
        rangeMg: atSleep.rangeMg
      };
    }
  }

  return {
    dateStr,
    halfLifeHours: H,
    dailyIntakeMg: round1(dailyIntakeSum),
    dailyRangeMg: hasDailyRange ? [round1(dailyMinSum), round1(dailyMaxSum)] : null,
    countedTodayCount,
    uncountedTodayCount,
    totalTodayCount: todayRecords.length,
    carryoverAtDayStartMg: carryoverAtDayStart.remainingMg,
    carryoverAtNowMg: carryoverAtNow.remainingMg,
    currentRemainingMg: current.remainingMg,
    currentRangeMg: current.rangeMg,
    uncountedPastCount: current.uncountedPastCount,
    sleepPrediction
  };
}

/**
 * 构建代谢曲线采样点与事件标记（支持 30h [当日00:00至次日06:00] 与 48h 视图）
 */
function buildMetabolismCurve(records, options = {}) {
  const {
    dateStr,
    nowMs = Date.now(),
    halfLifeHours = DEFAULT_HALF_LIFE_HOURS,
    spanHours = 30,
    stepMinutes = 10,
    sleepTime = '',
    utcOffsetMinutes
  } = options;

  const utcOffset = utcOffsetMinutes !== undefined
    ? utcOffsetMinutes
    : getCurrentUtcOffsetMinutes(new Date(nowMs));
  const H = sanitizeHalfLife(halfLifeHours);
  const validSpan = spanHours === 48 ? 48 : 30;
  const { startMs } = getDayBoundsMs(dateStr, utcOffset);
  const endMs = startMs + validSpan * MS_PER_HOUR;
  const stepMs = Math.max(1, stepMinutes) * MS_PER_MINUTE;

  // 收集时间网格点 + 当前分割点 + 睡眠时刻点 + 摄入前后阶跃点
  const sampleTimestamps = new Set();
  for (let t = startMs; t <= endMs; t += stepMs) {
    sampleTimestamps.add(t);
  }
  sampleTimestamps.add(endMs);

  if (nowMs >= startMs && nowMs <= endMs) {
    sampleTimestamps.add(nowMs);
  }

  const sleepResolved = sleepTime ? resolveSleepTimestampMs(dateStr, sleepTime, utcOffset) : null;
  if (sleepResolved && sleepResolved.targetMs >= startMs && sleepResolved.targetMs <= endMs) {
    sampleTimestamps.add(sleepResolved.targetMs);
  }

  const intakeMarkers = [];
  for (const rec of records || []) {
    if (!rec || typeof rec.consumedAt !== 'number') continue;
    if (rec.consumedAt >= startMs && rec.consumedAt <= endMs) {
      if (rec.consumedAt > startMs) {
        sampleTimestamps.add(rec.consumedAt - 1); // 阶跃前瞬间，确保曲线垂直跳变锐利不失真
      }
      sampleTimestamps.add(rec.consumedAt);

      const atIntake = calculateRemainingAt(records, rec.consumedAt, H);
      intakeMarkers.push({
        id: rec.id,
        timestampMs: rec.consumedAt,
        timeLabel: formatRelativeCurveTime(rec.consumedAt, startMs, utcOffset),
        productName: (rec.snapshot && rec.snapshot.productName) || '饮品',
        brandName: (rec.snapshot && rec.snapshot.brandName) || '',
        caffeineMg: rec.caffeineMg,
        countedInEstimate: rec.caffeineMg !== null && rec.caffeineMg !== undefined && rec.countedInEstimate !== false,
        remainingAfterMg: atIntake.remainingMg
      });
    }
  }

  intakeMarkers.sort((a, b) => a.timestampMs - b.timestampMs);

  const sortedTimes = [...sampleTimestamps].sort((a, b) => a - b);
  let hasUncertaintyBand = false;
  let peakMg = 0;

  const points = sortedTimes.map((t) => {
    const res = calculateRemainingAt(records, t, H);
    if (res.rangeMg) {
      hasUncertaintyBand = true;
      if (res.rangeMg[1] > peakMg) peakMg = res.rangeMg[1];
    }
    if (res.remainingMg > peakMg) {
      peakMg = res.remainingMg;
    }
    return {
      timestampMs: t,
      offsetHours: (t - startMs) / MS_PER_HOUR,
      timeLabel: formatRelativeCurveTime(t, startMs, utcOffset),
      remainingMg: res.remainingMg,
      rangeMg: res.rangeMg,
      isFuture: t > nowMs
    };
  });

  // 切分过去实线段与未来虚线段（在 nowMs 处共享连接点，避免断口）
  const pastPoints = [];
  const futurePoints = [];
  for (const pt of points) {
    if (pt.timestampMs <= nowMs) {
      pastPoints.push(pt);
    }
    if (pt.timestampMs >= nowMs) {
      futurePoints.push(pt);
    }
  }

  const yAxisMaxMg = Math.max(100, Math.ceil((peakMg * 1.15) / 50) * 50);

  return {
    dateStr,
    startMs,
    endMs,
    nowMs,
    spanHours: validSpan,
    halfLifeHours: H,
    yAxisMaxMg,
    hasUncertaintyBand,
    points,
    pastPoints,
    futurePoints,
    intakeMarkers,
    sleepMarker:
      sleepResolved && sleepResolved.targetMs >= startMs && sleepResolved.targetMs <= endMs
        ? {
            timestampMs: sleepResolved.targetMs,
            timeLabel: sleepResolved.label,
            remainingMg: calculateRemainingAt(records, sleepResolved.targetMs, H).remainingMg
          }
        : null
  };
}

/**
 * 触摸交互精确查询：将触摸比例 ratioX in [0, 1] 转换为精确时刻，直接计算真实一阶消除值与邻近摄入事件
 */
function inspectCurveAtRatio(records, curve, ratioX) {
  const clamped = Math.max(0, Math.min(1, Number(ratioX) || 0));
  const rawTargetMs = curve.startMs + clamped * (curve.endMs - curve.startMs);
  // 吸附到最近的分钟（若距离某个摄入标记 <= 4 分钟则优先吸附到该饮用点，提升点按体验）
  let targetMs = Math.round(rawTargetMs / MS_PER_MINUTE) * MS_PER_MINUTE;
  let snappedMarker = null;

  for (const m of curve.intakeMarkers || []) {
    if (Math.abs(m.timestampMs - rawTargetMs) <= 4 * MS_PER_MINUTE) {
      targetMs = m.timestampMs;
      snappedMarker = m;
      break;
    }
  }

  const utcOffset = getCurrentUtcOffsetMinutes(new Date(curve.nowMs));
  const evalRes = calculateRemainingAt(records, targetMs, curve.halfLifeHours);

  return {
    timestampMs: targetMs,
    ratioX: (targetMs - curve.startMs) / (curve.endMs - curve.startMs),
    timeLabel: formatRelativeCurveTime(targetMs, curve.startMs, utcOffset),
    remainingMg: evalRes.remainingMg,
    rangeMg: evalRes.rangeMg,
    isFuture: targetMs > curve.nowMs,
    snappedMarker
  };
}

module.exports = {
  DEFAULT_HALF_LIFE_HOURS,
  MIN_HALF_LIFE_HOURS,
  MAX_HALF_LIFE_HOURS,
  RESIDUAL_LOOKBACK_DAYS,
  sanitizeHalfLife,
  calculateActualDose,
  decayDose,
  calculateRemainingAt,
  resolveSleepTimestampMs,
  calculateDailySummary,
  buildMetabolismCurve,
  inspectCurveAtRatio
};
