(function(global) {
  const factories = {};
  const cache = {};
  function normalizeReq(req) {
    const base = req.split("/").pop().replace(/\.js$/, "");
    return "./" + base;
  }
  function requireMod(id) {
    const key = normalizeReq(id);
    if (cache[key]) return cache[key].exports;
    if (!factories[key]) throw new Error("Module not found in preview bundle: " + id);
    const mod = { exports: {} };
    cache[key] = mod;
    factories[key](mod, mod.exports, requireMod);
    return mod.exports;
  }
  factories["./time"] = function(module, exports, require) {
/**
 * miniprogram/core/time.js
 * 时区感知的纯函数日期与时间工具（无外部依赖，兼容微信小程序与 Node.js）
 */

'use strict';

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/**
 * 获取当前运行环境相对于 UTC 的分钟偏移（东八区返回 +480）
 */
function getCurrentUtcOffsetMinutes(refDate = new Date()) {
  return -refDate.getTimezoneOffset();
}

/**
 * 将 Unix 毫秒时间戳按指定 utcOffsetMinutes 转换为墙钟字段
 */
function toZonedParts(timestampMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const shifted = new Date(timestampMs + utcOffsetMinutes * MS_PER_MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds()
  };
}

function formatDateKey(timestampMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const p = toZonedParts(timestampMs, utcOffsetMinutes);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function formatMonthKey(timestampMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const p = toZonedParts(timestampMs, utcOffsetMinutes);
  return `${p.year}-${pad2(p.month)}`;
}

function formatTimeHHMM(timestampMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const p = toZonedParts(timestampMs, utcOffsetMinutes);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * 将 YYYY-MM-DD 与 HH:mm 按指定 utcOffsetMinutes 解析为 Unix 毫秒时间戳
 */
function parseLocalDateTimeMs(dateStr, timeStr = '00:00', utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!dateMatch) {
    throw new Error(`非法日期格式: ${dateStr}`);
  }
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(timeStr || '00:00').trim());
  if (!timeMatch) {
    throw new Error(`非法时间格式: ${timeStr}`);
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] ? Number(timeMatch[3]) : 0;

  const utcWallMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  return utcWallMs - utcOffsetMinutes * MS_PER_MINUTE;
}

/**
 * 获取某日 [00:00:00.000, 次日 00:00:00.000) 的毫秒区间
 */
function getDayBoundsMs(dateStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const startMs = parseLocalDateTimeMs(dateStr, '00:00', utcOffsetMinutes);
  return {
    startMs,
    endMs: startMs + MS_PER_DAY
  };
}

/**
 * 日期加减天数（YYYY-MM-DD -> YYYY-MM-DD）
 */
function shiftDateKey(dateStr, deltaDays) {
  const startUtc = parseLocalDateTimeMs(dateStr, '00:00', 0);
  return formatDateKey(startUtc + deltaDays * MS_PER_DAY, 0);
}

/**
 * 列出覆盖 [startMs, endMs] 所需的全部 YYYY-MM 月份键
 */
function listMonthKeysBetween(startMs, endMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  if (endMs < startMs) return [];
  const keys = new Set();
  const startParts = toZonedParts(startMs, utcOffsetMinutes);
  const endParts = toZonedParts(endMs, utcOffsetMinutes);

  let y = startParts.year;
  let m = startParts.month;
  while (y < endParts.year || (y === endParts.year && m <= endParts.month)) {
    keys.add(`${y}-${pad2(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return [...keys];
}

/**
 * 格式化曲线相对于基准日零点的时间标签（如 "14:30"、"次日 02:00"、"后日 00:00"）
 */
function formatRelativeCurveTime(targetMs, baseDayStartMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
  const dayDiff = Math.floor((targetMs - baseDayStartMs) / MS_PER_DAY);
  const hhmm = formatTimeHHMM(targetMs, utcOffsetMinutes);
  if (dayDiff <= 0) {
    return dayDiff < 0 ? `前日 ${hhmm}` : hhmm;
  }
  if (dayDiff === 1) {
    return `次日 ${hhmm}`;
  }
  return `+${dayDiff}日 ${hhmm}`;
}

// 未编辑墙钟时间时保留原始时区、秒和毫秒。
function resolveEditorTime(dateStr, timeStr, original = null) {
  const offset = (original && original.utcOffsetMinutes) ?? getCurrentUtcOffsetMinutes();
  const unchanged = original && dateStr === formatDateKey(original.consumedAt, offset) &&
    timeStr === formatTimeHHMM(original.consumedAt, offset);
  return {
    consumedAt: unchanged ? original.consumedAt : parseLocalDateTimeMs(dateStr, timeStr, offset),
    utcOffsetMinutes: offset
  };
}

module.exports = {
  resolveEditorTime,
  MS_PER_MINUTE,
  MS_PER_HOUR,
  MS_PER_DAY,
  getCurrentUtcOffsetMinutes,
  toZonedParts,
  formatDateKey,
  formatMonthKey,
  formatTimeHHMM,
  parseLocalDateTimeMs,
  getDayBoundsMs,
  shiftDateKey,
  listMonthKeysBetween,
  formatRelativeCurveTime
};

  };
  factories["./metabolism"] = function(module, exports, require) {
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

  };
  factories["./catalog"] = function(module, exports, require) {
/**
 * miniprogram/core/catalog.js
 * 咖啡与茶饮库检索、多维规格筛选（场景分组/品牌/品类/来源/拼音首字母）、快照生成纯函数模块
 */

'use strict';

const HOMOPHONE_REPLACEMENTS = [
  ['奥瑞白', '澳瑞白'],
  ['奥白', '澳白'],
  ['馥瑞', '馥芮'],
  ['富芮', '馥芮'],
  ['复芮', '馥芮'],
  ['生耶', '生椰'],
  ['那铁', '拿铁'],
  ['摩咔', '摩卡'],
  ['抹卡', '摩卡'],
  ['卡布其', '卡布奇'],
  ['卡步奇', '卡布奇'],
  ['玛其', '玛奇'],
  ['马奇朵', '玛奇朵'],
  ['玛奇多', '玛奇朵'],
  ['美氏', '美式'],
  ['冷翠', '冷萃'],
  ['鲜翠', '鲜萃'],
  ['闪翠', '闪萃'],
  ['精翠', '精萃'],
  ['伯芽', '伯牙'],
  ['博牙', '伯牙'],
  ['绝玄', '绝弦'],
  ['丝荣', '丝绒'],
  ['鸳阳', '鸳鸯'],
  ['焦唐', '焦糖'],
  ['瑞辛', '瑞幸'],
  ['瑞星', '瑞幸'],
  ['星巴客', '星巴克'],
  ['库笛', '库迪'],
  ['酷迪', '库迪'],
  ['喜荼', '喜茶'],
  ['蜜雪冰成', '蜜雪冰城'],
  ['茶佰道', '茶百道'],
  ['奈斯派所', '奈斯派索'],
  ['甄选', '臻选']
];

// 用户常随手输入但未必出现在标准品名中的定制词/后缀词（多打字容错）
const SOFT_MODIFIERS = [
  '不另外加糖',
  '少少冰',
  '少少糖',
  '少少甜',
  '正常冰',
  '标准冰',
  '标准糖',
  '正常糖',
  '三分糖',
  '五分糖',
  '七分糖',
  '超大杯',
  '标准杯',
  '去冰',
  '少冰',
  '多冰',
  '飞冰',
  '走冰',
  '温热',
  '常温',
  '微糖',
  '半糖',
  '少糖',
  '少甜',
  '多糖',
  '全糖',
  '无糖',
  '零糖',
  '代糖',
  '0糖',
  '大杯',
  '中杯',
  '小杯',
  '单杯',
  '双杯',
  '一杯',
  '饮品',
  '饮料',
  '咖啡',
  '奶茶',
  '茶饮',
  '现磨',
  'venti',
  'grande',
  'tall',
  'regular',
  'large',
  'medium',
  'small',
  'iced',
  'hot',
  '的',
  '杯',
  '份',
  '呀',
  '呢',
  '吧'
];

// 真实规格修饰词（剥离时若产品确实具备对应规格，可给予轻微同级优选加分）
const REAL_SPEC_MODIFIERS = new Set([
  '超大杯',
  '大杯',
  '中杯',
  '小杯',
  '标准杯',
  '常温',
  'venti',
  'grande',
  'tall',
  'iced',
  'hot'
]);

// 冻干/浓缩液/胶囊类产品常被用户搜“三顿半美式”“永璞拿铁”等冲调喝法词
const PREP_DRINK_WORDS = new Set([
  '美式',
  '冰美式',
  '热美式',
  '美式咖啡',
  '黑咖',
  '黑咖啡',
  '冰黑咖',
  '拿铁',
  '冰拿铁',
  '热拿铁',
  '拿铁咖啡',
  '奶咖',
  '冰咖',
  'americano',
  'latte'
]);

const OPPOSITE_PAIRS = [
  ['冰', '热'],
  ['大', '小'],
  ['大', '中'],
  ['黑', '白']
];

// 各家每月更新的 SOE 单一产地豆常见产区/豆种词（支持免改库直接路由到对应饮品的 SOE 规格）
const SOE_ORIGIN_TERMS = [
  '单一产地',
  '单品浓缩',
  '单品豆',
  '耶加雪菲',
  '埃塞俄比亚',
  '哥斯达黎加',
  '花香果酸',
  '云南保山',
  '危地马拉',
  '洪都拉斯',
  '哥伦比亚',
  '巴西单品',
  '小黑杯',
  '西达摩',
  '曼特宁',
  '肯尼亚',
  '巴拿马',
  '卢旺达',
  'geisha',
  '花魁',
  '瑰夏',
  '埃塞',
  '云南',
  '单品',
  'soe'
];

const SOE_QUICK_NOTE_TAGS = [
  '埃塞·花魁',
  '埃塞·耶加雪菲',
  '巴拿马·瑰夏',
  '哥伦比亚',
  '肯尼亚',
  '云南保山',
  '危地马拉',
  '柑橘花香调',
  '莓果酒香调'
];

// 首发新品「配方速算积木」（基于 EFSA / USDA 原料基准，支持浓缩基底单选 + 复合配料叠加）
const CUSTOM_RECIPE_BLOCKS = [
  { id: 'esp_1', group: 'coffee_base', label: '1份浓缩', mg: 75, range: [62, 88] },
  { id: 'esp_2', group: 'coffee_base', label: '2份浓缩', mg: 150, range: [124, 176] },
  { id: 'esp_3', group: 'coffee_base', label: '3份浓缩', mg: 225, range: [186, 264] },
  { id: 'rist_2', group: 'coffee_base', label: '2份精萃Ristretto', mg: 130, range: [108, 152] },
  { id: 'robusta_2', group: 'coffee_base', label: '2份罗布斯塔拼配', mg: 176, range: [150, 210] },
  { id: 'coldbrew_200', group: 'coffee_base', label: '冷萃净液200mL', mg: 124, range: [96, 156] },
  { id: 'pourover_15g', group: 'coffee_base', label: '手冲15g粉', mg: 150, range: [120, 180] },
  { id: 'decaf_2', group: 'coffee_base', label: '低因浓缩2份', mg: 12, range: [6, 24] },
  { id: 'tea_jasmine', group: 'addon', label: '+茉莉/绿茶底', mg: 35, range: [25, 50] },
  { id: 'tea_oolong', group: 'addon', label: '+红茶/乌龙茶底', mg: 42, range: [30, 58] },
  { id: 'cocoa_mocha', group: 'addon', label: '+摩卡可可酱', mg: 12, range: [8, 20] },
  { id: 'matcha_3g', group: 'addon', label: '+纯抹茶粉3g', mg: 90, range: [72, 108] },
  { id: 'milktea_green', group: 'tea_only', label: '轻乳茶·绿茶/茉莉', mg: 92, range: [72, 118] },
  { id: 'milktea_oolong', group: 'tea_only', label: '轻乳茶·乌龙/单丛', mg: 115, range: [88, 148] },
  { id: 'milktea_black', group: 'tea_only', label: '浓红茶/普洱奶茶', mg: 140, range: [105, 180] },
  { id: 'fruittea_base', group: 'tea_only', label: '鲜果茶轻茶底', mg: 42, range: [26, 62] }
];

function isSoeVariant(variant) {
  if (!variant || !variant.beanOption) return false;
  return /soe|单一产地|单品|小黑杯/i.test(String(variant.beanOption));
}

function foldText(str) {
  let s = String(str || '');
  if (!s) return '';
  // 仅在含全角/重音符等扩展字符时执行 NFKD 分解，大幅加速热路径
  if (/[^\u0000-\u007f\u4e00-\u9fa5]/.test(s)) {
    s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }
  s = s.toLowerCase();
  if (/[\u4e00-\u9fa5]/.test(s)) {
    for (let i = 0; i < HOMOPHONE_REPLACEMENTS.length; i += 1) {
      const [from, to] = HOMOPHONE_REPLACEMENTS[i];
      if (s.includes(from)) {
        s = s.split(from).join(to);
      }
    }
  }
  return s;
}

function normalizeToken(str, keepSymbols = false) {
  const folded = foldText(str);
  return keepSymbols
    ? folded.replace(/[^a-z0-9\u4e00-\u9fa5+%]+/g, '')
    : folded.replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

function isPureAscii(str) {
  return /^[a-z0-9]+$/.test(str);
}

function isPureCjk(str) {
  return /^[\u4e00-\u9fa5]+$/.test(str);
}

function dedupeAdjacentChars(str) {
  return String(str || '').replace(/(.)\1+/g, '$1');
}

function extractLatinWords(str) {
  return foldText(str)
    .replace(/['’`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

/**
 * 解析搜索词：兼容大小写、全半角、重音符、多余空格、无空格中英混排、单字拆空格（如 "b y j x" / "生 椰"）
 */
function parseSearchQuery(rawKeyword) {
  const folded = foldText(rawKeyword);
  const keepSymbols = /[%+]/.test(folded);
  const compact = normalizeToken(folded, keepSymbols);
  if (!compact) {
    return { empty: true, compact: '', tokens: [], keepSymbols, rawFolded: folded };
  }

  const rawParts = folded
    .replace(/['’`]/g, '')
    .split(/[\s,.;:!?/\\|·•\-_"“”()（）【】[\]「」《》~&]+/)
    .map((p) => normalizeToken(p, keepSymbols))
    .filter(Boolean);

  // 合并用户多打空格拆散的单字符序列（如 "b y j x" -> "byjx"，"生 椰 拿 铁" -> "生椰拿铁"，"peet s" -> "peets"）
  const mergedSingletons = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const cur = rawParts[i];
    const prev = mergedSingletons[mergedSingletons.length - 1];
    if (
      prev &&
      cur.length === 1 &&
      ((isPureAscii(prev) && cur === 's') ||
        (isPureAscii(prev) && isPureAscii(cur) && (prev.length === 1 || rawParts[i - 1].length === 1)) ||
        (isPureCjk(prev) && isPureCjk(cur) && (prev.length === 1 || rawParts[i - 1].length === 1)))
    ) {
      mergedSingletons[mergedSingletons.length - 1] = prev + cur;
    } else {
      mergedSingletons.push(cur);
    }
  }

  // 在无空格中英混排边界切分，如 "Manner澳白" -> ["manner", "澳白"]，"nespresso那不勒斯" -> ["nespresso", "那不勒斯"]
  const tokens = [];
  for (const chunk of mergedSingletons) {
    const sub = chunk.match(/[a-z]{2,}|[\u4e00-\u9fa5]+|[a-z0-9+%]+/g) || [chunk];
    if (sub.length > 1 && sub.every((s) => isPureAscii(s) || isPureCjk(s))) {
      for (const s of sub) {
        if (s) tokens.push(s);
      }
    } else {
      tokens.push(chunk);
    }
  }

  return {
    empty: false,
    compact,
    tokens: tokens.length > 0 ? tokens : [compact],
    keepSymbols,
    rawFolded: folded
  };
}

/**
 * 带阈值的 Damerau-Levenshtein 编辑距离（覆盖多打字、漏字、错字与相邻字母颠倒）
 */
function damerauLevenshtein(a, b, maxDist = 2) {
  const la = a.length;
  const lb = b.length;
  if (a === b) return 0;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb <= maxDist ? lb : maxDist + 1;
  if (lb === 0) return la <= maxDist ? la : maxDist + 1;

  const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0][j] = j;

  for (let i = 1; i <= la; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[la][lb];
}

function hasOppositeConflict(a, b) {
  for (let i = 0; i < OPPOSITE_PAIRS.length; i += 1) {
    const [x, y] = OPPOSITE_PAIRS[i];
    if ((a.includes(x) && !a.includes(y) && b.includes(y) && !b.includes(x)) ||
        (a.includes(y) && !a.includes(x) && b.includes(x) && !b.includes(y))) {
      return true;
    }
  }
  return false;
}

/**
 * 顺序子序列匹配（覆盖跳字/少打字，如“水泥拿铁”->“水泥芝士拿铁”，“农夫炭仌”->“农夫山泉炭仌无糖黑咖”，“bjx”->“byjx”）
 */
function matchSubsequence(query, target) {
  if (!query || !target || query.length > target.length) return false;
  let qi = 0;
  let firstHit = -1;
  let lastHit = -1;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (target[ti] === query[qi]) {
      if (firstHit === -1) firstHit = ti;
      lastHit = ti;
      qi += 1;
    }
  }
  if (qi < query.length) return false;
  const span = lastHit - firstHit + 1;
  const gaps = span - query.length;
  if (query.length === 2) {
    return gaps <= 2;
  }
  return query.length / span >= 0.45;
}

function buildProductSearchEntry(product, brand, keepSymbols) {
  const norm = (s) => normalizeToken(s, keepSymbols);

  const prodName = norm(product.productName);
  const prodNameEn = norm(product.productNameEn);
  const prodSubParts = String(product.productName || '')
    .split(/[/·•（()）]+/)
    .map(norm)
    .filter((s) => s.length >= 2);
  const prodAliases = (product.aliases || []).map(norm).filter(Boolean);
  const prodPrimaryList = [...new Set([prodName, ...prodSubParts, ...prodAliases, prodNameEn].filter(Boolean))];

  const prodEnWords = [
    ...new Set([
      ...extractLatinWords(product.productNameEn),
      ...(product.aliases || []).flatMap(extractLatinWords)
    ])
  ];

  const prodInitials = (product.searchInitials || '')
    .split('|')
    .map(norm)
    .filter(Boolean);

  const rawBrandList = [
    product.brandName,
    brand && brand.brandNameEn,
    brand && brand.brandGroupLabel,
    ...((brand && brand.aliases) || []),
    ...String(product.brandName || '').split(/[/·•（()）\s]+/)
  ];

  // 自动提取常见后缀裁剪后的品牌简称（如“霸王茶姬”->“霸王”、“蜜雪冰城”->“蜜雪”、“奈雪的茶”->“奈雪”）
  const derivedBrandStems = [];
  for (const rawB of [product.brandName, ...((brand && brand.aliases) || [])]) {
    const cleanedB = norm(rawB);
    if (isPureCjk(cleanedB) && cleanedB.length >= 3) {
      const stripped = cleanedB.replace(/(咖啡|的茶|茶姬|冰城|茶饮|中国)$/, '');
      if (stripped.length >= 2 && stripped !== cleanedB) {
        derivedBrandStems.push(stripped);
      }
    }
  }

  const brandTerms = [
    ...new Set([...rawBrandList.map(norm), ...derivedBrandStems].filter(Boolean))
  ].sort((a, b) => b.length - a.length);

  const brandNameEnWords = [
    ...new Set([
      ...extractLatinWords(product.brandName),
      ...extractLatinWords(brand && brand.brandNameEn)
    ])
  ];

  const brandEnWords = [
    ...new Set([
      ...brandNameEnWords,
      ...(((brand && brand.aliases) || []).flatMap(extractLatinWords))
    ])
  ];

  const brandInitials = [];
  for (const bt of brandTerms) {
    if (/^[a-z0-9]{2,6}$/.test(bt) && !brandNameEnWords.includes(bt)) {
      brandInitials.push(bt);
      if (bt.length === 4 && /(kf|dc|cj|bc)$/.test(bt)) {
        brandInitials.push(bt.slice(0, 2));
      }
    }
  }

  const primaryInitial = prodInitials[0] || '';
  const compositePrimaryInitials = [];
  const compositeInitials = [];
  for (const bi of brandInitials) {
    if (primaryInitial) {
      compositePrimaryInitials.push(bi + primaryInitial);
    }
    for (const pi of prodInitials) {
      compositeInitials.push(bi + pi);
    }
  }

  const variants = product.variants || [];
  const hasDecaf = variants.some((v) => v.isDecaf);
  const hasSoeVariant = variants.some(isSoeVariant);
  const specTerms = [
    ...new Set([
      norm(product.categoryLabel),
      ...variants.map((v) => norm(v.cupSize)),
      ...variants.map((v) => norm(v.temperatureLabel)),
      ...variants.map((v) => norm(v.temperature)),
      ...variants.map((v) => norm(v.beanOption)),
      ...(hasDecaf ? ['低因', '脱因', 'decaf'] : []),
      ...(hasSoeVariant ? SOE_ORIGIN_TERMS : [])
    ].filter(Boolean))
  ];

  const specEnWords = [
    ...new Set(
      variants.flatMap((v) => [
        ...extractLatinWords(v.cupSize),
        ...extractLatinWords(v.beanOption),
        ...extractLatinWords(v.temperature)
      ])
    )
  ];

  const brandMain = norm(product.brandName);
  const compositeNames = [
    ...new Set([
      brandMain + prodName,
      ...derivedBrandStems.slice(0, 2).map((s) => s + prodName)
    ].filter(Boolean))
  ];

  const productAndSpecCorpus = [...prodPrimaryList, ...specTerms].join('|');
  const isInstantOrBaseCoffee =
    ['rtd_instant', 'capsule', 'pour_over'].includes(product.category) &&
    (product.caffeineSources || []).some((s) =>
      ['instant_coffee', 'espresso', 'ristretto', 'drip_coffee', 'cold_brew', 'rtd_extract'].includes(s)
    );

  return {
    product,
    prodName,
    prodNameEn,
    prodPrimaryList,
    prodEnWords,
    primaryInitial,
    prodInitials,
    brandMain,
    brandTerms,
    brandEnWords,
    compositePrimaryInitials,
    compositeInitials,
    compositeNames,
    specTerms,
    specEnWords,
    productAndSpecCorpus,
    isInstantOrBaseCoffee,
    hasSoeVariant
  };
}

const PRODUCT_ENTRY_CACHE = new WeakMap();

function getCachedProductSearchEntry(product, brand, keepSymbols) {
  const prodNameRaw = product.productName || '';
  const brandNameRaw = (brand && brand.brandName) || product.brandName || '';
  let record = PRODUCT_ENTRY_CACHE.get(product);
  if (!record || record.prodNameRaw !== prodNameRaw || record.brandNameRaw !== brandNameRaw) {
    record = {
      prodNameRaw,
      brandNameRaw,
      normal: null,
      symbol: null
    };
    PRODUCT_ENTRY_CACHE.set(product, record);
  }
  if (keepSymbols) {
    if (!record.symbol) {
      record.symbol = buildProductSearchEntry(product, brand, true);
    }
    return record.symbol;
  }
  if (!record.normal) {
    record.normal = buildProductSearchEntry(product, brand, false);
  }
  return record.normal;
}

/**
 * 评估核心词片段（不含品牌前缀）对产品名/别名/首字母/规格的直接与模糊匹配得分
 */
function scoreCoreFragment(entry, frag) {
  if (!frag || frag === '%' || frag === '+') return 0;

  // 1. 精确与子串匹配（最高优先级）
  if (entry.prodName === frag) return 185;
  if (entry.compositePrimaryInitials.includes(frag)) return 172;
  if (entry.prodPrimaryList.includes(frag)) return 168;
  if (entry.primaryInitial && entry.primaryInitial === frag) return 162;
  if (entry.prodInitials.includes(frag)) return 155;
  if (entry.compositeInitials.includes(frag)) return 158;
  if (entry.prodEnWords.includes(frag)) return 152;

  if (entry.prodName.startsWith(frag)) return 142;
  if (entry.prodName.includes(frag)) return 132;
  if (isPureAscii(frag) && frag.length >= 3 && entry.prodEnWords.some((w) => w.startsWith(frag))) {
    return 126;
  }
  if (!isPureAscii(frag) && entry.prodPrimaryList.some((p) => p.includes(frag))) return 122;
  if (isPureAscii(frag) && frag.length >= 4 && entry.prodPrimaryList.some((p) => p.includes(frag))) {
    return 118;
  }
  if (isPureAscii(frag) && frag.length >= 2) {
    if (entry.primaryInitial && entry.primaryInitial.includes(frag)) return 104;
    if (entry.prodInitials.some((ini) => ini.includes(frag))) return 88;
  }
  if (entry.specTerms.some((s) => s === frag)) return 94;
  if (frag.length >= 2 && entry.specTerms.some((s) => s.includes(frag))) return 84;
  if (!isPureAscii(frag) && entry.specTerms.some((s) => s.includes(frag))) return 84;

  // 2. 中文叠字手滑去重容错（如“生椰拿铁铁”->“生椰拿铁”）
  if (isPureCjk(frag) && frag.length >= 3) {
    const deduped = dedupeAdjacentChars(frag);
    if (deduped !== frag && deduped.length >= 2) {
      if (entry.prodPrimaryList.some((p) => p.includes(deduped))) return 108;
    }
  }

  // 3. 顺序跳字子序列匹配（如“水泥拿铁”->“水泥芝士拿铁”，“bjx”->“byjx”）
  if (isPureCjk(frag) && frag.length >= 2 && !hasOppositeConflict(frag, entry.prodName)) {
    if (entry.prodPrimaryList.some((p) => matchSubsequence(frag, p))) {
      return frag.length >= 3 ? 90 : 76;
    }
  }
  if (isPureAscii(frag) && frag.length >= 3) {
    if (
      entry.primaryInitial &&
      frag.length < entry.primaryInitial.length &&
      frag.length / entry.primaryInitial.length >= 0.6 &&
      frag[0] === entry.primaryInitial[0] &&
      matchSubsequence(frag, entry.primaryInitial)
    ) {
      return 98;
    }
    for (const ini of entry.prodInitials) {
      if (
        frag.length < ini.length &&
        frag.length / ini.length >= 0.6 &&
        frag[0] === ini[0] &&
        matchSubsequence(frag, ini)
      ) {
        return 82;
      }
    }
  }

  // 4. 英文拼写容错（漏字母/多字母/字母颠倒，如 cappucino / amercano / lattee / latet / ybjx）
  if (isPureAscii(frag) && frag.length >= 4) {
    const maxDist = frag.length >= 7 ? 2 : 1;
    for (const word of entry.prodEnWords) {
      if (word.length < 3) continue;
      if (damerauLevenshtein(frag, word, maxDist) <= maxDist) {
        return 80;
      }
      if (frag.length >= 5 && word.length > frag.length) {
        const prefix = word.slice(0, frag.length);
        if (damerauLevenshtein(frag, prefix, 1) <= 1) {
          return 72;
        }
      }
    }
    for (const ini of entry.prodInitials) {
      if (ini.length >= 3 && damerauLevenshtein(frag, ini, maxDist) <= maxDist) {
        return 76;
      }
    }
    for (const sw of entry.specEnWords) {
      if (sw.length >= 3 && damerauLevenshtein(frag, sw, maxDist) <= maxDist) {
        return 70;
      }
    }
  }

  // 5. 中文近似拼写与多字片段覆盖（如 3 字以上错一字，或长短语乱序/多打后缀如“黑糖宝藏茶”、“生椰拿铁好喝”）
  if (isPureCjk(frag) && frag.length >= 3) {
    for (const cand of entry.prodPrimaryList) {
      if (!isPureCjk(cand) || cand.length < 3) continue;
      if (hasOppositeConflict(frag, cand)) continue;
      if (damerauLevenshtein(frag, cand, 1) <= 1) {
        let shared = 0;
        for (const ch of new Set(frag)) {
          if (cand.includes(ch)) shared += 1;
        }
        if (shared >= 2) return 74;
      }
    }
  }

  if (isPureCjk(frag) && frag.length >= 4) {
    const totalBigrams = frag.length - 1;
    let hitBigrams = 0;
    for (let i = 0; i < totalBigrams; i += 1) {
      const bg = frag.slice(i, i + 2);
      if (entry.productAndSpecCorpus.includes(bg)) {
        hitBigrams += 1;
      }
    }
    if (hitBigrams >= 2 && hitBigrams / totalBigrams >= 0.6) {
      return 68;
    }
  }

  return 0;
}

/**
 * 评估品牌匹配得分
 */
function scoreBrandFragment(entry, frag) {
  if (!frag || frag === '+') return 0;
  if (entry.brandMain === frag) return 96;
  if (entry.brandTerms.includes(frag)) return 90;
  if (entry.brandEnWords.includes(frag)) return 88;
  if (isPureAscii(frag) && frag.length >= 4 && entry.brandEnWords.some((bw) => bw.startsWith(frag))) {
    return 83;
  }
  if (frag.length >= 2 && entry.brandTerms.some((b) => b.includes(frag))) return 72;

  if (isPureCjk(frag) && frag.length >= 3) {
    const deduped = dedupeAdjacentChars(frag);
    if (deduped !== frag && deduped.length >= 2 && entry.brandTerms.some((b) => b.includes(deduped))) {
      return 68;
    }
  }

  if (isPureAscii(frag) && frag.length >= 4) {
    const maxDist = frag.length >= 7 ? 2 : 1;
    for (const bw of entry.brandEnWords) {
      if (bw.length >= 3 && damerauLevenshtein(frag, bw, maxDist) <= maxDist) {
        return 64;
      }
    }
  }

  if (isPureCjk(frag) && frag.length >= 3) {
    for (const bt of entry.brandTerms) {
      if (isPureCjk(bt) && bt.length >= 3 && damerauLevenshtein(frag, bt, 1) <= 1) {
        let shared = 0;
        for (const ch of new Set(frag)) {
          if (bt.includes(ch)) shared += 1;
        }
        if (shared >= 2) return 60;
      }
    }
  }

  return 0;
}

/**
 * 剥离常见修饰词/定制词/泛词（如“大杯”“冰”“去冰”“三分糖”“咖啡”），同时记录是否命中真实规格加分
 */
function peelModifiers(entry, str) {
  let rem = str;
  let specBonus = 0;
  let peeledAny = false;
  let guard = 0;

  while (rem.length > 0 && guard < 8) {
    guard += 1;
    let changed = false;
    for (let i = 0; i < SOFT_MODIFIERS.length; i += 1) {
      const mod = SOFT_MODIFIERS[i];
      if (rem === mod) break; // 保留最后一个核心词不清空
      if (rem.startsWith(mod)) {
        if (
          (REAL_SPEC_MODIFIERS.has(mod) || mod === '冰' || mod === '热') &&
          entry.specTerms.some((s) => s.includes(mod))
        ) {
          specBonus += 4;
        }
        rem = rem.slice(mod.length);
        peeledAny = true;
        changed = true;
        break;
      }
      if (rem.endsWith(mod)) {
        if (
          (REAL_SPEC_MODIFIERS.has(mod) || mod === '冰' || mod === '热') &&
          entry.specTerms.some((s) => s.includes(mod))
        ) {
          specBonus += 4;
        }
        rem = rem.slice(0, rem.length - mod.length);
        peeledAny = true;
        changed = true;
        break;
      }
    }
    // 支持剥离 SOE 单一产地产区前缀/后缀词（如“花魁拿铁”->“拿铁”、“瑰夏美式”->“美式”），仅对具备 SOE 规格的产品生效并奖励规格分
    if (!changed && entry.hasSoeVariant) {
      for (let j = 0; j < SOE_ORIGIN_TERMS.length; j += 1) {
        const soeMod = SOE_ORIGIN_TERMS[j];
        if (rem === soeMod) break;
        if (rem.startsWith(soeMod) && rem.length > soeMod.length) {
          specBonus += 8;
          rem = rem.slice(soeMod.length);
          peeledAny = true;
          changed = true;
          break;
        }
        if (rem.endsWith(soeMod) && rem.length > soeMod.length) {
          specBonus += 8;
          rem = rem.slice(0, rem.length - soeMod.length);
          peeledAny = true;
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }

  return { rem, specBonus: Math.min(specBonus, 10), peeledAny };
}

/**
 * 评估单个词元或整句紧凑串（支持无空格“品牌+规格+饮品+后缀”自动拆解与跨字段子序列）
 */
function scoreTermAgainstEntry(entry, term, allowCompositeSubseq = false) {
  if (!term) return 0;

  let best = 0;

  // A. 直接匹配产品/规格 或 品牌
  const directCore = scoreCoreFragment(entry, term);
  if (directCore > best) best = directCore;

  // 若整词同时出现在产品名与品牌名（如集合品牌下的“隅田川”“东方树叶”“罗森”），由于 directCore 更高自然排在前面
  const directBrand = scoreBrandFragment(entry, term);
  if (directBrand > best) best = directBrand;

  // B. 剥离杯型/冷热/甜度/“咖啡”等修饰词后再匹配（如“生椰拿铁咖啡”“大杯冰生椰拿铁”“伯牙绝弦去冰三分糖”）
  const peeledDirect = peelModifiers(entry, term);
  if (peeledDirect.peeledAny && peeledDirect.rem) {
    const coreAfterPeel = scoreCoreFragment(entry, peeledDirect.rem);
    if (coreAfterPeel > 0) {
      const candidateScore = coreAfterPeel + peeledDirect.specBonus - 6;
      if (candidateScore > best) best = candidateScore;
    }
    const brandAfterPeel = scoreBrandFragment(entry, peeledDirect.rem);
    if (brandAfterPeel > 0) {
      const candidateScore = brandAfterPeel + peeledDirect.specBonus - 6;
      if (candidateScore > best) best = candidateScore;
    }
  }

  // C. 无空格“品牌 + 饮品/规格”复合拆解（如“瑞幸生椰拿铁”“星巴克大杯冰美式”“霸王伯牙”“bwbyjx”“三顿半美式”）
  for (const bt of entry.brandTerms) {
    if (bt.length < 2 && bt !== '%') continue;
    if (bt.length >= term.length) continue;

    let rest = '';
    if (term.startsWith(bt)) {
      rest = term.slice(bt.length);
    } else if (term.endsWith(bt)) {
      rest = term.slice(0, term.length - bt.length);
    } else {
      continue;
    }

    const restCore = scoreCoreFragment(entry, rest);
    if (restCore > 0) {
      const combined = 80 + restCore;
      if (combined > best) best = combined;
    }

    const peeledRest = peelModifiers(entry, rest);
    if (peeledRest.peeledAny) {
      if (!peeledRest.rem) {
        const combined = 82 + peeledRest.specBonus;
        if (combined > best) best = combined;
      } else {
        const peeledCore = scoreCoreFragment(entry, peeledRest.rem);
        if (peeledCore > 0) {
          const combined = 76 + peeledCore + peeledRest.specBonus;
          if (combined > best) best = combined;
        } else if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(peeledRest.rem)) {
          const prepScore = (entry.prodName.includes(bt) ? 125 : 95) + peeledRest.specBonus;
          if (prepScore > best) best = prepScore;
        }
      }
    }

    if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(rest)) {
      const prepScore = entry.prodName.includes(bt) ? 125 : 95;
      if (prepScore > best) best = prepScore;
    }
  }

  // D. 整句跨“品牌+品名”顺序跳字子序列与首字母复合子序列（如“农夫炭仌”“rxsy”“bwby”）
  if (allowCompositeSubseq && best === 0) {
    if (isPureCjk(term) && term.length >= 3) {
      for (const comp of entry.compositeNames) {
        if (!hasOppositeConflict(term, comp) && matchSubsequence(term, comp)) {
          // 确保不仅是品牌部分命中：除去品牌字后至少命中 1 个产品核心字
          const nonBrandHits = [...term].filter((ch) => entry.prodName.includes(ch)).length;
          if (nonBrandHits >= 1) {
            best = Math.max(best, 84);
            break;
          }
        }
      }
    }
    if (isPureAscii(term) && term.length >= 4) {
      for (const cIni of entry.compositeInitials) {
        if (term.length <= cIni.length && term[0] === cIni[0] && matchSubsequence(term, cIni)) {
          best = Math.max(best, 80);
          break;
        }
      }
    }
  }

  return best;
}

const SOFT_MODIFIER_SET = new Set(SOFT_MODIFIERS);

/**
 * 计算产品对完整查询的综合匹配分（0 表示不命中，分值越高相关度越强）
 */
function scoreProductAgainstQuery(entry, parsedQuery) {
  if (parsedQuery.empty) return 1;

  // 路径 1：去空格紧凑整体匹配（解决多打空格如 "Mc Cafe"、"M  Stand"、"生 椰 拿 铁" 及无空格复合词）
  let bestScore = scoreTermAgainstEntry(entry, parsedQuery.compact, true);

  // 路径 2：多词分词联合匹配（解决组合检索如 "星爸爸 澳白"、"霸王 byjx"、"伯牙绝弦 去冰 三分糖"）
  if (parsedQuery.tokens.length >= 2) {
    let sumScore = 0;
    let substantiveMatched = 0;
    let brandHit = false;
    let prepPending = 0;
    let allValid = true;

    for (const tok of parsedQuery.tokens) {
      const tokScore = scoreTermAgainstEntry(entry, tok, false);
      if (tokScore > 0) {
        sumScore += tokScore;
        substantiveMatched += 1;
        if (scoreBrandFragment(entry, tok) > 0) brandHit = true;
      } else if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(tok)) {
        prepPending += 1;
      } else if (SOFT_MODIFIER_SET.has(tok)) {
        sumScore -= 4;
      } else {
        allValid = false;
        break;
      }
    }

    if (allValid && prepPending > 0 && !brandHit && substantiveMatched === 0) {
      allValid = false;
    }

    if (allValid && substantiveMatched > 0) {
      const avg = sumScore / parsedQuery.tokens.length + Math.min(substantiveMatched * 18, 54);
      if (avg > bestScore) bestScore = avg;
    }
  }

  return bestScore > 0 ? bestScore : 0;
}

/**
 * 根据用户搜索词中的豆种/低因/杯型/冷热线索，智能优选列表默认展示规格
 */
function pickPreferredVariant(prod, filteredVariants, parsedQuery) {
  if (!filteredVariants || filteredVariants.length === 0) return null;
  if (parsedQuery.empty) return filteredVariants[0];

  const q = parsedQuery.compact;
  const prodNorm = normalizeToken(prod.productName, parsedQuery.keepSymbols);
  // 若搜索词本身完全等于标准品名（不含额外规格词），保持默认首推规格不变
  if (q === prodNorm) {
    return filteredVariants[0];
  }

  const wantsDecaf = /(低因|脱因|decaf)/.test(q);
  const wantsSoe = SOE_ORIGIN_TERMS.some((term) => q.includes(term));
  const wantsIced = /(少冰|去冰|多冰|正常冰|标准冰|iced)/.test(q) || (q.includes('冰') && !prodNorm.includes('冰'));
  const wantsHot = /(温热|hot)/.test(q) || (q.includes('热') && !prodNorm.includes('热'));
  const wantsSuperLarge = /(超大杯|venti)/.test(q);
  const wantsLarge = !wantsSuperLarge && /(大杯|grande|16oz)/.test(q);
  const wantsMedium = /(中杯|tall|12oz)/.test(q);
  const wantsSmall = /(小杯|short|8oz)/.test(q);

  let bestVar = filteredVariants[0];
  let bestVarScore = 0;

  for (const v of filteredVariants) {
    let s = 0;
    const beanNorm = normalizeToken(v.beanOption, parsedQuery.keepSymbols);
    const cupNorm = normalizeToken(v.cupSize, parsedQuery.keepSymbols);

    if (wantsDecaf && v.isDecaf) s += 45;
    if (wantsSoe && isSoeVariant(v)) s += 40;
    for (const tok of parsedQuery.tokens) {
      if (tok.length >= 2 && !prodNorm.includes(tok) && beanNorm.includes(tok)) {
        s += 32;
      }
    }
    if (q.length >= 2 && !prodNorm.includes(q) && beanNorm.includes(q)) {
      s += 32;
    }
    if (wantsSuperLarge && (cupNorm.includes('超大杯') || cupNorm.includes('venti'))) s += 24;
    if (wantsLarge && (cupNorm.includes('大杯') && !cupNorm.includes('超大杯'))) s += 24;
    if (wantsMedium && (cupNorm.includes('中杯') || cupNorm.includes('tall'))) s += 24;
    if (wantsSmall && (cupNorm.includes('小杯') || cupNorm.includes('8oz'))) s += 24;
    if (wantsIced && v.temperature === 'iced') s += 16;
    if (wantsHot && v.temperature === 'hot') s += 16;

    if (s > bestVarScore) {
      bestVarScore = s;
      bestVar = v;
    }
  }

  return bestVar;
}

/**
 * 判断产品是否命中搜索关键词（支持大小写/空格/标点全忽略、同音字纠错、无空格连打、跳字子序列、拼写编辑距离容错）
 */
function matchesKeyword(product, brandMap, rawKeyword) {
  const parsed = parseSearchQuery(rawKeyword);
  if (parsed.empty) return true;
  const brand = brandMap.get(product.brandId);
  const entry = getCachedProductSearchEntry(product, brand, parsed.keepSymbols);
  return scoreProductAgainstQuery(entry, parsed) > 0;
}

/**
 * 搜索与筛选饮品列表
 */
function searchCatalogProducts(catalog, filters = {}) {
  const {
    brandGroup = 'all',
    brandId = 'all',
    category = 'all',
    keyword = '',
    evidenceType = 'all',
    favoritesOnly = false,
    favoriteVariantIds = []
  } = filters;

  const favSet = new Set(favoriteVariantIds || []);
  const brandMap = new Map((catalog.brands || []).map((b) => [b.brandId, b]));
  const parsedQuery = parseSearchQuery(keyword);

  let matched = [];
  let maxRawScore = 0;
  const list = catalog.products || [];
  for (let idx = 0; idx < list.length; idx += 1) {
    const prod = list[idx];
    const brand = brandMap.get(prod.brandId);
    const prodGroup = prod.brandGroup || (brand && brand.brandGroup) || 'chain_coffee';
    if (brandGroup && brandGroup !== 'all' && prodGroup !== brandGroup) {
      continue;
    }
    if (brandId && brandId !== 'all' && prod.brandId !== brandId) {
      continue;
    }
    if (category && category !== 'all' && prod.category !== category) {
      continue;
    }

    let matchScore = 1;
    if (!parsedQuery.empty) {
      const entry = getCachedProductSearchEntry(prod, brand, parsedQuery.keepSymbols);
      matchScore = scoreProductAgainstQuery(entry, parsedQuery);
      if (matchScore <= 0) {
        continue;
      }
      if (matchScore > maxRawScore) {
        maxRawScore = matchScore;
      }
    }

    const filteredVariants = prod.variants.filter((v) => {
      if (evidenceType && evidenceType !== 'all' && v.evidenceType !== evidenceType) {
        return false;
      }
      if (favoritesOnly && !favSet.has(v.variantId)) {
        return false;
      }
      return true;
    });

    if (filteredVariants.length === 0) {
      continue;
    }

    const preferredVariant = pickPreferredVariant(prod, filteredVariants, parsedQuery);
    const hasFavorite = prod.variants.some((v) => favSet.has(v.variantId));
    const isArchived = prod.saleStatus === 'archived';

    matched.push({
      ...prod,
      matchedVariants: filteredVariants,
      defaultVariant: preferredVariant,
      hasFavorite,
      _isArchived: isArchived,
      _rawScore: matchScore,
      _score: matchScore + (hasFavorite ? 45 : 0) - (isArchived ? 18 : 0),
      _order: idx
    });
  }

  // 当已有高置信精确/跨字段匹配（如“瑞幸生椰拿铁”）时，裁剪掉仅靠弱二元模糊擦边的外品牌尾项
  if (!parsedQuery.empty && maxRawScore >= 160) {
    matched = matched.filter((item) => item._rawScore >= 82);
  }

  // 存在关键词时，按相关度得分（含收藏加权与归档微降权）降序排列；无关键词时将过季归档饮品沉底，常驻与当季限定保持菜单原序
  if (!parsedQuery.empty) {
    matched.sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score;
      return a._order - b._order;
    });
  } else {
    matched.sort((a, b) => {
      if (a._isArchived !== b._isArchived) return a._isArchived ? 1 : -1;
      return a._order - b._order;
    });
  }

  return matched.map(({ _isArchived, _rawScore, _score, _order, ...rest }) => rest);
}

/**
 * 根据 variantId 精确查找产品与规格
 */
function findVariantById(catalog, variantId) {
  if (!catalog || !variantId) return null;
  for (const product of catalog.products || []) {
    for (const variant of product.variants || []) {
      if (variant.variantId === variantId) {
        return { product, variant };
      }
    }
  }
  return null;
}

/**
 * 提取产品的规格维度选项（杯型、冷热、豆种、浓缩份数）并匹配最优规格
 */
function resolveVariantSelection(product, desired = {}) {
  const variants = (product && product.variants) || [];
  if (variants.length === 0) return null;

  const cupSizes = [...new Set(variants.map((v) => v.cupSize))];
  const temperatures = [...new Set(variants.map((v) => v.temperature))];
  const beanOptions = [...new Set(variants.map((v) => v.beanOption))];

  let current = null;
  if (desired.variantId) {
    current = variants.find((v) => v.variantId === desired.variantId) || null;
  }

  if (!current) {
    // 按匹配维度得分挑选最贴近用户点击项的有效规格组合；优先满足用户本次主动点击的维度 (changedDim)
    const activeDim = desired.changedDim;
    let bestScore = -1;
    for (const v of variants) {
      let score = 0;
      if (activeDim && desired[activeDim] !== undefined && v[activeDim] === desired[activeDim]) {
        score += 64;
      }
      if (desired.cupSize && v.cupSize === desired.cupSize) score += 8;
      if (desired.temperature && v.temperature === desired.temperature) score += 4;
      if (desired.beanOption && v.beanOption === desired.beanOption) score += 2;
      if (desired.shotCount !== undefined && v.shotCount === desired.shotCount) score += 1;
      if (score > bestScore) {
        bestScore = score;
        current = v;
      }
    }
  }

  return {
    selectedVariant: current || variants[0],
    options: {
      cupSizes,
      temperatures: temperatures.map((t) => {
        const sample = variants.find((v) => v.temperature === t);
        return { value: t, label: (sample && sample.temperatureLabel) || t };
      }),
      beanOptions
    }
  };
}

/**
 * 从目录规格创建不可变的历史记录快照（目录版本后续升级不会篡改历史记录）
 */
function createVariantSnapshot(product, variant, catalogVersion = '2026.12.2') {
  const prov = variant.provenance || {};
  return {
    variantId: variant.variantId,
    productId: product.productId,
    isCustom: false,
    brandId: product.brandId,
    brandName: product.brandName,
    productName: product.productName,
    cupSize: variant.cupSize,
    volumeMl: variant.volumeMl,
    temperature: variant.temperature,
    temperatureLabel: variant.temperatureLabel,
    beanOption: variant.beanOption,
    isDecaf: Boolean(variant.isDecaf),
    shotCount: variant.shotCount,
    baseCaffeineMg: variant.caffeineMg,
    baseRangeMg: variant.caffeineRangeMg ? [...variant.caffeineRangeMg] : null,
    evidenceType: variant.evidenceType,
    evidenceLabel: variant.evidenceLabel,
    sourceTitle: prov.sourceTitle || '',
    sourceUrl: prov.sourceUrl || '',
    calculationNote: prov.calculationNote || prov.missingReason || '',
    catalogVersion
  };
}

/**
 * 基于「配方速算积木」选择计算首发新品单份咖啡因估算值、合理波动区间与公式说明
 * 规则：coffee_base 与 tea_only 组内互斥（自动保留最后选中项），addon 组可自由叠加
 */
function toggleRecipeBlockSelection(currentIds = [], clickedId) {
  const blockMap = new Map(CUSTOM_RECIPE_BLOCKS.map((b) => [b.id, b]));
  const target = blockMap.get(clickedId);
  if (!target) return [...currentIds];

  const exists = currentIds.includes(clickedId);
  if (exists) {
    return currentIds.filter((id) => id !== clickedId);
  }

  let cleaned = currentIds.filter((id) => blockMap.has(id));
  if (target.group === 'coffee_base') {
    cleaned = cleaned.filter((id) => {
      const g = blockMap.get(id).group;
      return g !== 'coffee_base' && g !== 'tea_only';
    });
  } else if (target.group === 'tea_only') {
    cleaned = cleaned.filter((id) => {
      const g = blockMap.get(id).group;
      return g !== 'tea_only' && g !== 'coffee_base';
    });
  }
  return [...cleaned, clickedId];
}

function computeCustomRecipeEstimate(selectedBlockIds = []) {
  const blockMap = new Map(CUSTOM_RECIPE_BLOCKS.map((b) => [b.id, b]));
  const chosen = [];
  const seen = new Set();
  for (const id of selectedBlockIds || []) {
    if (!seen.has(id) && blockMap.has(id)) {
      seen.add(id);
      chosen.push(blockMap.get(id));
    }
  }
  if (chosen.length === 0) {
    return null;
  }

  let sumMg = 0;
  let sumMin = 0;
  let sumMax = 0;
  const parts = [];
  for (const b of chosen) {
    sumMg += b.mg;
    sumMin += b.range[0];
    sumMax += b.range[1];
    parts.push(`${b.label.replace(/^\+/, '')}(${b.mg}mg)`);
  }

  const caffeineMg = Math.round(sumMg);
  const caffeineRangeMg = [Math.round(sumMin), Math.round(sumMax)];
  const formulaText = `配方速算：${parts.join(' + ')} = ${caffeineMg} mg（参考区间 ${caffeineRangeMg[0]}–${caffeineRangeMg[1]} mg）`;

  return {
    selectedIds: chosen.map((b) => b.id),
    caffeineMg,
    caffeineRangeMg,
    beanSummary: chosen.map((b) => b.label.replace(/^\+/, '')).join(' + '),
    formulaText
  };
}

/**
 * 为未收录饮品创建自定义记录快照（支持手动输入、配方速算积木区间带，或留空作为“未计入估算”记录保存）
 */
function createCustomSnapshot({
  productName,
  brandName = '自定义饮品',
  cupSize = '标准份',
  temperature = 'iced',
  temperatureLabel = '冰',
  beanOption = '自定义',
  customCaffeineMg = null,
  customRangeMg = null,
  calculationNote = ''
}) {
  const trimmedName = String(productName || '').trim();
  if (!trimmedName) {
    throw new Error('请输入自定义饮品名称');
  }

  let baseMg = null;
  if (customCaffeineMg !== null && customCaffeineMg !== undefined && String(customCaffeineMg).trim() !== '') {
    const num = Number(customCaffeineMg);
    if (!Number.isFinite(num) || num < 0 || num > 2000) {
      throw new Error('自定义咖啡因含量须在 0–2000 mg 之间，若不确定请留空');
    }
    baseMg = Math.round(num * 10) / 10;
  }

  let cleanRange = null;
  if (
    baseMg !== null &&
    Array.isArray(customRangeMg) &&
    customRangeMg.length === 2 &&
    Number.isFinite(Number(customRangeMg[0])) &&
    Number.isFinite(Number(customRangeMg[1])) &&
    Number(customRangeMg[0]) >= 0 &&
    Number(customRangeMg[1]) >= Number(customRangeMg[0])
  ) {
    cleanRange = [Math.round(Number(customRangeMg[0])), Math.round(Number(customRangeMg[1]))];
  }

  const isRecipeEstimated = baseMg !== null && Boolean(cleanRange);

  return {
    variantId: 'custom',
    isCustom: true,
    brandId: 'custom',
    brandName: String(brandName || '自定义饮品').trim() || '自定义饮品',
    productName: trimmedName,
    cupSize: String(cupSize || '标准份').trim() || '标准份',
    volumeMl: null,
    temperature,
    temperatureLabel,
    beanOption: String(beanOption || (isRecipeEstimated ? '配方速算基底' : '自定义')).trim() || '自定义',
    isDecaf: /低因|decaf/i.test(`${trimmedName} ${beanOption || ''}`),
    shotCount: null,
    baseCaffeineMg: baseMg,
    baseRangeMg: cleanRange,
    evidenceType: baseMg === null ? 'missing' : isRecipeEstimated ? 'estimated' : 'custom',
    evidenceLabel: baseMg === null ? '待补充' : isRecipeEstimated ? '配方速算' : '自定义录入',
    sourceTitle:
      baseMg === null
        ? '用户记录未填含量（未计入估算）'
        : isRecipeEstimated
          ? '依据 EFSA / USDA 原料基准执行新品配方速算'
          : '用户自定义手动输入含量',
    sourceUrl: '',
    calculationNote:
      baseMg === null
        ? '未提供咖啡因含量数值，已保存饮用记录但未计入代谢估算'
        : String(calculationNote || '').trim() || `用户设定单份 ${baseMg} mg`,
    catalogVersion: 'custom'
  };
}

module.exports = {
  SOE_ORIGIN_TERMS,
  SOE_QUICK_NOTE_TAGS,
  CUSTOM_RECIPE_BLOCKS,
  isSoeVariant,
  toggleRecipeBlockSelection,
  computeCustomRecipeEstimate,
  searchCatalogProducts,
  findVariantById,
  resolveVariantSelection,
  createVariantSnapshot,
  createCustomSnapshot
};

  };
  factories["./catalog-ota"] = function(module, exports, require) {
/**
 * miniprogram/core/catalog-ota.js
 * 三端共享（微信小程序 / Android 离线客户端 / 浏览器预览）的免重装咖啡库热更新与增量补丁引擎
 *
 * 核心安全与工程边界：
 * 1. 纯 JSON 解析与结构/枚举/SHA-256 强校验，零 eval / Function 动态代码执行
 * 2. 独立键缓存（cm_catalog_ota_v1），与用户按月饮用记录完全物理隔离，清空记录或恢复备份不影响已更新饮品库
 * 3. 版本自愈：当未来安装新版小程序/APK 且内置库版本 >= 本地热更缓存版本时，自动切回新版内置库并清理旧缓存
 * 4. 多源容灾：支持 GitHub 仓库简称自动展开（jsDelivr 国内镜像 -> GitHub Pages -> Raw）及自定义 HTTPS 地址，断网静默降级
 */

'use strict';

const OTA_BUNDLE_SCHEMA = 'caffeine-catalog-ota';
const OTA_MANIFEST_SCHEMA = 'caffeine-catalog-manifest';
const OTA_PATCH_SCHEMA = 'caffeine-catalog-patch';

const KEY_CATALOG_OTA_CACHE = 'cm_catalog_ota_v1';
const KEY_CATALOG_OTA_CONFIG = 'cm_catalog_ota_cfg_v1';
const DEFAULT_CHECK_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function utf8ToBytes(str) {
  const bytes = [];
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    let code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

/**
 * 零依赖跨端纯函数 SHA-256（用于校验远端 OTA 数据包完整性，兼容无 WebCrypto 的小程序与 file:// WebView）
 */
function sha256HexUtf8(str) {
  const msg = utf8ToBytes(str);
  const bitLenHi = Math.floor((msg.length * 8) / 0x100000000);
  const bitLenLo = (msg.length * 8) >>> 0;

  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  msg.push(
    (bitLenHi >>> 24) & 0xff, (bitLenHi >>> 16) & 0xff, (bitLenHi >>> 8) & 0xff, bitLenHi & 0xff,
    (bitLenLo >>> 24) & 0xff, (bitLenLo >>> 16) & 0xff, (bitLenLo >>> 8) & 0xff, bitLenLo & 0xff
  );

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array(64);
  for (let offset = 0; offset < msg.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = ((msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function compareCatalogVersions(verA, verB) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0));
  const a = parse(verA);
  const b = parse(verB);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = a[i] || 0;
    const db = b[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function hydrateCompactCatalog(raw) {
  if (!raw || typeof raw !== 'object' || !raw.meta || !raw.enums || !Array.isArray(raw.sources) || !Array.isArray(raw.products)) {
    throw new Error('紧凑咖啡库结构缺失关键字段');
  }
  const { TEMPERATURES, EVIDENCE_TYPES, CATEGORIES, SALE_STATUSES } = raw.enums;
  if (!TEMPERATURES || !EVIDENCE_TYPES || !CATEGORIES || !SALE_STATUSES) {
    throw new Error('紧凑咖啡库缺少枚举定义');
  }
  const srcs = raw.sources;
  const products = raw.products.map((p) => {
    if (!Array.isArray(p) || p.length < 14 || !Array.isArray(p[13])) {
      throw new Error('饮品紧凑记录格式异常');
    }
    return {
      productId: p[0],
      brandId: p[1],
      brandGroup: p[2],
      brandName: p[3],
      productName: p[4],
      productNameEn: p[5],
      aliases: p[6] || [],
      searchInitials: p[7] || '',
      category: p[8],
      categoryLabel: CATEGORIES[p[8]] || p[8],
      caffeineSources: p[9] || [],
      isSeasonal: Boolean(p[10]),
      saleStatus: p[11],
      saleStatusLabel: SALE_STATUSES[p[11]] || p[11],
      collectedAt: p[12],
      variants: p[13].map((v) => {
        const s = srcs[v[10]] || ['', '', '', ''];
        const sup = v[18];
        const supSrc = sup ? srcs[sup[0]] || ['', '', '', ''] : null;
        return {
          variantId: v[0],
          cupSize: v[1],
          volumeMl: v[2],
          temperature: v[3],
          temperatureLabel: TEMPERATURES[v[3]] || v[3],
          beanOption: v[4],
          isDecaf: Boolean(v[5]),
          shotCount: v[6],
          caffeineMg: v[7],
          caffeineRangeMg: v[8],
          evidenceType: v[9],
          evidenceLabel: EVIDENCE_TYPES[v[9]] || v[9],
          provenance: {
            sourceTitle: s[0],
            sourceOrg: s[1],
            sourceUrl: s[2],
            publishedAt: s[3],
            isHistoricalSample: Boolean(v[11]),
            applicableSpec: v[12],
            rawValue: v[13],
            rawUnit: v[14],
            sampleMassG: v[15],
            calculationNote: v[16],
            missingReason: v[17],
            supplementaryLabRef: sup
              ? {
                  title: supSrc[0],
                  url: supSrc[2],
                  publishedAt: supSrc[3],
                  rawValue: sup[1],
                  rawUnit: sup[2],
                  sampleCondition: sup[3],
                  note: sup[4]
                }
              : null
          }
        };
      })
    };
  });

  const hydrated = Object.assign({}, raw.meta, { products });
  validateRuntimeCatalogStructure(hydrated);
  return hydrated;
}

function encodeRuntimeCatalogToCompact(runtimeCatalog, explicitEnums = null) {
  const srcTable = [];
  const srcIndexMap = new Map();

  const TEMPERATURES = (explicitEnums && explicitEnums.TEMPERATURES) || {
    hot: '热',
    iced: '冰',
    blended: '沙冰',
    cold_brew: '冷萃',
    ambient: '常温/即饮'
  };
  const EVIDENCE_TYPES = (explicitEnums && explicitEnums.EVIDENCE_TYPES) || {
    official: '官方公布',
    tested: '抽样实测',
    estimated: '配方估算',
    missing: '待补充'
  };
  const SALE_STATUSES = (explicitEnums && explicitEnums.SALE_STATUSES) || {
    on_sale: '在售',
    seasonal: '季节限定',
    archived: '历史归档',
    unverified: '待门店核实'
  };
  const CATEGORIES = (explicitEnums && explicitEnums.CATEGORIES) ||
    Object.fromEntries((runtimeCatalog.categories || []).map((c) => [c.categoryId, c.categoryLabel]));

  function internSource(title, org, url, publishedAt) {
    const key = `${title || ''}\u0000${org || ''}\u0000${url || ''}\u0000${publishedAt || ''}`;
    if (!srcIndexMap.has(key)) {
      srcIndexMap.set(key, srcTable.length);
      srcTable.push([title || '', org || '', url || '', publishedAt || '']);
    }
    return srcIndexMap.get(key);
  }

  const compactProducts = (runtimeCatalog.products || []).map((p) => {
    const compactVars = (p.variants || []).map((v) => {
      const pr = v.provenance || {};
      const sIdx = internSource(pr.sourceTitle, pr.sourceOrg, pr.sourceUrl, pr.publishedAt);
      let supCompact = null;
      if (pr.supplementaryLabRef) {
        const sup = pr.supplementaryLabRef;
        const supIdx = internSource(sup.title, '', sup.url, sup.publishedAt);
        supCompact = [supIdx, sup.rawValue, sup.rawUnit, sup.sampleCondition, sup.note];
      }
      return [
        v.variantId,
        v.cupSize,
        v.volumeMl,
        v.temperature,
        v.beanOption,
        v.isDecaf ? 1 : 0,
        v.shotCount,
        v.caffeineMg,
        v.caffeineRangeMg,
        v.evidenceType,
        sIdx,
        pr.isHistoricalSample ? 1 : 0,
        pr.applicableSpec || '',
        pr.rawValue !== undefined ? pr.rawValue : null,
        pr.rawUnit || null,
        pr.sampleMassG || null,
        pr.calculationNote || '',
        pr.missingReason || null,
        supCompact
      ];
    });

    return [
      p.productId,
      p.brandId,
      p.brandGroup,
      p.brandName,
      p.productName,
      p.productNameEn || '',
      p.aliases || [],
      p.searchInitials || '',
      p.category,
      p.caffeineSources || [],
      p.isSeasonal ? 1 : 0,
      p.saleStatus,
      p.collectedAt,
      compactVars
    ];
  });

  return {
    meta: {
      catalogVersion: runtimeCatalog.catalogVersion,
      region: runtimeCatalog.region,
      generatedAt: runtimeCatalog.generatedAt,
       ...(runtimeCatalog.otaDefaults ? { otaDefaults: runtimeCatalog.otaDefaults } : {}),
      efsaReference: runtimeCatalog.efsaReference,
      brandGroups: runtimeCatalog.brandGroups,
      categories: runtimeCatalog.categories,
      brands: runtimeCatalog.brands
    },
    enums: {
      TEMPERATURES,
      EVIDENCE_TYPES,
      CATEGORIES,
      SALE_STATUSES
    },
    sources: srcTable,
    products: compactProducts
  };
}

function validateRuntimeCatalogStructure(catalog) {
  if (!catalog || typeof catalog !== 'object') {
    throw new Error('目录数据不是有效对象');
  }
  if (typeof catalog.catalogVersion !== 'string' || !/^\d{4}\.\d{1,2}\.\d+$/.test(catalog.catalogVersion.trim())) {
    throw new Error(`目录版本号格式非法: ${catalog.catalogVersion}`);
  }
  if (!Array.isArray(catalog.brands) || catalog.brands.length < 12) {
    throw new Error('目录品牌数量异常（少于 12 个基础品牌）');
  }
  if (!Array.isArray(catalog.products) || catalog.products.length < 50) {
    throw new Error('目录饮品数量异常（少于 50 款）');
  }

  const seenProdIds = new Set();
  const seenVarIds = new Set();
  for (const p of catalog.products) {
    if (!p || !p.productId || !p.brandId || !p.productName) {
      throw new Error('存在缺少必填标识的饮品条目');
    }
    if (seenProdIds.has(p.productId)) {
      throw new Error(`重复的饮品 ID: ${p.productId}`);
    }
    seenProdIds.add(p.productId);
    if (!Array.isArray(p.variants) || p.variants.length === 0) {
      throw new Error(`饮品 ${p.productId} 缺少规格数组`);
    }
    for (const v of p.variants) {
      if (!v || !v.variantId || !v.cupSize || !v.temperature || !v.beanOption) {
        throw new Error(`饮品 ${p.productId} 存在不完整规格`);
      }
      if (seenVarIds.has(v.variantId)) {
        throw new Error(`重复的规格 ID: ${v.variantId}`);
      }
      seenVarIds.add(v.variantId);
      if (
        v.caffeineMg !== null &&
        (typeof v.caffeineMg !== 'number' || !Number.isFinite(v.caffeineMg) || v.caffeineMg < 0 || v.caffeineMg > 2000)
      ) {
        throw new Error(`规格 ${v.variantId} 咖啡因数值越界: ${v.caffeineMg}`);
      }
    }
  }
}

function recomputeCatalogAggregates(catalog) {
  const brandProducts = new Map();
  const catCounts = new Map();
  const groupProdCounts = new Map();

  for (const p of catalog.products) {
    if (!brandProducts.has(p.brandId)) brandProducts.set(p.brandId, []);
    brandProducts.get(p.brandId).push(p);
    catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    if (p.brandGroup) {
      groupProdCounts.set(p.brandGroup, (groupProdCounts.get(p.brandGroup) || 0) + 1);
    }
  }

  const brands = (catalog.brands || []).map((b) => {
    const prods = brandProducts.get(b.brandId) || [];
    let variantCount = 0;
    let coveredVariantCount = 0;
    for (const prod of prods) {
      for (const v of prod.variants || []) {
        variantCount += 1;
        if (v.caffeineMg !== null) coveredVariantCount += 1;
      }
    }
    return {
      ...b,
      productCount: prods.length,
      variantCount,
      coveredVariantCount
    };
  });

  const categories = (catalog.categories || []).map((c) => ({
    ...c,
    productCount: catCounts.get(c.categoryId) || 0
  }));

  const brandGroups = (catalog.brandGroups || []).map((g) => ({
    ...g,
    productCount: groupProdCounts.get(g.groupId) || 0
  }));

  return {
    ...catalog,
    brands,
    categories,
    brandGroups
  };
}

/**
 * 将轻量增量补丁（caffeine-catalog-patch）合并至基准目录，适合小体积月度新品推送或剪贴板分享
 */
function applyCatalogPatch(baseCatalog, patchObj) {
  if (!patchObj || patchObj.schema !== OTA_PATCH_SCHEMA) {
    throw new Error('增量补丁 schema 不匹配');
  }
  if (!patchObj.catalogVersion || compareCatalogVersions(patchObj.catalogVersion, baseCatalog.catalogVersion) <= 0) {
    throw new Error(`补丁版本 (${patchObj.catalogVersion || '未知'}) 不高于当前版本 (${baseCatalog.catalogVersion})`);
  }

  const cloned = JSON.parse(JSON.stringify(baseCatalog));
  const archiveSet = new Set(Array.isArray(patchObj.archiveProductIds) ? patchObj.archiveProductIds : []);
  const upsertList = Array.isArray(patchObj.upsertProducts) ? patchObj.upsertProducts : [];
  const upsertMap = new Map(upsertList.map((p) => [p.productId, p]));

  const nextProducts = [];
  const handled = new Set();

  for (const prod of cloned.products) {
    if (upsertMap.has(prod.productId)) {
      nextProducts.push(upsertMap.get(prod.productId));
      handled.add(prod.productId);
    } else if (archiveSet.has(prod.productId)) {
      nextProducts.push({
        ...prod,
        saleStatus: 'archived',
        saleStatusLabel: '历史归档'
      });
    } else {
      nextProducts.push(prod);
    }
  }

  for (const incoming of upsertList) {
    if (!handled.has(incoming.productId)) {
      nextProducts.push(incoming);
    }
  }

  const merged = recomputeCatalogAggregates({
    ...cloned,
    catalogVersion: patchObj.catalogVersion,
    generatedAt: patchObj.generatedAt || cloned.generatedAt,
    products: nextProducts
  });
  validateRuntimeCatalogStructure(merged);
  return merged;
}

/**
 * 自动识别一段 JSON 文本是「饮用记录备份」还是「饮品库热更包/补丁」
 */
function detectJsonKind(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return 'empty';
  try {
    const obj = JSON.parse(rawText);
    if (!obj || typeof obj !== 'object') return 'unknown';
    if (obj.format === 'caffeine-miniapp-backup') return 'backup';
    if (obj.schema === OTA_BUNDLE_SCHEMA || obj.schema === OTA_PATCH_SCHEMA) return 'ota';
    return 'unknown';
  } catch (_) {
    return 'invalid_json';
  }
}

function getOtaConfig(adapter, builtInCatalog = null) {
  const defaults = (builtInCatalog && builtInCatalog.otaDefaults) || {};
  let saved = {};
  try {
    saved = (adapter && adapter.getSync(KEY_CATALOG_OTA_CONFIG)) || {};
  } catch (_) {}

  return {
    customSource: typeof saved.customSource === 'string' ? saved.customSource.trim() : '',
    defaultRepo: typeof defaults.githubRepo === 'string' ? defaults.githubRepo.trim() : '',
    defaultBaseUrl: typeof defaults.baseUrl === 'string' ? defaults.baseUrl.trim() : '',
    autoCheck: saved.autoCheck !== false,
    lastCheckAt: Number(saved.lastCheckAt) || 0,
    lastStatus: typeof saved.lastStatus === 'string' ? saved.lastStatus : '',
    appliedVersion: typeof saved.appliedVersion === 'string' ? saved.appliedVersion : '',
    appliedAt: typeof saved.appliedAt === 'string' ? saved.appliedAt : '',
    sourceLabel: typeof saved.sourceLabel === 'string' ? saved.sourceLabel : ''
  };
}

function saveOtaConfig(adapter, patch = {}) {
  if (!adapter) return null;
  const prev = getOtaConfig(adapter);
  const next = {
    customSource: patch.customSource !== undefined ? String(patch.customSource || '').trim() : prev.customSource,
    autoCheck: patch.autoCheck !== undefined ? Boolean(patch.autoCheck) : prev.autoCheck,
    lastCheckAt: patch.lastCheckAt !== undefined ? Number(patch.lastCheckAt) || 0 : prev.lastCheckAt,
    lastStatus: patch.lastStatus !== undefined ? String(patch.lastStatus || '') : prev.lastStatus,
    appliedVersion: patch.appliedVersion !== undefined ? String(patch.appliedVersion || '') : prev.appliedVersion,
    appliedAt: patch.appliedAt !== undefined ? String(patch.appliedAt || '') : prev.appliedAt,
    sourceLabel: patch.sourceLabel !== undefined ? String(patch.sourceLabel || '') : prev.sourceLabel
  };
  adapter.setSync(KEY_CATALOG_OTA_CONFIG, next);
  return next;
}

/**
 * 将「GitHub 仓库简称（owner/repo）」或「完整 URL」解析为多线路容灾的 manifest.json 候选列表
 */
function expandSourceToManifestUrls(sourceStr) {
  const s = String(sourceStr || '').trim();
  if (!s) return [];

  if (/^https?:\/\//i.test(s) || s.startsWith('/')) {
    if (s.endsWith('.json')) return [s];
    return [`${s.replace(/\/+$/, '')}/manifest.json`];
  }

  // 匹配 GitHub owner/repo 简写（如 "lukasindeed/coffee_app"）
  const repoMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(s);
  if (repoMatch) {
    const [, owner, repo] = repoMatch;
    return [
      `https://cdn.jsdelivr.net/gh/${owner}/${repo}@gh-pages/ota/manifest.json`,
      `https://${owner.toLowerCase()}.github.io/${repo}/ota/manifest.json`,
      `https://raw.githubusercontent.com/${owner}/${repo}/gh-pages/ota/manifest.json`
    ];
  }

  return [];
}

function resolveOtaManifestUrls(adapter, builtInCatalog, extraManifestUrls = []) {
  const cfg = getOtaConfig(adapter, builtInCatalog);
  const urls = [];
  const pushUnique = (list) => {
    for (const u of list) {
      if (u && !urls.includes(u)) urls.push(u);
    }
  };

  if (cfg.customSource) {
    pushUnique(expandSourceToManifestUrls(cfg.customSource));
  }
  if (cfg.defaultBaseUrl) {
    pushUnique(expandSourceToManifestUrls(cfg.defaultBaseUrl));
  }
  if (cfg.defaultRepo) {
    pushUnique(expandSourceToManifestUrls(cfg.defaultRepo));
  }
  pushUnique(extraManifestUrls);
  return urls;
}

function resolveSiblingUrl(manifestUrl, fileName = 'coffee-catalog.ota.json') {
  if (/^https?:\/\//i.test(fileName) || fileName.startsWith('/')) {
    return fileName;
  }
  const slashIdx = manifestUrl.lastIndexOf('/');
  if (slashIdx < 0) return fileName;
  return `${manifestUrl.slice(0, slashIdx + 1)}${fileName}`;
}

/**
 * 启动时解析当前应生效的咖啡库：
 * 若本地存在热更缓存且版本 > 安装包内置版本，返回热更目录；否则自动采用新版内置库并清理过期缓存
 */
function resolveActiveCatalog(adapter, builtInCatalog) {
  if (!adapter) {
    return {
      catalog: builtInCatalog,
      isOtaActive: false,
      builtInVersion: builtInCatalog.catalogVersion,
      activeVersion: builtInCatalog.catalogVersion,
      appliedAt: '',
      sourceLabel: '内置咖啡库'
    };
  }

  let cached = null;
  try {
    cached = adapter.getSync(KEY_CATALOG_OTA_CACHE);
  } catch (_) {
    cached = null;
  }

  if (cached && cached.compact && cached.catalogVersion) {
    if (compareCatalogVersions(cached.catalogVersion, builtInCatalog.catalogVersion) > 0) {
      try {
        const hydrated = hydrateCompactCatalog(cached.compact);
        return {
          catalog: hydrated,
          isOtaActive: true,
          builtInVersion: builtInCatalog.catalogVersion,
          activeVersion: hydrated.catalogVersion,
          appliedAt: cached.appliedAt || '',
          sourceLabel: cached.sourceLabel || '在线热更'
        };
      } catch (_) {
        try {
          adapter.removeSync(KEY_CATALOG_OTA_CACHE);
        } catch (__) {}
      }
    } else {
      // 安装包内置库已追平或超越旧热更缓存，自动清理旧缓存
      try {
        adapter.removeSync(KEY_CATALOG_OTA_CACHE);
      } catch (_) {}
    }
  }

  return {
    catalog: builtInCatalog,
    isOtaActive: false,
    builtInVersion: builtInCatalog.catalogVersion,
    activeVersion: builtInCatalog.catalogVersion,
    appliedAt: '',
    sourceLabel: '内置咖啡库'
  };
}

function summarizeCatalogDiff(prevCatalog, nextCatalog) {
  const prevProdIds = new Set((prevCatalog.products || []).map((p) => p.productId));
  let addedProducts = 0;
  const addedNames = [];
  for (const p of nextCatalog.products || []) {
    if (!prevProdIds.has(p.productId)) {
      addedProducts += 1;
      if (addedNames.length < 4) {
        addedNames.push(`${p.brandName}·${p.productName}`);
      }
    }
  }
  const totalVariants = (nextCatalog.products || []).reduce((acc, p) => acc + (p.variants || []).length, 0);
  return {
    fromVersion: prevCatalog.catalogVersion,
    toVersion: nextCatalog.catalogVersion,
    addedProducts,
    addedSampleNames: addedNames,
    totalBrands: (nextCatalog.brands || []).length,
    totalProducts: (nextCatalog.products || []).length,
    totalVariants
  };
}

/**
 * 导入并持久化完整 OTA 数据包或增量补丁 JSON 文本（支持预期 SHA-256 强校验）
 */
function importOtaPayloadText(adapter, builtInCatalog, currentCatalog, rawJsonText, options = {}) {
  const { expectedSha256 = '', sourceLabel = '本地更新包', nowIso = new Date().toISOString() } = options;
  const activeBase = currentCatalog || builtInCatalog;

  if (typeof rawJsonText !== 'string' || !rawJsonText.trim()) {
    return { ok: false, errorCode: 'EMPTY_PAYLOAD', message: '更新包内容为空' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return { ok: false, errorCode: 'INVALID_JSON', message: `更新包 JSON 解析失败: ${err.message}` };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, errorCode: 'INVALID_ROOT', message: '更新包根节点无效' };
  }

  try {
    let hydrated;
    let compactToStore;

    if (parsed.schema === OTA_BUNDLE_SCHEMA) {
      if (!parsed.compact) {
        return { ok: false, errorCode: 'MISSING_COMPACT', message: 'OTA 数据包缺少 compact 主体' };
      }
      const compactJson = JSON.stringify(parsed.compact);
      const computedHash = sha256HexUtf8(compactJson);
      if (parsed.sha256 && parsed.sha256.toLowerCase() !== computedHash) {
        return { ok: false, errorCode: 'HASH_MISMATCH', message: '数据包 SHA-256 摘要不匹配，已拒绝导入' };
      }
      if (expectedSha256 && expectedSha256.toLowerCase() !== computedHash) {
        return { ok: false, errorCode: 'MANIFEST_HASH_MISMATCH', message: '数据包与清单 SHA-256 不一致，已拦截' };
      }
      hydrated = hydrateCompactCatalog(parsed.compact);
      compactToStore = parsed.compact;
    } else if (parsed.schema === OTA_PATCH_SCHEMA) {
      hydrated = applyCatalogPatch(activeBase, parsed);
      compactToStore = encodeRuntimeCatalogToCompact(hydrated);
    } else {
      return {
        ok: false,
        errorCode: 'UNSUPPORTED_SCHEMA',
        message: `不支持的更新包类型 (${parsed.schema || parsed.format || '未知'})`
      };
    }

    if (compareCatalogVersions(hydrated.catalogVersion, builtInCatalog.catalogVersion) <= 0) {
      return {
        ok: false,
        errorCode: 'OLDER_THAN_BUILTIN',
        message: `该更新包版本 (${hydrated.catalogVersion}) 不高于当前安装包内置版本 (${builtInCatalog.catalogVersion})`
      };
    }

    const summary = summarizeCatalogDiff(activeBase, hydrated);

    if (adapter) {
      adapter.setSync(KEY_CATALOG_OTA_CACHE, {
        catalogVersion: hydrated.catalogVersion,
        appliedAt: nowIso,
        sourceLabel,
        compact: compactToStore
      });
      saveOtaConfig(adapter, {
        lastCheckAt: Date.now(),
        lastStatus: `已更新至 v${hydrated.catalogVersion}`,
        appliedVersion: hydrated.catalogVersion,
        appliedAt: nowIso,
        sourceLabel
      });
    }

    return {
      ok: true,
      catalog: hydrated,
      summary
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'VALIDATION_FAILED',
      message: `更新包校验未通过：${err.message}`
    };
  }
}

/**
 * 在线检查并应用远端静态 OTA 更新（支持冷却节流与多镜像自动降级切换）
 * @param {object} params
 * @param {function(string): Promise<{ok: boolean, statusCode?: number, body?: string, error?: string}>} params.httpGet
 */
async function checkAndApplyRemoteOta({
  adapter,
  builtInCatalog,
  currentCatalog,
  httpGet,
  force = false,
  nowMs = Date.now(),
  cooldownMs = DEFAULT_CHECK_COOLDOWN_MS,
  extraManifestUrls = []
}) {
  const activeCat = currentCatalog || builtInCatalog;
  const cfg = getOtaConfig(adapter, builtInCatalog);

  if (!force && !cfg.autoCheck) {
    return { ok: true, skipped: true, reason: 'AUTO_CHECK_DISABLED', activeVersion: activeCat.catalogVersion };
  }
  if (!force && cfg.lastCheckAt > 0 && nowMs - cfg.lastCheckAt < cooldownMs) {
    return { ok: true, skipped: true, reason: 'COOLDOWN', activeVersion: activeCat.catalogVersion };
  }

  if (typeof httpGet !== 'function') {
    return { ok: false, errorCode: 'NO_HTTP_ADAPTER', message: '当前运行环境不支持在线网络请求' };
  }

  const manifestUrls = resolveOtaManifestUrls(adapter, builtInCatalog, extraManifestUrls);
  if (manifestUrls.length === 0) {
    return {
      ok: false,
      errorCode: 'NO_SOURCE_CONFIGURED',
      message: '尚未配置饮品库在线更新源（可在「我的」页填入 GitHub 仓库名 owner/repo 或静态地址），也可直接导入本地 .json 更新包'
    };
  }

  const errors = [];
  for (let i = 0; i < manifestUrls.length; i += 1) {
    const mUrl = manifestUrls[i];
    let mRes;
    try {
      mRes = await httpGet(mUrl);
    } catch (e) {
      errors.push(`${mUrl}: ${e.message || '请求异常'}`);
      continue;
    }

    if (!mRes || !mRes.ok || !mRes.body) {
      errors.push(`${mUrl}: ${(mRes && (mRes.error || `HTTP ${mRes.statusCode}`)) || '无响应'}`);
      continue;
    }

    let manifest;
    try {
      manifest = JSON.parse(mRes.body);
    } catch (_) {
      errors.push(`${mUrl}: 清单不是有效 JSON`);
      continue;
    }

    if (!manifest || manifest.schema !== OTA_MANIFEST_SCHEMA || !manifest.catalogVersion) {
      errors.push(`${mUrl}: 清单 schema 不匹配`);
      continue;
    }

    if (compareCatalogVersions(manifest.catalogVersion, activeCat.catalogVersion) <= 0) {
      saveOtaConfig(adapter, {
        lastCheckAt: nowMs,
        lastStatus: `当前已是最新 v${activeCat.catalogVersion}`
      });
      return {
        ok: true,
        updated: false,
        upToDate: true,
        activeVersion: activeCat.catalogVersion,
        remoteVersion: manifest.catalogVersion,
        mirrorUrl: mUrl
      };
    }

    const bundleUrl = resolveSiblingUrl(mUrl, manifest.bundleFile || 'coffee-catalog.ota.json');
    let bRes;
    try {
      bRes = await httpGet(bundleUrl);
    } catch (e) {
      errors.push(`${bundleUrl}: ${e.message || '下载数据包失败'}`);
      continue;
    }

    if (!bRes || !bRes.ok || !bRes.body) {
      errors.push(`${bundleUrl}: ${(bRes && (bRes.error || `HTTP ${bRes.statusCode}`)) || '下载为空'}`);
      continue;
    }

    let hostLabel = '在线热更源';
    try {
      hostLabel = mUrl.startsWith('/') ? '本地预览源' : new URL(mUrl).hostname;
    } catch (_) {}

    const imported = importOtaPayloadText(adapter, builtInCatalog, activeCat, bRes.body, {
      expectedSha256: manifest.sha256 || '',
      sourceLabel: hostLabel,
      nowIso: new Date(nowMs).toISOString()
    });

    if (!imported.ok) {
      errors.push(`${bundleUrl}: ${imported.message}`);
      continue;
    }

    return {
      ok: true,
      updated: true,
      upToDate: false,
      catalog: imported.catalog,
      summary: imported.summary,
      mirrorUrl: mUrl
    };
  }

  if (force && adapter) {
    saveOtaConfig(adapter, {
      lastStatus: '检查失败，已保留本地咖啡库'
    });
  }

  return {
    ok: false,
    errorCode: 'ALL_MIRRORS_FAILED',
    message: `暂无法连接更新源（本机现有饮品库不受影响）`,
    details: errors
  };
}

function resetToBuiltInCatalog(adapter, builtInCatalog) {
  if (adapter) {
    try {
      adapter.removeSync(KEY_CATALOG_OTA_CACHE);
      saveOtaConfig(adapter, {
        appliedVersion: '',
        appliedAt: '',
        sourceLabel: '内置咖啡库',
        lastStatus: `已恢复安装包内置版本 v${builtInCatalog.catalogVersion}`
      });
    } catch (_) {}
  }
  return {
    ok: true,
    catalog: builtInCatalog
  };
}

module.exports = {
  OTA_BUNDLE_SCHEMA,
  OTA_MANIFEST_SCHEMA,
  OTA_PATCH_SCHEMA,
  KEY_CATALOG_OTA_CACHE,
  KEY_CATALOG_OTA_CONFIG,
  DEFAULT_CHECK_COOLDOWN_MS,
  sha256HexUtf8,
  compareCatalogVersions,
  hydrateCompactCatalog,
  encodeRuntimeCatalogToCompact,
  validateRuntimeCatalogStructure,
  applyCatalogPatch,
  detectJsonKind,
  getOtaConfig,
  saveOtaConfig,
  expandSourceToManifestUrls,
  resolveOtaManifestUrls,
  resolveActiveCatalog,
  importOtaPayloadText,
  checkAndApplyRemoteOta,
  resetToBuiltInCatalog
};

  };
  factories["./storage"] = function(module, exports, require) {
/**
 * miniprogram/core/storage.js
 * 按月分块（cm_records_YYYY-MM）、带数据版本号迁移与写失败原子回滚保护的本机存储层
 */

'use strict';

const {
  MS_PER_DAY,
  getCurrentUtcOffsetMinutes,
  formatDateKey,
  formatMonthKey,
  getDayBoundsMs,
  listMonthKeysBetween
} = require('./time');
const {
  DEFAULT_HALF_LIFE_HOURS,
  RESIDUAL_LOOKBACK_DAYS,
  sanitizeHalfLife,
  calculateActualDose
} = require('./metabolism');

const STORAGE_SCHEMA_VERSION = 1;
const KEY_META = 'cm_meta_v1';
const KEY_SETTINGS = 'cm_settings_v1';
const KEY_FAVORITES = 'cm_favorites_v1';
const KEY_CUSTOM_TEMPLATES = 'cm_custom_templates_v1';
const KEY_LEGACY_V0 = 'cm_records_legacy';
const RECORD_CHUNK_PREFIX = 'cm_records_';
const MAX_CUSTOM_TEMPLATES = 30;

function chunkKeyForMonth(monthKey) {
  return `${RECORD_CHUNK_PREFIX}${monthKey}`;
}

function deepClone(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function generateRecordId(nowMs = Date.now()) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rec_${nowMs}_${rand}`;
}

/**
 * 创建基于内存字典的存储适配器（供单元测试或无 wx 环境使用）
 */
function createMemoryStorageAdapter(initialData = {}) {
  const store = new Map(Object.entries(initialData));
  return {
    getSync(key) {
      return deepClone(store.get(key));
    },
    setSync(key, value) {
      store.set(key, deepClone(value));
    },
    removeSync(key) {
      store.delete(key);
    },
    keysSync() {
      return [...store.keys()];
    }
  };
}

/**
 * 创建绑定微信小程序 wx.*StorageSync 的默认适配器
 */
function createWxStorageAdapter(wxObj) {
  return {
    getSync(key) {
      const val = wxObj.getStorageSync(key);
      return val === '' ? undefined : val;
    },
    setSync(key, value) {
      wxObj.setStorageSync(key, value);
    },
    removeSync(key) {
      wxObj.removeStorageSync(key);
    },
    keysSync() {
      const info = wxObj.getStorageInfoSync();
      return (info && info.keys) || [];
    }
  };
}

/**
 * 构造完整存储仓库实例
 */
function createStorageRepo(customAdapter) {
  const adapter =
    customAdapter ||
    (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function'
      ? createWxStorageAdapter(wx)
      : createMemoryStorageAdapter());

  function versionError(meta) {
    if (!meta || !(meta.schemaVersion > STORAGE_SCHEMA_VERSION)) return null;
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_NEWER_SCHEMA',
      message: `本机数据格式为 v${meta.schemaVersion}，请升级应用后再修改记录或设置`
    };
  }

  /**
   * 事务辅助：记录修改前各键快照，若执行过程中任何 setSync/removeSync 抛错则自动回滚旧值，绝不假报成功
   */
  function runAtomicWrite(keysToBackup, mutatorFn) {
    const blocked = versionError(adapter.getSync(KEY_META));
    if (blocked) return blocked;
    const backup = new Map();
    for (const key of keysToBackup) {
      backup.set(key, deepClone(adapter.getSync(key)));
    }
    try {
      const data = mutatorFn();
      return { ok: true, data };
    } catch (err) {
      // 尽力恢复先前快照
      let rollbackFailed = false;
      // 先释放本次新增的键，避免恢复旧分块时被配额卡住。
      const entries = [...backup].sort((a, b) => Number(a[1] !== undefined) - Number(b[1] !== undefined));
      for (const [key, prevVal] of entries) {
        try {
          if (JSON.stringify(adapter.getSync(key)) === JSON.stringify(prevVal)) continue;
          if (prevVal === undefined) {
            adapter.removeSync(key);
          } else {
            adapter.setSync(key, prevVal);
          }
        } catch (_) {
          rollbackFailed = true;
        }
      }
      return {
        ok: false,
        errorCode: rollbackFailed ? 'STORAGE_ROLLBACK_FAILED' : 'STORAGE_WRITE_FAILED',
        message: rollbackFailed ? '本机存储异常，恢复原数据失败，请检查存储空间并从备份恢复。' :
          (err && err.message) || '本机存储写入失败，已保留原有数据不变'
      };
    }
  }

  function getMeta() {
    const raw = adapter.getSync(KEY_META);
    if (!raw || typeof raw !== 'object') {
      return {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [],
        totalRecords: 0,
        updatedAt: 0
      };
    }
    return {
      schemaVersion: raw.schemaVersion || STORAGE_SCHEMA_VERSION,
      months: Array.isArray(raw.months) ? [...new Set(raw.months)].sort() : [],
      totalRecords: Number(raw.totalRecords) || 0,
      updatedAt: Number(raw.updatedAt) || 0
    };
  }

  function readMonthChunk(monthKey) {
    const chunk = adapter.getSync(chunkKeyForMonth(monthKey));
    if (!chunk || !Array.isArray(chunk.records)) {
      return [];
    }
    return chunk.records;
  }

  /**
   * 数据版本检查与旧版单键（v0）自动分块迁移
   */
  function migrateIfNeeded() {
    const existingMeta = adapter.getSync(KEY_META);
    const blocked = versionError(existingMeta);
    if (blocked) return blocked;

    const legacyRecords = adapter.getSync(KEY_LEGACY_V0);
    if (Array.isArray(legacyRecords) && legacyRecords.length > 0 && !existingMeta) {
      const grouped = new Map();
      for (const r of legacyRecords) {
        if (!r || typeof r.consumedAt !== 'number') continue;
        const mKey = r.monthKey || formatMonthKey(r.consumedAt, r.utcOffsetMinutes ?? 480);
        if (!grouped.has(mKey)) grouped.set(mKey, []);
        grouped.get(mKey).push({ ...r, monthKey: mKey });
      }
      const keysToTouch = [KEY_META, KEY_LEGACY_V0, ...[...grouped.keys()].map(chunkKeyForMonth)];
      return runAtomicWrite(keysToTouch, () => {
        const months = [...grouped.keys()].sort();
        let count = 0;
        for (const mKey of months) {
          const list = grouped.get(mKey).sort((a, b) => a.consumedAt - b.consumedAt);
          count += list.length;
          adapter.setSync(chunkKeyForMonth(mKey), {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            month: mKey,
            records: list
          });
        }
        adapter.setSync(KEY_META, {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          months,
          totalRecords: count,
          updatedAt: Date.now()
        });
        adapter.removeSync(KEY_LEGACY_V0);
        return { migratedCount: count };
      });
    }

    return { ok: true, data: { migratedCount: 0 } };
  }

  /**
   * 构建并校验标准的 IntakeRecord 对象
   */
  function buildIntakeRecord(input, existingRecord = null) {
    const nowMs = Date.now();
    const consumedAt = Number(input.consumedAt);
    if (!Number.isFinite(consumedAt) || consumedAt <= 0) {
      throw new Error('饮用时间无效');
    }
    const utcOffsetMinutes =
      input.utcOffsetMinutes !== undefined
        ? Number(input.utcOffsetMinutes)
        : existingRecord
          ? existingRecord.utcOffsetMinutes
          : getCurrentUtcOffsetMinutes(new Date(consumedAt));

    const snapshot = deepClone(input.snapshot || (existingRecord && existingRecord.snapshot));
    if (!snapshot || !snapshot.productName) {
      throw new Error('缺少饮品规格快照信息');
    }

    const servings = input.servings !== undefined ? Number(input.servings) : 1;
    const consumedRatio = input.consumedRatio !== undefined ? Number(input.consumedRatio) : 1;
    const dose = calculateActualDose({
      baseCaffeineMg: snapshot.baseCaffeineMg,
      baseRangeMg: snapshot.baseRangeMg,
      servings,
      consumedRatio
    });

    const localDate = formatDateKey(consumedAt, utcOffsetMinutes);
    const monthKey = formatMonthKey(consumedAt, utcOffsetMinutes);

    return {
      id: (existingRecord && existingRecord.id) || input.id || generateRecordId(nowMs),
      consumedAt,
      utcOffsetMinutes,
      localDate,
      monthKey,
      snapshot,
      servings,
      consumedRatio,
      caffeineMg: dose.caffeineMg,
      caffeineRangeMg: dose.caffeineRangeMg,
      countedInEstimate: dose.countedInEstimate,
      evidenceType: snapshot.evidenceType || (dose.countedInEstimate ? 'custom' : 'missing'),
      sourceSummary: `${snapshot.evidenceLabel || '未知来源'} · ${snapshot.cupSize || ''}${snapshot.temperatureLabel ? `/${snapshot.temperatureLabel}` : ''}`,
      note: String(input.note !== undefined ? input.note : (existingRecord && existingRecord.note) || '').slice(0, 120),
      createdAt: (existingRecord && existingRecord.createdAt) || nowMs,
      updatedAt: nowMs
    };
  }

  /**
   * 新增或更新记录（自动处理同月更新与跨月修改饮用时间后的分块搬迁）
   */
  function saveRecord(input) {
    let existing = null;
    let oldMonthKey = null;
    const meta = getMeta();

    if (input && input.id) {
      for (const mKey of meta.months) {
        const chunk = readMonthChunk(mKey);
        const found = chunk.find((r) => r.id === input.id);
        if (found) {
          existing = found;
          oldMonthKey = mKey;
          break;
        }
      }
    }

    let nextRecord;
    try {
      nextRecord = buildIntakeRecord(input, existing);
    } catch (err) {
      return {
        ok: false,
        errorCode: 'INVALID_RECORD_INPUT',
        message: err.message
      };
    }

    const targetMonthKey = nextRecord.monthKey;
    const keysToBackup = new Set([KEY_META, chunkKeyForMonth(targetMonthKey)]);
    if (oldMonthKey) {
      keysToBackup.add(chunkKeyForMonth(oldMonthKey));
    }

    return runAtomicWrite([...keysToBackup], () => {
      const monthSet = new Set(meta.months);
      let deltaCount = existing ? 0 : 1;

      if (oldMonthKey && oldMonthKey !== targetMonthKey) {
        const prevList = readMonthChunk(oldMonthKey).filter((r) => r.id !== nextRecord.id);
        if (prevList.length === 0) {
          adapter.removeSync(chunkKeyForMonth(oldMonthKey));
          monthSet.delete(oldMonthKey);
        } else {
          adapter.setSync(chunkKeyForMonth(oldMonthKey), {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            month: oldMonthKey,
            records: prevList
          });
        }
      }

      const targetList = readMonthChunk(targetMonthKey).filter((r) => r.id !== nextRecord.id);
      targetList.push(nextRecord);
      targetList.sort((a, b) => a.consumedAt - b.consumedAt);
      monthSet.add(targetMonthKey);

      adapter.setSync(chunkKeyForMonth(targetMonthKey), {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        month: targetMonthKey,
        records: targetList
      });

      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [...monthSet].sort(),
        totalRecords: Math.max(0, meta.totalRecords + deltaCount),
        updatedAt: Date.now()
      });

      return nextRecord;
    });
  }

  /**
   * 删除指定记录
   */
  function deleteRecord(recordId) {
    if (!recordId) {
      return { ok: false, errorCode: 'MISSING_ID', message: '缺少记录 ID' };
    }
    const meta = getMeta();
    let ownerMonth = null;
    for (const mKey of meta.months) {
      const list = readMonthChunk(mKey);
      if (list.some((r) => r.id === recordId)) {
        ownerMonth = mKey;
        break;
      }
    }
    if (!ownerMonth) {
      return { ok: false, errorCode: 'NOT_FOUND', message: '未找到该条饮用记录' };
    }

    return runAtomicWrite([KEY_META, chunkKeyForMonth(ownerMonth)], () => {
      const monthSet = new Set(meta.months);
      const nextList = readMonthChunk(ownerMonth).filter((r) => r.id !== recordId);
      if (nextList.length === 0) {
        adapter.removeSync(chunkKeyForMonth(ownerMonth));
        monthSet.delete(ownerMonth);
      } else {
        adapter.setSync(chunkKeyForMonth(ownerMonth), {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          month: ownerMonth,
          records: nextList
        });
      }
      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [...monthSet].sort(),
        totalRecords: Math.max(0, meta.totalRecords - 1),
        updatedAt: Date.now()
      });
      return { deletedId: recordId };
    });
  }

  /**
   * 读取指定毫秒时间窗口 [startMs, endMs] 内的全部记录（自动跨越多个月份分块）
   */
  function listRecordsInWindow(startMs, endMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const meta = getMeta();
    if (meta.months.length === 0) return [];

    // 放宽前后各 1 天以兼容跨时区边界记录
    const neededMonths = new Set(
      listMonthKeysBetween(startMs - MS_PER_DAY, endMs + MS_PER_DAY, utcOffsetMinutes)
    );
    const out = [];
    for (const mKey of meta.months) {
      if (!neededMonths.has(mKey)) continue;
      const chunk = readMonthChunk(mKey);
      for (const r of chunk) {
        if (r.consumedAt >= startMs && r.consumedAt <= endMs) {
          out.push(r);
        }
      }
    }
    out.sort((a, b) => a.consumedAt - b.consumedAt);
    return out;
  }

  /**
   * 读取某日用于代谢曲线与残余计算的完整记录集（前推 7 天残留 + 所选日起 48 小时）
   */
  function listRecordsForMetabolism(dateStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const { startMs } = getDayBoundsMs(dateStr, utcOffsetMinutes);
    const lookbackStart = startMs - RESIDUAL_LOOKBACK_DAYS * MS_PER_DAY;
    const windowEnd = startMs + 2 * MS_PER_DAY;
    return listRecordsInWindow(lookbackStart, windowEnd, utcOffsetMinutes);
  }

  /**
   * 按日读取记录列表（按时间倒序或正序）
   */
  function listRecordsByDate(dateStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const { startMs, endMs } = getDayBoundsMs(dateStr, utcOffsetMinutes);
    return listRecordsInWindow(startMs, endMs - 1, utcOffsetMinutes);
  }

  /**
   * 获取全量历史记录（供备份导出或最近常喝统计使用）
   */
  function listAllRecords() {
    const meta = getMeta();
    const all = [];
    for (const mKey of meta.months) {
      all.push(...readMonthChunk(mKey));
    }
    all.sort((a, b) => a.consumedAt - b.consumedAt);
    return all;
  }

  /**
   * 批量写入整套已校验记录集（供备份恢复合并/替换调用，整库原子回滚）
   */
  function replaceAllRecordsAtomically(validatedRecords, preferences = null) {
    const meta = getMeta();
    const grouped = new Map();
    for (const rec of validatedRecords) {
      const mKey = rec.monthKey || formatMonthKey(rec.consumedAt, rec.utcOffsetMinutes ?? 480);
      if (!grouped.has(mKey)) grouped.set(mKey, []);
      grouped.get(mKey).push({ ...rec, monthKey: mKey });
    }

    const allChunkKeys = new Set([
      ...meta.months.map(chunkKeyForMonth),
      ...[...grouped.keys()].map(chunkKeyForMonth)
    ]);

    const keys = [KEY_META, ...allChunkKeys];
    const hasIncomingTemplates =
      preferences &&
      Array.isArray(preferences.customTemplates) &&
      (preferences.customTemplates.length > 0 || adapter.getSync(KEY_CUSTOM_TEMPLATES) !== undefined);
    if (preferences) {
      keys.push(KEY_SETTINGS, KEY_FAVORITES);
      if (hasIncomingTemplates) keys.push(KEY_CUSTOM_TEMPLATES);
    }
    return runAtomicWrite(keys, () => {
      for (const oldM of meta.months) {
        if (!grouped.has(oldM)) {
          adapter.removeSync(chunkKeyForMonth(oldM));
        }
      }
      const nextMonths = [...grouped.keys()].sort();
      let total = 0;
      for (const mKey of nextMonths) {
        const list = grouped.get(mKey).sort((a, b) => a.consumedAt - b.consumedAt);
        total += list.length;
        adapter.setSync(chunkKeyForMonth(mKey), {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          month: mKey,
          records: list
        });
      }
      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: nextMonths,
        totalRecords: total,
        updatedAt: Date.now()
      });
      if (preferences) {
        adapter.setSync(KEY_SETTINGS, { ...preferences.settings, schemaVersion: STORAGE_SCHEMA_VERSION });
        adapter.setSync(KEY_FAVORITES, { schemaVersion: STORAGE_SCHEMA_VERSION, variantIds: preferences.favorites });
        if (hasIncomingTemplates) {
          adapter.setSync(KEY_CUSTOM_TEMPLATES, {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            templates: preferences.customTemplates.slice(0, MAX_CUSTOM_TEMPLATES)
          });
        }
      }
      return { totalRecords: total, months: nextMonths };
    });
  }

  /**
   * 清空全部饮用记录（不影响咖啡库与半衰期设置，带事务回滚）
   */
  function clearAllRecords() {
    return replaceAllRecordsAtomically([]);
  }

  function getSettings() {
    const raw = adapter.getSync(KEY_SETTINGS) || {};
    return {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      halfLifeHours: sanitizeHalfLife(raw.halfLifeHours ?? DEFAULT_HALF_LIFE_HOURS),
      sleepTime: typeof raw.sleepTime === 'string' && /^\d{2}:\d{2}$/.test(raw.sleepTime) ? raw.sleepTime : ''
    };
  }

  function saveSettings(patch = {}) {
    const prev = getSettings();
    const next = {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      halfLifeHours:
        patch.halfLifeHours !== undefined ? sanitizeHalfLife(patch.halfLifeHours) : prev.halfLifeHours,
      sleepTime:
        patch.sleepTime !== undefined
          ? patch.sleepTime === '' || /^\d{2}:\d{2}$/.test(patch.sleepTime)
            ? patch.sleepTime
            : prev.sleepTime
          : prev.sleepTime
    };
    return runAtomicWrite([KEY_SETTINGS], () => {
      adapter.setSync(KEY_SETTINGS, next);
      return next;
    });
  }

  function getFavoriteVariantIds() {
    const raw = adapter.getSync(KEY_FAVORITES);
    if (!raw || !Array.isArray(raw.variantIds)) return [];
    return [...new Set(raw.variantIds.filter((x) => typeof x === 'string'))];
  }

  function setFavoriteVariantIds(ids) {
    const clean = [...new Set((ids || []).filter((x) => typeof x === 'string'))];
    return runAtomicWrite([KEY_FAVORITES], () => {
      adapter.setSync(KEY_FAVORITES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        variantIds: clean
      });
      return clean;
    });
  }

  function toggleFavorite(variantId) {
    if (!variantId) return { ok: false, message: '缺少规格 ID' };
    const current = getFavoriteVariantIds();
    const exists = current.includes(variantId);
    const next = exists ? current.filter((x) => x !== variantId) : [variantId, ...current];
    const res = setFavoriteVariantIds(next);
    if (!res.ok) return res;
    return { ok: true, data: { favorited: !exists, variantIds: res.data } };
  }

  /**
   * 个人常喝自定义饮品模板管理（支持将配方速算的首发新品存为一键复用模板）
   */
  function listCustomTemplates() {
    const raw = adapter.getSync(KEY_CUSTOM_TEMPLATES);
    if (!raw || !Array.isArray(raw.templates)) return [];
    return raw.templates
      .filter((t) => t && typeof t === 'object' && t.templateId && t.snapshot && t.snapshot.productName)
      .map((t) => deepClone(t));
  }

  function saveCustomTemplate(snapshotInput) {
    if (!snapshotInput || !snapshotInput.productName) {
      return { ok: false, errorCode: 'INVALID_TEMPLATE', message: '自定义模板缺少饮品名称' };
    }
    const snap = deepClone({ ...snapshotInput, isCustom: true, variantId: 'custom' });
    const normKey = `${String(snap.brandName || '').trim().toLowerCase()}__${String(snap.productName || '').trim().toLowerCase()}`;
    const existing = listCustomTemplates();
    const matchedIdx = existing.findIndex((t) => {
      const k = `${String(t.snapshot.brandName || '').trim().toLowerCase()}__${String(t.snapshot.productName || '').trim().toLowerCase()}`;
      return k === normKey;
    });

    const nowMs = Date.now();
    const entry = {
      templateId: matchedIdx >= 0 ? existing[matchedIdx].templateId : `tpl_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      updatedAt: nowMs,
      snapshot: snap
    };

    const next = [entry, ...existing.filter((_, idx) => idx !== matchedIdx)].slice(0, MAX_CUSTOM_TEMPLATES);
    return runAtomicWrite([KEY_CUSTOM_TEMPLATES], () => {
      adapter.setSync(KEY_CUSTOM_TEMPLATES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        templates: next
      });
      return entry;
    });
  }

  function deleteCustomTemplate(templateId) {
    if (!templateId) return { ok: false, message: '缺少模板 ID' };
    const existing = listCustomTemplates();
    const next = existing.filter((t) => t.templateId !== templateId);
    return runAtomicWrite([KEY_CUSTOM_TEMPLATES], () => {
      adapter.setSync(KEY_CUSTOM_TEMPLATES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        templates: next
      });
      return next;
    });
  }

  /**
   * 获取最近常喝的去重饮品快照列表（优先纳入最近喝过的记录，不足时补充已存自定义模板）
   */
  function listRecentUniqueSnapshots(limit = 6) {
    const all = listAllRecords();
    const seen = new Set();
    const recent = [];
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const r = all[i];
      if (!r || !r.snapshot) continue;
      const key = r.snapshot.isCustom
        ? `custom__${r.snapshot.productName}__${r.snapshot.baseCaffeineMg}`
        : r.snapshot.variantId;
      if (seen.has(key)) continue;
      seen.add(key);
      recent.push({
        key,
        snapshot: deepClone(r.snapshot),
        lastServings: r.servings,
        lastConsumedRatio: r.consumedRatio
      });
      if (recent.length >= limit) break;
    }

    if (recent.length < limit) {
      const templates = listCustomTemplates();
      for (const tpl of templates) {
        const key = `custom__${tpl.snapshot.productName}__${tpl.snapshot.baseCaffeineMg}`;
        if (seen.has(key)) continue;
        seen.add(key);
        recent.push({
          key,
          snapshot: deepClone(tpl.snapshot),
          lastServings: 1,
          lastConsumedRatio: 1
        });
        if (recent.length >= limit) break;
      }
    }
    return recent;
  }

  return {
    STORAGE_SCHEMA_VERSION,
    getMeta,
    migrateIfNeeded,
    saveRecord,
    deleteRecord,
    listRecordsInWindow,
    listRecordsForMetabolism,
    listRecordsByDate,
    listAllRecords,
    replaceAllRecordsAtomically,
    clearAllRecords,
    getSettings,
    saveSettings,
    getFavoriteVariantIds,
    setFavoriteVariantIds,
    toggleFavorite,
    listCustomTemplates,
    saveCustomTemplate,
    deleteCustomTemplate,
    listRecentUniqueSnapshots
  };
}

module.exports = {
  STORAGE_SCHEMA_VERSION,
  KEY_META,
  KEY_SETTINGS,
  KEY_FAVORITES,
  KEY_CUSTOM_TEMPLATES,
  KEY_LEGACY_V0,
  RECORD_CHUNK_PREFIX,
  createMemoryStorageAdapter,
  createWxStorageAdapter,
  createStorageRepo
};

  };
  factories["./backup"] = function(module, exports, require) {
/**
 * miniprogram/core/backup.js
 * 带版本号的 JSON 数据备份导出、严格格式校验与导入预览、按 ID 去重恢复模块
 *
 * 保护原则：
 * - JSON 损坏、协议不匹配、版本不支持或字段越界时，导入预览直接拦截并保留现有数据零改动
 * - 备份内重复记录 ID 自动去重，与现有本机记录冲突的 ID 清晰统计展示
 * - 支持「去重合并导入 (merge)」与「全量覆盖恢复 (replace)」两种模式
 */

'use strict';

const { formatDateKey } = require('./time');
const { sanitizeHalfLife } = require('./metabolism');

const BACKUP_FORMAT = 'caffeine-miniapp-backup';
const SUPPORTED_BACKUP_VERSION = 1;

/**
 * 导出标准版本化备份 JSON 字符串与元数据
 */
function exportBackupJson(repo, exportedAtIso = new Date().toISOString()) {
  const settings = repo.getSettings();
  const favorites = repo.getFavoriteVariantIds();
  const customTemplates = typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
  const records = repo.listAllRecords();

  const payload = {
    app: '咖啡余量',
    format: BACKUP_FORMAT,
    backupVersion: SUPPORTED_BACKUP_VERSION,
    exportedAt: exportedAtIso,
    settings: {
      halfLifeHours: settings.halfLifeHours,
      sleepTime: settings.sleepTime
    },
    favorites,
    ...(customTemplates.length > 0 ? { customTemplates } : {}),
    records
  };

  return {
    payload,
    json: JSON.stringify(payload, null, 2),
    recordCount: records.length
  };
}

function validateBackupRecord(rec, idx) {
  if (!rec || typeof rec !== 'object') {
    return `第 ${idx + 1} 条记录不是合法对象`;
  }
  if (!rec.id || typeof rec.id !== 'string') {
    return `第 ${idx + 1} 条记录缺少字符串 id`;
  }
  if (typeof rec.consumedAt !== 'number' || !Number.isFinite(rec.consumedAt) || rec.consumedAt <= 0) {
    return `记录 ${rec.id} 的饮用时间戳 consumedAt 无效`;
  }
  const offset = rec.utcOffsetMinutes ?? 480;
  if (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60 ||
      !Number.isFinite(new Date(rec.consumedAt + offset * 60000).getTime())) {
    return `记录 ${rec.id} 的时区或日期无效`;
  }
  if (!rec.snapshot || typeof rec.snapshot !== 'object' || !rec.snapshot.productName) {
    return `记录 ${rec.id} 缺少饮品快照 snapshot.productName`;
  }
  if (typeof rec.servings !== 'number' || !Number.isFinite(rec.servings) || rec.servings <= 0) {
    return `记录 ${rec.id} 的份数 servings 非法`;
  }
  if (
    typeof rec.consumedRatio !== 'number' ||
    !Number.isFinite(rec.consumedRatio) ||
    rec.consumedRatio <= 0 ||
    rec.consumedRatio > 1
  ) {
    return `记录 ${rec.id} 的杯量比例 consumedRatio 非法`;
  }
  if (rec.caffeineMg !== null && (typeof rec.caffeineMg !== 'number' || !Number.isFinite(rec.caffeineMg) || rec.caffeineMg < 0)) {
    return `记录 ${rec.id} 的咖啡因数值 caffeineMg 非法`;
  }
  return null;
}

/**
 * 解析并校验备份文本，返回无副作用的导入预览结果
 */
function previewBackupImport(rawJsonText, existingRecords = []) {
  if (typeof rawJsonText !== 'string' || !rawJsonText.trim()) {
    return {
      valid: false,
      errors: ['备份内容为空，请粘贴或选择有效的 JSON 备份文本']
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return {
      valid: false,
      errors: [`JSON 格式解析失败：${err.message}`]
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ['备份根节点必须是 JSON 对象']
    };
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      valid: false,
      errors: [`无法识别的备份格式标识 (${parsed.format || '缺失'})，要求为 ${BACKUP_FORMAT}`]
    };
  }

  if (parsed.backupVersion !== SUPPORTED_BACKUP_VERSION) {
    return {
      valid: false,
      errors: [`不支持的备份版本号 (v${parsed.backupVersion})，当前支持 v${SUPPORTED_BACKUP_VERSION}`]
    };
  }

  if (!Array.isArray(parsed.records)) {
    return {
      valid: false,
      errors: ['备份缺少 records 数组']
    };
  }

  const errors = [];
  const dedupedRecords = [];
  const seenInFile = new Set();
  let duplicateInBackupCount = 0;

  for (let i = 0; i < parsed.records.length; i += 1) {
    const r = parsed.records[i];
    const err = validateBackupRecord(r, i);
    if (err) {
      errors.push(err);
      if (errors.length >= 5) break;
      continue;
    }
    if (seenInFile.has(r.id)) {
      duplicateInBackupCount += 1;
      continue;
    }
    seenInFile.add(r.id);

    const utcOffset = typeof r.utcOffsetMinutes === 'number' ? r.utcOffsetMinutes : 480;
    const localDate = formatDateKey(r.consumedAt, utcOffset);
    const monthKey = localDate.slice(0, 7);
    dedupedRecords.push({
      ...r,
      utcOffsetMinutes: utcOffset,
      localDate,
      monthKey,
      countedInEstimate: r.caffeineMg !== null && r.caffeineMg !== undefined
    });
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors
    };
  }

  const existingIdSet = new Set((existingRecords || []).map((x) => x.id));
  let alreadyExistingCount = 0;
  let newRecordCount = 0;

  for (const r of dedupedRecords) {
    if (existingIdSet.has(r.id)) {
      alreadyExistingCount += 1;
    } else {
      newRecordCount += 1;
    }
  }

  dedupedRecords.sort((a, b) => a.consumedAt - b.consumedAt);
  const dateRange =
    dedupedRecords.length > 0
      ? {
          firstDate: dedupedRecords[0].localDate,
          lastDate: dedupedRecords[dedupedRecords.length - 1].localDate
        }
      : null;

  const rawSettings = parsed.settings || {};
  const cleanSettings = {
    halfLifeHours: sanitizeHalfLife(rawSettings.halfLifeHours ?? 5),
    sleepTime:
      typeof rawSettings.sleepTime === 'string' && /^\d{2}:\d{2}$/.test(rawSettings.sleepTime)
        ? rawSettings.sleepTime
        : ''
  };

  const cleanFavorites = Array.isArray(parsed.favorites)
    ? [...new Set(parsed.favorites.filter((x) => typeof x === 'string'))]
    : [];

  const cleanTemplates = Array.isArray(parsed.customTemplates)
    ? parsed.customTemplates.filter(
        (t) =>
          t &&
          typeof t === 'object' &&
          typeof t.templateId === 'string' &&
          t.snapshot &&
          typeof t.snapshot === 'object' &&
          typeof t.snapshot.productName === 'string' &&
          t.snapshot.productName.trim().length > 0
      )
    : [];

  return {
    valid: true,
    errors: [],
    summary: {
      backupVersion: parsed.backupVersion,
      exportedAt: parsed.exportedAt || '',
      rawRecordCount: parsed.records.length,
      uniqueRecordCount: dedupedRecords.length,
      duplicateInBackupCount,
      alreadyExistingCount,
      newRecordCount,
      dateRange,
      halfLifeHours: cleanSettings.halfLifeHours,
      sleepTime: cleanSettings.sleepTime,
      favoriteCount: cleanFavorites.length,
      customTemplateCount: cleanTemplates.length
    },
    normalized: {
      settings: cleanSettings,
      favorites: cleanFavorites,
      customTemplates: cleanTemplates,
      records: dedupedRecords
    }
  };
}

/**
 * 执行备份恢复（必须传入通过 previewBackupImport 校验的结果或原始 JSON）
 * @param {object} repo - storage 仓库实例
 * @param {string|object} previewOrJson - 预览结果或原始 JSON 文本
 * @param {'merge'|'replace'} mode - 'merge' 按 ID 去重合并（保留本机已有记录）；'replace' 全量覆盖恢复
 */
function applyBackupRestore(repo, previewOrJson, mode = 'merge') {
  const existing = repo.listAllRecords();
  const preview =
    typeof previewOrJson === 'string'
      ? previewBackupImport(previewOrJson, existing)
      : previewOrJson;

  if (!preview || !preview.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_BACKUP',
      message: (preview && preview.errors && preview.errors[0]) || '备份格式校验未通过，未修改现有数据'
    };
  }

  let finalRecords;
  if (mode === 'replace') {
    finalRecords = preview.normalized.records;
  } else {
    // merge 模式：保留现有记录，仅追加本机尚未存在的 ID
    const byId = new Map();
    for (const r of existing) {
      byId.set(r.id, r);
    }
    for (const r of preview.normalized.records) {
      if (!byId.has(r.id)) {
        byId.set(r.id, r);
      }
    }
    finalRecords = [...byId.values()].sort((a, b) => a.consumedAt - b.consumedAt);
  }

  const nextFavs =
    mode === 'replace'
      ? preview.normalized.favorites
      : [...new Set([...repo.getFavoriteVariantIds(), ...preview.normalized.favorites])];
  const incomingTpls = preview.normalized.customTemplates || [];
  const existingTpls = typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
  let nextTemplates = [];
  if (mode === 'replace') {
    nextTemplates = incomingTpls;
  } else if (incomingTpls.length > 0 || existingTpls.length > 0) {
    const seenTplIds = new Set();
    for (const t of [...existingTpls, ...incomingTpls]) {
      if (!seenTplIds.has(t.templateId)) {
        seenTplIds.add(t.templateId);
        nextTemplates.push(t);
      }
    }
  }
  const result = repo.replaceAllRecordsAtomically(finalRecords, {
    favorites: nextFavs,
    settings: preview.normalized.settings,
    ...(nextTemplates.length > 0 ? { customTemplates: nextTemplates } : {})
  });
  if (!result.ok) return result;

  return {
    ok: true,
    data: {
      mode,
      totalRecordsAfterRestore: finalRecords.length,
      importedUniqueCount: preview.summary.uniqueRecordCount,
      deduplicatedInFileCount: preview.summary.duplicateInBackupCount
    }
  };
}

module.exports = {
  BACKUP_FORMAT,
  SUPPORTED_BACKUP_VERSION,
  exportBackupJson,
  previewBackupImport,
  applyBackupRestore
};

  };
  factories["./chart-renderer"] = function(module, exports, require) {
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

  };
  factories["./coffee-catalog"] = function(module, exports, require) {
/**
 * 自动生成的精简咖啡与茶饮咖啡因数据库（请勿手工编辑本文件）
 * 生成命令：npm run data:build
 * 数据版本：2026.12.5 | 地区：CN-MAINLAND
 */

'use strict';

const RAW = {"meta":{"catalogVersion":"2026.12.5","region":"CN-MAINLAND","generatedAt":"2026-12-02","otaDefaults":{"githubRepo":"lukasindeed/coffee_app","baseUrl":""},"efsaReference":{"title":"EFSA Explains Risk Assessment: Caffeine (2015)","url":"https://www.efsa.europa.eu/sites/default/files/corporate_publications/files/efsaexplainscaffeine150527.pdf","summary":"健康成年人（非孕期）单次摄入不超过 200 mg、全天累计不超过 400 mg 通常无安全顾虑；成人咖啡因消除半衰期均值约 4 小时，但受遗传（CYP1A2）、年龄、妊娠、肝功能、药物及吸烟习惯影响，个体差异可跨越 2–8 小时甚至更广。"},"brandGroups":[{"groupId":"chain_coffee","groupLabel":"连锁现磨咖啡","brandCount":12,"productCount":158},{"groupId":"boutique_convenience","groupLabel":"精品与便利店","brandCount":7,"productCount":46},{"groupId":"fresh_tea","groupLabel":"热门现制茶饮","brandCount":7,"productCount":36},{"groupId":"packaged_homemade","groupLabel":"即饮·冻干·自制","brandCount":6,"productCount":41}],"categories":[{"categoryId":"classic_black","categoryLabel":"经典黑咖","productCount":37},{"categoryId":"milk_coffee","categoryLabel":"经典奶咖","productCount":68},{"categoryId":"coconut_plant","categoryLabel":"生椰与植物基","productCount":29},{"categoryId":"fruit_sparkling","categoryLabel":"果咖与气泡咖","productCount":21},{"categoryId":"tea_coffee","categoryLabel":"茶咖与鸳鸯","productCount":9},{"categoryId":"mocha_cocoa","categoryLabel":"摩卡与可可","productCount":17},{"categoryId":"cold_brew","categoryLabel":"冷萃与手冲","productCount":18},{"categoryId":"specialty","categoryLabel":"冰沙与特调","productCount":11},{"categoryId":"fresh_milk_tea","categoryLabel":"原叶鲜奶茶","productCount":23},{"categoryId":"pure_fruit_tea","categoryLabel":"纯茶与果茶","productCount":10},{"categoryId":"matcha_drink","categoryLabel":"抹茶饮品","productCount":6},{"categoryId":"rtd_instant","categoryLabel":"即饮·冻干·胶囊","productCount":32}],"brands":[{"brandId":"luckin","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"瑞幸咖啡","brandNameEn":"Luckin Coffee","aliases":["瑞幸","luckin","lkcoffee","小蓝杯","ruixing","rxkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":20,"variantCount":54,"coveredVariantCount":54,"verifiedMenuScope":"基于瑞幸咖啡官网产品页（lkcoffee.com）及官方小程序营养与咖啡因参考公示卡核实，全面覆盖大师咖啡、生椰家族、丝绒/生酪厚乳、果咖美式、SOE小黑杯、经典特调与茶咖轻乳茶系列。","unverifiedMenuScope":"不含咖啡因的纯果茶/瑞纳冰无咖款及极少数单城快闪测试款未纳入本咖啡因库。"},{"brandId":"starbucks","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"星巴克","brandNameEn":"Starbucks China","aliases":["星巴克中国","星爸爸","starbucks","sbux","xingbake","xbk"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":17,"variantCount":58,"coveredVariantCount":58,"verifiedMenuScope":"基于星巴克中国官网（starbucks.com.cn/menu/beverages/）公开饮品目录及中国内地门店标准意式、冷萃、冰震浓缩、星冰乐与茶瓦纳出品体系核实（中杯Tall 355mL / 大杯Grande 473mL / 超大杯Venti 592mL）。","unverifiedMenuScope":"星巴克臻选（Reserve）常驻意式/冷萃/手冲系列已单独收录于「星巴克臻选」品牌；烘焙工坊吧台含酒精鸡尾酒咖及不含咖啡因的纯花草茶/星冰乐无咖奶油款未纳入；严格基于大陆配方与权威原料基准计算，绝不套用美国 starbucks.com 数值冒充中国官方数据。"},{"brandId":"cotti","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"库迪咖啡","brandNameEn":"COTTI COFFEE","aliases":["库迪","cotti","kudi","kdkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":14,"variantCount":26,"coveredVariantCount":26,"verifiedMenuScope":"基于库迪咖啡官网（cotticoffee.com）及公开菜单核实，全面覆盖经典美式/加浓美式、生椰/燕麦/五常米乳拿铁、生酪拿铁、橙C/柚见/柠C果咖、摩卡及茶咖系列。","unverifiedMenuScope":"库迪点单小程序内部分联名限定饮品、茶饮非咖线（纯果茶/纯奶茶）及门店测试大容量杯型未公开具体浓缩克重，未纳入估算。"},{"brandId":"manner","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"Manner Coffee","brandNameEn":"Manner Coffee","aliases":["manner","明谦","manner咖啡","mannercoffee"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":14,"variantCount":51,"coveredVariantCount":51,"verifiedMenuScope":"基于 Manner Coffee 中国大陆公开菜单及杯型浓缩规范（小杯237mL / 大杯355mL / 超大杯473mL，区分意式拼配、SOE与低因豆）核实，覆盖美式、拿铁、澳白、Dirty、植物奶咖、果咖、抹茶与茶咖，结合深圳市消委会2024比较试验参考。","unverifiedMenuScope":"Manner 烘焙门店限定手冲单品豆、季节联名快闪饮品及烘焙点心未公开单杯咖啡因实测值，未列入估算范围。"},{"brandId":"luckycup","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"幸运咖","brandNameEn":"Lucky Cup","aliases":["luckycup","蜜雪幸运咖","xingyunka","xyk"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":12,"variantCount":22,"coveredVariantCount":22,"verifiedMenuScope":"基于幸运咖官网（xingyunka.com）公开产品中心核实，涵盖经典现磨美式/拿铁、椰椰拿铁、招牌厚乳拿铁、果咖美式、摩卡及茶咖系列。","unverifiedMenuScope":"幸运咖线下门店区域测试款、幸运冰无咖系列、纯果茶系列及未公开冰萃液配比的冰萃果咖保留待补充或不计入咖啡目录。"},{"brandId":"nowwa","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"挪瓦咖啡","brandNameEn":"NOWWA COFFEE","aliases":["挪瓦","nowwa","小马果咖","nuowa","nwkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":12,"variantCount":23,"coveredVariantCount":23,"verifiedMenuScope":"基于挪瓦咖啡官网（nowwacoffee.com）及健康轻负担公开产品页核实，覆盖深烘美式、0脂拿铁、生椰拿铁、0乳糖A2拿铁、橙C美式、可可拿铁及果蔬吨吨桶。","unverifiedMenuScope":"挪瓦外卖平台地域限定烘焙套餐、轻因特调具体脱因比例及大容量吨吨桶各门店浓缩加份差异未能通过公开网页完全核实，标为待补充。"},{"brandId":"costa","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"Costa","brandNameEn":"COSTA COFFEE China","aliases":["咖世家","costa","costa咖啡"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":11,"variantCount":36,"coveredVariantCount":36,"verifiedMenuScope":"基于 COSTA 中国官网（costa.net.cn）公开菜单、摩卡意大利（Mocha Italia）拼配杯型体系（小杯Primo / 中杯Medio / 大杯Massimo）及第三方实验室送检报告核实。","unverifiedMenuScope":"COSTA 中国机场/高铁枢纽特定门店菜单、酷乐冰（Frostino）咖啡糖浆基底系列及季节限定风味茶咖未公开中国大陆咖啡因数据；绝不套用英国 costa.co.uk 官网数值。"},{"brandId":"tims","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"Tims 天好咖啡","brandNameEn":"Tims China","aliases":["tims","天好咖啡","tim hortons","tianhao","timsthkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":12,"variantCount":21,"coveredVariantCount":21,"verifiedMenuScope":"基于 Tims 天好咖啡中国官网（timschina.com）公开菜单核实，涵盖招牌现磨滴滤鲜萃黑咖、经典意式美式/拿铁、生椰/燕麦奶铁、浓醇摩卡及冷萃系列。","unverifiedMenuScope":"Tims 中国小程序限定天乐雪（Iced Capp）冷冻咖啡沙冰基底及季节暖食套餐联名特饮未公开中国本土配方克重；绝不直接套用加拿大 Tim Hortons 营养表。"},{"brandId":"mccafe","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"麦咖啡","brandNameEn":"McCafé China","aliases":["mccafe","麦当劳咖啡","麦当劳麦咖啡","金拱门咖啡","maikafei","mkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":11,"variantCount":25,"coveredVariantCount":25,"verifiedMenuScope":"基于麦当劳中国官网 McCafé 专区（mcdonalds.com.cn/product/mccafe）核实，覆盖招牌奶铁系列（双份/三份精萃）、美式、拿铁、摩卡及雪冰季节款。","unverifiedMenuScope":"麦当劳早餐时段简单现煮黑咖（铂金早餐豆滴滤款）各餐厅杯量与粉量差异及季节限定雪冰特调未公布大陆官方咖啡因表；不套用海外麦当劳营养计算器。"},{"brandId":"kcoffee","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"肯悦咖啡","brandNameEn":"KCOFFEE","aliases":["kcoffee","肯德基咖啡","k记咖啡","肯悦","kenyue","kykf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":11,"variantCount":19,"coveredVariantCount":19,"verifiedMenuScope":"基于肯德基中国 KCOFFEE 肯悦咖啡公开菜单与深圳市消委会 2024 比较试验核实，覆盖经典美式/拿铁、厚乳/生椰拿铁、气泡果咖美式、摩卡及茶咖限定款。","unverifiedMenuScope":"肯悦咖啡独立肩并肩门店的地域创意限定（如风味雪顶咖啡、气泡茶咖与轻食联名款）需登录肯德基小程序定位具体门店查询，未公开配方的款式保留待补充。"},{"brandId":"peets","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"皮爷咖啡","brandNameEn":"Peet's Coffee China","aliases":["peets","peet's","皮爷","piye","pykf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":11,"variantCount":30,"coveredVariantCount":30,"verifiedMenuScope":"基于皮爷咖啡中国公开菜单、深烘意式出品规则（创世巨星拼配与SOE）、巴里迪慢萃冷萃与门店手冲单品参数核实，结合深圳市消委会2024比较试验参考。","unverifiedMenuScope":"仅限个别臻选概念店季节快闪甜品套餐未计入；绝不直接照搬美国 Peet's 官网超大容量营养表冒充中国官方公布数据。"},{"brandId":"mstand","brandGroup":"chain_coffee","brandGroupLabel":"连锁现磨咖啡","brandName":"M Stand","brandNameEn":"M Stand","aliases":["mstand","m stand"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":13,"variantCount":27,"coveredVariantCount":27,"verifiedMenuScope":"基于 M Stand 官网（mstand.cn）及核心现磨菜单核实，覆盖标准美式/拿铁、鲜椰冰咖、水泥芝士拿铁、燕麦曲奇拿铁、海盐芝士黑咖、黑巧摩卡及茶咖果咖。","unverifiedMenuScope":"M Stand「一店一设计」城市限定特调、可食用曲奇杯浓缩甜品杯及未公开茶底形态的茶咖特调保留缺失值。"},{"brandId":"starbucks_reserve","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"星巴克臻选","brandNameEn":"Starbucks Reserve China","aliases":["星巴克甄选","臻选","甄选","星巴克臻选烘焙工坊","星巴克烘焙工坊","星巴克黑鹰","starbucks reserve","reserve","roastery","sbux reserve","xbkzx"],"region":"CN-MAINLAND","collectedAt":"2026-12-02","productCount":13,"variantCount":38,"coveredVariantCount":38,"verifiedMenuScope":"基于星巴克中国臻选门店（Starbucks Reserve）及上海烘焙工坊公开常驻菜单核实，覆盖黑鹰半自动意式浓缩系列（臻选美式/拿铁/澳白/卡布奇诺/黑巧摩卡/烟熏奶油拿铁/绵云美式/臻选浓缩）、臻选冷萃/气致氮气冷萃/威士忌桶酿冷萃、臻选单品手冲（V60/虹吸/Chemex）与臻选阿芙佳朵。","unverifiedMenuScope":"Bar Mixato 吧台含酒精鸡尾酒咖、单店极少数快闪试验款及无咖啡因纯茶/纯乳甜品未纳入；臻选单一产地豆随产季轮换，均采用 100% 阿拉比卡单品或臻选拼配，按中国大陆门店萃取份数与权威原料基准估算，严禁套用美国 starbucks.com 数值冒充中国官方数据。"},{"brandId":"arabica","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"% Arabica","brandNameEn":"% Arabica China","aliases":["arabica","百分号咖啡","%咖啡","阿拉比卡"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":7,"variantCount":24,"coveredVariantCount":24,"verifiedMenuScope":"基于 % Arabica 中国大陆门店公开菜单核实，覆盖西班牙拿铁、京都拿铁、经典拿铁、美式、小杯澳白、黑巧拿铁及抹茶拿铁（8oz小杯 / 12oz大杯）。","unverifiedMenuScope":"不含咖啡因的柠檬水气泡饮及门店手冲微批次竞标豆未单独逐批列出。"},{"brandId":"lavazza","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"Lavazza 拉瓦萨","brandNameEn":"Lavazza China","aliases":["lavazza","拉瓦萨","lawasa","lavazzalws"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":6,"variantCount":22,"coveredVariantCount":22,"verifiedMenuScope":"基于 Lavazza 拉瓦萨中国大陆官方菜单核实，区分传统意式大地拼配（含罗布斯塔豆，提神更强）与金牌 100% 阿拉比卡豆出品。","unverifiedMenuScope":"部分旗舰店意式酒精特调（Espresso Martini）及甜点阿芙佳朵未单独计入常规饮品。"},{"brandId":"seesaw","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"Seesaw Coffee","brandNameEn":"Seesaw Coffee","aliases":["seesaw","seesaw咖啡","seesawcoffee"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":6,"variantCount":17,"coveredVariantCount":17,"verifiedMenuScope":"基于 Seesaw Coffee 公开菜单核实，覆盖长颈鹿美式、斑马拿铁、虎斑燕麦拿铁、澳白、Dirty、冷萃及栀子花茶咖特调。","unverifiedMenuScope":"季节快闪创意果茶无咖款未纳入。"},{"brandId":"grid","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"Grid Coffee","brandNameEn":"Grid Coffee","aliases":["grid","grid咖啡","单一产地","gridcoffee"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":5,"variantCount":7,"coveredVariantCount":7,"verifiedMenuScope":"基于 Grid Coffee 单一产地全系菜单核实，覆盖单一产地黑咖美式、经典拿铁、Dirty、澳白、冷萃与单品手冲。","unverifiedMenuScope":"季节稀有竞标豆手冲批次因生豆产地微差按标准阿拉比卡粉重区间估算。"},{"brandId":"parcafe","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"全家湃客咖啡","brandNameEn":"FamilyMart Parcafe","aliases":["全家","湃客","湃客咖啡","familymart","parcafe","qjpkkf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":5,"variantCount":14,"coveredVariantCount":14,"verifiedMenuScope":"基于全家便利店 Parcafe 湃客咖啡中国大陆门店现磨菜单核实，覆盖冰/热美式、特浓美式、拿铁、厚椰拿铁、燕麦拿铁及欧盟脱因低因系列。","unverifiedMenuScope":"部分季节限定联名风味奶盖款未单独拆分。"},{"brandId":"convenience","brandGroup":"boutique_convenience","brandGroupLabel":"精品与便利店","brandName":"7-Eleven / 罗森现磨","brandNameEn":"7-Coffee & Lawson Coffee","aliases":["711","7-11","7coffee","7咖啡","罗森","lawson","熬点咖啡","便利店咖啡","7elevenlsxm"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":4,"variantCount":8,"coveredVariantCount":8,"verifiedMenuScope":"基于中国大陆 7-Eleven（7咖啡）与罗森（Lawson 熬点咖啡）便利店柜台全自动现磨咖啡机标准粉量与杯型核实。","unverifiedMenuScope":"各地区加盟体系季节限定风味糖浆款未逐一单列。"},{"brandId":"chagee","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"霸王茶姬","brandNameEn":"CHAGEE","aliases":["chagee","霸王","茶姬","bawangchaji","bwcj"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":8,"variantCount":18,"coveredVariantCount":18,"verifiedMenuScope":"基于霸王茶姬官方小程序「健康计算器」与产品身份证咖啡因公示核实，覆盖伯牙绝弦、轻因·伯牙绝弦、万里木兰、桂馥兰香、花田乌龙、青青糯山、醒时春山及去云南·玫瑰普洱（中杯约470mL / 大杯约650mL）。","unverifiedMenuScope":"不含茶叶的无咖啡因纯果饮未纳入；定制去冰或高温长泡可能使单杯咖啡因上浮约 10%–15%。"},{"brandId":"heytea","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"喜茶","brandNameEn":"HEYTEA","aliases":["heytea","喜茶go","xicha","xc"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":7,"variantCount":11,"coveredVariantCount":11,"verifiedMenuScope":"基于喜茶官方「配方原料揭秘」及「咖啡因红绿灯」分级（绿灯 <50mg、黄灯 50–100mg、红灯 >100mg）结合茶底/抹茶/浓缩基准核实。","unverifiedMenuScope":"烤黑糖波波真牛乳等官方标示「0咖啡因（无茶无咖）」甜品牛乳饮未计入咖啡因库。"},{"brandId":"nayuki","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"奈雪的茶","brandNameEn":"Nayuki","aliases":["奈雪","nayuki","naixue","nxdc"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":5,"variantCount":9,"coveredVariantCount":9,"verifiedMenuScope":"基于奈雪的茶公开菜单与茶底体系（茉莉初雪、金色山脉红茶、鸭屎香单丛及奈雪现磨咖啡）核实。","unverifiedMenuScope":"纯酸奶昔无茶款未计入。"},{"brandId":"goodme","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"古茗","brandNameEn":"GoodMe","aliases":["goodme","guming","古茗茶饮","古茗咖啡","gm"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":4,"variantCount":7,"coveredVariantCount":7,"verifiedMenuScope":"基于古茗茶饮公开菜单核实，涵盖云岭茉莉白、龙井香轻乳茶、超A芝士葡萄、百香双重柠以及古茗现磨生椰拿铁与大橘美式。","unverifiedMenuScope":"纯牛奶麻薯等无茶无咖甜品饮未纳入。"},{"brandId":"chapanda","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"茶百道","brandNameEn":"ChaPanda","aliases":["chapanda","chabaidao","熊猫茶","cbd"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":4,"variantCount":8,"coveredVariantCount":8,"verifiedMenuScope":"基于茶百道公开菜单核实，涵盖茉莉奶绿、招牌芋圆奶茶、豆乳玉麒麟、铁观音奶冻及鸭屎香柠檬茶。","unverifiedMenuScope":"纯芋泥鲜奶无茶底款未计入。"},{"brandId":"alittle","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"1点点","brandNameEn":"A Little Tea","aliases":["一点点","1点点奶茶","yidiandian","alittle","1dd"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":3,"variantCount":7,"coveredVariantCount":7,"verifiedMenuScope":"基于 1点点公开菜单与经典台式桶泡浓茶工艺核实，覆盖四季春玛奇朵、波霸奶茶、红茶拿铁、乌龙玛奇朵及冰淇淋红茶，并附上海市消保委实测参考。","unverifiedMenuScope":"纯阿华田无茶款或纯柠檬汁无茶款未纳入。"},{"brandId":"mixue","brandGroup":"fresh_tea","brandGroupLabel":"热门现制茶饮","brandName":"蜜雪冰城","brandNameEn":"MIXUE","aliases":["蜜雪","雪王","mixue","mxbc"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":5,"variantCount":9,"coveredVariantCount":9,"verifiedMenuScope":"基于蜜雪冰城官网产品单核实，收录含咖啡因的珍珠奶茶、茉莉奶绿、蜜桃四季春、高山四季春纯茶及现磨美式/拿铁。","unverifiedMenuScope":"冰鲜柠檬水（纯柠檬+水+糖，不含茶叶，0 mg 咖啡因）与圣代新地不含咖啡因，故未列入咖啡因摄入库。"},{"brandId":"saturnbird","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"三顿半","brandNameEn":"Saturnbird Coffee","aliases":["saturnbird","三顿半超即溶","小罐咖啡","sandunban","sdb"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":3,"variantCount":4,"coveredVariantCount":4,"verifiedMenuScope":"基于三顿半（Saturnbird）官方产品线核实，覆盖数字星球 1–6 号超即溶精品冻干（3g/颗）、快饮基础装（2g/颗）、冷萃超即溶及 0 号脱因冻干。","unverifiedMenuScope":"限量联名礼盒特调豆按对应净含量克重归入同规格估算。"},{"brandId":"yongpu","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"永璞 / 隅田川","brandNameEn":"Yongpu & Tasogare","aliases":["永璞","隅田川","闪萃咖啡液","飞碟冻干","yongpu","tasogare","ypytc"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":5,"variantCount":5,"coveredVariantCount":5,"verifiedMenuScope":"基于永璞咖啡与隅田川咖啡官方包装明示规格核实，覆盖永璞 25g 闪萃浓缩液、飞碟冻干、隅田川 18g 胶囊液与 10g 标准挂耳咖啡。","unverifiedMenuScope":"限定风味茶咖液（如柠檬红茶浓缩液）可参考茶饮类目。"},{"brandId":"nespresso","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"Nespresso 奈斯派索","brandNameEn":"Nespresso China","aliases":["nespresso","奈斯派索","奈斯派所","浓遇咖啡","浓遇","雀巢胶囊","雀巢奈斯派索","胶囊咖啡","vertuo","馥旋","naisipaisuo","nespressonsps"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":17,"variantCount":46,"coveredVariantCount":46,"verifiedMenuScope":"基于 Nespresso 浓遇咖啡（奈斯派索）中国大陆官方在售胶囊线与官方单颗咖啡因披露数据核实，完整覆盖 Original 经典系列（意大利灵感之源、环游世界大杯、大师匠心单一产地、咖啡师创意之选、冰咖及低因胶囊）、Vertuo 馥旋离心系列（40mL/80mL/150mL/230mL 全杯型）以及星巴克×Nespresso 家享铝胶囊，共计 17 款核心系列、46 个细分胶囊规格。","unverifiedMenuScope":"年度节日限定风味胶囊可按同系列同杯型纯阿拉比卡或罗布斯塔拼配规格参考（Nespresso 强度等级 1–13 代表烘焙度与醇厚度，不直接等同于咖啡因高低）。"},{"brandId":"nescafe","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"雀巢咖啡","brandNameEn":"Nescafé China","aliases":["雀巢","nescafe","1+2","醇品","绝对深黑","丝滑拿铁","qckf"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":4,"variantCount":5,"coveredVariantCount":5,"verifiedMenuScope":"基于雀巢中国常见速溶条装、金牌冻干与 268mL 丝滑拿铁即饮瓶装规格核实。","unverifiedMenuScope":"特调果味速溶限定口味按纯咖啡粉添加比例折算。"},{"brandId":"rtd_drinks","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"即饮瓶装（炭仌/三得利等）","brandNameEn":"RTD Coffee & Tea","aliases":["炭仌","农夫山泉咖啡","三得利","boss咖啡","星倍醇","东鹏大咖","东方树叶","tanbing","suntory","jypztbsdld"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":6,"variantCount":9,"coveredVariantCount":3,"verifiedMenuScope":"收录即饮咖啡与瓶装茶常见规格。已知标签下限和配方估算在各规格详情中分别说明。","unverifiedMenuScope":"部分即饮咖啡尚缺可复核的单份点估计，保留饮用记录但不计入摄入量。"},{"brandId":"homemade","brandGroup":"packaged_homemade","brandGroupLabel":"即饮·冻干·自制","brandName":"手冲与自制基准","brandNameEn":"Pour-over & Homemade","aliases":["自制咖啡","手冲","v60","挂耳","摩卡壶","法压壶","自制冷萃","半自动意式","scyzzjz"],"region":"CN-MAINLAND","collectedAt":"2026-12-01","productCount":6,"variantCount":10,"coveredVariantCount":10,"verifiedMenuScope":"基于 USDA FoodData Central、EFSA (2015) 与 SCA 金杯萃取标准整理，供居家/办公室自冲 V60 手冲、挂耳包、半自动咖啡机、摩卡壶、法压壶及自制冷萃直接选用。","unverifiedMenuScope":"不同烘焙度与研磨粗细会产生合理波动，均已体现在参考区间中。"}]},"enums":{"TEMPERATURES":{"hot":"热","iced":"冰","blended":"沙冰","cold_brew":"冷萃","ambient":"常温/即饮"},"EVIDENCE_TYPES":{"official":"官方公布","tested":"抽样实测","estimated":"配方估算","missing":"待补充"},"CATEGORIES":{"classic_black":"经典黑咖","milk_coffee":"经典奶咖","coconut_plant":"生椰与植物基","fruit_sparkling":"果咖与气泡咖","tea_coffee":"茶咖与鸳鸯","mocha_cocoa":"摩卡与可可","cold_brew":"冷萃与手冲","specialty":"冰沙与特调","fresh_milk_tea":"原叶鲜奶茶","pure_fruit_tea":"纯茶与果茶","matcha_drink":"抹茶饮品","rtd_instant":"即饮·冻干·胶囊"},"SALE_STATUSES":{"on_sale":"在售","seasonal":"季节限定","archived":"历史归档","unverified":"待门店核实"}},"sources":[["瑞幸咖啡官方网站产品专区与门店营养及咖啡因公示资料（中国大陆）","瑞幸咖啡（中国）有限公司","https://lkcoffee.com/products?categoryId=0","2025-06-01"],["深圳市消费者委员会《2024年现制咖啡饮品比较试验报告》（中国消费网转载）","","https://m.cqn.com.cn/pp/content/2024-04/29/content_9048856.htm","2024-04-29"],["星巴克中国官方网站饮品菜单与浓缩/冷萃出品规格说明","星巴克企业管理（中国）有限公司","https://www.starbucks.com.cn/menu/beverages/","2025-01-01"],["库迪咖啡（COTTI COFFEE）中国大陆公开产品线与标准出品说明","库迪咖啡（天津）有限公司","https://www.cotticoffee.com/","2025-01-01"],["Manner Coffee 中国大陆公开菜单及杯型浓缩份数标准","上海茵赫实业有限公司（Manner Coffee）","https://www.mannercoffee.com/","2025-01-01"],["幸运咖（Lucky Cup）官方网站产品中心","河南幸运咖餐饮管理有限公司","https://www.xingyunka.com/","2025-01-01"],["挪瓦咖啡（NOWWA COFFEE）官方网站健康轻负担与现磨咖啡产品页","上海力醒科技有限公司（NOWWA 挪瓦咖啡）","https://www.nowwacoffee.com/","2025-01-01"],["COSTA COFFEE 咖世家中国公开菜单与摩卡意大利拼配出品体系","咖世家咖啡（上海）有限公司","https://www.costa.net.cn/","2025-01-01"],["《消费者报道》主流连锁现磨拿铁咖啡第三方实验室咖啡因测评（周到上海/新闻晨报引用）","消费者报道第三方检测送检","https://static.zhoudaosh.com/079679277B57993C9C1F38CE6951AE343E1A5EEB68E03C8846D6C7C658C7DC9B","2019-10-25"],["Tims 天好咖啡中国官方网站产品专区（鲜萃黑咖、奶铁与冷萃系列）","天好（中国）投资有限公司","https://www.timschina.com/","2025-01-01"],["麦当劳中国官方网站 McCafé 麦咖啡饮品专区","金拱门（中国）有限公司","https://www.mcdonalds.com.cn/product/mccafe","2025-01-01"],["肯德基中国 KCOFFEE 肯悦咖啡公开产品介绍与菜单清单","百胜中国控股有限公司（肯悦咖啡 KCOFFEE）","https://www.4008823823.com.cn/","2025-01-01"],["皮爷咖啡（Peet's Coffee 中国）公开经典与特调产品说明","皮氏咖啡（上海）有限公司","https://www.peetscoffee.cn/","2025-01-01"],["M Stand 官方网站产品视觉与核心现磨咖啡菜单","上海艾恰餐饮管理有限公司（M Stand）","https://www.mstand.cn/","2025-01-01"],["星巴克中国臻选门店（Starbucks Reserve）与烘焙工坊公开常驻菜单及出品规格","星巴克企业管理（中国）有限公司","https://www.starbucks.com.cn/menu/beverages/","2025-06-01"],["% Arabica 中国大陆门店公开菜单与出品标准","% Arabica 中国大陆运营中心","https://arabica.coffee/","2025-01-01"],["Lavazza 拉瓦萨中国大陆官方菜单与意式浓缩出品说明","百胜中国 / 拉瓦萨中国（Lavazza China）","https://www.lavazzachina.com/","2025-01-01"],["Seesaw Coffee 官方网站与门店创意咖啡菜单","上海西舍咖啡有限公司（Seesaw Coffee）","https://www.seesawcoffee.com/","2025-01-01"],["Grid Coffee 单一产地全系黑咖与奶咖公开菜单","Grid Coffee（北京单一起源咖啡）","https://www.gridcoffee.com/","2025-01-01"],["全家便利店 Parcafe 湃客咖啡中国大陆产品与低因豆说明","中国全家便利店（FamilyMart Parcafe）","https://www.familymart.com.cn/","2025-01-01"],["7-Eleven 7咖啡与罗森（Lawson）熬点现磨咖啡门店标准菜单","7-Eleven 中国 / 罗森中国便利店现磨咖啡柜台","https://www.7-11.cn/","2025-01-01"],["霸王茶姬官方小程序「营养选择·健康计算器」与产品身份证咖啡因公示（中国大陆）","四川茶姬企业管理有限公司（霸王茶姬 CHAGEE）","https://www.bwcj.com/","2025-03-01"],["喜茶官方「配方原料揭秘」与「咖啡因红绿灯」健康标识公示（中国大陆）","深圳美西西餐饮管理有限公司（喜茶 HEYTEA）","https://www.heytea.com/","2025-04-01"],["上海市消费者权益保护委员会《现制现售奶茶比较试验结果通报》","","https://www.315.sh.cn/","2017-08-22"],["奈雪的茶官方网站公开产品单与茶底配方说明","深圳市品道餐饮管理有限公司（奈雪的茶 Nayuki）","https://www.naixue.com/","2025-01-01"],["古茗茶饮官方网站产品菜单（原叶轻乳茶、果茶与古茗现磨咖啡）","古茗科技集团有限公司（GoodMe 古茗）","https://www.gumingnc.com/","2025-01-01"],["茶百道官方网站鲜果茶与原叶奶茶公开菜单","四川百茶百道实业股份有限公司（茶百道 ChaPanda）","https://www.chabaidao.com/","2025-01-01"],["1点点官方网站经典台式现泡茶饮菜单","生根餐饮管理（上海）有限公司（1点点）","https://www.alittle-tea.com/","2025-01-01"],["蜜雪冰城官方网站现制茶饮与现磨咖啡产品页","蜜雪冰城股份有限公司（MIXUE）","https://www.mxbc.com/","2025-01-01"],["三顿半（Saturnbird）超即溶精品冻干咖啡产品规格与营养说明","长沙三顿半咖啡有限公司","https://www.saturnbird.com/","2025-01-01"],["永璞咖啡与隅田川咖啡官方包装规格与咖啡因说明","上海永璞文化创意有限公司 / 杭州羽嬉贸易有限公司（隅田川）","https://www.yongpucoffee.com/","2025-01-01"],["Nespresso 浓遇咖啡（奈斯派索）中国大陆在售胶囊规格与官方营养/咖啡因披露表","雀巢（中国）有限公司浓遇咖啡业务部（Nespresso China）","https://www.nespresso.cn/","2025-01-01"],["雀巢咖啡（中国）速溶、金牌冻干与即饮瓶装产品规格说明","雀巢（中国）有限公司","https://www.nestle.com.cn/","2025-01-01"],["待补充来源","","","2026-12-01"],["三得利日本 CRAFT BOSS 黑咖啡 500mL 产品规格","Suntory","https://products.suntory.co.jp/d/4901777382718/","2026-09-08"],["东鹏饮料产品目录（用于核对规格）","","https://szeastroc.com/product/?cid=22","2026-12-01"],["EFSA Explains Risk Assessment: Caffeine（欧洲食品安全局咖啡因风险评估科普资料）","European Food Safety Authority (EFSA)","https://www.efsa.europa.eu/sites/default/files/corporate_publications/files/efsaexplainscaffeine150527.pdf","2015-05-27"],["USDA FoodData Central & SCA 咖啡冲煮与茶饮原料咖啡因科学参考基准","U.S. Department of Agriculture (USDA) / Specialty Coffee Association","https://fdc.nal.usda.gov/","2024-04-01"]],"products":[["luckin_standard_americano","luckin","chain_coffee","瑞幸咖啡","标准美式","Americano",["冰美式","热美式","经典美式","americano","bzms"],"bzms|bms|rms|jdms|americano|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-01",[["luckin_americano_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,164,[150,180],"official",0,0,"大杯(约480mL) / 冰 / 标准双份浓缩 / 不另外加糖",164,"mg/杯",null,"瑞幸官方营养与咖啡因公示参考均值 164 mg/杯（1 份 = 1 杯）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，瑞幸在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["luckin_americano_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 标准双份浓缩",null,null,null,"大杯热标准美式采用 2 份意式浓缩（2 × 75 mg = 150 mg，合理区间 124–176 mg）",null,null],["luckin_americano_large_iced_soe_2shot","大杯",480,"iced","SOE耶加雪菲（小黑杯）",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / SOE单一产地双份浓缩",null,null,null,"小黑杯 SOE 冰美式采用 2 份 100% 阿拉比卡单一产地浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_americano_xl_iced_blend_3shot","超大杯",640,"iced","IIAC金奖拼配",0,3,225,[186,264],"estimated",0,0,"超大杯(约640mL) / 冰 / 3份意式浓缩",null,null,null,"超大杯冰美式采用 3 份意式浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null],["luckin_americano_large_iced_decaf_2shot","大杯",480,"iced","低因意式豆",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 冰 / 双份低因意式浓缩",null,null,null,"切换双份低因意式浓缩残留估算（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["luckin_standard_americano_large_hot_soe_2shot","大杯",480,"hot","SOE耶加雪菲（小黑杯）",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / SOE耶加雪菲（小黑杯）（2份浓缩）",null,null,null,"大杯热标准美式切换「SOE耶加雪菲（小黑杯）」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_standard_americano_large_hot_decaf_2shot","大杯",480,"hot","低因意式豆",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 热 / 低因意式豆（2份浓缩）",null,null,null,"大杯热标准美式切换「低因意式豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["luckin_standard_americano_xl_iced_soe_3shot","超大杯",640,"iced","SOE耶加雪菲（小黑杯）",0,3,225,[186,264],"estimated",0,0,"超大杯(约640mL) / 冰 / SOE耶加雪菲（小黑杯）（3份浓缩）",null,null,null,"超大杯冰标准美式切换「SOE耶加雪菲（小黑杯）」（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null],["luckin_standard_americano_xl_iced_decaf_3shot","超大杯",640,"iced","低因意式豆",1,3,18,[9,36],"estimated",0,0,"超大杯(约640mL) / 冰 / 低因意式豆（3份浓缩）",null,null,null,"超大杯冰标准美式切换「低因意式豆」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null]]],["luckin_extra_americano","luckin","chain_coffee","瑞幸咖啡","加浓美式","Extra Strength Americano",["浓美式","特浓美式","jnms"],"jnms|nms|tnms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["luckin_extra_americano_large_iced_blend_3shot","大杯",480,"iced","IIAC金奖拼配",0,3,199,null,"official",0,0,"大杯(约480mL) / 冰 / 加浓萃取配置 / 不另外加糖",198.9,"mg/杯",null,"官方营养公示参考值 198.9 mg/杯，按统一整数毫克展示为 199 mg/份（保留原始值 198.9 mg/杯）",null,null],["luckin_extra_americano_large_hot_blend_3shot","大杯",480,"hot","IIAC金奖拼配",0,3,225,[186,264],"estimated",0,0,"大杯(约480mL) / 热 / 3份意式浓缩配置",null,null,null,"热加浓美式按 3 份意式浓缩计算（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null]]],["luckin_coconut_latte","luckin","chain_coffee","瑞幸咖啡","生椰拿铁","Coconut Latte",["生椰","厚椰拿铁","raw coconut latte","synt"],"synt|sy|hynt|rawcoconutlatte","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["luckin_coconut_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,118,[110,150],"official",0,0,"大杯(约480mL) / 冰 / 冷榨生椰乳 + 浓缩基底 / 不另外加糖",118,"mg/杯",null,"瑞幸官方营养公示大杯冰生椰拿铁参考值 118 mg/杯（1 份 = 1 杯）",null,null],["luckin_coconut_latte_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 生椰乳",null,null,null,"大杯热生椰拿铁使用标准双份意式浓缩（2 × 75 mg = 150 mg，区间 124–176 mg；生椰乳本身不含咖啡因）",null,null],["luckin_coconut_latte_large_iced_decaf_2shot","大杯",480,"iced","低因意式豆",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 冰 / 切换双份低因意式浓缩",null,null,null,"双份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["luckin_coconut_latte_large_hot_decaf_2shot","大杯",480,"hot","低因意式豆",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 热 / 低因意式豆（2份浓缩）",null,null,null,"大杯热生椰拿铁切换「低因意式豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["luckin_classic_latte","luckin","chain_coffee","瑞幸咖啡","拿铁","Latte",["标准拿铁","冰拿铁","热拿铁","caffe latte"],"nt|bznt|bnt|rnt|caffelatte|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckin_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 双份意式浓缩 + 纯牛奶",null,null,null,"大杯冰拿铁采用标准双份浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌冰拿铁均值参照，瑞幸在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["luckin_latte_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 纯牛奶",null,null,null,"大杯热拿铁采用标准双份浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_classic_latte_decaf_2shot","大杯",480,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["luckin_classic_latte_large_hot_decaf_2shot","大杯",480,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯热拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["luckin_classic_latte_large_iced_soe_2shot","大杯",480,"iced","SOE耶加雪菲（小黑杯）",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 切换小黑杯 SOE 单一产地豆（2份浓缩）",null,null,null,"瑞幸大杯冰拿铁切换小黑杯 SOE 单一产地豆（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_classic_latte_large_hot_soe_2shot","大杯",480,"hot","SOE耶加雪菲（小黑杯）",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 切换小黑杯 SOE 单一产地豆（2份浓缩）",null,null,null,"瑞幸大杯热拿铁切换小黑杯 SOE 单一产地豆（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["luckin_orange_americano","luckin","chain_coffee","瑞幸咖啡","橙C美式","Orange C Americano",["橙c","鲜橙美式","orange americano"],"ccms|cc|xcms|orangeamericano","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckin_orange_americano_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,158,null,"official",0,0,"大杯(约480mL) / 冰 / NFC橙汁 + 意式浓缩 / 不另外加糖",158,"mg/杯",null,"瑞幸官方营养与咖啡因公示参考值 158 mg/杯（NFC橙汁不含咖啡因）",null,null],["luckin_orange_americano_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 橙汁风味基底",null,null,null,"热橙C美式按双份意式浓缩计算（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["luckin_butter_americano","luckin","chain_coffee","瑞幸咖啡","小黄油美式","Butter Americano",["黄油美式","butter coffee"],"xhyms|hyms|buttercoffee","specialty",["espresso"],1,"on_sale","2026-12-01",[["luckin_butter_americano_large_iced_blend_2shot","大杯",480,"iced","深烘意式浓缩",0,2,212,null,"official",0,0,"大杯(约480mL) / 冰 / 官方公示高提神档配方",212,"mg/杯",null,"瑞幸官方公示大杯冰小黄油美式咖啡因参考值 212 mg/杯（2026-12-01 核实在售）",null,null]]],["luckin_velvet_latte","luckin","chain_coffee","瑞幸咖啡","丝绒拿铁","Velvet Latte",["北海道丝绒拿铁","srnt"],"srnt|bhdsrnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["luckin_velvet_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 双份浓缩 + 小分子丝绒厚乳",null,null,null,"大杯冰丝绒拿铁采用标准双份浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_velvet_latte_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份浓缩 + 小分子丝绒厚乳",null,null,null,"大杯热丝绒拿铁采用标准双份浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["luckin_velvet_latte_decaf_2shot","大杯",480,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["luckin_velvet_latte_large_hot_decaf_2shot","大杯",480,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯热丝绒拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["luckin_flat_white","luckin","chain_coffee","瑞幸咖啡","澳瑞白","Flat White",["澳白","馥芮白","flat white"],"rb|frb|flatwhite","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["luckin_flat_white_large_hot_blend_2shot","大杯",360,"hot","IIAC金奖拼配（精萃Ristretto）",0,2,130,[108,152],"estimated",0,0,"热澳瑞白 / 双份精萃浓缩 Ristretto",null,null,null,"澳瑞白采用 2 份精萃浓缩 Ristretto（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["luckin_flat_white_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配（精萃Ristretto）",0,2,130,[108,152],"estimated",0,0,"冰澳瑞白 / 双份精萃浓缩 Ristretto",null,null,null,"冰澳瑞白采用 2 份精萃浓缩 Ristretto（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null]]],["luckin_mocha","luckin","chain_coffee","瑞幸咖啡","摩卡","Mocha",["巧克力摩卡","caffe mocha"],"mk|qklmk|caffemocha","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["luckin_mocha_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,162,[132,196],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 摩卡巧克力酱",null,null,null,"含双份意式浓缩（150 mg）+ 标准摩卡可可酱可可咖啡因（12 mg），合计 162 mg（区间 132–196 mg）",null,null],["luckin_mocha_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,162,[132,196],"estimated",0,0,"大杯(约480mL) / 冰 / 双份意式浓缩 + 摩卡巧克力酱",null,null,null,"含双份意式浓缩（150 mg）+ 标准摩卡可可酱可可咖啡因（12 mg），合计 162 mg（区间 132–196 mg）",null,null]]],["luckin_jasmine_latte","luckin","chain_coffee","瑞幸咖啡","茉莉花香拿铁","Jasmine Tea Coffee Latte",["茉莉拿铁","茶咖拿铁"],"mlhxnt|mlnt|cknt","tea_coffee",["espresso","tea"],1,"on_sale","2026-12-01",[["luckin_jasmine_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖拼配 + 茉莉茶底",0,2,236,null,"official",0,0,"大杯(约480mL) / 冰 / 鲜萃茉莉花茶底拼配浓缩咖啡",236,"mg/杯",null,"官方营养公示大杯冰茉莉花香拿铁（含茶底与咖啡双来源）参考值 236 mg/杯",null,null],["luckin_jasmine_latte_large_hot_blend_unknown","大杯",480,"hot","IIAC金奖拼配 + 茉莉茶底",0,2,185,[149,226],"estimated",0,0,"大杯(约480mL) / 热 / 双份浓缩 + 现泡茉莉绿茶基底",null,null,null,"热饮采用双份意式浓缩（150 mg）叠加约 150mL 茉莉花茶汤基底（35 mg），合计 185 mg（宽幅区间 149–226 mg）",null,null]]],["luckin_icy_coconut_latte","luckin","chain_coffee","瑞幸咖啡","冰吸生椰拿铁（夏日回归季节款）","Refreshing Minty Coconut Latte",["冰吸生椰"],"bxsyntxrhgjjk|bxsy","specialty",["espresso"],1,"seasonal","2026-12-01",[["luckin_icy_coconut_latte_large_iced","大杯",480,"iced","IIAC金奖拼配（清凉因子生椰乳）",0,2,118,[105,145],"official",0,0,"大杯(约480mL) / 冰 / 2.0生椰乳清凉版 + 标准浓缩 / 不另外加糖",118.4,"mg/杯",null,"瑞幸官方营养公示大杯冰吸生椰拿铁与生椰拿铁采用同档咖啡基底，参考值 118.4 mg/杯（取整 118 mg/份）",null,null]]],["luckin_mascarpone_latte","luckin","chain_coffee","瑞幸咖啡","马斯卡彭生酪拿铁","Mascarpone Cheese Latte",["生酪拿铁","芝士生酪拿铁","slnt"],"mskpslnt|slnt|zsslnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckin_mascarpone_latte_large_iced_official","大杯",480,"iced","IIAC金奖拼配",0,2,99,[85,125],"official",0,0,"大杯(约480mL) / 冰 / 马斯卡彭生酪厚奶 + 浓缩基底",98.6,"mg/杯",null,"瑞幸官方营养公示大杯冰生酪拿铁咖啡因参考值约 98.6 mg/杯（四舍五入展示 99 mg/份）",null,null],["luckin_mascarpone_latte_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 生酪厚乳",null,null,null,"热饮生酪拿铁按标准双份意式浓缩计算（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["luckin_coconut_water_americano","luckin","chain_coffee","瑞幸咖啡","椰青冰萃美式","Young Coconut Americano",["椰青美式","椰子水美式","yqms"],"yqbcms|yqms|yzsms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckin_coconut_water_americano_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 100%椰子水 + 双份浓缩",null,null,null,"椰子水不含咖啡因，大杯采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_coconut_water_americano_xl_iced_3shot","超大杯",640,"iced","IIAC金奖拼配",0,3,225,[186,264],"estimated",0,0,"超大杯(约640mL) / 冰 / 椰子水 + 3份浓缩",null,null,null,"超大杯椰青冰萃美式采用 3 份意式浓缩（225 mg，区间 186–264 mg）",null,null]]],["luckin_grapefruit_americano","luckin","chain_coffee","瑞幸咖啡","柚C美式","Grapefruit C Americano",["西柚美式","红柚美式","ycms"],"ycms|xyms|hyms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckin_grapefruit_americano_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 红西柚汁 + 双份意式浓缩",null,null,null,"大杯冰柚C美式含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_grapefruit_americano_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩",null,null,null,"大杯热柚C美式含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckin_apple_americano","luckin","chain_coffee","瑞幸咖啡","苹果C美式","Apple C Americano",["苹果美式","pgcms"],"pgcms|pgms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckin_apple_americano_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / NFC苹果汁 + 双份意式浓缩",null,null,null,"大杯冰苹果C美式含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_apple_americano_auto_hot_std","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / IIAC金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["luckin_brown_sugar_boba_latte","luckin","chain_coffee","瑞幸咖啡","陨石拿铁","Brown Sugar Boba Latte",["黑糖波波拿铁","陨石生椰拿铁","ysnt"],"ysnt|htbbnt|yssynt","specialty",["espresso"],0,"on_sale","2026-12-01",[["luckin_boba_latte_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 黑糖寒天晶球 + 双份浓缩",null,null,null,"黑糖晶球不含咖啡因，整杯由 2 份意式浓缩提供 150 mg（区间 124–176 mg）",null,null],["luckin_boba_latte_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份意式浓缩",null,null,null,"热陨石拿铁含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckin_cappuccino","luckin","chain_coffee","瑞幸咖啡","卡布奇诺","Cappuccino",["瑞幸卡布","kbqn"],"kbqn|rxkb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckin_cappuccino_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份浓缩 + 绵密奶泡",null,null,null,"大杯热卡布奇诺含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckin_caramel_macchiato","luckin","chain_coffee","瑞幸咖啡","焦糖玛奇朵","Caramel Macchiato",["瑞幸玛奇朵","jtmqd"],"jtmqd|rxmqd","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckin_caramel_macchiato_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 双份浓缩 + 焦糖风味酱",null,null,null,"大杯焦糖玛奇朵含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_caramel_macchiato_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 双份浓缩 + 焦糖风味酱",null,null,null,"大杯冰焦糖玛奇朵含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckin_oat_latte","luckin","chain_coffee","瑞幸咖啡","燕麦拿铁","Oat Milk Latte",["瑞幸燕麦拿铁","ymnt"],"ymnt|rxymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["luckin_oat_latte_large_iced_2shot","大杯",480,"iced","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 冰 / 0乳糖燕麦奶 + 双份浓缩",null,null,null,"燕麦奶不含咖啡因，大杯采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_oat_latte_large_hot_2shot","大杯",480,"hot","IIAC金奖拼配",0,2,150,[124,176],"estimated",0,0,"大杯(约480mL) / 热 / 燕麦奶 + 双份浓缩",null,null,null,"热燕麦拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckin_oat_latte_decaf_2shot","大杯",480,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["luckin_oat_latte_large_hot_decaf_2shot","大杯",480,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",0,0,"大杯(约480mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯热燕麦拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["luckin_qingqing_jasmine_tea","luckin","chain_coffee","瑞幸咖啡","轻轻茉莉·轻乳茶","Light Jasmine Milk Tea",["瑞幸轻轻茉莉","茉莉轻乳茶","qqml"],"qqmlqrc|rxqqml|mlqrc|qqml","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["luckin_qingqing_jasmine_large_iced","大杯",480,"iced","七窨茉莉花茶原叶茶底（无咖啡液）",0,null,92,[72,118],"estimated",0,0,"大杯(约480mL) / 冰 / 纯茉莉绿茶汤 + 轻乳（不含浓缩咖啡）",null,null,null,"瑞幸轻轻茉莉属于纯茶底轻乳茶，按标准茉莉绿茶鲜萃茶底估算约 92 mg（区间 72–118 mg）",null,null],["luckin_qingqing_jasmine_large_hot","大杯",480,"hot","七窨茉莉花茶原叶茶底（无咖啡液）",0,null,106,[83,136],"estimated",0,0,"大杯(约480mL) / 热 / 无冰增量茉莉茶汤 + 轻乳",null,null,null,"热饮无冰稀释茶汤占比略高，估算约 106 mg（区间 83–136 mg）",null,null]]],["starbucks_americano","starbucks","chain_coffee","星巴克","美式咖啡","Caffè Americano",["冰美式","热美式","americano","星巴克美式"],"mskf|bms|rms|americano|xbkms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["starbucks_americano_tall_hot_classic_2shot","中杯 Tall",355,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"中杯(355mL) / 热 / 中国内地标准 2 份浓缩",null,null,null,"星巴克中国中杯美式含 2 份意式浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["starbucks_americano_grande_iced_classic_3shot","大杯 Grande",473,"iced","经典浓缩烘焙",0,3,225,[186,264],"estimated",2,0,"大杯(473mL) / 冰 / 中国内地标准 3 份浓缩",null,null,null,"星巴克中国大杯美式含 3 份意式浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，星巴克在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["starbucks_americano_grande_hot_classic_3shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,3,225,[186,264],"estimated",2,0,"大杯(473mL) / 热 / 中国内地标准 3 份浓缩",null,null,null,"星巴克中国大杯热美式含 3 份意式浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null],["starbucks_americano_venti_iced_classic_4shot","超大杯 Venti",592,"iced","经典浓缩烘焙",0,4,300,[248,352],"estimated",2,0,"超大杯(592mL) / 冰 / 中国内地标准 4 份浓缩",null,null,null,"星巴克中国超大杯美式按 4 份意式浓缩递增（4 × 75 mg = 300 mg，区间 248–352 mg）",null,null],["starbucks_americano_grande_iced_decaf_3shot","大杯 Grande",473,"iced","低因祥龙综合浓缩",1,3,18,[9,36],"estimated",2,0,"大杯(473mL) / 冰 / 3 份低因浓缩",null,null,null,"大杯低因美式含 3 份低因浓缩残留咖啡因（3 × 6 mg = 18 mg，区间 9–36 mg；低因不默认等于零）",null,null],["starbucks_americano_medium_hot_decaf_2shot","中杯 Tall",355,"hot","低因祥龙综合浓缩",1,2,12,[6,24],"estimated",2,0,"中杯 Tall(约355mL) / 热 / 低因祥龙综合浓缩（2份浓缩）",null,null,null,"中杯 Tall热美式咖啡切换「低因祥龙综合浓缩」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["starbucks_americano_large_hot_decaf_3shot","大杯 Grande",473,"hot","低因祥龙综合浓缩",1,3,18,[9,36],"estimated",2,0,"大杯 Grande(约473mL) / 热 / 低因祥龙综合浓缩（3份浓缩）",null,null,null,"大杯 Grande热美式咖啡切换「低因祥龙综合浓缩」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null],["starbucks_americano_xl_iced_decaf_4shot","超大杯 Venti",592,"iced","低因祥龙综合浓缩",1,4,24,[12,48],"estimated",2,0,"超大杯 Venti(约592mL) / 冰 / 低因祥龙综合浓缩（4份浓缩）",null,null,null,"超大杯 Venti冰美式咖啡切换「低因祥龙综合浓缩」（4 × 6 mg = 24 mg，区间 12–48 mg）",null,null]]],["starbucks_latte","starbucks","chain_coffee","星巴克","拿铁","Caffè Latte",["星巴克拿铁","冰拿铁","热拿铁","latte"],"nt|xbknt|bnt|rnt|latte","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["starbucks_latte_tall_hot_classic_1shot","中杯 Tall",355,"hot","经典浓缩烘焙",0,1,75,[62,88],"estimated",2,0,"中杯(355mL) / 热 / 1 份浓缩 + 蒸煮牛奶",null,null,null,"中杯拿铁标准配方含 1 份意式浓缩（1 × 75 mg = 75 mg，区间 62–88 mg）",null,null],["starbucks_latte_grande_iced_classic_2shot","大杯 Grande",473,"iced","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 冰 / 2 份浓缩 + 牛奶",null,null,null,"大杯冰拿铁标准配方含 2 份意式浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，星巴克在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["starbucks_latte_grande_hot_classic_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2 份浓缩 + 蒸煮牛奶",null,null,null,"大杯热拿铁标准配方含 2 份意式浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["starbucks_latte_venti_hot_classic_2shot","超大杯 Venti",592,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"超大杯(592mL) / 热 / 中国内地标准仍为 2 份浓缩（仅牛奶增加）",null,null,null,"超大杯热拿铁与大杯同样使用 2 份意式浓缩（150 mg，区间 124–176 mg），严禁按 592mL 杯容量放大",null,null],["starbucks_latte_grande_hot_decaf_2shot","大杯 Grande",473,"hot","低因祥龙综合浓缩",1,2,12,[6,24],"estimated",2,0,"大杯(473mL) / 热 / 2 份低因浓缩",null,null,null,"2 份低因浓缩残留咖啡因估算为 12 mg（区间 6–24 mg）",null,null],["starbucks_latte_medium_hot_decaf_1shot","中杯 Tall",355,"hot","低因祥龙综合浓缩",1,1,6,[3,12],"estimated",2,0,"中杯 Tall(约355mL) / 热 / 低因祥龙综合浓缩（1份浓缩）",null,null,null,"中杯 Tall热拿铁切换「低因祥龙综合浓缩」（1 × 6 mg = 6 mg，区间 3–12 mg）",null,null],["starbucks_latte_large_iced_decaf_2shot","大杯 Grande",473,"iced","低因祥龙综合浓缩",1,2,12,[6,24],"estimated",2,0,"大杯 Grande(约473mL) / 冰 / 低因祥龙综合浓缩（2份浓缩）",null,null,null,"大杯 Grande冰拿铁切换「低因祥龙综合浓缩」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["starbucks_latte_xl_hot_decaf_2shot","超大杯 Venti",592,"hot","低因祥龙综合浓缩",1,2,12,[6,24],"estimated",2,0,"超大杯 Venti(约592mL) / 热 / 低因祥龙综合浓缩（2份浓缩）",null,null,null,"超大杯 Venti热拿铁切换「低因祥龙综合浓缩」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["starbucks_flat_white","starbucks","chain_coffee","星巴克","馥芮白","Flat White",["澳白","小白咖啡","flat white","frb"],"frb|xbkf|flatwhite","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["starbucks_flat_white_tall_hot_ristretto_2shot","中杯 Tall",355,"hot","精萃浓缩 Ristretto",0,2,130,[108,152],"estimated",2,0,"中杯(355mL) / 热 / 2 份精萃浓缩",null,null,null,"中杯馥芮白采用 2 份精萃浓缩 Ristretto（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["starbucks_flat_white_grande_hot_ristretto_3shot","大杯 Grande",473,"hot","精萃浓缩 Ristretto",0,3,195,[162,228],"estimated",2,0,"大杯(473mL) / 热 / 3 份精萃浓缩",null,null,null,"大杯馥芮白采用 3 份精萃浓缩 Ristretto（3 × 65 mg = 195 mg，区间 162–228 mg）",null,null],["starbucks_flat_white_grande_iced_ristretto_3shot","大杯 Grande",473,"iced","精萃浓缩 Ristretto",0,3,195,[162,228],"estimated",2,0,"大杯(473mL) / 冰 / 3 份精萃浓缩",null,null,null,"大杯冰馥芮白采用 3 份精萃浓缩 Ristretto（3 × 65 mg = 195 mg，区间 162–228 mg）",null,null]]],["starbucks_caramel_macchiato","starbucks","chain_coffee","星巴克","焦糖玛奇朵","Caramel Macchiato",["玛奇朵","macchiato"],"jtmqd|mqd|macchiato","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["starbucks_macchiato_grande_hot_classic_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2 份浓缩 + 香草糖浆与焦糖淋酱",null,null,null,"大杯焦糖玛奇朵含 2 份意式浓缩（150 mg，区间 124–176 mg；焦糖与香草糖浆不含咖啡因）",null,null],["starbucks_macchiato_grande_iced_classic_2shot","大杯 Grande",473,"iced","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 冰 / 2 份浓缩",null,null,null,"大杯冰焦糖玛奇朵含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["starbucks_mocha","starbucks","chain_coffee","星巴克","摩卡","Caffè Mocha",["星巴克摩卡","巧克力摩卡"],"mk|xbkmk|qklmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["starbucks_mocha_tall_hot_classic_1shot","中杯 Tall",355,"hot","经典浓缩烘焙",0,1,87,[70,108],"estimated",2,0,"中杯(355mL) / 热 / 1 份意式浓缩 + 摩卡可可酱",null,null,null,"1 份意式浓缩（75 mg）+ 摩卡可可酱（12 mg）= 87 mg（区间 70–108 mg）",null,null],["starbucks_mocha_grande_hot_classic_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,162,[132,196],"estimated",2,0,"大杯(473mL) / 热 / 2 份意式浓缩 + 摩卡可可酱",null,null,null,"2 份意式浓缩（150 mg）+ 摩卡可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["starbucks_mocha_auto_iced_std","中杯 Tall",355,"iced","经典浓缩烘焙",0,1,87,[70,108],"estimated",2,0,"中杯 Tall(约355mL) / 冰 / 经典浓缩烘焙",null,null,null,"中杯 Tall冰饮与同规格采用相同浓缩基底，估算 87 mg（区间 70–108 mg）",null,null]]],["starbucks_oat_velvet_latte","starbucks","chain_coffee","星巴克","燕麦丝绒拿铁","Oat Velvet Latte",["燕麦拿铁","oat latte"],"ymsrnt|ymnt|oatlatte","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["starbucks_oat_latte_grande_hot_blonde_2shot","大杯 Grande",473,"hot","金烘浓缩 Blonde",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2 份金烘浓缩 + 燕麦奶",null,null,null,"大杯燕麦丝绒拿铁采用 2 份阿拉比卡金烘浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_oat_latte_grande_iced_blonde_2shot","大杯 Grande",473,"iced","金烘浓缩 Blonde",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 冰 / 2份金烘浓缩 + 燕麦奶",null,null,null,"大杯冰燕麦丝绒拿铁采用 2 份金烘浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_oat_velvet_latte_decaf_2shot","大杯 Grande",473,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",2,0,"大杯 Grande / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["starbucks_oat_velvet_latte_large_iced_decaf_2shot","大杯 Grande",473,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",2,0,"大杯 Grande(约473mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯 Grande冰燕麦丝绒拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["starbucks_cold_brew","starbucks","chain_coffee","星巴克","冷萃冰咖啡","Cold Brew",["星巴克冷萃","气致冷萃","cold brew"],"lcbkf|xbklc|qzlc|coldbrew","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["starbucks_cold_brew_grande_iced","大杯 Grande",473,"cold_brew","冷萃综合豆",0,null,186,[144,234],"estimated",2,0,"大杯(473mL) / 冷萃加冰（去冰净液约 300mL）",null,null,null,"473mL 大杯扣除标准冰量后约含 300mL 慢萃冷萃净液（3 × 62 mg = 186 mg，宽幅区间 144–234 mg）",null,null],["starbucks_cold_brew_tall_iced","中杯 Tall",355,"cold_brew","冷萃综合豆",0,null,136,[106,172],"estimated",2,0,"中杯(355mL) / 冷萃加冰（去冰净液约 220mL）",null,null,null,"355mL 中杯扣除标准冰量后约含 220mL 冷萃净液（2.2 × 62 mg = 136 mg，区间 106–172 mg）",null,null],["starbucks_cold_brew_venti_iced","超大杯 Venti",592,"cold_brew","冷萃综合豆",0,null,236,[182,296],"estimated",2,0,"超大杯(592mL) / 冷萃加冰（去冰净液约 380mL）",null,null,null,"592mL 超大杯扣除标准冰量后约含 380mL 冷萃净液（3.8 × 62 mg = 236 mg，区间 182–296 mg）",null,null]]],["starbucks_matcha_espresso_fusion","starbucks","chain_coffee","星巴克","抹茶拿铁融合精萃浓缩","Matcha & Espresso Fusion",["抹茶咖啡","绯红抹茶咖啡","matcha espresso"],"mcntrhjcns|mckf|fhmckf|matchaespresso","tea_coffee",["ristretto","matcha"],0,"on_sale","2026-12-01",[["starbucks_matcha_espresso_grande_iced","大杯 Grande",473,"iced","双份精萃浓缩 + 纯抹茶粉",0,2,205,[168,242],"estimated",2,0,"大杯(473mL) / 冰 / 2份精萃浓缩 + 约2.5g纯抹茶粉",null,null,null,"大杯融合 2 份精萃浓缩（130 mg）与约 2.5g 纯抹茶粉（75 mg），复合咖啡因合计 205 mg（区间 168–242 mg）",null,null],["starbucks_matcha_espresso_grande_hot","大杯 Grande",473,"hot","双份精萃浓缩 + 纯抹茶粉",0,2,205,[168,242],"estimated",2,0,"大杯(473mL) / 热 / 2份精萃浓缩 + 约2.5g纯抹茶粉",null,null,null,"大杯热饮含 2 份精萃浓缩（130 mg）+ 约 2.5g 纯抹茶粉（75 mg），合计 205 mg（区间 168–242 mg）",null,null]]],["starbucks_toffee_nut_latte","starbucks","chain_coffee","星巴克","太妃榛果拿铁（冬季限定）","Toffee Nut Crunch Latte",["太妃榛果","圣诞太妃"],"tfzgntdjxd|tfzg|sdtf","specialty",["espresso"],1,"seasonal","2026-12-01",[["starbucks_toffee_nut_grande_hot_classic_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2026冬季在售核实 / 2 份浓缩 + 太妃榛果风味糖浆",null,null,null,"大杯太妃榛果拿铁使用标准 2 份浓缩（150 mg，区间 124–176 mg；太妃榛果糖浆不含咖啡因）",null,null],["starbucks_toffee_nut_latte_auto_iced_std","大杯 Grande",473,"iced","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯 Grande(约473mL) / 冰 / 经典浓缩烘焙",null,null,null,"大杯 Grande冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["starbucks_cappuccino","starbucks","chain_coffee","星巴克","卡布奇诺","Cappuccino",["星巴克卡布","kbqn"],"kbqn|xbkkb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["starbucks_cappuccino_tall_hot_1shot","中杯 Tall",355,"hot","经典浓缩烘焙",0,1,75,[62,88],"estimated",2,0,"中杯(355mL) / 热 / 1份意式浓缩 + 厚奶泡",null,null,null,"中杯卡布奇诺含 1 份意式浓缩（75 mg，区间 62–88 mg）",null,null],["starbucks_cappuccino_grande_hot_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2份意式浓缩 + 厚奶泡",null,null,null,"大杯卡布奇诺含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_cappuccino_venti_hot_2shot","超大杯 Venti",592,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"超大杯(592mL) / 热 / 中国内地标准 2 份浓缩",null,null,null,"超大杯热卡布奇诺同为 2 份浓缩（150 mg，区间 124–176 mg），不按杯量放大",null,null]]],["starbucks_espresso","starbucks","chain_coffee","星巴克","浓缩咖啡","Espresso (Solo / Doppio)",["意式浓缩","solo","doppio","单份浓缩","双份浓缩"],"nskf|ysns|solo|doppio|dfns|sfns","classic_black",["espresso"],0,"on_sale","2026-12-01",[["starbucks_espresso_solo_hot_1shot","单份 Solo",30,"hot","经典浓缩烘焙",0,1,75,[62,88],"estimated",2,0,"单份浓缩(约30mL) / 热 / 1份浓缩",null,null,null,"单份意式浓缩 Solo 估算 75 mg（区间 62–88 mg）",null,null],["starbucks_espresso_doppio_hot_2shot","双份 Doppio",60,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"双份浓缩(约60mL) / 热 / 2份浓缩",null,null,null,"双份意式浓缩 Doppio 估算 150 mg（区间 124–176 mg）",null,null],["starbucks_espresso_auto_iced_std","单份 Solo",30,"iced","经典浓缩烘焙",0,1,75,[62,88],"estimated",2,0,"单份 Solo(约30mL) / 冰 / 经典浓缩烘焙",null,null,null,"单份 Solo冰饮与同规格采用相同浓缩基底，估算 75 mg（区间 62–88 mg）",null,null]]],["starbucks_vanilla_latte","starbucks","chain_coffee","星巴克","香草风味拿铁","Vanilla Flavored Latte",["香草拿铁","榛果风味拿铁","vanilla latte"],"xcfwnt|xcnt|zgfwnt|vanillalatte","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["starbucks_vanilla_latte_tall_hot_1shot","中杯 Tall",355,"hot","经典浓缩烘焙",0,1,75,[62,88],"estimated",2,0,"中杯(355mL) / 热 / 1份浓缩 + 香草风味糖浆",null,null,null,"中杯香草拿铁含 1 份浓缩（75 mg，区间 62–88 mg）",null,null],["starbucks_vanilla_latte_grande_hot_2shot","大杯 Grande",473,"hot","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 热 / 2份浓缩 + 香草风味糖浆",null,null,null,"大杯香草拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_vanilla_latte_grande_iced_2shot","大杯 Grande",473,"iced","经典浓缩烘焙",0,2,150,[124,176],"estimated",2,0,"大杯(473mL) / 冰 / 2份浓缩",null,null,null,"大杯冰香草拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_vanilla_latte_decaf_1shot","中杯 Tall",355,"hot","低因意式浓缩豆 (Decaf)",1,1,6,[3,12],"estimated",2,0,"中杯 Tall / 切换 1 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 1 份低因浓缩残留咖啡因估算（1 × 6 mg = 6 mg，区间 3–12 mg；低因不等于 0 mg）",null,null],["starbucks_vanilla_latte_large_hot_decaf_2shot","大杯 Grande",473,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",2,0,"大杯 Grande(约473mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯 Grande热香草风味拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["starbucks_vanilla_latte_large_iced_decaf_2shot","大杯 Grande",473,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",2,0,"大杯 Grande(约473mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯 Grande冰香草风味拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["starbucks_shaken_espresso","starbucks","chain_coffee","星巴克","海盐焦糖冰震浓缩","Brown Sugar / Sea Salt Iced Shaken Espresso",["冰震浓缩","红糖燕麦冰震浓缩","shaken espresso","bzns"],"hyjtbzns|bzns|htymbzns|shakenespresso","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["starbucks_shaken_espresso_tall_iced_2shot","中杯 Tall",355,"iced","金烘浓缩 Blonde",0,2,150,[124,176],"estimated",2,0,"中杯(355mL) / 冰 / 2份金烘浓缩冰震出品 + 燕麦奶",null,null,null,"冰震浓缩系列浓缩份数高于常规拿铁，中杯含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["starbucks_shaken_espresso_grande_iced_3shot","大杯 Grande",473,"iced","金烘浓缩 Blonde",0,3,225,[186,264],"estimated",2,0,"大杯(473mL) / 冰 / 3份金烘浓缩冰震出品 + 燕麦奶",null,null,null,"大杯冰震浓缩含 3 份浓缩（225 mg，区间 186–264 mg）",null,null],["starbucks_shaken_espresso_venti_iced_4shot","超大杯 Venti",592,"iced","金烘浓缩 Blonde",0,4,300,[248,352],"estimated",2,0,"超大杯(592mL) / 冰 / 4份金烘浓缩冰震出品",null,null,null,"超大杯冰震浓缩含 4 份浓缩（300 mg，区间 248–352 mg）",null,null]]],["starbucks_sweet_cream_cold_brew","starbucks","chain_coffee","星巴克","绵云冷萃","Vanilla Sweet Cream / Cold Foam Cold Brew",["香草绵云冷萃","气致冷萃","硝基冷萃","mylc"],"mylc|xcmylc|qzlc|xjlc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["starbucks_foam_cold_brew_grande_iced","大杯 Grande",473,"cold_brew","冷萃综合豆 + 绵云奶盖",0,null,155,[120,195],"estimated",2,0,"大杯(473mL) / 冷萃净液约 250mL + 顶部绵云奶泡",null,null,null,"顶部绵云奶泡占部分杯容，大杯冷萃净液约 250mL（2.5 × 62 mg = 155 mg，区间 120–195 mg）",null,null]]],["starbucks_coffee_frappuccino","starbucks","chain_coffee","星巴克","咖啡星冰乐","Coffee / Caramel Frappuccino",["焦糖咖啡星冰乐","浓缩咖啡星冰乐","xbl","frappuccino"],"kfxbl|jtkfxbl|nskfxbl|xbl|frappuccino","specialty",["blended_base"],0,"on_sale","2026-12-01",[["starbucks_frappuccino_tall_blended","中杯 Tall",355,"blended","星冰乐烘焙咖啡基底",0,null,64,[49,83],"estimated",2,0,"中杯(355mL) / 沙冰 / 2泵星冰乐咖啡基底",null,null,null,"中杯咖啡星冰乐按约 0.75 标准份星冰乐咖啡液基底估算 64 mg（区间 49–83 mg）",null,null],["starbucks_frappuccino_grande_blended","大杯 Grande",473,"blended","星冰乐烘焙咖啡基底",0,null,85,[65,110],"estimated",2,0,"大杯(473mL) / 沙冰 / 3泵星冰乐咖啡基底",null,null,null,"大杯咖啡星冰乐按 1 标准份星冰乐咖啡液基底估算 85 mg（区间 65–110 mg）",null,null],["starbucks_frappuccino_venti_blended","超大杯 Venti",592,"blended","星冰乐烘焙咖啡基底",0,null,111,[85,143],"estimated",2,0,"超大杯(592mL) / 沙冰 / 4泵星冰乐咖啡基底",null,null,null,"超大杯咖啡星冰乐按 1.3 份星冰乐咖啡液基底估算 111 mg（区间 85–143 mg）",null,null]]],["starbucks_pure_matcha_latte","starbucks","chain_coffee","星巴克","醇浓抹茶拿铁","Pure Matcha Latte",["星巴克抹茶拿铁","冰抹茶拿铁","mcnt"],"cnmcnt|xbkmcnt|bmcnt|mcnt","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["starbucks_matcha_latte_tall_hot","中杯 Tall",355,"hot","茶瓦纳纯抹茶粉（不含咖啡液）",0,null,75,[60,90],"estimated",2,0,"中杯(355mL) / 热 / 约2.5g纯抹茶粉 + 蒸奶",null,null,null,"中杯醇浓抹茶拿铁含约 2.5g 纯抹茶粉（75 mg，区间 60–90 mg）",null,null],["starbucks_matcha_latte_grande_iced","大杯 Grande",473,"iced","茶瓦纳纯抹茶粉（不含咖啡液）",0,null,96,[77,115],"estimated",2,0,"大杯(473mL) / 冰 / 约3.2g纯抹茶粉 + 牛奶",null,null,null,"大杯醇浓抹茶拿铁含约 3.2g 纯抹茶粉（96 mg，区间 77–115 mg）",null,null]]],["starbucks_black_tea_latte","starbucks","chain_coffee","星巴克","红茶拿铁","Earl Grey / English Breakfast Tea Latte",["伯爵红茶拿铁","星巴克红茶拿铁","hcnt"],"hcnt|bjhcnt|xbkhcnt","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["starbucks_black_tea_latte_grande_hot","大杯 Grande",473,"hot","茶瓦纳红茶原叶包（不含咖啡）",0,null,63,[45,87],"estimated",2,0,"大杯(473mL) / 热 / 红茶浓缩茶汤 + 蒸奶",null,null,null,"大杯热红茶拿铁按高浓度原叶红茶浸出估算约 63 mg（区间 45–87 mg）",null,null],["starbucks_black_tea_latte_auto_iced_std","大杯 Grande",473,"iced","茶瓦纳红茶原叶包（不含咖啡）",0,null,55,[40,77],"estimated",2,0,"大杯 Grande(约473mL) / 冰 / 茶瓦纳红茶原叶包（不含咖啡）",null,null,null,"大杯 Grande冰饮按茶底/抹茶实际投料比例估算 55 mg（区间 40–77 mg）",null,null]]],["cotti_americano","cotti","chain_coffee","库迪咖啡","经典美式","Classic Americano",["库迪美式","冰美式","americano"],"jdms|kdms|bms|americano","classic_black",["espresso"],0,"on_sale","2026-12-01",[["cotti_americano_large_iced_blend_2shot","大杯",480,"iced","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 标准双份浓缩",null,null,null,"库迪标准大杯冰美式采用 2 份意式浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，库迪在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["cotti_americano_large_hot_blend_2shot","大杯",480,"hot","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 标准双份浓缩",null,null,null,"库迪标准大杯热美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_latte","cotti","chain_coffee","库迪咖啡","经典拿铁","Classic Latte",["库迪拿铁","冰拿铁"],"jdnt|kdnt|bnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["cotti_latte_large_iced_blend_2shot","大杯",480,"iced","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 标准双份浓缩 + 牛乳",null,null,null,"大杯冰拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，库迪在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["cotti_latte_large_hot_blend_2shot","大杯",480,"hot","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 标准双份浓缩 + 牛乳",null,null,null,"大杯热拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_coconut_latte","cotti","chain_coffee","库迪咖啡","生椰拿铁","Coconut Latte",["库迪生椰","生椰"],"synt|kdsy|sy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["cotti_coconut_latte_large_iced_blend_2shot","大杯",480,"iced","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 双份浓缩 + 厚椰乳",null,null,null,"大杯生椰拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["cotti_coconut_latte_large_hot_blend_2shot","大杯",480,"hot","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 双份浓缩 + 厚椰乳",null,null,null,"大杯热生椰拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_orange_americano","cotti","chain_coffee","库迪咖啡","橙C美式","Orange Americano",["库迪橙c","鲜橙美式"],"ccms|kdcc|xcms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["cotti_orange_americano_large_iced_blend_2shot","大杯",480,"iced","慧星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 双份浓缩 + 橙汁基底",null,null,null,"橙C美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["cotti_orange_americano_auto_hot_std","大杯",480,"hot","慧星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 慧星金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["cotti_grapefruit_americano","cotti","chain_coffee","库迪咖啡","柚见美式","Grapefruit Americano",["西柚美式","柚c美式"],"yjms|xyms|ycms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["cotti_grapefruit_americano_large_iced_blend_2shot","大杯",480,"iced","慧星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 双份浓缩 + 柚子果汁基底",null,null,null,"柚见美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["cotti_grapefruit_americano_auto_hot_std","大杯",480,"hot","慧星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 慧星金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["cotti_rice_milk_latte","cotti","chain_coffee","库迪咖啡","五常米乳拿铁","Wuchang Rice Milk Latte",["米乳拿铁","米咖"],"wcmrnt|mrnt|mk","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["cotti_rice_latte_large_hot_blend_2shot","大杯",480,"hot","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 双份浓缩 + 五常米乳植物基",null,null,null,"米乳拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg；米乳本身不含咖啡因）",null,null],["cotti_rice_latte_large_iced_blend_2shot","大杯",480,"iced","天狼星深烘拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 双份浓缩 + 五常米乳植物基",null,null,null,"冰米乳拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_mocha","cotti","chain_coffee","库迪咖啡","摩卡咖啡","Caffè Mocha",["库迪摩卡"],"mkkf|kdmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["cotti_mocha_large_hot_blend_2shot","大杯",480,"hot","天狼星深烘拼配",0,2,162,[132,196],"estimated",3,0,"大杯(约480mL) / 热 / 双份意式浓缩 + 可可摩卡酱",null,null,null,"双份意式浓缩（150 mg）+ 可可摩卡酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["cotti_mocha_auto_iced_std","大杯",480,"iced","天狼星深烘拼配",0,2,162,[132,196],"estimated",3,0,"大杯(约480mL) / 冰 / 天狼星深烘拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["cotti_pampas_blue_jasmine_latte","cotti","chain_coffee","库迪咖啡","潘帕斯蓝生酪茉莉鸳鸯拿铁（季节限定）","Pampas Blue Cheese Jasmine Tea Coffee Latte",["潘帕斯蓝","蓝椰拿铁","生酪茉莉"],"ppslslmlyyntjjxd|ppsl|lynt|slml","tea_coffee",["espresso","tea"],1,"seasonal","2026-12-01",[["cotti_pampas_jasmine_large_iced","大杯",480,"iced","天狼星金奖浓缩 + 茉莉花茶底",0,2,185,[149,226],"estimated",3,0,"大杯(约480mL) / 冰 / 双份意式浓缩 + 约150mL茉莉茶底 + 生酪乳",null,null,null,"含双份意式浓缩（150 mg）叠加茉莉花茶底（35 mg），复合咖啡因估算 185 mg（区间 149–226 mg）",null,null],["cotti_pampas_blue_jasmine_latte_auto_hot_std","大杯",480,"hot","天狼星金奖浓缩 + 茉莉花茶底",0,2,185,[149,226],"estimated",3,0,"大杯(约480mL) / 热 / 天狼星金奖浓缩 + 茉莉花茶底",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 185 mg（区间 149–226 mg）",null,null]]],["cotti_extra_americano","cotti","chain_coffee","库迪咖啡","加浓美式","Extra Shot Americano",["库迪加浓美式","特浓美式"],"jnms|kdjnms|tnms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["cotti_extra_americano_large_iced_3shot","大杯",480,"iced","天狼星金奖拼配",0,3,225,[186,264],"estimated",3,0,"大杯(约480mL) / 冰 / 3份意式浓缩",null,null,null,"大杯加浓美式含 3 份意式浓缩（225 mg，区间 186–264 mg）",null,null],["cotti_extra_americano_auto_hot_std","大杯",480,"hot","天狼星金奖拼配",0,3,225,[186,264],"estimated",3,0,"大杯(约480mL) / 热 / 天狼星金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 225 mg（区间 186–264 mg）",null,null]]],["cotti_oat_latte","cotti","chain_coffee","库迪咖啡","星尘燕麦拿铁","Oat Latte",["库迪燕麦拿铁","燕麦拿铁"],"xcymnt|kdymnt|ymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["cotti_oat_latte_large_iced_2shot","大杯",480,"iced","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 燕麦奶 + 双份浓缩",null,null,null,"大杯冰燕麦拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["cotti_oat_latte_large_hot_2shot","大杯",480,"hot","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 燕麦奶 + 双份浓缩",null,null,null,"大杯热燕麦拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_cheese_latte","cotti","chain_coffee","库迪咖啡","马斯卡彭生酪拿铁","Cheese Latte",["库迪生酪拿铁","生酪拿铁"],"mskpslnt|kdslnt|slnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["cotti_cheese_latte_large_iced_2shot","大杯",480,"iced","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 生酪厚乳 + 双份浓缩",null,null,null,"大杯生酪拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["cotti_cheese_latte_auto_hot_std","大杯",480,"hot","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 热 / 天狼星金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["cotti_lemon_sparkling_americano","cotti","chain_coffee","库迪咖啡","柠C气泡冰萃","Lemon Sparkling Americano",["柠檬气泡美式","库迪气泡美式"],"ncqpbc|nmqpms|kdqpms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["cotti_lemon_sparkling_large_iced_2shot","大杯",480,"iced","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯(约480mL) / 冰 / 柠檬汁气泡水 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["cotti_flat_white","cotti","chain_coffee","库迪咖啡","澳白","Flat White",["库迪澳白","醇萃白"],"b|kdb|ccb","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["cotti_flat_white_medium_hot_2shot","中杯",360,"hot","双份精萃浓缩",0,2,130,[108,152],"estimated",3,0,"中杯(约360mL) / 热 / 双份精萃浓缩",null,null,null,"采用双份精萃浓缩（130 mg，区间 108–152 mg）",null,null],["cotti_flat_white_auto_iced_std","中杯",360,"iced","双份精萃浓缩",0,2,130,[108,152],"estimated",3,0,"中杯(约360mL) / 冰 / 双份精萃浓缩",null,null,null,"中杯冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["cotti_cappuccino","cotti","chain_coffee","库迪咖啡","卡布奇诺","Cappuccino",["库迪卡布奇诺"],"kbqn|kdkbqn","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["cotti_cappuccino_large_hot_2shot","大杯",480,"hot","天狼星金奖拼配",0,2,150,[124,176],"estimated",3,0,"大杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["manner_americano","manner","chain_coffee","Manner Coffee","美式咖啡","Americano",["manner美式","冰美式","americano"],"mskf|mannerms|bms|americano|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-01",[["manner_americano_large_iced_blend_2shot","大杯",355,"iced","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 标准双份浓缩",null,null,null,"Manner 大杯冰美式采用 2 份浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,[1,563,"mg/kg","2024-04 深圳市消委会现制冰美式（深圳消委会24款样品最高实测浓度 563 mg/kg）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["manner_americano_large_hot_blend_2shot","大杯",355,"hot","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 标准双份浓缩",null,null,null,"Manner 大杯热美式采用 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_americano_xl_iced_blend_2shot","超大杯",473,"iced","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"超大杯(473mL) / 冰 / 常规仍为双份浓缩（不按杯容量放大）",null,null,null,"Manner 常规超大杯美式保持 2 份浓缩（150 mg，区间 124–176 mg），不随杯身毫升数线性放大",null,null],["manner_americano_large_iced_soe_2shot","大杯",355,"iced","SOE单一产地豆",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / SOE双份浓缩",null,null,null,"SOE 大杯冰美式采用 2 份 100% 阿拉比卡浓缩（150 mg，区间 124–176 mg）",null,null],["manner_americano_large_iced_decaf_2shot","大杯",355,"iced","低因豆",1,2,12,[6,24],"estimated",4,0,"大杯(355mL) / 冰 / 双份低因浓缩",null,null,null,"双份低因浓缩残留咖啡因估算 12 mg（区间 6–24 mg）",null,null],["manner_americano_large_hot_soe_2shot","大杯",355,"hot","SOE单一产地豆",0,2,150,[124,176],"estimated",4,0,"大杯(约355mL) / 热 / SOE单一产地豆（2份浓缩）",null,null,null,"大杯热美式咖啡切换「SOE单一产地豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["manner_americano_large_hot_decaf_2shot","大杯",355,"hot","低因豆",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 热 / 低因豆（2份浓缩）",null,null,null,"大杯热美式咖啡切换「低因豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["manner_americano_xl_iced_soe_2shot","超大杯",473,"iced","SOE单一产地豆",0,2,150,[124,176],"estimated",4,0,"超大杯(约473mL) / 冰 / SOE单一产地豆（2份浓缩）",null,null,null,"超大杯冰美式咖啡切换「SOE单一产地豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["manner_americano_xl_iced_decaf_2shot","超大杯",473,"iced","低因豆",1,2,12,[6,24],"estimated",4,0,"超大杯(约473mL) / 冰 / 低因豆（2份浓缩）",null,null,null,"超大杯冰美式咖啡切换「低因豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["manner_latte","manner","chain_coffee","Manner Coffee","拿铁咖啡","Caffè Latte",["manner拿铁","冰拿铁","热拿铁"],"ntkf|mannernt|bnt|rnt|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["manner_latte_small_hot_blend_1shot","小杯",237,"hot","意式坚果拼配",0,1,75,[62,88],"estimated",4,0,"小杯(237mL) / 热 / 默认单份浓缩",null,null,null,"Manner 小杯拿铁默认 1 份浓缩（75 mg，区间 62–88 mg）",null,null],["manner_latte_large_iced_blend_2shot","大杯",355,"iced","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 标准双份浓缩",null,null,null,"Manner 大杯冰拿铁采用 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，Manner在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["manner_latte_large_hot_blend_2shot","大杯",355,"hot","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 标准双份浓缩",null,null,null,"Manner 大杯热拿铁采用 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_latte_xl_iced_blend_3shot","超大杯",473,"iced","意式坚果拼配",0,3,225,[186,264],"estimated",4,0,"超大杯(473mL) / 冰 / 标准 3 份浓缩",null,null,null,"Manner 超大杯拿铁按标准 3 份浓缩计算（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null],["manner_latte_decaf_1shot","小杯",237,"hot","低因意式浓缩豆 (Decaf)",1,1,6,[3,12],"estimated",4,0,"小杯 / 切换 1 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 1 份低因浓缩残留咖啡因估算（1 × 6 mg = 6 mg，区间 3–12 mg；低因不等于 0 mg）",null,null],["manner_latte_large_iced_decaf_2shot","大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯冰拿铁咖啡切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["manner_latte_large_hot_decaf_2shot","大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯热拿铁咖啡切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["manner_latte_xl_iced_decaf_3shot","超大杯",473,"iced","低因意式浓缩豆 (Decaf)",1,3,18,[9,36],"estimated",4,0,"超大杯(约473mL) / 冰 / 低因意式浓缩豆 (Decaf)（3份浓缩）",null,null,null,"超大杯冰拿铁咖啡切换「低因意式浓缩豆 (Decaf)」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null],["manner_latte_large_iced_soe_2shot","大杯",355,"iced","SOE单一产地豆",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 切换当月 SOE 单一产地豆（2份浓缩）",null,null,null,"Manner 大杯冰拿铁切换当月「SOE单一产地豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["manner_latte_large_hot_soe_2shot","大杯",355,"hot","SOE单一产地豆",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 切换当月 SOE 单一产地豆（2份浓缩）",null,null,null,"Manner 大杯热拿铁切换当月「SOE单一产地豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["manner_flat_white","manner","chain_coffee","Manner Coffee","澳式白咖啡（澳白）","Flat White",["澳白","小白","flat white"],"sbkfb|xb|flatwhite|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["manner_flat_white_small_hot_blend_2shot","小杯",237,"hot","意式拼配（双份短萃）",0,2,130,[108,152],"estimated",4,0,"小杯(237mL) / 热 / 双份 Ristretto 短萃",null,null,null,"澳白采用 2 份精萃短萃（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["manner_flat_white_small_iced_soe_2shot","小杯",237,"iced","SOE单一产地（双份短萃）",0,2,130,[108,152],"estimated",4,0,"小杯(237mL) / 冰 / SOE双份短萃",null,null,null,"SOE 冰澳白采用 2 份精萃短萃（130 mg，区间 108–152 mg）",null,null],["manner_flat_white_small_hot_soe_2shot","小杯",237,"hot","SOE单一产地（双份短萃）",0,2,130,[108,152],"estimated",4,0,"小杯(约237mL) / 热 / SOE单一产地（双份短萃）（2份浓缩）",null,null,null,"小杯热澳式白咖啡（澳白）切换「SOE单一产地（双份短萃）」（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["manner_flat_white_small_iced_blend_2shot","小杯",237,"iced","意式拼配（双份短萃）",0,2,130,[108,152],"estimated",4,0,"小杯(约237mL) / 冰 / 意式拼配（双份短萃）（2份浓缩）",null,null,null,"小杯冰澳式白咖啡（澳白）切换「意式拼配（双份短萃）」（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null]]],["manner_ginger_americano","manner","chain_coffee","Manner Coffee","干姜美式","Ginger Ale Americano",["干姜气泡美式","爆炸干姜美式"],"gjms|gjqpms|bzgjms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["manner_ginger_americano_large_iced_blend_2shot","大杯",355,"iced","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 双份浓缩 + 干姜汽水",null,null,null,"干姜美式采用 2 份意式浓缩（150 mg，区间 124–176 mg；干姜汽水不含咖啡因）",null,null],["manner_ginger_americano_auto_hot_std","大杯",355,"hot","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(约355mL) / 热 / 意式坚果拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["manner_oat_latte","manner","chain_coffee","Manner Coffee","燕麦拿铁","Oat Milk Latte",["manner燕麦拿铁"],"ymnt|mannerymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["manner_oat_latte_large_hot_blend_2shot","大杯",355,"hot","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 双份浓缩 + 燕麦奶",null,null,null,"大杯燕麦拿铁采用 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_oat_latte_large_iced_blend_2shot","大杯",355,"iced","意式坚果拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 双份浓缩 + 燕麦奶",null,null,null,"大杯冰燕麦拿铁采用 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_oat_latte_decaf_2shot","大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["manner_oat_latte_large_iced_decaf_2shot","大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯冰燕麦拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["manner_mocha","manner","chain_coffee","Manner Coffee","摩卡咖啡","Mocha",["manner摩卡","热摩卡"],"mkkf|mannermk|rmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["manner_mocha_large_hot_blend_2shot","大杯",355,"hot","意式坚果拼配",0,2,162,[132,196],"estimated",4,0,"大杯(355mL) / 热 / 双份浓缩 + 可可粉/酱",null,null,null,"双份意式浓缩（150 mg）+ 可可摩卡基底（12 mg）= 162 mg（区间 132–196 mg）",null,null],["manner_mocha_auto_iced_std","大杯",355,"iced","意式坚果拼配",0,2,162,[132,196],"estimated",4,0,"大杯(约355mL) / 冰 / 意式坚果拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["manner_osmanthus_longjing_latte","manner","chain_coffee","Manner Coffee","桂花龙井拿铁（季节限定茶咖）","Osmanthus Longjing Tea Latte",["桂花龙井","龙井拿铁"],"ghljntjjxdck|ghlj|ljnt","tea_coffee",["espresso","tea"],1,"seasonal","2026-12-01",[["manner_osmanthus_longjing_large_iced","大杯",355,"iced","意式拼配 + 龙井绿茶底",0,2,185,[149,226],"estimated",4,0,"大杯(355mL) / 冰 / 双份意式浓缩 + 龙井绿茶萃取基底",null,null,null,"大杯含双份意式浓缩（150 mg）叠加龙井绿茶基底（35 mg），合计估算 185 mg（区间 149–226 mg）",null,null],["manner_osmanthus_longjing_latte_auto_hot_std","大杯",355,"hot","意式拼配 + 龙井绿茶底",0,2,185,[149,226],"estimated",4,0,"大杯(约355mL) / 热 / 意式拼配 + 龙井绿茶底",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 185 mg（区间 149–226 mg）",null,null]]],["manner_dirty","manner","chain_coffee","Manner Coffee","Dirty（污咖啡）","Dirty Coffee",["manner dirty","冰博克dirty","污咖啡"],"dirtywkf|mannerdirty|bbkdirty|wkf|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["manner_dirty_small_iced_blend_2shot","小杯(200mL)",200,"iced","经典意式拼配（双份精萃）",0,2,130,[108,152],"estimated",4,0,"小杯(约200mL) / 冰奶底热浓缩分层 / 双份精萃",null,null,null,"Manner Dirty 采用双份精萃浓缩直萃入冰鲜奶（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["manner_dirty_small_iced_soe_2shot","小杯(200mL)",200,"iced","SOE单一产地（双份精萃）",0,2,130,[108,152],"estimated",4,0,"小杯(约200mL) / 冰 / SOE双份精萃",null,null,null,"SOE Dirty 采用双份精萃浓缩（130 mg，区间 108–152 mg）",null,null]]],["manner_espresso","manner","chain_coffee","Manner Coffee","意式浓缩 Espresso","Double Espresso",["manner浓缩","espresso"],"ysnsespresso|mannerns|espresso","classic_black",["espresso"],0,"on_sale","2026-12-01",[["manner_espresso_double_hot_2shot","双份(约60mL)",60,"hot","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"标准双份浓缩出品",null,null,null,"双份意式浓缩估算 150 mg（区间 124–176 mg）",null,null],["manner_espresso_auto_iced_std","双份(约60mL)",60,"iced","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"双份(约60mL)(约60mL) / 冰 / 经典意式拼配",null,null,null,"双份(约60mL)冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["manner_cappuccino","manner","chain_coffee","Manner Coffee","卡布奇诺","Cappuccino",["manner卡布"],"kbqn|mannerkb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["manner_cappuccino_small_hot_1shot","小杯",237,"hot","经典意式拼配",0,1,75,[62,88],"estimated",4,0,"小杯(237mL) / 热 / 1份浓缩",null,null,null,"小杯卡布奇诺含 1 份浓缩（75 mg，区间 62–88 mg）",null,null],["manner_cappuccino_large_hot_2shot","大杯",355,"hot","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 2份浓缩",null,null,null,"大杯卡布奇诺含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["manner_osmanthus_latte","manner","chain_coffee","Manner Coffee","桂花拿铁","Osmanthus Latte",["桂花燕麦拿铁","manner桂花拿铁"],"ghnt|ghymnt|mannerghnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["manner_osmanthus_latte_large_hot_2shot","大杯",355,"hot","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 热 / 双份浓缩 + 桂花风味（无茶底）",null,null,null,"经典桂花拿铁不含茶叶，由 2 份浓缩提供 150 mg（区间 124–176 mg）",null,null],["manner_osmanthus_latte_large_iced_2shot","大杯",355,"iced","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 双份浓缩 + 桂花风味",null,null,null,"大杯冰桂花拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_osmanthus_latte_decaf_2shot","大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["manner_osmanthus_latte_large_iced_decaf_2shot","大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯冰桂花拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["manner_orange_americano","manner","chain_coffee","Manner Coffee","清橙美式","Fresh Orange Americano",["manner橙C美式","鲜橙美式"],"qcms|mannerccms|xcms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["manner_orange_americano_large_iced_2shot","大杯",355,"iced","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 橙汁 + 双份意式浓缩",null,null,null,"清橙美式标配 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_orange_americano_auto_hot_std","大杯",355,"hot","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(约355mL) / 热 / 经典意式拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["manner_coconut_latte","manner","chain_coffee","Manner Coffee","生椰拿铁","Coconut Latte",["manner生椰"],"synt|mannersy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["manner_coconut_latte_large_iced_2shot","大杯",355,"iced","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(355mL) / 冰 / 生椰乳 + 双份浓缩",null,null,null,"大杯生椰拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["manner_coconut_latte_auto_hot_std","大杯",355,"hot","经典意式拼配",0,2,150,[124,176],"estimated",4,0,"大杯(约355mL) / 热 / 经典意式拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null],["manner_coconut_latte_decaf_2shot","大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["manner_coconut_latte_large_hot_decaf_2shot","大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",4,0,"大杯(约355mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"大杯热生椰拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["manner_matcha_latte","manner","chain_coffee","Manner Coffee","抹茶拿铁","Matcha Latte",["manner抹茶","抹茶燕麦拿铁"],"mcnt|mannermc|mcymnt","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["manner_matcha_latte_large_hot","大杯",355,"hot","宇治风味纯抹茶粉（无咖啡液）",0,null,90,[72,108],"estimated",4,0,"大杯(355mL) / 热 / 约3g纯抹茶粉 + 牛奶",null,null,null,"含约 3g 纯抹茶粉（3 × 30 mg = 90 mg，区间 72–108 mg）",null,null],["manner_matcha_latte_auto_iced_std","大杯",355,"iced","宇治风味纯抹茶粉（无咖啡液）",0,null,79,[63,95],"estimated",4,0,"大杯(约355mL) / 冰 / 宇治风味纯抹茶粉（无咖啡液）",null,null,null,"大杯冰饮按茶底/抹茶实际投料比例估算 79 mg（区间 63–95 mg）",null,null]]],["luckycup_americano","luckycup","chain_coffee","幸运咖","经典美式","Classic Americano",["幸运咖美式","冰美式"],"jdms|xykms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["luckycup_americano_large_iced_blend_2shot","大杯",480,"iced","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 冰 / 标准双份浓缩",null,null,null,"幸运咖大杯经典美式采用标准双份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_americano_large_hot_blend_2shot","大杯",480,"hot","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 热 / 标准双份浓缩",null,null,null,"幸运咖大杯热美式采用标准双份浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckycup_latte","luckycup","chain_coffee","幸运咖","经典拿铁","Classic Latte",["幸运咖拿铁"],"jdnt|xyknt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckycup_latte_large_iced_blend_2shot","大杯",480,"iced","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 冰 / 标准双份浓缩",null,null,null,"大杯经典拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_latte_large_hot_blend_2shot","大杯",480,"hot","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 热 / 标准双份浓缩",null,null,null,"大杯热拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckycup_coconut_latte","luckycup","chain_coffee","幸运咖","椰椰拿铁","Coconut Latte",["生椰拿铁","幸运咖椰椰"],"yynt|synt|xykyy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["luckycup_coconut_latte_large_iced_blend_2shot","大杯",480,"iced","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 冰 / 双份浓缩 + 椰乳",null,null,null,"椰椰拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_coconut_latte_auto_hot_std","大杯",480,"hot","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 热 / 阿拉比卡意式拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["luckycup_thick_milk_latte","luckycup","chain_coffee","幸运咖","招牌厚乳拿铁","Thick Milk Latte",["厚乳拿铁"],"zphrnt|hrnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckycup_thick_latte_large_hot_blend_2shot","大杯",480,"hot","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 热 / 双份浓缩 + 厚乳",null,null,null,"招牌厚乳拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_thick_latte_large_iced_blend_2shot","大杯",480,"iced","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 冰 / 双份浓缩 + 厚乳",null,null,null,"冰招牌厚乳拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null]]],["luckycup_lemon_americano","luckycup","chain_coffee","幸运咖","柠C美式","Lemon C Americano",["柠檬美式","摇摇冰椰美式"],"ncms|nmms|yybyms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckycup_lemon_americano_large_iced_blend_2shot","大杯",480,"iced","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 冰 / 双份浓缩 + 柠檬汁风味基底",null,null,null,"柠C美式采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_lemon_americano_auto_hot_std","大杯",480,"hot","阿拉比卡意式拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约480mL) / 热 / 阿拉比卡意式拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["luckycup_mocha","luckycup","chain_coffee","幸运咖","摩卡咖啡","Mocha",["幸运咖摩卡"],"mkkf|xykmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["luckycup_mocha_large_hot_blend_2shot","大杯",480,"hot","阿拉比卡意式拼配",0,2,162,[132,196],"estimated",5,0,"大杯(约480mL) / 热 / 双份浓缩 + 巧克力摩卡酱",null,null,null,"双份浓缩（150 mg）+ 摩卡可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["luckycup_mocha_auto_iced_std","大杯",480,"iced","阿拉比卡意式拼配",0,2,162,[132,196],"estimated",5,0,"大杯(约480mL) / 冰 / 阿拉比卡意式拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["luckycup_green_grape_coffee","luckycup","chain_coffee","幸运咖","青提冰萃咖（季节果咖）","Green Grape Iced Coffee",["青提美式","荔枝冰萃咖"],"qtbckjjgk|qtms|lzbck","fruit_sparkling",["espresso"],1,"seasonal","2026-12-01",[["luckycup_green_grape_large_iced","大杯",500,"iced","现磨双份意式冰萃基底",0,2,150,[124,176],"estimated",5,0,"大杯(约500mL) / 冰 / 青提风味果浆 + 双份浓缩咖啡液",null,null,null,"果咖系列按标准双份意式浓缩基底计算（150 mg，区间 124–176 mg）",null,null]]],["luckycup_yuanyang_latte","luckycup","chain_coffee","幸运咖","港式鸳鸯拿铁","Yuanyang Tea Coffee Latte",["鸳鸯咖啡","茶咖"],"gsyynt|yykf|ck","tea_coffee",["espresso","tea"],0,"on_sale","2026-12-01",[["luckycup_yuanyang_large_iced","大杯",500,"iced","红茶汤 + 双份意式浓缩",0,2,192,[154,234],"estimated",5,0,"大杯(约500mL) / 冰 / 双份意式浓缩 + 约150mL浓红茶底",null,null,null,"双份意式浓缩（150 mg）叠加红茶茶底（42 mg），复合咖啡因估算 192 mg（区间 154–234 mg）",null,null],["luckycup_yuanyang_latte_auto_hot_std","大杯",500,"hot","红茶汤 + 双份意式浓缩",0,2,192,[154,234],"estimated",5,0,"大杯(约500mL) / 热 / 红茶汤 + 双份意式浓缩",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 192 mg（区间 154–234 mg）",null,null]]],["luckycup_extra_americano","luckycup","chain_coffee","幸运咖","加浓美式","Extra Americano",["幸运咖加浓美式"],"jnms|xykjnms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["luckycup_extra_americano_large_iced_3shot","大杯",500,"iced","阿拉比卡深烘拼配",0,3,225,[186,264],"estimated",5,0,"大杯(约500mL) / 冰 / 3份浓缩",null,null,null,"加浓美式含 3 份浓缩（225 mg，区间 186–264 mg）",null,null],["luckycup_extra_americano_auto_hot_std","大杯",500,"hot","阿拉比卡深烘拼配",0,3,225,[186,264],"estimated",5,0,"大杯(约500mL) / 热 / 阿拉比卡深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 225 mg（区间 186–264 mg）",null,null]]],["luckycup_strawberry_latte","luckycup","chain_coffee","幸运咖","草莓拿铁","Strawberry Flavored Latte",["幸运咖草莓拿铁"],"cmnt|xykcmnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckycup_strawberry_latte_large_iced_2shot","大杯",500,"iced","阿拉比卡深烘拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约500mL) / 冰 / 草莓果酱牛奶 + 双份浓缩",null,null,null,"大杯草莓拿铁采用 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_strawberry_latte_auto_hot_std","大杯",500,"hot","阿拉比卡深烘拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约500mL) / 热 / 阿拉比卡深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["luckycup_grapefruit_americano","luckycup","chain_coffee","幸运咖","红西柚美式","Grapefruit Americano",["幸运咖西柚美式"],"hxyms|xykxyms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["luckycup_grapefruit_americano_large_iced_2shot","大杯",500,"iced","阿拉比卡深烘拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约500mL) / 冰 / 西柚果味 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["luckycup_grapefruit_americano_auto_hot_std","大杯",500,"hot","阿拉比卡深烘拼配",0,2,150,[124,176],"estimated",5,0,"大杯(约500mL) / 热 / 阿拉比卡深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["luckycup_cappuccino","luckycup","chain_coffee","幸运咖","卡布奇诺","Cappuccino",["幸运咖卡布"],"kbqn|xykkb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["luckycup_cappuccino_large_hot_2shot","大杯",480,"hot","阿拉比卡深烘拼配",0,2,150,[124,176],"estimated",5,0,"大杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["nowwa_dark_americano","nowwa","chain_coffee","挪瓦咖啡","深烘美式","Dark Roast Americano",["挪瓦美式","冰美式"],"shms|nwms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["nowwa_americano_large_iced_dark_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 标准双份浓缩",null,null,null,"挪瓦大杯深烘美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_americano_large_hot_dark_2shot","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / 标准双份浓缩",null,null,null,"挪瓦大杯热深烘美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["nowwa_zero_fat_latte","nowwa","chain_coffee","挪瓦咖啡","0脂拿铁","Zero Fat Skim Latte",["零脂拿铁","脱脂拿铁","控卡拿铁"],"0znt|lznt|tznt|kknt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["nowwa_zerofat_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 双份浓缩 + 0脂牛奶",null,null,null,"0脂拿铁仅替换脱脂乳基底，仍含标准双份浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_zerofat_latte_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / 双份浓缩 + 0脂牛奶",null,null,null,"热0脂拿铁含标准双份浓缩（150 mg，区间 124–176 mg）",null,null]]],["nowwa_coconut_latte","nowwa","chain_coffee","挪瓦咖啡","生椰拿铁","Coconut Latte",["控糖生椰拿铁","挪瓦生椰"],"synt|ktsynt|nwsy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["nowwa_coconut_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 双份浓缩 + 生椰乳",null,null,null,"挪瓦大杯生椰拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_coconut_latte_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_a2_latte","nowwa","chain_coffee","挪瓦咖啡","0乳糖A2拿铁","Lactose-Free A2 Milk Latte",["A2拿铁","零乳糖拿铁"],"0rta2nt|a2nt|lrtnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["nowwa_a2_latte_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 双份浓缩 + A2牛乳",null,null,null,"0乳糖A2拿铁采用双份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_a2_latte_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_orange_americano","nowwa","chain_coffee","挪瓦咖啡","橙C美式","Orange C Americano",["挪瓦橙c"],"ccms|nwcc","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["nowwa_orange_americano_large_iced_blend_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 双份浓缩 + 橙汁",null,null,null,"橙C美式采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_orange_americano_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_cocoa_mocha","nowwa","chain_coffee","挪瓦咖啡","可可摩卡拿铁","Cocoa Mocha Latte",["挪瓦摩卡","可可拿铁"],"kkmknt|nwmk|kknt","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["nowwa_mocha_large_hot_blend_2shot","大杯",480,"hot","IIAC金奖深烘拼配",0,2,162,[132,196],"estimated",6,0,"大杯(约480mL) / 热 / 双份浓缩 + 可可酱",null,null,null,"双份浓缩（150 mg）+ 可可摩卡酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["nowwa_cocoa_mocha_auto_iced_std","大杯",480,"iced","IIAC金奖深烘拼配",0,2,162,[132,196],"estimated",6,0,"大杯(约480mL) / 冰 / IIAC金奖深烘拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["nowwa_kale_mega_americano","nowwa","chain_coffee","挪瓦咖啡","超级果蔬羽衣甘蓝奇亚籽吨吨桶美式（季节款）","Super Kale Chia Seed Mega Bucket Americano",["果蔬咖","羽衣甘蓝美式","吨吨桶"],"cjgsyyglqyzddtmsjjk|gsk|yyglms|ddt","fruit_sparkling",["espresso"],1,"seasonal","2026-12-01",[["nowwa_kale_mega_bucket_iced","吨吨桶(约750mL)",750,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"750mL吨吨桶 / 冰 / 标准双份意式浓缩 + 羽衣甘蓝果蔬冰水（不随杯身容量放大）",null,null,null,"大容量果蔬吨吨桶美式以果蔬汁与冰水填充容量，常规标配仍为 2 份意式浓缩（150 mg，区间 124–176 mg；若门店额外加浓可按份数调整）",null,null]]],["nowwa_coconut_americano","nowwa","chain_coffee","挪瓦咖啡","生椰水美式","Coconut Water Americano",["挪瓦椰青美式","清爽椰水美式"],"sysms|nwyqms|qsysms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["nowwa_coconut_americano_large_iced_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 椰子水 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_coconut_americano_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_grapefruit_americano","nowwa","chain_coffee","挪瓦咖啡","西柚C轻盈美式","Grapefruit Light Americano",["挪瓦西柚美式"],"xycqyms|nwxyms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["nowwa_grapefruit_americano_large_iced_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 西柚汁 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_grapefruit_americano_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_cheese_latte","nowwa","chain_coffee","挪瓦咖啡","半熟芝士拿铁","Half-Baked Cheese Latte",["挪瓦芝士拿铁","生酪拿铁"],"bszsnt|nwzsnt|slnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["nowwa_cheese_latte_large_iced_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 半熟芝士乳 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_cheese_latte_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_oat_latte","nowwa","chain_coffee","挪瓦咖啡","轻盈燕麦拿铁","Light Oat Latte",["挪瓦燕麦拿铁"],"qyymnt|nwymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["nowwa_oat_latte_large_iced_2shot","大杯",480,"iced","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 冰 / 0乳糖燕麦奶 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["nowwa_oat_latte_auto_hot_std","大杯",480,"hot","IIAC金奖深烘拼配",0,2,150,[124,176],"estimated",6,0,"大杯(约480mL) / 热 / IIAC金奖深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nowwa_earl_grey_latte","nowwa","chain_coffee","挪瓦咖啡","伯爵红茶拿铁咖啡","Earl Grey Tea Coffee Latte",["挪瓦伯爵茶咖"],"bjhcntkf|nwbjck","tea_coffee",["espresso","tea"],0,"on_sale","2026-12-01",[["nowwa_earl_grey_latte_large_iced","大杯",480,"iced","意式浓缩 + 伯爵红茶底",0,2,192,[154,234],"estimated",6,0,"大杯(约480mL) / 冰 / 双份浓缩 + 伯爵红茶基底",null,null,null,"双份浓缩（150 mg）叠加伯爵红茶底（42 mg），估算 192 mg（区间 154–234 mg）",null,null],["nowwa_earl_grey_latte_auto_hot_std","大杯",480,"hot","意式浓缩 + 伯爵红茶底",0,2,192,[154,234],"estimated",6,0,"大杯(约480mL) / 热 / 意式浓缩 + 伯爵红茶底",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 192 mg（区间 154–234 mg）",null,null]]],["costa_americano","costa","chain_coffee","Costa","美式咖啡","Americano",["costa美式","冰美式","咖世家美式"],"mskf|costams|bms|ksjms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["costa_americano_primo_hot_mocha_italia_2shot","小杯 Primo",300,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"小杯 Primo(约300mL) / 热 / 2 份摩卡意大利浓缩",null,null,null,"COSTA 摩卡意大利拼配含一定比例罗布斯塔豆，小杯 2 份浓缩估算 2 × 88 mg = 176 mg（区间 150–210 mg）",null,null],["costa_americano_medio_iced_mocha_italia_3shot","中杯 Medio",450,"iced","摩卡意大利拼配",0,3,264,[225,315],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 3 份摩卡意大利浓缩",null,null,null,"中杯美式含 3 份摩卡意大利浓缩（3 × 88 mg = 264 mg，区间 225–315 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，COSTA在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["costa_americano_massimo_iced_mocha_italia_4shot","大杯 Massimo",600,"iced","摩卡意大利拼配",0,4,352,[300,420],"estimated",7,0,"大杯 Massimo(约600mL) / 冰 / 4 份摩卡意大利浓缩",null,null,null,"大杯 Massimo 美式含 4 份摩卡意大利浓缩（4 × 88 mg = 352 mg，区间 300–420 mg）",null,null],["costa_americano_decaf_2shot","小杯 Primo",300,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"小杯 Primo / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["costa_americano_medium_iced_decaf_3shot","中杯 Medio",450,"iced","低因意式浓缩豆 (Decaf)",1,3,18,[9,36],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 低因意式浓缩豆 (Decaf)（3份浓缩）",null,null,null,"中杯 Medio冰美式咖啡切换「低因意式浓缩豆 (Decaf)」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null],["costa_americano_xl_iced_decaf_4shot","大杯 Massimo",600,"iced","低因意式浓缩豆 (Decaf)",1,4,24,[12,48],"estimated",7,0,"大杯 Massimo(约600mL) / 冰 / 低因意式浓缩豆 (Decaf)（4份浓缩）",null,null,null,"大杯 Massimo冰美式咖啡切换「低因意式浓缩豆 (Decaf)」（4 × 6 mg = 24 mg，区间 12–48 mg）",null,null]]],["costa_latte","costa","chain_coffee","Costa","拿铁","Caffè Latte",["costa拿铁","咖世家拿铁"],"nt|costant|ksjnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["costa_latte_primo_hot_mocha_italia_1shot","小杯 Primo",300,"hot","摩卡意大利拼配",0,1,88,[75,105],"estimated",7,0,"小杯 Primo(约300mL) / 热 / 1 份摩卡意大利浓缩",null,null,null,"小杯拿铁含 1 份摩卡意大利浓缩（88 mg，区间 75–105 mg）",null,null],["costa_latte_medio_iced_mocha_italia_2shot","中杯 Medio",450,"iced","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 2 份摩卡意大利浓缩",null,null,null,"中杯拿铁含 2 份摩卡意大利浓缩（2 × 88 mg = 176 mg，区间 150–210 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，COSTA在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["costa_latte_massimo_hot_mocha_italia_3shot","大杯 Massimo",600,"hot","摩卡意大利拼配",0,3,264,[225,315],"estimated",7,0,"大杯 Massimo(约600mL) / 热 / 3 份摩卡意大利浓缩",null,null,null,"大杯拿铁含 3 份摩卡意大利浓缩（3 × 88 mg = 264 mg，区间 225–315 mg）",null,null],["costa_latte_decaf_1shot","小杯 Primo",300,"hot","低因意式浓缩豆 (Decaf)",1,1,6,[3,12],"estimated",7,0,"小杯 Primo / 切换 1 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 1 份低因浓缩残留咖啡因估算（1 × 6 mg = 6 mg，区间 3–12 mg；低因不等于 0 mg）",null,null],["costa_latte_medium_iced_decaf_2shot","中杯 Medio",450,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"中杯 Medio冰拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["costa_latte_xl_hot_decaf_3shot","大杯 Massimo",600,"hot","低因意式浓缩豆 (Decaf)",1,3,18,[9,36],"estimated",7,0,"大杯 Massimo(约600mL) / 热 / 低因意式浓缩豆 (Decaf)（3份浓缩）",null,null,null,"大杯 Massimo热拿铁切换「低因意式浓缩豆 (Decaf)」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null]]],["costa_vanilla_latte","costa","chain_coffee","Costa","香草拿铁","Vanilla Latte",["costa香草拿铁"],"xcnt|costaxcnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["costa_vanilla_latte_massimo_hot_tested","大杯 Massimo",600,"hot","摩卡意大利拼配",0,null,363,null,"tested",8,1,"大杯热饮样品（约600g净重）/ 2019年《消费者报道》第三方实验室历史抽样",605,"mg/kg",600,"报告同时给出实测浓度 605 mg/kg 与约 600g 单杯规格，换算 605 × 0.600 = 363 mg/杯（历史抽样批次参考）",null,null],["costa_vanilla_latte_medio_hot_mocha_italia_2shot","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio(约450mL) / 热 / 2 份摩卡意大利浓缩",null,null,null,"中杯香草拿铁按 2 份摩卡意大利浓缩估算为 176 mg（区间 150–210 mg）",null,null]]],["costa_corto_flat_white","costa","chain_coffee","Costa","醇艺白","Flat White",["costa澳白","馥芮白","flat white"],"cyb|costab|frb|flatwhite","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["costa_flat_white_primo_hot_ristretto_2shot","小杯 Primo",300,"hot","双份精萃浓缩 Cortissimo",0,2,130,[108,152],"estimated",7,0,"小杯(约300mL) / 热 / 双份精萃短萃",null,null,null,"醇艺白采用双份精萃浓缩（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["costa_corto_flat_white_auto_iced_std","小杯 Primo",300,"iced","双份精萃浓缩 Cortissimo",0,2,130,[108,152],"estimated",7,0,"小杯 Primo(约300mL) / 冰 / 双份精萃浓缩 Cortissimo",null,null,null,"小杯 Primo冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["costa_mocha","costa","chain_coffee","Costa","摩卡","Caffè Mocha",["costa摩卡"],"mk|costamk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["costa_mocha_medio_hot_mocha_italia_2shot","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,188,[158,230],"estimated",7,0,"中杯 Medio / 热 / 2 份摩卡意大利浓缩 + 可可粉酱",null,null,null,"2 份摩卡意大利浓缩（176 mg）+ 可可配料（12 mg）= 188 mg（区间 158–230 mg）",null,null],["costa_mocha_auto_iced_std","中杯 Medio",450,"iced","摩卡意大利拼配",0,2,188,[158,230],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 摩卡意大利拼配",null,null,null,"中杯 Medio冰饮与同规格采用相同浓缩基底，估算 188 mg（区间 158–230 mg）",null,null]]],["costa_cold_brew","costa","chain_coffee","Costa","冷萃黑咖啡","Cold Brew Coffee",["costa冷萃"],"lchkf|costalc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["costa_cold_brew_medio_iced","中杯 Medio",450,"cold_brew","低温慢萃纯阿拉比卡定制拼配",0,null,174,[134,218],"estimated",7,0,"中杯 Medio(约450mL) / 20小时低温慢萃加冰（去冰净液约 280mL）",null,null,null,"中杯扣除标准冰量后约含 280mL 冷萃净液（2.8 × 62 mg = 174 mg，宽幅区间 134–218 mg）",null,null]]],["costa_cappuccino","costa","chain_coffee","Costa","卡布奇诺","Cappuccino",["costa卡布","咖世家卡布奇诺"],"kbqn|costakb|ksjkbqn","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["costa_cappuccino_primo_hot_1shot","小杯 Primo",300,"hot","摩卡意大利拼配",0,1,88,[75,105],"estimated",7,0,"小杯 Primo / 热 / 1份摩卡意大利浓缩",null,null,null,"小杯含 1 份摩卡意大利浓缩（88 mg，区间 75–105 mg）",null,null],["costa_cappuccino_medio_hot_2shot","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio / 热 / 2份摩卡意大利浓缩",null,null,null,"中杯含 2 份摩卡意大利浓缩（176 mg，区间 150–210 mg）",null,null],["costa_cappuccino_massimo_hot_3shot","大杯 Massimo",600,"hot","摩卡意大利拼配",0,3,264,[225,315],"estimated",7,0,"大杯 Massimo / 热 / 3份摩卡意大利浓缩",null,null,null,"大杯含 3 份摩卡意大利浓缩（264 mg，区间 225–315 mg）",null,null]]],["costa_caramel_latte","costa","chain_coffee","Costa","焦糖拿铁","Caramel Latte",["烤焦糖拿铁","costa焦糖拿铁"],"jtnt|kjtnt|costajtnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["costa_caramel_latte_medio_hot_2shot","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio / 热 / 2份摩卡意大利浓缩",null,null,null,"含 2 份摩卡意大利浓缩（176 mg，区间 150–210 mg）",null,null],["costa_caramel_latte_auto_iced_std","中杯 Medio",450,"iced","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 摩卡意大利拼配",null,null,null,"中杯 Medio冰饮与同规格采用相同浓缩基底，估算 176 mg（区间 150–210 mg）",null,null],["costa_caramel_latte_decaf_2shot","中杯 Medio",450,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["costa_caramel_latte_medium_iced_decaf_2shot","中杯 Medio",450,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio(约450mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"中杯 Medio冰焦糖拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["costa_oat_latte","costa","chain_coffee","Costa","燕麦拿铁","Oat Latte",["costa燕麦拿铁"],"ymnt|costaymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["costa_oat_latte_medio_iced_2shot","中杯 Medio",450,"iced","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio / 冰 / 2份摩卡意大利浓缩 + 燕麦奶",null,null,null,"含 2 份摩卡意大利浓缩（176 mg，区间 150–210 mg）",null,null],["costa_oat_latte_auto_hot_std","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio(约450mL) / 热 / 摩卡意大利拼配",null,null,null,"中杯 Medio热饮与同规格采用相同浓缩基底，估算 176 mg（区间 150–210 mg）",null,null],["costa_oat_latte_decaf_2shot","中杯 Medio",450,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["costa_oat_latte_medium_hot_decaf_2shot","中杯 Medio",450,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio(约450mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"中杯 Medio热燕麦拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["costa_coconut_latte","costa","chain_coffee","Costa","生椰拿铁","Coconut Latte",["costa生椰拿铁"],"synt|costasynt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["costa_coconut_latte_medio_iced_2shot","中杯 Medio",450,"iced","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio / 冰 / 2份摩卡意大利浓缩 + 生椰乳",null,null,null,"含 2 份摩卡意大利浓缩（176 mg，区间 150–210 mg）",null,null],["costa_coconut_latte_auto_hot_std","中杯 Medio",450,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"中杯 Medio(约450mL) / 热 / 摩卡意大利拼配",null,null,null,"中杯 Medio热饮与同规格采用相同浓缩基底，估算 176 mg（区间 150–210 mg）",null,null],["costa_coconut_latte_decaf_2shot","中杯 Medio",450,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["costa_coconut_latte_medium_hot_decaf_2shot","中杯 Medio",450,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",7,0,"中杯 Medio(约450mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"中杯 Medio热生椰拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["costa_espresso","costa","chain_coffee","Costa","意式浓缩 Espresso","Espresso Doppio",["costa浓缩"],"ysnsespresso|costans","classic_black",["espresso"],0,"on_sale","2026-12-01",[["costa_espresso_doppio_hot_2shot","双份 Doppio",60,"hot","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"双份摩卡意大利浓缩",null,null,null,"双份含罗布斯塔拼配浓缩（176 mg，区间 150–210 mg）",null,null],["costa_espresso_auto_iced_std","双份 Doppio",60,"iced","摩卡意大利拼配",0,2,176,[150,210],"estimated",7,0,"双份 Doppio(约60mL) / 冰 / 摩卡意大利拼配",null,null,null,"双份 Doppio冰饮与同规格采用相同浓缩基底，估算 176 mg（区间 150–210 mg）",null,null]]],["tims_brewed_coffee","tims","chain_coffee","Tims 天好咖啡","鲜萃黑咖","Original Blend Brewed Coffee",["农夫鲜萃","鲜萃咖啡","滴滤黑咖","daily brew"],"xchk|nfxc|xckf|dlhk|dailybrew","classic_black",["drip_brew"],0,"on_sale","2026-12-01",[["tims_brewed_regular_hot_arabica","标准杯(约300mL)",300,"hot","100%阿拉比卡滴滤豆",0,null,135,[108,165],"estimated",9,0,"标准杯热饮(约300mL纯滴滤黑咖液，无冰稀释)",null,null,null,"整杯为纯滴滤鲜萃咖啡液（3 × 45 mg/100mL = 135 mg，区间 108–165 mg；滴滤液不同于意式浓缩兑水）",null,null],["tims_brewed_large_hot_arabica","大杯(约420mL)",420,"hot","100%阿拉比卡滴滤豆",0,null,189,[151,231],"estimated",9,0,"大杯热饮(约420mL纯滴滤黑咖液，无冰稀释)",null,null,null,"整杯为 420mL 纯滴滤鲜萃咖啡液（4.2 × 45 mg/100mL = 189 mg，区间 151–231 mg）",null,null],["tims_brewed_large_iced_arabica","大杯",473,"iced","100%阿拉比卡滴滤豆",0,null,126,[101,154],"estimated",9,0,"大杯(约473mL) / 急冷冰鲜萃（扣除冰量后纯滴滤净液约 280mL）",null,null,null,"大杯冰鲜萃扣除冰块后约含 280mL 纯滴滤液（2.8 × 45 mg = 126 mg，区间 101–154 mg）",null,null]]],["tims_americano","tims","chain_coffee","Tims 天好咖啡","经典美式","Americano",["tims美式","冰美式"],"jdms|timsms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["tims_americano_regular_iced_blend_2shot","标准杯",400,"iced","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"标准杯 / 冰 / 双份意式浓缩",null,null,null,"Tims 标准杯美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，Tims在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["tims_americano_regular_hot_blend_2shot","标准杯",400,"hot","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"标准杯 / 热 / 双份意式浓缩",null,null,null,"Tims 标准杯热美式采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["tims_latte","tims","chain_coffee","Tims 天好咖啡","经典拿铁","Caffè Latte",["tims拿铁"],"jdnt|timsnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["tims_latte_regular_iced_blend_2shot","标准杯",400,"iced","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"标准杯 / 冰 / 双份意式浓缩 + 牛奶",null,null,null,"标准杯冰拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，Tims在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["tims_latte_regular_hot_blend_2shot","标准杯",400,"hot","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"标准杯 / 热 / 双份意式浓缩 + 牛奶",null,null,null,"标准杯热拿铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["tims_coconut_naitie","tims","chain_coffee","Tims 天好咖啡","生椰奶铁","Coconut Milk Coffee",["tims生椰","生椰拿铁"],"synt|timssy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["tims_coconut_naitie_large_iced_blend_2shot","大杯",480,"iced","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"大杯 / 冰 / 双份意式浓缩 + 生椰乳",null,null,null,"生椰奶铁采用 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["tims_coconut_naitie_auto_hot_std","大杯",480,"hot","意式浓缩拼配",0,2,150,[124,176],"estimated",9,0,"大杯(约480mL) / 热 / 意式浓缩拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["tims_mocha","tims","chain_coffee","Tims 天好咖啡","浓醇摩卡","Mocha",["tims摩卡"],"ncmk|timsmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["tims_mocha_regular_hot_blend_2shot","标准杯",400,"hot","意式浓缩拼配",0,2,162,[132,196],"estimated",9,0,"标准杯 / 热 / 双份浓缩 + 摩卡可可酱",null,null,null,"双份浓缩（150 mg）+ 摩卡可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["tims_mocha_auto_iced_std","标准杯",400,"iced","意式浓缩拼配",0,2,162,[132,196],"estimated",9,0,"标准杯(约400mL) / 冰 / 意式浓缩拼配",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["tims_coconut_cold_brew","tims","chain_coffee","Tims 天好咖啡","生椰冷萃","Coconut Cold Brew",["tims冷萃"],"sylc|timslc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["tims_coconut_cold_brew_large_iced","大杯",473,"cold_brew","16小时慢萃冷萃豆",0,null,124,[96,156],"estimated",9,0,"大杯(约473mL) / 冷萃加冰及生椰乳（冷萃净液约 200mL）",null,null,null,"生椰冷萃由约 200mL 慢萃冷萃净液搭配生椰乳与冰块调制（2 × 62 mg = 124 mg，区间 96–156 mg）",null,null]]],["tims_double_double_brewed","tims","chain_coffee","Tims 天好咖啡","经典农夫鲜萃奶咖","Original Double Double Brewed Coffee",["双份奶糖鲜萃","double double","鲜萃拿铁"],"jdnfxcnk|sfntxc|doubledouble|xcnt","milk_coffee",["drip_brew"],0,"on_sale","2026-12-01",[["tims_double_double_regular_hot","中杯",355,"hot","100%阿拉比卡滴滤豆",0,null,131,[104,160],"estimated",9,0,"中杯(355mL) / 热 / 约290mL滴滤鲜萃液 + 双份奶与糖",null,null,null,"扣除双份奶量后约含 290mL 鲜萃滴滤液（2.9 × 45 mg = 131 mg，区间 104–160 mg）",null,null],["tims_double_double_brewed_auto_iced_std","中杯",355,"iced","100%阿拉比卡滴滤豆",0,null,131,[104,160],"estimated",9,0,"中杯(约355mL) / 冰 / 100%阿拉比卡滴滤豆",null,null,null,"中杯冰饮与同规格采用相同浓缩基底，估算 131 mg（区间 104–160 mg）",null,null]]],["tims_oat_naitie","tims","chain_coffee","Tims 天好咖啡","燕麦奶铁","Oat Milk Latte",["tims燕麦拿铁","天好燕麦奶铁"],"ymnt|timsymnt|thymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["tims_oat_naitie_large_iced_2shot","大杯",473,"iced","意式深烘拼配",0,2,150,[124,176],"estimated",9,0,"大杯 / 冰 / 燕麦奶 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["tims_oat_naitie_auto_hot_std","大杯",473,"hot","意式深烘拼配",0,2,150,[124,176],"estimated",9,0,"大杯(约473mL) / 热 / 意式深烘拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["tims_buffalo_milk_naitie","tims","chain_coffee","Tims 天好咖啡","水牛乳奶铁","Buffalo Milk Latte",["tims水牛乳拿铁"],"snrnt|timssnrnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["tims_buffalo_naitie_large_hot_2shot","大杯",473,"hot","意式深烘拼配",0,2,150,[124,176],"estimated",9,0,"大杯 / 热 / 水牛乳 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["tims_buffalo_milk_naitie_auto_iced_std","大杯",473,"iced","意式深烘拼配",0,2,150,[124,176],"estimated",9,0,"大杯(约473mL) / 冰 / 意式深烘拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["tims_orange_americano","tims","chain_coffee","Tims 天好咖啡","橙C冰萃美式","Orange C Americano",["tims橙C美式"],"ccbcms|timsccms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["tims_orange_americano_large_iced_2shot","大杯",473,"iced","意式深烘拼配",0,2,150,[124,176],"estimated",9,0,"大杯 / 冰 / 鲜橙汁 + 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["tims_pure_cold_brew","tims","chain_coffee","Tims 天好咖啡","纯粹冷萃黑咖","16H Pure Cold Brew",["tims冷萃"],"cclchk|timslc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["tims_pure_cold_brew_large_iced","大杯",473,"cold_brew","16小时慢萃冷萃豆",0,null,186,[144,234],"estimated",9,0,"大杯(473mL) / 去冰净液约 300mL",null,null,null,"16小时慢萃冷萃黑咖净液约 300mL（3 × 62 mg = 186 mg，区间 144–234 mg）",null,null]]],["tims_iced_capp","tims","chain_coffee","Tims 天好咖啡","经典天乐雪咖啡冰沙","Original Iced Capp",["天乐雪","iced capp","tims沙冰"],"jdtlxkfbs|tlx|icedcapp|timssb","specialty",["blended_base"],0,"on_sale","2026-12-01",[["tims_iced_capp_regular_blended","中杯",355,"blended","天乐雪咖啡冰沙基底",0,null,85,[65,110],"estimated",9,0,"中杯(355mL) / 咖啡沙冰基底调制",null,null,null,"天乐雪咖啡冰沙按 1 标准份沙冰咖啡液基底估算 85 mg（区间 65–110 mg）",null,null]]],["mccafe_naitie","mccafe","chain_coffee","麦咖啡","招牌奶铁","Signature Milk Coffee (Naitie)",["奶铁","浓香奶铁","麦咖啡奶铁"],"zpnt|nt|nxnt|mkfnt","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["mccafe_naitie_medium_hot_ristretto_2shot","中杯",360,"hot","M10拼配精萃浓缩",0,2,130,[108,152],"estimated",10,0,"中杯 / 热 / 标准双份精萃 Ristretto",null,null,null,"麦咖啡中杯奶铁采用 2 份精萃浓缩（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["mccafe_naitie_medium_iced_ristretto_2shot","中杯",360,"iced","M10拼配精萃浓缩",0,2,130,[108,152],"estimated",10,0,"中杯 / 冰 / 标准双份精萃 Ristretto",null,null,null,"中杯冰奶铁采用 2 份精萃浓缩（130 mg，区间 108–152 mg）",null,null],["mccafe_naitie_large_hot_ristretto_3shot","大杯",480,"hot","M10拼配精萃浓缩",0,3,195,[162,228],"estimated",10,0,"大杯 / 热 / 3 份精萃 Ristretto",null,null,null,"麦咖啡大杯奶铁按 3 份精萃浓缩计算（3 × 65 mg = 195 mg，区间 162–228 mg）",null,null],["mccafe_naitie_large_iced_ristretto_3shot","大杯",480,"iced","M10拼配精萃浓缩",0,3,195,[162,228],"estimated",10,0,"大杯 / 冰 / 3 份精萃 Ristretto",null,null,null,"大杯冰奶铁按 3 份精萃浓缩计算（195 mg，区间 162–228 mg）",null,null]]],["mccafe_oat_naitie","mccafe","chain_coffee","麦咖啡","燕麦奶铁","Oat Milk Naitie",["麦咖啡燕麦拿铁","生椰奶铁"],"ymnt|mkfymnt|synt","coconut_plant",["ristretto"],0,"on_sale","2026-12-01",[["mccafe_oat_naitie_medium_hot_ristretto_2shot","中杯",360,"hot","M10拼配精萃浓缩",0,2,130,[108,152],"estimated",10,0,"中杯 / 热 / 2 份精萃浓缩 + 燕麦奶",null,null,null,"中杯燕麦奶铁含 2 份精萃浓缩（130 mg，区间 108–152 mg）",null,null],["mccafe_oat_naitie_large_iced_ristretto_3shot","大杯",480,"iced","M10拼配精萃浓缩",0,3,195,[162,228],"estimated",10,0,"大杯 / 冰 / 3 份精萃浓缩 + 燕麦奶",null,null,null,"大杯冰燕麦奶铁含 3 份精萃浓缩（195 mg，区间 162–228 mg）",null,null]]],["mccafe_americano","mccafe","chain_coffee","麦咖啡","美式咖啡","Americano",["麦当劳美式","麦咖啡冰美式"],"mskf|mdlms|mkfbms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["mccafe_americano_medium_iced_blend_2shot","中杯",360,"iced","M10阿拉比卡拼配",0,2,150,[124,176],"estimated",10,0,"中杯 / 冰 / 2 份意式浓缩",null,null,null,"中杯美式含 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，麦当劳在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["mccafe_americano_large_iced_blend_3shot","大杯",480,"iced","M10阿拉比卡拼配",0,3,225,[186,264],"estimated",10,0,"大杯 / 冰 / 3 份意式浓缩",null,null,null,"大杯美式含 3 份浓缩（225 mg，区间 186–264 mg）",null,null],["mccafe_americano_auto_hot_std","中杯",360,"hot","M10阿拉比卡拼配",0,2,150,[124,176],"estimated",10,0,"中杯(约360mL) / 热 / M10阿拉比卡拼配",null,null,null,"中杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["mccafe_latte","mccafe","chain_coffee","麦咖啡","拿铁","Latte",["麦当劳拿铁"],"nt|mdlnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["mccafe_latte_medium_iced_blend_1shot","中杯",360,"iced","M10阿拉比卡拼配",0,1,75,[62,88],"estimated",10,0,"中杯 / 冰 / 1 份意式浓缩",null,null,null,"中杯传统拿铁含 1 份浓缩（75 mg，区间 62–88 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，麦当劳在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["mccafe_latte_large_hot_blend_2shot","大杯",480,"hot","M10阿拉比卡拼配",0,2,150,[124,176],"estimated",10,0,"大杯 / 热 / 2 份意式浓缩",null,null,null,"大杯传统拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["mccafe_mocha","mccafe","chain_coffee","麦咖啡","摩卡","Mocha",["麦咖啡摩卡"],"mk|mkfmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["mccafe_mocha_large_hot_blend_2shot","大杯",480,"hot","M10阿拉比卡拼配",0,2,162,[132,196],"estimated",10,0,"大杯 / 热 / 2 份浓缩 + 巧克力摩卡酱",null,null,null,"2 份浓缩（150 mg）+ 摩卡可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["mccafe_mocha_auto_iced_std","大杯",480,"iced","M10阿拉比卡拼配",0,2,162,[132,196],"estimated",10,0,"大杯(约480mL) / 冰 / M10阿拉比卡拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["mccafe_frappe_coffee","mccafe","chain_coffee","麦咖啡","摩卡雪冰（季节沙冰款）","Mocha Frappé",["咖啡雪冰"],"mkxbjjsbk|kfxb","mocha_cocoa",["blended_base","cocoa"],1,"seasonal","2026-12-01",[["mccafe_mocha_frappe_medium_blended","中杯",360,"blended","雪冰咖啡基底 + 可可摩卡酱",0,null,97,[73,130],"estimated",10,0,"中杯(约360mL) / 沙冰 / 咖啡雪冰基底 + 摩卡可可酱",null,null,null,"含雪冰咖啡基底（85 mg）叠加摩卡可可配料（12 mg），合计估算 97 mg（区间 73–130 mg）",null,null]]],["mccafe_coconut_naitie","mccafe","chain_coffee","麦咖啡","生椰奶铁","Coconut Milk Latte",["麦咖啡生椰拿铁","生椰奶铁"],"synt|mkfsynt","coconut_plant",["ristretto"],0,"on_sale","2026-12-01",[["mccafe_coconut_naitie_medium_iced_2shot","中杯",360,"iced","M10+金奖拼配（精萃）",0,2,130,[108,152],"estimated",10,0,"中杯 / 冰 / 双份精萃浓缩 + 生椰乳",null,null,null,"中杯生椰奶铁采用 2 份精萃浓缩（130 mg，区间 108–152 mg）",null,null],["mccafe_coconut_naitie_large_iced_3shot","大杯",480,"iced","M10+金奖拼配（精萃）",0,3,195,[162,228],"estimated",10,0,"大杯 / 冰 / 三份精萃浓缩 + 生椰乳",null,null,null,"大杯生椰奶铁升级 3 份精萃浓缩（195 mg，区间 162–228 mg）",null,null],["mccafe_coconut_naitie_auto_hot_std","中杯",360,"hot","M10+金奖拼配（精萃）",0,2,130,[108,152],"estimated",10,0,"中杯(约360mL) / 热 / M10+金奖豆（双份精萃）",null,null,null,"中杯热饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["mccafe_fresh_brewed_black","mccafe","chain_coffee","麦咖啡","鲜煮黑咖啡（早餐滴滤）","Freshly Brewed Coffee",["麦当劳鲜煮咖啡","早餐黑咖","铂金鲜煮咖啡"],"xzhkfzcdl|mdlxzkf|zchk|bjxzkf","classic_black",["drip_brew"],0,"on_sale","2026-12-01",[["mccafe_brewed_small_hot","小杯",240,"hot","100%阿拉比卡滴滤豆",0,null,108,[86,132],"estimated",10,0,"早餐小杯(约240mL) / 热滴滤纯液",null,null,null,"240mL 纯滴滤鲜煮咖啡液（2.4 × 45 mg = 108 mg，区间 86–132 mg）",null,null],["mccafe_brewed_medium_hot","中杯",350,"hot","100%阿拉比卡滴滤豆",0,null,158,[126,193],"estimated",10,0,"中杯(约350mL) / 热滴滤纯液",null,null,null,"350mL 纯滴滤鲜煮咖啡液（3.5 × 45 mg = 158 mg，区间 126–193 mg）",null,null],["mccafe_fresh_brewed_black_auto_iced_std","小杯",240,"iced","100%阿拉比卡滴滤豆",0,null,108,[86,132],"estimated",10,0,"小杯(约240mL) / 冰 / 100%阿拉比卡滴滤豆",null,null,null,"小杯冰饮与同规格采用相同浓缩基底，估算 108 mg（区间 86–132 mg）",null,null]]],["mccafe_wakeup_americano","mccafe","chain_coffee","麦咖啡","醒醒浓香美式","Extra Strong Americano",["麦咖啡特浓美式","加浓美式"],"xxnxms|mkftnms|jnms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["mccafe_wakeup_americano_large_iced_4shot","大杯",480,"iced","M10+金奖拼配",0,4,300,[248,352],"estimated",10,0,"大杯加浓款 / 冰 / 4份浓缩高提神配置",null,null,null,"高提神醒醒美式大杯按 4 份浓缩估算 300 mg（区间 248–352 mg）",null,null],["mccafe_wakeup_americano_auto_hot_std","大杯",480,"hot","M10+金奖拼配",0,4,300,[248,352],"estimated",10,0,"大杯(约480mL) / 热 / M10+金奖拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 300 mg（区间 248–352 mg）",null,null]]],["mccafe_cappuccino","mccafe","chain_coffee","麦咖啡","卡布奇诺","Cappuccino",["麦咖啡卡布"],"kbqn|mkfkb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["mccafe_cappuccino_medium_hot_2shot","中杯",360,"hot","M10+金奖拼配",0,2,150,[124,176],"estimated",10,0,"中杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["mccafe_vanilla_naitie","mccafe","chain_coffee","麦咖啡","香草风味奶铁","Vanilla Flavored Latte",["麦咖啡香草拿铁"],"xcfwnt|mkfxcnt","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["mccafe_vanilla_naitie_medium_hot_2shot","中杯",360,"hot","M10+金奖豆（双份精萃）",0,2,130,[108,152],"estimated",10,0,"中杯 / 热 / 双份精萃浓缩 + 香草风味",null,null,null,"含 2 份精萃浓缩（130 mg，区间 108–152 mg）",null,null],["mccafe_vanilla_naitie_auto_iced_std","中杯",360,"iced","M10+金奖豆（双份精萃）",0,2,130,[108,152],"estimated",10,0,"中杯(约360mL) / 冰 / M10+金奖豆（双份精萃）",null,null,null,"中杯冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["kcoffee_americano","kcoffee","chain_coffee","肯悦咖啡","经典美式","Classic Americano",["肯悦美式","肯德基冰美式","k记美式"],"jdms|kyms|kdjbms|kjms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_americano_large_iced_blend_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 标准双份浓缩",null,null,null,"肯悦大杯美式采用双份浓缩（150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，肯德基在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["kcoffee_americano_large_hot_blend_2shot","大杯",480,"hot","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 热 / 标准双份浓缩",null,null,null,"肯悦大杯热美式采用双份浓缩（150 mg，区间 124–176 mg）",null,null]]],["kcoffee_latte","kcoffee","chain_coffee","肯悦咖啡","经典拿铁","Classic Latte",["肯德基冰拿铁","肯悦拿铁"],"jdnt|kdjbnt|kynt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_latte_medium_iced_blend_1shot","中杯",360,"iced","100%阿拉比卡拼配",0,1,75,[62,88],"estimated",11,0,"中杯 / 冰 / 单份意式浓缩 + 牛乳",null,null,null,"中杯冰拿铁按单份浓缩估算 75 mg（区间 62–88 mg）",null,[1,164,"mg/kg","2024-04 深圳市消委会现制冰拿铁（深圳消委会24款现制冰咖实测最低浓度 164 mg/kg）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["kcoffee_latte_large_iced_blend_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 双份意式浓缩 + 牛乳",null,null,null,"大杯拿铁按双份浓缩估算 150 mg（区间 124–176 mg）",null,null],["kcoffee_latte_auto_hot_std","中杯",360,"hot","100%阿拉比卡拼配",0,1,75,[62,88],"estimated",11,0,"中杯(约360mL) / 热 / 100%阿拉比卡拼配",null,null,null,"中杯热饮与同规格采用相同浓缩基底，估算 75 mg（区间 62–88 mg）",null,null]]],["kcoffee_coconut_latte","kcoffee","chain_coffee","肯悦咖啡","生椰拿铁","Coconut Latte",["肯悦生椰"],"synt|kysy","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_coconut_latte_large_iced_blend_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 双份浓缩 + 生椰乳",null,null,null,"大杯生椰拿铁采用双份浓缩（150 mg，区间 124–176 mg）",null,null],["kcoffee_coconut_latte_auto_hot_std","大杯",480,"hot","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯(约480mL) / 热 / 100%阿拉比卡拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["kcoffee_triple_lemon_sparkling","kcoffee","chain_coffee","肯悦咖啡","爆汁三柠气泡美式","Triple Lemon Sparkling Americano",["三柠气泡美式","柠檬气泡咖","苹果气泡美式"],"bzsnqpms|snqpms|nmqpk|pgqpms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_lemon_sparkling_large_iced_blend_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 双份浓缩 + 柠檬汁与气泡水",null,null,null,"爆汁三柠气泡美式采用双份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["kcoffee_mocha","kcoffee","chain_coffee","肯悦咖啡","摩卡咖啡","Mocha",["肯悦摩卡"],"mkkf|kymk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["kcoffee_mocha_large_hot_blend_2shot","大杯",480,"hot","100%阿拉比卡拼配",0,2,162,[132,196],"estimated",11,0,"大杯 / 热 / 双份浓缩 + 可可摩卡酱",null,null,null,"双份浓缩（150 mg）+ 摩卡可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["kcoffee_mocha_auto_iced_std","大杯",480,"iced","100%阿拉比卡拼配",0,2,162,[132,196],"estimated",11,0,"大杯(约480mL) / 冰 / 100%阿拉比卡拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["kcoffee_black_tea_yuanyang","kcoffee","chain_coffee","肯悦咖啡","红茶鸳鸯拿铁（季节限定）","Black Tea Yuanyang Latte",["肯悦鸳鸯"],"hcyyntjjxd|kyyy","tea_coffee",["espresso","tea"],1,"seasonal","2026-12-01",[["kcoffee_yuanyang_large_iced","大杯",480,"iced","红茶底 + 阿拉比卡浓缩",0,2,192,[154,234],"estimated",11,0,"大杯(约480mL) / 冰 / 双份意式浓缩 + 现泡红茶底",null,null,null,"双份意式浓缩（150 mg）叠加红茶基底（42 mg），复合估算 192 mg（区间 154–234 mg）",null,null],["kcoffee_black_tea_yuanyang_auto_hot_std","大杯",480,"hot","红茶底 + 阿拉比卡浓缩",0,2,192,[154,234],"estimated",11,0,"大杯(约480mL) / 热 / 红茶底 + 阿拉比卡浓缩",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 192 mg（区间 154–234 mg）",null,null]]],["kcoffee_apple_sparkling_americano","kcoffee","chain_coffee","肯悦咖啡","红富士苹果气泡美式","Fuji Apple Sparkling Americano",["肯悦苹果气泡美式","苹果气泡咖"],"hfspgqpms|kypgqpms|pgqpk","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_apple_sparkling_large_iced_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 苹果汁微气泡 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["kcoffee_thick_milk_latte","kcoffee","chain_coffee","肯悦咖啡","醇香厚乳拿铁","Thick Milk Latte",["肯悦厚乳拿铁","k记厚乳拿铁"],"cxhrnt|kyhrnt|kjhrnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_thick_latte_large_iced_2shot","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 厚乳 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["kcoffee_thick_milk_latte_auto_hot_std","大杯",480,"hot","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯(约480mL) / 热 / 100%阿拉比卡拼配",null,null,null,"大杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["kcoffee_vanilla_float_coffee","kcoffee","chain_coffee","肯悦咖啡","雪顶咖啡","Vanilla Ice Cream Float Coffee",["肯德基雪顶咖啡","肯悦雪顶冰咖"],"xdkf|kdjxdkf|kyxdbk","specialty",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_float_coffee_large_iced_2shot","大杯",450,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 冰 / 香草冰淇淋雪顶 + 双份浓缩冰美式底",null,null,null,"冰淇淋雪顶不含咖啡因，基底含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["kcoffee_sea_salt_caramel_latte","kcoffee","chain_coffee","肯悦咖啡","海盐焦糖拿铁","Sea Salt Caramel Latte",["肯悦焦糖拿铁"],"hyjtnt|kyjtnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_caramel_latte_large_hot_2shot","大杯",480,"hot","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["kcoffee_sea_salt_caramel_latte_auto_iced_std","大杯",480,"iced","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯(约480mL) / 冰 / 100%阿拉比卡拼配",null,null,null,"大杯冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["kcoffee_cappuccino","kcoffee","chain_coffee","肯悦咖啡","卡布奇诺","Cappuccino",["肯悦卡布"],"kbqn|kykb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["kcoffee_cappuccino_large_hot_2shot","大杯",480,"hot","100%阿拉比卡拼配",0,2,150,[124,176],"estimated",11,0,"大杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["peets_flat_white","peets","chain_coffee","皮爷咖啡","澳白","Flat White",["皮爷澳白","黑金澳白","flat white"],"b|pyb|hjb|flatwhite|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["peets_flat_white_regular_hot_espresso_forte_2shot","标准杯",300,"hot","创世巨星深烘拼配（精萃）",0,2,130,[108,152],"estimated",12,0,"标准杯(约300mL) / 热 / 双份精萃 Ristretto",null,null,null,"皮爷澳白采用双份精萃短萃（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["peets_flat_white_regular_iced_soe_2shot","标准杯",300,"iced","SOE单一产地（精萃）",0,2,130,[108,152],"estimated",12,0,"标准杯(约300mL) / 冰 / SOE双份精萃",null,null,null,"SOE 冰澳白采用双份精萃短萃（130 mg，区间 108–152 mg）",null,null],["peets_flat_white_reg_hot_soe_2shot","标准杯",300,"hot","SOE单一产地（精萃）",0,2,130,[108,152],"estimated",12,0,"标准杯(约300mL) / 热 / SOE单一产地（精萃）（2份浓缩）",null,null,null,"标准杯热澳白切换「SOE单一产地（精萃）」（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["peets_flat_white_reg_iced_blend_2shot","标准杯",300,"iced","创世巨星深烘拼配（精萃）",0,2,130,[108,152],"estimated",12,0,"标准杯(约300mL) / 冰 / 创世巨星深烘拼配（精萃）（2份浓缩）",null,null,null,"标准杯冰澳白切换「创世巨星深烘拼配（精萃）」（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null]]],["peets_latte","peets","chain_coffee","皮爷咖啡","巨星拿铁","Caffè Latte",["皮爷拿铁","冰拿铁"],"jxnt|pynt|bnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["peets_latte_regular_iced_forte_2shot","标准杯",360,"iced","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯(约360mL) / 冰 / 双份意式浓缩",null,null,null,"标准杯巨星拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，皮爷咖啡在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["peets_latte_large_hot_forte_2shot","大杯",473,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"大杯(约473mL) / 热 / 常规双份浓缩（不随杯容量放大）",null,null,null,"大杯热拿铁同为 2 份浓缩（150 mg，区间 124–176 mg），不按杯量放大",null,null],["peets_latte_regular_hot_decaf_2shot","标准杯",360,"hot","低因深烘浓缩豆",1,2,12,[6,24],"estimated",12,0,"标准杯 / 热 / 2 份水洗法低因浓缩",null,null,null,"双份低因浓缩残留咖啡因估算 12 mg（区间 6–24 mg）",null,null],["peets_latte_reg_iced_decaf_2shot","标准杯",360,"iced","低因深烘浓缩豆",1,2,12,[6,24],"estimated",12,0,"标准杯(约360mL) / 冰 / 低因深烘浓缩豆（2份浓缩）",null,null,null,"标准杯冰巨星拿铁切换「低因深烘浓缩豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["peets_latte_large_hot_decaf_2shot","大杯",473,"hot","低因深烘浓缩豆",1,2,12,[6,24],"estimated",12,0,"大杯(约473mL) / 热 / 低因深烘浓缩豆（2份浓缩）",null,null,null,"大杯热巨星拿铁切换「低因深烘浓缩豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null],["peets_latte_reg_hot_blend_2shot","标准杯",360,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯(约360mL) / 热 / 创世巨星深烘拼配（2份浓缩）",null,null,null,"标准杯热巨星拿铁切换「创世巨星深烘拼配」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["peets_americano","peets","chain_coffee","皮爷咖啡","美式咖啡","Americano",["皮爷美式","冰美式"],"mskf|pyms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["peets_americano_regular_iced_forte_2shot","标准杯",360,"iced","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 冰 / 2 份意式浓缩",null,null,null,"标准杯冰美式含 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，皮爷咖啡在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["peets_americano_large_iced_forte_3shot","大杯",473,"iced","创世巨星深烘拼配",0,3,225,[186,264],"estimated",12,0,"大杯 / 冰 / 3 份意式浓缩",null,null,null,"大杯美式含 3 份浓缩（225 mg，区间 186–264 mg）",null,null],["peets_americano_auto_hot_std","标准杯",360,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯(约360mL) / 热 / 创世巨星深烘拼配",null,null,null,"标准杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null],["peets_americano_decaf_2shot","标准杯",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",12,0,"标准杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["peets_americano_large_iced_decaf_3shot","大杯",473,"iced","低因意式浓缩豆 (Decaf)",1,3,18,[9,36],"estimated",12,0,"大杯(约473mL) / 冰 / 低因意式浓缩豆 (Decaf)（3份浓缩）",null,null,null,"大杯冰美式咖啡切换「低因意式浓缩豆 (Decaf)」（3 × 6 mg = 18 mg，区间 9–36 mg）",null,null],["peets_americano_reg_hot_decaf_2shot","标准杯",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",12,0,"标准杯(约360mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯热美式咖啡切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["peets_dark_mocha","peets","chain_coffee","皮爷咖啡","黑巧摩卡","Dark Chocolate Mocha",["皮爷摩卡","甜摩卡"],"hqmk|pymk|tmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["peets_mocha_regular_hot_forte_2shot","标准杯",360,"hot","创世巨星深烘拼配",0,2,162,[132,196],"estimated",12,0,"标准杯 / 热 / 2 份浓缩 + 黑巧摩卡酱",null,null,null,"2 份浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["peets_dark_mocha_auto_iced_std","标准杯",360,"iced","创世巨星深烘拼配",0,2,162,[132,196],"estimated",12,0,"标准杯(约360mL) / 冰 / 创世巨星深烘拼配",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["peets_cold_brew","peets","chain_coffee","皮爷咖啡","经典冷萃咖啡","Baridi Cold Brew",["皮爷冷萃"],"jdlckf|pylc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["peets_cold_brew_regular_iced","标准杯",360,"cold_brew","巴里迪冷萃拼配 (Baridi Blend)",0,null,149,[115,187],"estimated",12,0,"标准杯(约360mL) / 12小时低温慢萃加冰（去冰净液约 240mL）",null,null,null,"标准杯扣除冰量后约含 240mL 冷萃净液（2.4 × 62 mg = 149 mg，区间 115–187 mg）",null,null],["peets_cold_brew_large_iced","大杯",473,"cold_brew","巴里迪冷萃拼配 (Baridi Blend)",0,null,192,[149,242],"estimated",12,0,"大杯(约473mL) / 去冰净液约 310mL",null,null,null,"大杯冷萃净液约 310mL（3.1 × 62 mg = 192 mg，区间 149–242 mg）",null,null]]],["peets_dirty","peets","chain_coffee","皮爷咖啡","Dirty（分子污咖啡）","Dirty Coffee",["皮爷dirty","黑金dirty"],"dirtyfzwkf|pydirty|hjdirty","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["peets_dirty_regular_iced_2shot","标准杯(220mL)",220,"iced","创世巨星深烘（双份精萃）",0,2,130,[108,152],"estimated",12,0,"标准杯 / 冰博克牛乳 + 双份精萃浓缩",null,null,null,"采用双份精萃短萃（130 mg，区间 108–152 mg）",null,null]]],["peets_oat_latte","peets","chain_coffee","皮爷咖啡","燕麦拿铁","Oat Latte",["皮爷燕麦拿铁"],"ymnt|pyymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["peets_oat_latte_regular_hot_2shot","标准杯",360,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 热 / 燕麦奶 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["peets_oat_latte_regular_iced_2shot","标准杯",360,"iced","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 冰 / 燕麦奶 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["peets_oat_latte_decaf_2shot","标准杯",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",12,0,"标准杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["peets_oat_latte_reg_iced_decaf_2shot","标准杯",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",12,0,"标准杯(约360mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯冰燕麦拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["peets_caramel_macchiato","peets","chain_coffee","皮爷咖啡","焦糖玛奇朵","Caramel Macchiato",["皮爷玛奇朵"],"jtmqd|pymqd","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["peets_macchiato_regular_hot_2shot","标准杯",360,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["peets_caramel_macchiato_auto_iced_std","标准杯",360,"iced","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯(约360mL) / 冰 / 创世巨星深烘拼配",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["peets_cappuccino","peets","chain_coffee","皮爷咖啡","卡布奇诺","Cappuccino",["皮爷卡布"],"kbqn|pykb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["peets_cappuccino_regular_hot_2shot","标准杯",360,"hot","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 热 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["peets_citrus_sparkling_americano","peets","chain_coffee","皮爷咖啡","柑橘气泡美式","Citrus Sparkling Americano",["皮爷果咖","柚香美式"],"gjqpms|pygk|yxms","fruit_sparkling",["espresso"],0,"on_sale","2026-12-01",[["peets_citrus_americano_regular_iced_2shot","标准杯",360,"iced","创世巨星深烘拼配",0,2,150,[124,176],"estimated",12,0,"标准杯 / 冰 / 柑橘汁气泡水 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["peets_pour_over_v60","peets","chain_coffee","皮爷咖啡","手工冲煮单品咖啡 (V60)","Pour-Over Single Origin",["皮爷手冲","创世巨星手冲","v60"],"sgczdpkfv60|pysc|csjxsc|v60|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["drip_brew"],0,"on_sale","2026-12-01",[["peets_pour_over_regular_hot_16g","标准壶(约240mL)",240,"hot","门店手冲单品豆(约16g粉)",0,null,160,[128,192],"estimated",12,0,"吧台 V60 手冲标准约 16g 研磨豆 / 1:15 粉水比",null,null,null,"按商业手冲吧台约 16g 阿拉比卡豆萃取计算（16 × 10 mg = 160 mg，区间 128–192 mg）",null,null]]],["mstand_americano","mstand","chain_coffee","M Stand","标准美式","Americano",["mstand美式","冰美式"],"bzms|mstandms|bms|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-01",[["mstand_americano_regular_iced_blend_2shot","标准杯",360,"iced","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 冰 / 双份精品浓缩",null,null,null,"M Stand 标准杯冰美式标配 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,429.9,"mg/kg","2024-04 深圳市消委会现制冰美式（12品牌均值参照，M Stand在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["mstand_americano_regular_hot_blend_2shot","标准杯",360,"hot","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 热 / 双份精品浓缩",null,null,null,"M Stand 标准杯热美式标配 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_americano_regular_iced_soe_2shot","标准杯",360,"iced","花香果酸 SOE",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / SOE双份浓缩",null,null,null,"SOE 冰美式采用 2 份阿拉比卡浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_americano_reg_hot_soe_2shot","标准杯",360,"hot","花香果酸 SOE",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 热 / 花香果酸 SOE（2份浓缩）",null,null,null,"标准杯热标准美式切换「花香果酸 SOE」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["mstand_latte","mstand","chain_coffee","M Stand","标准拿铁","Caffè Latte",["mstand拿铁"],"bznt|mstandnt|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["mstand_latte_regular_iced_blend_2shot","标准杯",360,"iced","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 双份精品浓缩",null,null,null,"标准杯冰拿铁标配 2 份浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰拿铁（12品牌均值参照，M Stand在列）（不另外加糖，GB 5009.139-2014）","原报告仅公布 mg/kg 质量浓度且未附含冰匀浆单杯实测克重，按规则不直接折算为每杯含量，仅作参考展示。"]],["mstand_latte_regular_hot_blend_2shot","标准杯",360,"hot","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 热 / 双份精品浓缩",null,null,null,"标准杯热拿铁标配 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_latte_regular_iced_soe_2shot","标准杯",360,"iced","花香果酸 SOE",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 花香果酸 SOE（2份浓缩）",null,null,null,"标准杯冰拿铁切换「花香果酸 SOE」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["mstand_latte_regular_hot_soe_2shot","标准杯",360,"hot","花香果酸 SOE",0,2,150,[124,176],"estimated",13,0,"标准杯 / 热 / 花香果酸 SOE（2份浓缩）",null,null,null,"标准杯热拿铁切换「花香果酸 SOE」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null]]],["mstand_fresh_coconut_iced_coffee","mstand","chain_coffee","M Stand","鲜椰冰咖","Fresh Coconut Iced Coffee",["整颗椰子咖啡","鲜椰美式"],"xybk|zkyzkf|xyms","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["mstand_fresh_coconut_regular_iced_blend_2shot","整椰标准份",400,"iced","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"鲜椰水基底 + 双份意式浓缩",null,null,null,"鲜椰冰咖由鲜椰水搭配标准双份浓缩（150 mg，区间 124–176 mg；纯椰子水不含咖啡因）",null,null]]],["mstand_cement_cheese_latte","mstand","chain_coffee","M Stand","水泥芝士拿铁","Cement Cheese Latte",["水泥拿铁","黑灰拿铁"],"snzsnt|snnt|hhnt","specialty",["espresso"],0,"on_sale","2026-12-01",[["mstand_cement_latte_regular_iced_blend_2shot","标准杯",360,"iced","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 双份浓缩 + 竹炭芝士牛乳基底",null,null,null,"水泥芝士拿铁采用双份意式浓缩（150 mg，区间 124–176 mg；植物炭粉与芝士乳不含咖啡因）",null,null],["mstand_cement_cheese_latte_auto_hot_std","标准杯",360,"hot","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 热 / 坚果黑巧意式拼配",null,null,null,"标准杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["mstand_brown_sugar_oat_latte","mstand","chain_coffee","M Stand","黑糖燕麦拿铁","Brown Sugar Oat Latte",["燕麦拿铁","燕麦曲奇拿铁"],"htymnt|ymnt|ymqqnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["mstand_oat_latte_regular_hot_blend_2shot","标准杯",360,"hot","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 热 / 双份浓缩 + 燕麦奶",null,null,null,"黑糖燕麦拿铁标配双份浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_brown_sugar_oat_latte_auto_iced_std","标准杯",360,"iced","坚果黑巧意式拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 冰 / 坚果黑巧意式拼配",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["mstand_dark_mocha","mstand","chain_coffee","M Stand","黑巧摩卡","Dark Mocha",["mstand摩卡"],"hqmk|mstandmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["mstand_mocha_regular_hot_blend_2shot","标准杯",360,"hot","坚果黑巧意式拼配",0,2,162,[132,196],"estimated",13,0,"标准杯 / 热 / 双份浓缩 + 黑巧可可酱",null,null,null,"双份浓缩（150 mg）+ 黑巧可可基底（12 mg）= 162 mg（区间 132–196 mg）",null,null],["mstand_dark_mocha_auto_iced_std","标准杯",360,"iced","坚果黑巧意式拼配",0,2,162,[132,196],"estimated",13,0,"标准杯(约360mL) / 冰 / 坚果黑巧意式拼配",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["mstand_earl_grey_latte","mstand","chain_coffee","M Stand","伯爵茶拿铁咖啡","Earl Grey Tea Coffee Latte",["伯爵拿铁","红茶拿铁咖啡"],"bjcntkf|bjnt|hcntkf","tea_coffee",["espresso","tea"],0,"on_sale","2026-12-01",[["mstand_earl_grey_latte_regular_hot","标准杯",360,"hot","坚果黑巧拼配 + 伯爵红茶基底",0,2,192,[154,234],"estimated",13,0,"标准杯(约360mL) / 热 / 双份意式浓缩 + 伯爵红茶浸出液",null,null,null,"双份精品意式浓缩（150 mg）叠加伯爵红茶基底（42 mg），估算 192 mg（宽幅区间 154–234 mg）",null,null],["mstand_earl_grey_latte_auto_iced_std","标准杯",360,"iced","坚果黑巧拼配 + 伯爵红茶基底",0,2,192,[154,234],"estimated",13,0,"标准杯(约360mL) / 冰 / 坚果黑巧拼配 + 伯爵红茶基底",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 192 mg（区间 154–234 mg）",null,null]]],["mstand_grapefruit_shaken_americano","mstand","chain_coffee","M Stand","冰摇西柚果香美式（季节限定）","Iced Shaken Grapefruit Americano",["冰摇西柚美式"],"byxygxmsjjxd|byxyms","fruit_sparkling",["espresso"],1,"seasonal","2026-12-01",[["mstand_grapefruit_americano_regular_iced_blend_2shot","标准杯",360,"iced","花香果酸拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 2026在售核实 / 双份浓缩 + 西柚果汁冰摇",null,null,null,"冰摇西柚美式采用双份意式浓缩（150 mg，区间 124–176 mg）",null,null]]],["mstand_flat_white","mstand","chain_coffee","M Stand","澳白 Flat White","Flat White",["mstand澳白","小白咖啡"],"bflatwhite|mstandb|xbkf","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["mstand_flat_white_regular_hot_2shot","标准杯",300,"hot","坚果黑巧拼配（双份精萃）",0,2,130,[108,152],"estimated",13,0,"标准杯 / 热 / 双份精萃浓缩",null,null,null,"采用双份精萃短萃（130 mg，区间 108–152 mg）",null,null],["mstand_flat_white_auto_iced_std","标准杯",300,"iced","坚果黑巧拼配（双份精萃）",0,2,130,[108,152],"estimated",13,0,"标准杯(约300mL) / 冰 / 坚果黑巧拼配（双份精萃）",null,null,null,"标准杯冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["mstand_dirty","mstand","chain_coffee","M Stand","Dirty","Dirty Coffee",["mstand dirty","咸芝士dirty"],"dirty|mstanddirty|xzsdirty","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["mstand_dirty_regular_iced_2shot","标准杯(220mL)",220,"iced","坚果黑巧拼配（双份精萃）",0,2,130,[108,152],"estimated",13,0,"标准杯 / 冰鲜奶热浓缩分层",null,null,null,"采用双份精萃浓缩（130 mg，区间 108–152 mg）",null,null]]],["mstand_oat_cookie_latte","mstand","chain_coffee","M Stand","燕麦曲奇拿铁","Oat Cookie Cup Latte",["曲奇杯拿铁","可以吃的咖啡杯"],"ymqqnt|qqbnt|kycdkfb","specialty",["espresso"],0,"on_sale","2026-12-01",[["mstand_cookie_latte_regular_hot_2shot","曲奇杯标准份",240,"hot","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"招牌燕麦曲奇杯 / 热 / 双份浓缩拿铁",null,null,null,"曲奇杯拿铁采用标准双份意式浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_oat_cookie_latte_auto_iced_std","曲奇杯标准份",240,"iced","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"曲奇杯标准份(约240mL) / 冰 / 坚果黑巧拼配",null,null,null,"曲奇杯标准份冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["mstand_sea_salt_cheese_americano","mstand","chain_coffee","M Stand","海盐芝士黑咖","Sea Salt Cheese Americano",["奶盖美式","mstand海盐黑咖"],"hyzshk|ngms|mstandhyhk","specialty",["espresso"],0,"on_sale","2026-12-01",[["mstand_sea_salt_black_regular_iced_2shot","标准杯",360,"iced","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 海盐芝士奶盖 + 双份浓缩黑咖",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_sea_salt_cheese_americano_auto_hot_std","标准杯",360,"hot","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 热 / 坚果黑巧拼配",null,null,null,"标准杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["mstand_coconut_latte","mstand","chain_coffee","M Stand","生椰拿铁","Coconut Latte",["mstand生椰拿铁"],"synt|mstandsynt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["mstand_coconut_latte_regular_iced_2shot","标准杯",360,"iced","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"标准杯 / 冰 / 生椰乳 + 双份浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["mstand_coconut_latte_auto_hot_std","标准杯",360,"hot","坚果黑巧拼配",0,2,150,[124,176],"estimated",13,0,"标准杯(约360mL) / 热 / 坚果黑巧拼配",null,null,null,"标准杯热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["sbux_reserve_americano","starbucks_reserve","boutique_convenience","星巴克臻选","臻选美式咖啡","Reserve Caffè Americano",["臻选美式","甄选美式","臻选冰美式","臻选热美式","黑鹰美式","reserve americano"],"zxmskf|zxms|zxbms|zxrms|hyms|reserveamericano|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_americano_tall_hot_2shot","中杯 Tall",355,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 热 / 黑鹰 2 份臻选单品浓缩",null,null,null,"中杯臻选热美式含 2 份 100% 阿拉比卡臻选单品浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_americano_tall_iced_2shot","中杯 Tall",355,"iced","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 黑鹰 2 份臻选单品浓缩",null,null,null,"中杯臻选冰美式含 2 份 100% 阿拉比卡臻选单品浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_americano_grande_iced_3shot","大杯 Grande",473,"iced","臻选单品浓缩（黑鹰萃取）",0,3,225,[186,264],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 黑鹰 3 份臻选单品浓缩",null,null,null,"大杯臻选冰美式含 3 份 100% 阿拉比卡臻选单品浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null],["sbux_reserve_americano_grande_hot_3shot","大杯 Grande",473,"hot","臻选单品浓缩（黑鹰萃取）",0,3,225,[186,264],"estimated",14,0,"大杯 Grande(473mL) / 热 / 黑鹰 3 份臻选单品浓缩",null,null,null,"大杯臻选热美式含 3 份 100% 阿拉比卡臻选单品浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null]]],["sbux_reserve_latte","starbucks_reserve","boutique_convenience","星巴克臻选","臻选拿铁","Reserve Caffè Latte",["甄选拿铁","臻选冰拿铁","臻选热拿铁","黑鹰拿铁","reserve latte"],"zxnt|zxbnt|zxrnt|hynt|reservelatte|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_latte_tall_hot_2shot","中杯 Tall",355,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 热 / 黑鹰双份臻选单品浓缩 + 蒸煮鲜奶",null,null,null,"臻选吧台黑鹰半自动机标配双份浓缩萃取（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_latte_tall_iced_2shot","中杯 Tall",355,"iced","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 黑鹰双份臻选单品浓缩 + 牛奶",null,null,null,"中杯臻选冰拿铁含 2 份臻选单品浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_latte_grande_hot_2shot","大杯 Grande",473,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"大杯 Grande(473mL) / 热 / 2 份臻选单品浓缩（不按牛奶容量放大）",null,null,null,"大杯臻选热拿铁仍采用 2 份臻选单品浓缩（150 mg，区间 124–176 mg），不随杯容量放大",null,null],["sbux_reserve_latte_grande_iced_2shot","大杯 Grande",473,"iced","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 2 份臻选单品浓缩",null,null,null,"大杯臻选冰拿铁含 2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null]]],["sbux_reserve_flat_white","starbucks_reserve","boutique_convenience","星巴克臻选","臻选澳白 / 馥芮白","Reserve Flat White",["臻选澳白","甄选澳白","臻选馥芮白","甄选馥芮白","reserve flat white","flat white"],"zxbfrb|zxb|zxfrb|reserveflatwhite|flatwhite|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["ristretto"],0,"on_sale","2026-12-02",[["sbux_reserve_flat_white_tall_hot_2shot","中杯 Tall",355,"hot","臻选精萃单品浓缩 Ristretto",0,2,130,[108,152],"estimated",14,0,"中杯 Tall(355mL) / 热 / 2 份臻选精萃浓缩",null,null,null,"中杯臻选馥芮白含 2 份精萃浓缩 Ristretto（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["sbux_reserve_flat_white_tall_iced_2shot","中杯 Tall",355,"iced","臻选精萃单品浓缩 Ristretto",0,2,130,[108,152],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 2 份臻选精萃浓缩",null,null,null,"中杯臻选冰馥芮白含 2 份精萃浓缩 Ristretto（2 × 65 mg = 130 mg，区间 108–152 mg）",null,null],["sbux_reserve_flat_white_grande_hot_3shot","大杯 Grande",473,"hot","臻选精萃单品浓缩 Ristretto",0,3,195,[162,228],"estimated",14,0,"大杯 Grande(473mL) / 热 / 3 份臻选精萃浓缩",null,null,null,"大杯臻选馥芮白含 3 份精萃浓缩 Ristretto（3 × 65 mg = 195 mg，区间 162–228 mg）",null,null],["sbux_reserve_flat_white_grande_iced_3shot","大杯 Grande",473,"iced","臻选精萃单品浓缩 Ristretto",0,3,195,[162,228],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 3 份臻选精萃浓缩",null,null,null,"大杯臻选冰馥芮白含 3 份精萃浓缩 Ristretto（3 × 65 mg = 195 mg，区间 162–228 mg）",null,null]]],["sbux_reserve_cappuccino","starbucks_reserve","boutique_convenience","星巴克臻选","臻选卡布奇诺","Reserve Cappuccino",["臻选卡布","甄选卡布奇诺","reserve cappuccino"],"zxkbqn|zxkb|reservecappuccino|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_cappuccino_tall_hot_2shot","中杯 Tall",355,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 热 / 2 份臻选浓缩 + 绵密热奶泡",null,null,null,"中杯臻选卡布奇诺含 2 份臻选单品浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_cappuccino_grande_hot_2shot","大杯 Grande",473,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"大杯 Grande(473mL) / 热 / 2 份臻选浓缩 + 绵密热奶泡",null,null,null,"大杯臻选卡布奇诺含 2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null]]],["sbux_reserve_dark_mocha","starbucks_reserve","boutique_convenience","星巴克臻选","臻选黑巧摩卡","Reserve Dark Chocolate Mocha",["臻选摩卡","甄选摩卡","黑巧摩卡","reserve mocha"],"zxhqmk|zxmk|hqmk|reservemocha|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-02",[["sbux_reserve_dark_mocha_tall_hot_2shot","中杯 Tall",355,"hot","臻选单品浓缩 + 黑巧克力可可酱",0,2,162,[132,196],"estimated",14,0,"中杯 Tall(355mL) / 热 / 2 份臻选浓缩 + 黑巧克力可可酱",null,null,null,"2 份臻选浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["sbux_reserve_dark_mocha_tall_iced_2shot","中杯 Tall",355,"iced","臻选单品浓缩 + 黑巧克力可可酱",0,2,162,[132,196],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 2 份臻选浓缩 + 黑巧克力可可酱",null,null,null,"2 份臻选浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["sbux_reserve_dark_mocha_grande_hot_2shot","大杯 Grande",473,"hot","臻选单品浓缩 + 黑巧克力可可酱",0,2,162,[132,196],"estimated",14,0,"大杯 Grande(473mL) / 热 / 2 份臻选浓缩 + 黑巧克力可可酱",null,null,null,"2 份臻选浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["sbux_reserve_dark_mocha_grande_iced_2shot","大杯 Grande",473,"iced","臻选单品浓缩 + 黑巧克力可可酱",0,2,162,[132,196],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 2 份臻选浓缩 + 黑巧克力可可酱",null,null,null,"2 份臻选浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null]]],["sbux_reserve_smoked_butterscotch_latte","starbucks_reserve","boutique_convenience","星巴克臻选","烟熏奶油风味拿铁","Reserve Smoked Butterscotch Latte",["烟熏奶油拿铁","臻选烟熏奶油拿铁","甄选烟熏奶油拿铁","smoked butterscotch"],"yxnyfwnt|yxnynt|zxyxnynt|smokedbutterscotch|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_smoked_latte_tall_hot_2shot","中杯 Tall",355,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 热 / 2 份臻选浓缩 + 烟熏奶油风味酱",null,null,null,"烟熏奶油风味酱不含咖啡因，咖啡因来自 2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null],["sbux_reserve_smoked_latte_tall_iced_2shot","中杯 Tall",355,"iced","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 2 份臻选浓缩 + 烟熏奶油风味酱",null,null,null,"2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null],["sbux_reserve_smoked_latte_grande_hot_2shot","大杯 Grande",473,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"大杯 Grande(473mL) / 热 / 2 份臻选浓缩 + 烟熏奶油风味酱",null,null,null,"2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null],["sbux_reserve_smoked_latte_grande_iced_2shot","大杯 Grande",473,"iced","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 2 份臻选浓缩 + 烟熏奶油风味酱",null,null,null,"2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null]]],["sbux_reserve_cloud_americano","starbucks_reserve","boutique_convenience","星巴克臻选","绵云美式","Reserve Cloud Americano",["臻选绵云美式","甄选绵云美式","冰绵云美式","cloud americano"],"myms|zxmyms|bmyms|cloudamericano|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_cloud_americano_tall_iced_2shot","中杯 Tall",355,"iced","臻选单品浓缩 + 冷奶沫绵云",0,2,150,[124,176],"estimated",14,0,"中杯 Tall(355mL) / 冰 / 2 份臻选浓缩 + 绵密冷奶沫",null,null,null,"中杯绵云美式含 2 份臻选单品浓缩（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["sbux_reserve_cloud_americano_grande_iced_3shot","大杯 Grande",473,"iced","臻选单品浓缩 + 冷奶沫绵云",0,3,225,[186,264],"estimated",14,0,"大杯 Grande(473mL) / 冰 / 3 份臻选浓缩 + 绵密冷奶沫",null,null,null,"大杯绵云美式含 3 份臻选单品浓缩（3 × 75 mg = 225 mg，区间 186–264 mg）",null,null]]],["sbux_reserve_espresso","starbucks_reserve","boutique_convenience","星巴克臻选","臻选浓缩咖啡","Reserve Espresso (Solo / Doppio)",["臻选浓缩","甄选浓缩","黑鹰浓缩","臻选双份浓缩","reserve espresso"],"zxnskf|zxns|hyns|zxsfns|reserveespresso|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_espresso_solo_hot_1shot","单份 Solo(约30mL)",30,"hot","臻选单品浓缩（黑鹰萃取）",0,1,75,[62,88],"estimated",14,0,"单份 Solo(约30mL) / 热 / 1 份臻选单品浓缩",null,null,null,"1 份 100% 阿拉比卡臻选单品浓缩（75 mg，区间 62–88 mg）",null,null],["sbux_reserve_espresso_doppio_hot_2shot","双份 Doppio(约60mL)",60,"hot","臻选单品浓缩（黑鹰萃取）",0,2,150,[124,176],"estimated",14,0,"双份 Doppio(约60mL) / 热 / 2 份臻选单品浓缩",null,null,null,"2 份 100% 阿拉比卡臻选单品浓缩（150 mg，区间 124–176 mg）",null,null]]],["sbux_reserve_cold_brew","starbucks_reserve","boutique_convenience","星巴克臻选","臻选冷萃咖啡","Reserve Cold Brew",["臻选冷萃","甄选冷萃","reserve cold brew"],"zxlckf|zxlc|reservecoldbrew|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["cold_brew"],0,"on_sale","2026-12-02",[["sbux_reserve_cold_brew_tall","中杯 Tall",355,"cold_brew","臻选单一产地冷萃豆",0,null,136,[106,172],"estimated",14,0,"中杯 Tall(355mL) / 含冰 / 去冰冷萃净液约 220mL",null,null,null,"中杯臻选冷萃扣除冰块后净液约 220mL（2.2 × 62 mg = 136 mg，区间 106–172 mg）",null,null],["sbux_reserve_cold_brew_grande","大杯 Grande",473,"cold_brew","臻选单一产地冷萃豆",0,null,186,[144,234],"estimated",14,0,"大杯 Grande(473mL) / 含冰 / 去冰冷萃净液约 300mL",null,null,null,"大杯臻选冷萃扣除冰块后净液约 300mL（3.0 × 62 mg = 186 mg，区间 144–234 mg）",null,null]]],["sbux_reserve_nitro_cold_brew","starbucks_reserve","boutique_convenience","星巴克臻选","臻选气致冷萃（氮气冷萃）","Reserve Nitro Cold Brew",["气致冷萃","氮气冷萃","臻选氮气冷萃","甄选氮气冷萃","臻选气致冷萃","nitro cold brew"],"zxqzlcdqlc|qzlc|dqlc|zxdqlc|zxqzlc|nitrocoldbrew|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["cold_brew"],0,"on_sale","2026-12-02",[["sbux_reserve_nitro_cold_brew_tall","中杯 Tall",355,"cold_brew","臻选单一产地冷萃豆（充氮无冰）",0,null,220,[170,277],"estimated",14,0,"中杯 Tall(355mL) / 无冰充氮直出 / 冷萃净液约 355mL",null,null,null,"气致冷萃无冰块充氮直出，中杯净液约 355mL（3.55 × 62 mg = 220 mg，区间 170–277 mg）",null,null],["sbux_reserve_nitro_cold_brew_grande","大杯 Grande",473,"cold_brew","臻选单一产地冷萃豆（充氮无冰）",0,null,279,[216,351],"estimated",14,0,"大杯 Grande(473mL) / 无冰充氮直出 / 冷萃净液约 450mL",null,null,null,"气致冷萃无冰块充氮直出，大杯净液约 450mL（4.5 × 62 mg = 279 mg，区间 216–351 mg）",null,null]]],["sbux_reserve_whiskey_barrel_cold_brew","starbucks_reserve","boutique_convenience","星巴克臻选","威士忌桶酿冷萃","Whiskey Barrel-Aged Cold Brew",["桶酿冷萃","威士忌桶酿","臻选桶酿冷萃","甄选威士忌冷萃","橡木桶冷萃","barrel aged cold brew"],"wsjtnlc|tnlc|wsjtn|zxtnlc|zxwsjlc|xmtlc|barrelagedcoldbrew|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["cold_brew"],0,"on_sale","2026-12-02",[["sbux_reserve_barrel_cold_brew_tall","中杯 Tall",355,"cold_brew","危地马拉威士忌橡木桶酿单品豆（无酒精）",0,null,136,[106,172],"estimated",14,0,"中杯 Tall(355mL) / 含冰 / 约20小时慢萃去冰净液约 220mL（不含酒精）",null,null,null,"波本威士忌白橡木桶酿危地马拉单品豆冷萃，中杯净液约 220mL（2.2 × 62 mg = 136 mg，区间 106–172 mg）",null,null],["sbux_reserve_barrel_cold_brew_grande","大杯 Grande",473,"cold_brew","危地马拉威士忌橡木桶酿单品豆（无酒精）",0,null,186,[144,234],"estimated",14,0,"大杯 Grande(473mL) / 含冰 / 约20小时慢萃去冰净液约 300mL（不含酒精）",null,null,null,"波本威士忌白橡木桶酿危地马拉单品豆冷萃，大杯净液约 300mL（3.0 × 62 mg = 186 mg，区间 144–234 mg）",null,null]]],["sbux_reserve_pour_over","starbucks_reserve","boutique_convenience","星巴克臻选","臻选单品手冲 / 虹吸 / 雅致手冲","Reserve Pour-Over / Siphon / Chemex",["臻选手冲","甄选手冲","星巴克手冲","臻选虹吸","雅致手冲","臻选单品黑咖","reserve pour over","siphon","chemex"],"zxdpschxyzsc|zxsc|xbksc|zxhx|yzsc|zxdphk|reservepourover|siphon|chemex|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["drip_brew"],0,"on_sale","2026-12-02",[["sbux_reserve_pour_over_15g_hot","单人杯(15g粉 / 约240mL)",240,"hot","当季臻选单一产地单品豆",0,null,150,[120,180],"estimated",14,0,"单人份手冲/虹吸 / 热 / 15g 臻选单品豆研磨粉",null,null,null,"15g 100% 阿拉比卡臻选单品豆热冲萃取约 150 mg（区间 120–180 mg）",null,null],["sbux_reserve_pour_over_15g_iced","单人杯(15g粉 / 约240mL)",240,"iced","当季臻选单一产地单品豆",0,null,150,[120,180],"estimated",14,0,"单人份冰手冲 / 冰 / 15g 臻选单品豆热萃急冷",null,null,null,"15g 臻选单品豆冰手冲萃取约 150 mg（区间 120–180 mg）",null,null],["sbux_reserve_pour_over_18g_hot","大杯/标准壶(18g粉 / 约300mL)",300,"hot","当季臻选单一产地单品豆",0,null,180,[144,216],"estimated",14,0,"大杯手冲/Chemex/虹吸 / 热 / 18g 臻选单品豆研磨粉",null,null,null,"18g 100% 阿拉比卡臻选单品豆热冲萃取约 180 mg（区间 144–216 mg）",null,null],["sbux_reserve_pour_over_18g_iced","大杯/标准壶(18g粉 / 约300mL)",300,"iced","当季臻选单一产地单品豆",0,null,180,[144,216],"estimated",14,0,"大杯冰手冲 / 冰 / 18g 臻选单品豆热萃急冷",null,null,null,"18g 臻选单品豆冰手冲萃取约 180 mg（区间 144–216 mg）",null,null]]],["sbux_reserve_affogato","starbucks_reserve","boutique_convenience","星巴克臻选","臻选阿芙佳朵","Reserve Affogato",["阿芙佳朵","甄选阿芙佳朵","臻选冰淇淋浮乐朵","浮乐朵","affogato"],"zxfjd|fjd|zxbqlfld|fld|affogato|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","specialty",["espresso"],0,"on_sale","2026-12-02",[["sbux_reserve_affogato_double_iced_2shot","标准份(双份浓缩+冰淇淋)",240,"iced","臻选单品浓缩 + 意式香草冰淇淋",0,2,150,[124,176],"estimated",14,0,"标准份 / 冰 / 2 份臻选热浓缩浇淋香草冰淇淋",null,null,null,"香草冰淇淋不含咖啡因，咖啡因来自 2 份臻选单品浓缩（150 mg，区间 124–176 mg）",null,null],["sbux_reserve_affogato_single_iced_1shot","单份浓缩款(单份浓缩+冰淇淋)",200,"iced","臻选单品浓缩 + 意式香草冰淇淋",0,1,75,[62,88],"estimated",14,0,"单份浓缩款 / 冰 / 1 份臻选热浓缩浇淋香草冰淇淋",null,null,null,"香草冰淇淋不含咖啡因，咖啡因来自 1 份臻选单品浓缩（75 mg，区间 62–88 mg）",null,null]]],["arabica_spanish_latte","arabica","boutique_convenience","% Arabica","西班牙拿铁","Spanish Latte",["炼乳拿铁","%西班牙拿铁","spanish latte"],"xbynt|lrnt|spanishlatte","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["arabica_spanish_latte_12oz_iced_2shot","12oz 大杯",355,"iced","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz(约355mL) / 冰 / 双份浓缩 + 鲜奶与炼乳",null,null,null,"12oz 大杯西班牙拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_spanish_latte_8oz_hot_1shot","8oz 小杯",240,"hot","% 综合拼配豆",0,1,75,[62,88],"estimated",15,0,"8oz(约240mL) / 热 / 单份浓缩",null,null,null,"8oz 小杯含 1 份意式浓缩（75 mg，区间 62–88 mg）",null,null],["arabica_spanish_latte_decaf_2shot","12oz 大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["arabica_spanish_latte_small_hot_decaf_1shot","8oz 小杯",240,"hot","低因意式浓缩豆 (Decaf)",1,1,6,[3,12],"estimated",15,0,"8oz 小杯(约240mL) / 热 / 低因意式浓缩豆 (Decaf)（1份浓缩）",null,null,null,"8oz 小杯热西班牙拿铁切换「低因意式浓缩豆 (Decaf)」（1 × 6 mg = 6 mg，区间 3–12 mg）",null,null]]],["arabica_kyoto_latte","arabica","boutique_convenience","% Arabica","京都拿铁","Kyoto Latte",["%京都拿铁","kyoto latte"],"jdnt|kyotolatte","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["arabica_kyoto_latte_12oz_hot_2shot","12oz 大杯",355,"hot","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz(约355mL) / 热 / 双份浓缩微甜配方",null,null,null,"12oz 大杯京都拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_kyoto_latte_12oz_iced_2shot","12oz 大杯",355,"iced","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz(约355mL) / 冰 / 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_kyoto_latte_decaf_2shot","12oz 大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["arabica_kyoto_latte_large_iced_decaf_2shot","12oz 大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯(约355mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"12oz 大杯冰京都拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["arabica_caffe_latte","arabica","boutique_convenience","% Arabica","咖啡拿铁","Caffè Latte",["%拿铁","燕麦拿铁"],"kfnt|nt|ymnt|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["arabica_latte_12oz_iced_blend_2shot","12oz 大杯",355,"iced","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz / 冰 / 双份浓缩",null,null,null,"12oz 拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_latte_12oz_hot_soe_2shot","12oz 大杯",355,"hot","SOE 单一产地豆",0,2,150,[124,176],"estimated",15,0,"12oz / 热 / SOE双份浓缩",null,null,null,"SOE 大杯拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_caffe_latte_decaf_2shot","12oz 大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["arabica_caffe_latte_large_iced_soe_2shot","12oz 大杯",355,"iced","SOE 单一产地豆",0,2,150,[124,176],"estimated",15,0,"12oz 大杯(约355mL) / 冰 / SOE 单一产地豆（2份浓缩）",null,null,null,"12oz 大杯冰咖啡拿铁切换「SOE 单一产地豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["arabica_caffe_latte_large_hot_blend_2shot","12oz 大杯",355,"hot","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz 大杯(约355mL) / 热 / % 综合拼配豆（2份浓缩）",null,null,null,"12oz 大杯热咖啡拿铁切换「% 综合拼配豆」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["arabica_caffe_latte_large_hot_decaf_2shot","12oz 大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯(约355mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"12oz 大杯热咖啡拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["arabica_short_flat_white","arabica","boutique_convenience","% Arabica","澳白小拿铁 (Short Latte)","Short Ristretto Latte / Flat White",["%澳白","short latte","flat white"],"bxntshortlatte|shortlatte|flatwhite","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["arabica_latte_8oz_hot_ristretto_2shot","8oz 小杯(Short)",240,"hot","双份短萃浓缩(澳白风味)",0,2,130,[108,152],"estimated",15,0,"8oz / 热 / 双份精萃短萃",null,null,null,"双份短萃浓缩估算 130 mg（区间 108–152 mg）",null,null],["arabica_short_flat_white_auto_iced_std","8oz 小杯(Short)",240,"iced","双份短萃浓缩(澳白风味)",0,2,130,[108,152],"estimated",15,0,"8oz 小杯(Short)(约240mL) / 冰 / 双份短萃浓缩(澳白风味)",null,null,null,"8oz 小杯(Short)冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["arabica_americano","arabica","boutique_convenience","% Arabica","美式咖啡","Americano",["%美式","冰美式"],"mskf|ms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["arabica_americano_12oz_iced_2shot","12oz 大杯",355,"iced","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz / 冰 / 双份浓缩",null,null,null,"12oz 冰美式含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_americano_12oz_hot_2shot","12oz 大杯",355,"hot","% 综合拼配豆",0,2,150,[124,176],"estimated",15,0,"12oz / 热 / 双份浓缩",null,null,null,"12oz 热美式含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["arabica_americano_decaf_2shot","12oz 大杯",355,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯 / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["arabica_americano_large_hot_decaf_2shot","12oz 大杯",355,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",15,0,"12oz 大杯(约355mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"12oz 大杯热美式咖啡切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["arabica_dark_latte","arabica","boutique_convenience","% Arabica","黑巧拿铁（摩卡）","Dark Latte (Mocha)",["%摩卡","dark latte"],"hqntmk|mk|darklatte","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["arabica_dark_latte_12oz_hot_2shot","12oz 大杯",355,"hot","% 综合拼配豆",0,2,162,[132,196],"estimated",15,0,"12oz / 热 / 双份浓缩 + 法芙娜风味黑巧酱",null,null,null,"双份浓缩（150 mg）+ 黑巧可可酱（12 mg）= 162 mg（区间 132–196 mg）",null,null],["arabica_dark_latte_auto_iced_std","12oz 大杯",355,"iced","% 综合拼配豆",0,2,162,[132,196],"estimated",15,0,"12oz 大杯(约355mL) / 冰 / % 综合拼配豆",null,null,null,"12oz 大杯冰饮与同规格采用相同浓缩基底，估算 162 mg（区间 132–196 mg）",null,null]]],["arabica_matcha_latte","arabica","boutique_convenience","% Arabica","抹茶拿铁","Matcha Latte",["%抹茶拿铁","宇治抹茶拿铁"],"mcnt|yzmcnt","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["arabica_matcha_latte_12oz_iced","12oz 大杯",355,"iced","京都宇治纯抹茶粉（无咖啡液）",0,null,105,[84,126],"estimated",15,0,"12oz / 冰 / 约3.5g纯抹茶粉 + 牛奶",null,null,null,"含约 3.5g 纯抹茶粉（3.5 × 30 mg = 105 mg，区间 84–126 mg）",null,null],["arabica_matcha_latte_auto_hot_std","12oz 大杯",355,"hot","京都宇治纯抹茶粉（无咖啡液）",0,null,121,[96,145],"estimated",15,0,"12oz 大杯(约355mL) / 热 / 京都宇治纯抹茶粉（无咖啡液）",null,null,null,"12oz 大杯热饮按茶底/抹茶实际投料比例估算 121 mg（区间 96–145 mg）",null,null]]],["lavazza_americano","lavazza","boutique_convenience","Lavazza 拉瓦萨","经典意式美式","Caffetteria Americano",["拉瓦萨美式","lavazza美式"],"jdysms|lwsms|lavazzams","classic_black",["espresso"],0,"on_sale","2026-12-01",[["lavazza_americano_reg_iced_tierra_2shot","标准杯(360mL)",360,"iced","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯 / 冰 / 2份传统含罗布斯塔意式浓缩",null,null,null,"传统意式拼配含罗布斯塔豆，双份浓缩估算 2 × 88 mg = 176 mg（区间 150–210 mg）",null,null],["lavazza_americano_reg_hot_oro_2shot","标准杯(360mL)",360,"hot","金牌100%阿拉比卡 (Qualità Oro)",0,2,150,[124,176],"estimated",16,0,"标准杯 / 热 / 2份纯阿拉比卡浓缩",null,null,null,"金牌 100% 阿拉比卡双份浓缩估算 150 mg（区间 124–176 mg）",null,null],["lavazza_americano_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["lavazza_americano_reg_iced_oro_2shot","标准杯(360mL)",360,"iced","金牌100%阿拉比卡 (Qualità Oro)",0,2,150,[124,176],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 金牌100%阿拉比卡 (Qualità Oro)（2份浓缩）",null,null,null,"标准杯(360mL)冰经典意式美式切换「金牌100%阿拉比卡 (Qualità Oro)」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["lavazza_americano_reg_hot_tierra_2shot","标准杯(360mL)",360,"hot","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯(360mL)(约360mL) / 热 / 大地经典意式拼配(含罗豆)（2份浓缩）",null,null,null,"标准杯(360mL)热经典意式美式切换「大地经典意式拼配(含罗豆)」（2 × 88 mg = 176 mg，区间 150–210 mg）",null,null],["lavazza_americano_reg_hot_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL)(约360mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)热经典意式美式切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["lavazza_buffalo_latte","lavazza","boutique_convenience","Lavazza 拉瓦萨","水牛乳拿铁","Buffalo Milk Latte",["拉瓦萨水牛乳拿铁","醇香拿铁"],"snrnt|lwssnrnt|cxnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["lavazza_buffalo_latte_reg_hot_tierra_2shot","标准杯(360mL)",360,"hot","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯 / 热 / 双份意式拼配浓缩 + 水牛乳",null,null,null,"含 2 份传统意式拼配浓缩（176 mg，区间 150–210 mg）",null,null],["lavazza_buffalo_latte_reg_iced_oro_2shot","标准杯(360mL)",360,"iced","金牌100%阿拉比卡",0,2,150,[124,176],"estimated",16,0,"标准杯 / 冰 / 双份金牌阿拉比卡浓缩",null,null,null,"含 2 份纯阿拉比卡浓缩（150 mg，区间 124–176 mg）",null,null],["lavazza_buffalo_latte_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["lavazza_buffalo_latte_reg_hot_oro_2shot","标准杯(360mL)",360,"hot","金牌100%阿拉比卡",0,2,150,[124,176],"estimated",16,0,"标准杯(360mL)(约360mL) / 热 / 金牌100%阿拉比卡（2份浓缩）",null,null,null,"标准杯(360mL)热水牛乳拿铁切换「金牌100%阿拉比卡」（2 × 75 mg = 150 mg，区间 124–176 mg）",null,null],["lavazza_buffalo_latte_reg_iced_tierra_2shot","标准杯(360mL)",360,"iced","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 大地经典意式拼配(含罗豆)（2份浓缩）",null,null,null,"标准杯(360mL)冰水牛乳拿铁切换「大地经典意式拼配(含罗豆)」（2 × 88 mg = 176 mg，区间 150–210 mg）",null,null],["lavazza_buffalo_latte_reg_iced_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)冰水牛乳拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["lavazza_latte","lavazza","boutique_convenience","Lavazza 拉瓦萨","鲜奶拿铁","Caffè Latte",["拉瓦萨拿铁"],"xnnt|lwsnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["lavazza_latte_reg_hot_tierra_2shot","标准杯(360mL)",360,"hot","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯 / 热 / 双份传统意式拼配浓缩",null,null,null,"含 2 份传统意式拼配浓缩（176 mg，区间 150–210 mg）",null,null],["lavazza_latte_auto_iced_std","标准杯(360mL)",360,"iced","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 大地经典意式拼配(含罗豆)",null,null,null,"标准杯(360mL)冰饮与同规格采用相同浓缩基底，估算 176 mg（区间 150–210 mg）",null,null],["lavazza_latte_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["lavazza_latte_reg_iced_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)冰鲜奶拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["lavazza_cappuccino","lavazza","boutique_convenience","Lavazza 拉瓦萨","意式卡布奇诺","Cappuccino",["拉瓦萨卡布"],"yskbqn|lwskb","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["lavazza_cappuccino_reg_hot_tierra_2shot","标准杯(360mL)",360,"hot","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"标准杯 / 热 / 双份意式拼配浓缩",null,null,null,"含 2 份传统意式拼配浓缩（176 mg，区间 150–210 mg）",null,null]]],["lavazza_espresso","lavazza","boutique_convenience","Lavazza 拉瓦萨","意式浓缩 Espresso","Espresso Italiano",["拉瓦萨浓缩"],"ysnsespresso|lwsns","classic_black",["espresso"],0,"on_sale","2026-12-01",[["lavazza_espresso_single_hot_1shot","单份 Single",30,"hot","大地经典意式拼配(含罗豆)",0,1,88,[75,105],"estimated",16,0,"单份意式浓缩(30mL)",null,null,null,"单份含罗布斯塔拼配浓缩估算 88 mg（区间 75–105 mg）",null,null],["lavazza_espresso_double_hot_2shot","双份 Doppio",60,"hot","大地经典意式拼配(含罗豆)",0,2,176,[150,210],"estimated",16,0,"双份意式浓缩(60mL)",null,null,null,"双份含罗布斯塔拼配浓缩估算 176 mg（区间 150–210 mg）",null,null],["lavazza_espresso_auto_iced_std","单份 Single",30,"iced","大地经典意式拼配(含罗豆)",0,1,88,[75,105],"estimated",16,0,"单份 Single(约30mL) / 冰 / 大地经典意式拼配(含罗豆)",null,null,null,"单份 Single冰饮与同规格采用相同浓缩基底，估算 88 mg（区间 75–105 mg）",null,null]]],["lavazza_mocha","lavazza","boutique_convenience","Lavazza 拉瓦萨","可可摩卡","Caffè Mocha",["拉瓦萨摩卡"],"kkmk|lwsmk","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["lavazza_mocha_reg_hot_tierra_2shot","标准杯(360mL)",360,"hot","大地经典意式拼配(含罗豆)",0,2,188,[158,230],"estimated",16,0,"标准杯 / 热 / 双份意式浓缩 + 意大利可可酱",null,null,null,"双份意式拼配浓缩（176 mg）+ 可可酱（12 mg）= 188 mg（区间 158–230 mg）",null,null],["lavazza_mocha_auto_iced_std","标准杯(360mL)",360,"iced","大地经典意式拼配(含罗豆)",0,2,188,[158,230],"estimated",16,0,"标准杯(360mL)(约360mL) / 冰 / 大地经典意式拼配(含罗豆)",null,null,null,"标准杯(360mL)冰饮与同规格采用相同浓缩基底，估算 188 mg（区间 158–230 mg）",null,null]]],["seesaw_giraffe_americano","seesaw","boutique_convenience","Seesaw Coffee","长颈鹿美式","Giraffe Blend Americano",["seesaw美式","冰美式"],"zjlms|seesawms|bms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["seesaw_americano_reg_iced_2shot","标准杯(360mL)",360,"iced","长颈鹿坚果拼配",0,2,150,[124,176],"estimated",17,0,"标准杯 / 冰 / 双份100%阿拉比卡浓缩",null,null,null,"含 2 份精品阿拉比卡浓缩（150 mg，区间 124–176 mg）",null,null],["seesaw_americano_reg_hot_2shot","标准杯(360mL)",360,"hot","长颈鹿坚果拼配",0,2,150,[124,176],"estimated",17,0,"标准杯 / 热 / 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["seesaw_giraffe_americano_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["seesaw_giraffe_americano_reg_hot_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL)(约360mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)热长颈鹿美式切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["seesaw_zebra_latte","seesaw","boutique_convenience","Seesaw Coffee","斑马拿铁","Zebra Blend Latte",["seesaw拿铁"],"bmnt|seesawnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["seesaw_latte_reg_hot_2shot","标准杯(360mL)",360,"hot","斑马黑巧拼配",0,2,150,[124,176],"estimated",17,0,"标准杯 / 热 / 双份浓缩 + 鲜奶",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["seesaw_latte_reg_iced_2shot","标准杯(360mL)",360,"iced","斑马黑巧拼配",0,2,150,[124,176],"estimated",17,0,"标准杯 / 冰 / 双份浓缩 + 鲜奶",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["seesaw_zebra_latte_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["seesaw_zebra_latte_reg_iced_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL)(约360mL) / 冰 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)冰斑马拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["seesaw_oat_latte","seesaw","boutique_convenience","Seesaw Coffee","虎斑燕麦拿铁","Oat Milk Latte",["seesaw燕麦拿铁","植物基拿铁"],"hbymnt|seesawymnt|zwjnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["seesaw_oat_latte_reg_iced_2shot","标准杯(360mL)",360,"iced","斑马黑巧拼配",0,2,150,[124,176],"estimated",17,0,"标准杯 / 冰 / OATLY燕麦奶 + 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["seesaw_oat_latte_auto_hot_std","标准杯(360mL)",360,"hot","斑马黑巧拼配",0,2,150,[124,176],"estimated",17,0,"标准杯(360mL)(约360mL) / 热 / 斑马黑巧拼配",null,null,null,"标准杯(360mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null],["seesaw_oat_latte_decaf_2shot","标准杯(360mL)",360,"iced","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL) / 切换 2 份低因浓缩（脱因残留约 3%）",null,null,null,"切换 2 份低因浓缩残留咖啡因估算（2 × 6 mg = 12 mg，区间 6–24 mg；低因不等于 0 mg）",null,null],["seesaw_oat_latte_reg_hot_decaf_2shot","标准杯(360mL)",360,"hot","低因意式浓缩豆 (Decaf)",1,2,12,[6,24],"estimated",17,0,"标准杯(360mL)(约360mL) / 热 / 低因意式浓缩豆 (Decaf)（2份浓缩）",null,null,null,"标准杯(360mL)热虎斑燕麦拿铁切换「低因意式浓缩豆 (Decaf)」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["seesaw_flat_white","seesaw","boutique_convenience","Seesaw Coffee","澳白 Flat White","Flat White",["seesaw澳白"],"bflatwhite|seesawb","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["seesaw_flat_white_small_hot_2shot","小杯(260mL)",260,"hot","双份精萃浓缩",0,2,130,[108,152],"estimated",17,0,"小杯 / 热 / 双份精萃短萃",null,null,null,"双份精萃浓缩估算 130 mg（区间 108–152 mg）",null,null],["seesaw_flat_white_auto_iced_std","小杯(260mL)",260,"iced","双份精萃浓缩",0,2,130,[108,152],"estimated",17,0,"小杯(260mL)(约260mL) / 冰 / 双份精萃浓缩",null,null,null,"小杯(260mL)冰饮与同规格采用相同浓缩基底，估算 130 mg（区间 108–152 mg）",null,null]]],["seesaw_gardenia_pear_latte","seesaw","boutique_convenience","Seesaw Coffee","栀子花梨香乌龙拿铁","Gardenia Pear Oolong Coffee Latte",["栀子花拿铁","seesaw茶咖"],"zzhlxwlnt|zzhnt|seesawck","tea_coffee",["espresso","tea"],0,"on_sale","2026-12-01",[["seesaw_gardenia_latte_reg_iced","标准杯(380mL)",380,"iced","精品浓缩 + 栀子乌龙茶底",0,1,117,[92,146],"estimated",17,0,"标准杯 / 冰 / 单份精品浓缩 + 栀子香乌龙茶汤 + 牛奶",null,null,null,"单份浓缩（75 mg）叠加乌龙茶汤基底（42 mg），合计估算 117 mg（区间 92–146 mg）",null,null],["seesaw_gardenia_pear_latte_auto_hot_std","标准杯(380mL)",380,"hot","精品浓缩 + 栀子乌龙茶底",0,1,117,[92,146],"estimated",17,0,"标准杯(380mL)(约380mL) / 热 / 精品浓缩 + 栀子乌龙茶底",null,null,null,"标准杯(380mL)热饮与同规格采用相同浓缩基底，估算 117 mg（区间 92–146 mg）",null,null]]],["seesaw_cold_brew","seesaw","boutique_convenience","Seesaw Coffee","果香冷萃黑咖","Fruity Cold Brew",["seesaw冷萃"],"gxlchk|seesawlc","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["seesaw_cold_brew_reg_iced","标准杯(360mL)",360,"cold_brew","浅中烘花果香冷萃豆",0,null,149,[115,187],"estimated",17,0,"标准杯 / 冷萃去冰净液约 240mL",null,null,null,"去冰净液约 240mL（2.4 × 62 mg = 149 mg，区间 115–187 mg）",null,null]]],["grid_americano","grid","boutique_convenience","Grid Coffee","黑咖（单一产地美式）","Single Origin Americano",["grid美式","grid黑咖"],"hkdycdms|gridms|gridhk|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","classic_black",["espresso"],0,"on_sale","2026-12-01",[["grid_americano_reg_iced_2shot","标准杯(360mL)",360,"iced","SOE 埃塞俄比亚/哥伦比亚单品浓缩",0,2,150,[124,176],"estimated",18,0,"标准杯 / 冰 / 双份SOE浓缩",null,null,null,"含 2 份单一产地阿拉比卡浓缩（150 mg，区间 124–176 mg）",null,null],["grid_americano_reg_hot_2shot","标准杯(360mL)",360,"hot","SOE 埃塞俄比亚/哥伦比亚单品浓缩",0,2,150,[124,176],"estimated",18,0,"标准杯 / 热 / 双份SOE浓缩",null,null,null,"含 2 份单一产地浓缩（150 mg，区间 124–176 mg）",null,null]]],["grid_latte","grid","boutique_convenience","Grid Coffee","拿铁（无糖单一产地）","Single Origin Latte",["grid拿铁"],"ntwtdycd|gridnt|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["grid_latte_reg_hot_2shot","标准杯(360mL)",360,"hot","SOE 单一产地浓缩",0,2,150,[124,176],"estimated",18,0,"标准杯 / 热 / 双份SOE浓缩 + 鲜牛乳",null,null,null,"含 2 份单一产地浓缩（150 mg，区间 124–176 mg）",null,null],["grid_latte_reg_iced_2shot","标准杯(360mL)",360,"iced","SOE 单一产地浓缩",0,2,150,[124,176],"estimated",18,0,"标准杯 / 冰 / 双份SOE浓缩 + 鲜牛乳",null,null,null,"含 2 份单一产地浓缩（150 mg，区间 124–176 mg）",null,null]]],["grid_dirty","grid","boutique_convenience","Grid Coffee","Dirty","Single Origin Dirty",["grid dirty"],"dirty|griddirty|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","milk_coffee",["ristretto"],0,"on_sale","2026-12-01",[["grid_dirty_small_iced_2shot","标准份(200mL)",200,"iced","SOE 双份精萃浓缩",0,2,130,[108,152],"estimated",18,0,"冰博克牛乳 + 双份精萃SOE浓缩",null,null,null,"双份精萃浓缩估算 130 mg（区间 108–152 mg）",null,null]]],["grid_cold_brew","grid","boutique_convenience","Grid Coffee","单一产地冷萃","Single Origin Cold Brew",["grid冷萃"],"dycdlc|gridlc|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["grid_cold_brew_reg_iced","标准杯(350mL)",350,"cold_brew","SOE 肯尼亚/埃塞冷萃单品豆",0,null,149,[115,187],"estimated",18,0,"标准杯 / 去冰冷萃净液约 240mL",null,null,null,"去冰冷萃净液约 240mL（2.4 × 62 mg = 149 mg，区间 115–187 mg）",null,null]]],["grid_pour_over","grid","boutique_convenience","Grid Coffee","手冲单品咖啡","Single Origin Pour-Over",["grid手冲"],"scdpkf|gridsc|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["drip_brew"],0,"on_sale","2026-12-01",[["grid_pour_over_hot_15g","标准杯(225mL)",225,"hot","15g 单一产地手冲粉",0,null,150,[120,180],"estimated",18,0,"15g 咖啡粉 1:15 手冲萃取",null,null,null,"15g 阿拉比卡手冲粉萃取约 150 mg（区间 120–180 mg）",null,null]]],["parcafe_americano","parcafe","boutique_convenience","全家湃客咖啡","湃客经典美式","Parcafe Americano",["全家美式","湃客冰美式","全家冰美式"],"pkjdms|qjms|pkbms|qjbms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["parcafe_americano_large_iced_2shot","大杯(480mL)",480,"iced","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 冰 / 双份浓缩标准出品",null,null,null,"全家大杯冰美式标配 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_americano_large_hot_2shot","大杯(400mL)",400,"hot","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 热 / 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_americano_large_iced_decaf_2shot","大杯(480mL)",480,"iced","欧盟标准低因豆",1,2,12,[6,24],"estimated",19,0,"大杯 / 冰 / 双份低因浓缩（<40mg/杯）",null,null,null,"双份低因浓缩残留估算 12 mg（区间 6–24 mg，符合其低因标准）",null,null],["parcafe_americano_large_hot_decaf_2shot","大杯(400mL)",400,"hot","欧盟标准低因豆",1,2,12,[6,24],"estimated",19,0,"大杯(400mL)(约400mL) / 热 / 欧盟标准低因豆（2份浓缩）",null,null,null,"大杯(400mL)热湃客经典美式切换「欧盟标准低因豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["parcafe_extra_americano","parcafe","boutique_convenience","全家湃客咖啡","湃客特浓美式","Extra Strong Americano",["全家加浓美式","湃客浓美式"],"pktnms|qjjnms|pknms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["parcafe_extra_americano_large_iced_3shot","大杯(480mL)",480,"iced","100%阿拉比卡金奖拼配",0,3,225,[186,264],"estimated",19,0,"大杯 / 冰 / 3份浓缩",null,null,null,"特浓美式按 3 份浓缩估算 225 mg（区间 186–264 mg）",null,null],["parcafe_extra_americano_auto_hot_std","大杯(480mL)",480,"hot","100%阿拉比卡金奖拼配",0,3,225,[186,264],"estimated",19,0,"大杯(480mL)(约480mL) / 热 / 100%阿拉比卡金奖拼配",null,null,null,"大杯(480mL)热饮与同规格采用相同浓缩基底，估算 225 mg（区间 186–264 mg）",null,null]]],["parcafe_latte","parcafe","boutique_convenience","全家湃客咖啡","湃客经典拿铁","Parcafe Latte",["全家拿铁","湃客冰拿铁"],"pkjdnt|qjnt|pkbnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["parcafe_latte_large_hot_2shot","大杯(400mL)",400,"hot","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 热 / 鲜牛奶 + 双份浓缩",null,null,null,"大杯拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_latte_large_iced_2shot","大杯(480mL)",480,"iced","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 冰 / 鲜牛奶 + 双份浓缩",null,null,null,"大杯冰拿铁含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_latte_large_hot_decaf_2shot","大杯(400mL)",400,"hot","欧盟标准低因豆",1,2,12,[6,24],"estimated",19,0,"大杯 / 热 / 双份低因浓缩",null,null,null,"低因拿铁残留估算 12 mg（区间 6–24 mg）",null,null],["parcafe_latte_large_iced_decaf_2shot","大杯(480mL)",480,"iced","欧盟标准低因豆",1,2,12,[6,24],"estimated",19,0,"大杯(480mL)(约480mL) / 冰 / 欧盟标准低因豆（2份浓缩）",null,null,null,"大杯(480mL)冰湃客经典拿铁切换「欧盟标准低因豆」（2 × 6 mg = 12 mg，区间 6–24 mg）",null,null]]],["parcafe_coconut_latte","parcafe","boutique_convenience","全家湃客咖啡","湃客厚椰拿铁","Coconut Latte",["全家生椰拿铁"],"pkhynt|qjsynt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["parcafe_coconut_latte_large_iced_2shot","大杯(480mL)",480,"iced","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 冰 / 厚椰乳 + 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_coconut_latte_auto_hot_std","大杯(480mL)",480,"hot","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯(480mL)(约480mL) / 热 / 100%阿拉比卡金奖拼配",null,null,null,"大杯(480mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["parcafe_oat_latte","parcafe","boutique_convenience","全家湃客咖啡","湃客燕麦拿铁","Oat Latte",["全家燕麦拿铁"],"pkymnt|qjymnt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["parcafe_oat_latte_large_hot_2shot","大杯(400mL)",400,"hot","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯 / 热 / 燕麦奶 + 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["parcafe_oat_latte_auto_iced_std","大杯(400mL)",400,"iced","100%阿拉比卡金奖拼配",0,2,150,[124,176],"estimated",19,0,"大杯(400mL)(约400mL) / 冰 / 100%阿拉比卡金奖拼配",null,null,null,"大杯(400mL)冰饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["conv_7coffee_americano","convenience","boutique_convenience","7-Eleven / 罗森现磨","7咖啡·经典美式","7-Coffee Americano",["711美式","711冰美式","7咖啡美式"],"7kfjdms|711ms|711bms|7kfms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["conv_7coffee_americano_large_iced_2shot","大杯(460mL)",460,"iced","全自动现磨阿拉比卡拼配",0,2,150,[124,176],"estimated",20,0,"大杯 / 冰 / 约17g粉双份浓缩当量",null,null,null,"便利店大杯现磨冰美式按标准双份浓缩估算 150 mg（区间 124–176 mg）",null,null],["conv_7coffee_americano_reg_hot_2shot","中大杯(360mL)",360,"hot","全自动现磨阿拉比卡拼配",0,2,150,[124,176],"estimated",20,0,"热美式 / 双份浓缩当量",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["conv_7coffee_latte","convenience","boutique_convenience","7-Eleven / 罗森现磨","7咖啡·经典拿铁","7-Coffee Latte",["711拿铁","711冰拿铁"],"7kfjdnt|711nt|711bnt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["conv_7coffee_latte_large_iced_2shot","大杯(460mL)",460,"iced","全自动现磨阿拉比卡拼配",0,2,150,[124,176],"estimated",20,0,"大杯 / 冰 / 鲜牛奶 + 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["conv_7coffee_latte_reg_hot_2shot","中大杯(360mL)",360,"hot","全自动现磨阿拉比卡拼配",0,2,150,[124,176],"estimated",20,0,"热拿铁 / 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null]]],["conv_lawson_americano","convenience","boutique_convenience","7-Eleven / 罗森现磨","罗森·现磨美式咖啡","Lawson Americano",["罗森冰美式","罗森美式","熬点咖啡美式"],"lsxmmskf|lsbms|lsms|dkfms","classic_black",["espresso"],0,"on_sale","2026-12-01",[["conv_lawson_americano_large_iced_2shot","大杯(480mL)",480,"iced","深烘意式现磨拼配",0,2,150,[124,176],"estimated",20,0,"大杯 / 冰 / 双份浓缩当量",null,null,null,"按标准双份浓缩估算 150 mg（区间 124–176 mg）",null,null],["conv_lawson_americano_large_hot_2shot","大杯(400mL)",400,"hot","深烘意式现磨拼配",0,2,150,[124,176],"estimated",20,0,"大杯 / 热 / 双份浓缩当量",null,null,null,"按标准双份浓缩估算 150 mg（区间 124–176 mg）",null,null]]],["conv_lawson_latte","convenience","boutique_convenience","7-Eleven / 罗森现磨","罗森·现磨拿铁 / 生椰拿铁","Lawson Latte / Coconut Latte",["罗森冰拿铁","罗森生椰拿铁"],"lsxmntsynt|lsbnt|lssynt","milk_coffee",["espresso"],0,"on_sale","2026-12-01",[["conv_lawson_latte_large_iced_2shot","大杯(480mL)",480,"iced","深烘意式现磨拼配",0,2,150,[124,176],"estimated",20,0,"大杯 / 冰 / 牛奶或生椰乳 + 双份浓缩",null,null,null,"含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["conv_lawson_latte_auto_hot_std","大杯(480mL)",480,"hot","深烘意式现磨拼配",0,2,150,[124,176],"estimated",20,0,"大杯(480mL)(约480mL) / 热 / 深烘意式现磨拼配",null,null,null,"大杯(480mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["chagee_boya_juexian","chagee","fresh_tea","霸王茶姬","伯牙绝弦","Jasmine Green Milk Tea (Boya Juexian)",["霸王茶姬伯牙绝弦","茉莉雪芽鲜奶茶","byjx"],"byjx|bwcjbyjx|mlxyxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_boya_large_iced_official","大杯(约650mL)",650,"iced","茉莉雪芽原叶茶底",0,null,117,[105,138],"official",21,0,"大杯 / 标准冰 / 不另外加糖（官方2星中等咖啡因档）",117.2,"mg/杯",null,"霸王茶姬官方健康计算器与产品身份证披露大杯标准冰伯牙绝弦约 117.2 mg/杯（取整 117 mg）",null,null],["chagee_boya_medium_iced_official","中杯(约470mL)",470,"iced","茉莉雪芽原叶茶底",0,null,103,[90,118],"official",21,0,"中杯 / 标准冰 / 不另外加糖",103,"mg/杯",null,"霸王茶姬官方健康计算器中杯伯牙绝弦参考值约 103 mg/杯",null,null],["chagee_boya_large_hot_est","大杯(约580mL)",580,"hot","茉莉雪芽原叶茶底",0,null,133,[104,171],"estimated",21,0,"大杯 / 热饮（无冰块稀释，茶汤净量高于标准冰）",null,null,null,"大杯热饮无冰块占容，茉莉雪芽茶汤净液约 1.45 标准份，估算 133 mg（区间 104–171 mg）",null,null]]],["chagee_boya_light_caffeine","chagee","fresh_tea","霸王茶姬","轻因·伯牙绝弦","Light Caffeine Boya Juexian",["低因伯牙绝弦","轻因茉莉雪芽","qybyjx"],"qybyjx|dybyjx|qymlxy","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_boya_light_large_iced","大杯(约650mL)",650,"iced","超临界脱因/控因茉莉雪芽茶底",0,null,54,[45,65],"official",21,0,"大杯 / 标准冰 / 轻因系列（官方1星 ≤100mg 档，较常规款降约 50%）",54,"mg/杯",null,"霸王茶姬官方公示轻因·伯牙绝弦较常规款降低约 50% 咖啡因，大杯约 53–55 mg/杯",null,null],["chagee_boya_light_medium_iced","中杯(约470mL)",470,"iced","控因茉莉雪芽茶底",0,null,45,[38,55],"official",21,0,"中杯 / 标准冰 / 轻因系列",45,"mg/杯",null,"中杯轻因·伯牙绝弦参考值约 45 mg/杯",null,null]]],["chagee_wanli_mulan","chagee","fresh_tea","霸王茶姬","万里木兰","Ceylon Black Milk Tea (Wanli Mulan)",["霸王茶姬万里木兰","锡兰红茶鲜奶茶","失眠木兰","wlml"],"wlml|bwcjwlml|xlhcxnc|smml","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_mulan_large_iced_official","大杯(约650mL)",650,"iced","锡兰红茶拼配原叶浓茶底",0,null,191,[175,220],"official",21,0,"大杯 / 标准冰（官方高咖啡因代表款，约 31.8mg/100mL）",191,"mg/杯",null,"官方披露每 100mL 约含 31.8 mg 咖啡因，标准冰大杯整杯约 184–200 mg（均值约 191 mg/杯）",null,null],["chagee_mulan_medium_iced_official","中杯(约470mL)",470,"iced","锡兰红茶拼配原叶浓茶底",0,null,145,[130,165],"official",21,0,"中杯 / 标准冰",145,"mg/杯",null,"官方健康计算器中杯万里木兰参考值约 140–150 mg/杯",null,null],["chagee_mulan_large_hot_official","大杯(约580mL)",580,"hot","锡兰红茶拼配原叶浓茶底",0,null,220,[195,240],"official",21,0,"大杯 / 热饮（官方4星 >200mg 高咖啡因档）",220,"mg/杯",null,"万里木兰大杯热饮无冰块稀释，官方计算器整杯可达约 210–235 mg/杯",null,null]]],["chagee_guifu_lanxiang","chagee","fresh_tea","霸王茶姬","桂馥兰香","Osmanthus Oolong Milk Tea (Guifu Lanxiang)",["桂花乌龙鲜奶茶","gflx"],"gflx|ghwlxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_guifu_large_iced","大杯(约650mL)",650,"iced","慢焙乌龙茶窨制桂花茶底",0,null,105,[90,120],"official",21,0,"大杯 / 标准冰（约 22.5mg/100mL）",105,"mg/杯",null,"霸王茶姬官方公示桂馥兰香大杯咖啡因约 105 mg/杯",null,null],["chagee_guifu_medium_iced","中杯(约470mL)",470,"iced","慢焙乌龙茶窨制桂花茶底",0,null,78,[68,92],"official",21,0,"中杯 / 标准冰",78,"mg/杯",null,"中杯桂馥兰香参考值约 78 mg/杯（1星 ≤100mg 档）",null,null]]],["chagee_huatian_oolong","chagee","fresh_tea","霸王茶姬","花田乌龙","White Peach Oolong Milk Tea",["白桃乌龙鲜奶茶","htwl"],"htwl|btwlxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_huatian_medium_iced","中杯(约470mL)",470,"iced","白桃香乌龙原叶茶底",0,null,80,[70,92],"official",21,0,"中杯 / 标准冰",80,"mg/杯",null,"官方健康计算器中杯花田乌龙参考值约 80 mg/杯",null,null],["chagee_huatian_large_iced","大杯(约650mL)",650,"iced","白桃香乌龙原叶茶底",0,null,102,[88,118],"official",21,0,"大杯 / 标准冰",102,"mg/杯",null,"大杯花田乌龙参考值约 102 mg/杯",null,null]]],["chagee_qingqing_nuoshan","chagee","fresh_tea","霸王茶姬","青青糯山","Sticky Rice Aroma Green Milk Tea",["糯香绿茶鲜奶茶","qqns"],"qqns|nxlcxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_nuoshan_large_iced","大杯(约650mL)",650,"iced","云南糯米香绿茶底",0,null,88,[75,100],"official",21,0,"大杯 / 标准冰（官方温和1星档）",88,"mg/杯",null,"官方公示青青糯山属温和绿茶底，大杯约 85–90 mg/杯",null,null],["chagee_nuoshan_medium_iced","中杯(约470mL)",470,"iced","云南糯米香绿茶底",0,null,72,[60,82],"official",21,0,"中杯 / 标准冰",72,"mg/杯",null,"中杯青青糯山参考值约 72 mg/杯",null,null]]],["chagee_xingshi_chunshan","chagee","fresh_tea","霸王茶姬","醒时春山","Longjing Green Milk Tea",["龙井鲜奶茶","xscs"],"xscs|ljxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_chunshan_large_iced","大杯(约650mL)",650,"iced","钱塘龙井绿茶拼配原叶底",0,null,110,[86,142],"estimated",21,0,"大杯 / 标准冰 / 龙井绿茶原叶鲜奶茶",null,null,null,"大杯龙井绿茶鲜奶茶按 1.2 标准份浓萃绿茶底估算 110 mg（区间 86–142 mg）",null,null],["chagee_xingshi_chunshan_auto_hot_std","大杯(约650mL)",650,"hot","钱塘龙井绿茶拼配原叶底",0,null,127,[99,163],"estimated",21,0,"大杯(约650mL)(约650mL) / 热 / 钱塘龙井绿茶拼配原叶底",null,null,null,"大杯(约650mL)热饮按茶底/抹茶实际投料比例估算 127 mg（区间 99–163 mg）",null,null]]],["chagee_rose_puer","chagee","fresh_tea","霸王茶姬","去云南·玫瑰普洱","Yunnan Rose Pu-erh Milk Tea",["玫瑰普洱鲜奶茶","云南普洱奶茶"],"qynmgpe|mgpexnc|ynpenc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chagee_rose_puer_large_hot","大杯(约580mL)",580,"hot","陈香熟普拼配重瓣红玫瑰茶底",0,null,161,[121,207],"estimated",21,0,"大杯 / 热 / 普洱浓茶底鲜奶茶",null,null,null,"熟普茶底咖啡因释放较高，大杯估算 161 mg（区间 121–207 mg）",null,null],["chagee_rose_puer_auto_iced_std","大杯(约580mL)",580,"iced","陈香熟普拼配重瓣红玫瑰茶底",0,null,141,[106,182],"estimated",21,0,"大杯(约580mL)(约580mL) / 冰 / 陈香熟普拼配重瓣红玫瑰茶底",null,null,null,"大杯(约580mL)冰饮按茶底/抹茶实际投料比例估算 141 mg（区间 106–182 mg）",null,null]]],["heytea_pure_lvyancha","heytea","fresh_tea","喜茶","纯绿妍茶后 / 芝芝绿妍茶后","Pure / Cheese Jasmine Green Tea (Lvyan)",["绿妍","芝士绿妍","喜茶绿妍"],"clychzzlych|ly|zsly|xcly","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["heytea_lvyan_reg_iced","标准杯(500mL)",500,"iced","定制绿妍茉莉绿茶底（官方黄灯 50–100mg）",0,null,76,[53,106],"estimated",22,0,"500mL 标准冰 / 纯茶或芝士茶（约 380mL 绿妍纯茶汤）",null,null,null,"对应喜茶官方「黄灯（50–100mg/杯）」分级，380mL 绿妍茶汤估算 76 mg（区间 53–106 mg）",null,null],["heytea_pure_lvyancha_auto_hot_std","标准杯(500mL)",500,"hot","定制绿妍茉莉绿茶底（官方黄灯 50–100mg）",0,null,87,[61,122],"estimated",22,0,"标准杯(500mL)(约500mL) / 热 / 定制绿妍茉莉绿茶底（官方黄灯 50–100mg）",null,null,null,"标准杯(500mL)热饮按茶底/抹茶实际投料比例估算 87 mg（区间 61–122 mg）",null,null]]],["heytea_juicy_grape","heytea","fresh_tea","喜茶","多肉葡萄","Succulent Grape Fruit Tea",["喜茶多肉葡萄","芝芝多肉葡萄"],"drpt|xcdrpt|zzdrpt","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["heytea_grape_reg_blended","标准杯(500mL)",500,"blended","手剥巨峰葡萄冰沙 + 绿妍轻茶底（官方绿灯 <50mg）",0,null,42,[26,62],"estimated",22,0,"500mL 标准杯（官方绿灯低因鲜果茶）",null,null,null,"多肉葡萄以鲜果冰沙为主、绿妍茶汤占比较低，对应喜茶官方「绿灯（<50mg）」估算 42 mg（区间 26–62 mg）",null,null]]],["heytea_cheese_strawberry","heytea","fresh_tea","喜茶","轻芝莓莓 / 芝芝莓莓","Light Cheese Strawberry Green Tea",["芝芝莓莓","喜茶莓莓"],"qzmmzzmm|zzmm|xcmm","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["heytea_strawberry_reg_blended","标准杯(500mL)",500,"blended","鲜草莓冰沙 + 绿妍茶底（官方绿灯/低黄灯）",0,null,42,[26,62],"estimated",22,0,"500mL 标准杯鲜果茶",null,null,null,"鲜果冰沙搭配少量绿妍茶汤，估算 42 mg（区间 26–62 mg）",null,null]]],["heytea_triple_matcha","heytea","fresh_tea","喜茶","三倍厚抹 / 浓抹牛乳茶","Triple Thick Matcha Latte",["喜茶三倍厚抹","浓抹拿铁","厚抹"],"sbhmnmnrc|xcsbhm|nmnt|hm","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["heytea_triple_matcha_reg_iced","标准杯(500mL)",500,"iced","千目纯正碾茶抹茶粉（官方红灯 >100mg）",0,null,120,[96,144],"estimated",22,0,"500mL 标准冰 / 高倍纯抹茶粉调制（约 4g 纯抹茶粉）",null,null,null,"高浓抹茶产品属喜茶「红灯（>100mg）」高咖啡因款，按约 4g 纯抹茶粉估算 120 mg（区间 96–144 mg）",null,null],["heytea_triple_matcha_auto_hot_std","标准杯(500mL)",500,"hot","千目纯正碾茶抹茶粉（官方红灯 >100mg）",0,null,138,[110,166],"estimated",22,0,"标准杯(500mL)(约500mL) / 热 / 千目纯正碾茶抹茶粉（官方红灯 >100mg）",null,null,null,"标准杯(500mL)热饮按茶底/抹茶实际投料比例估算 138 mg（区间 110–166 mg）",null,null]]],["heytea_cloud_coconut_blue","heytea","fresh_tea","喜茶","抹云椰蓝","Matcha Cloud Coconut Blue",["喜茶抹云椰蓝","椰蓝抹茶"],"myyl|xcmyyl|ylmc","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["heytea_coconut_blue_reg_iced","标准杯(500mL)",500,"iced","顶部抹茶云顶 + 藻蓝生椰乳（官方黄灯）",0,null,75,[60,90],"estimated",22,0,"500mL 冰饮 / 约 2.5g 纯抹茶粉调配云顶",null,null,null,"生椰乳与藻蓝蛋白无咖啡因，顶部抹茶含约 2.5g 纯抹茶粉，估算 75 mg（区间 60–90 mg）",null,null]]],["heytea_dancong_milk_tea","heytea","fresh_tea","喜茶","鸭屎香单丛轻乳茶 / 水牛乳双拼","Ya Shi Xiang Dancong Oolong Milk Tea",["喜茶轻乳茶","小奶茉","嫣红牛乳茶"],"ysxdcqrcsnrsp|xcqrc|xnm|yhnrc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["heytea_dancong_milk_reg_iced","标准杯(500mL)",500,"iced","凤凰单丛乌龙浓萃茶底（官方红灯 >100mg）",0,null,115,[88,148],"estimated",22,0,"500mL 标准冰 / 单丛乌龙原叶浓茶底",null,null,null,"单丛浓茶底轻乳茶对应官方「红灯（>100mg）」，估算 115 mg（区间 88–148 mg）",null,null],["heytea_yanhong_black_milk_hot","标准杯(500mL)",500,"hot","经典嫣红红茶浓茶底（官方红灯 >100mg）",0,null,140,[105,180],"estimated",22,0,"500mL 热 / 嫣红红茶原叶牛乳茶",null,null,null,"嫣红红茶牛乳茶茶味浓厚，估算 140 mg（区间 105–180 mg）",null,[23,270,"mg/L","上海市消保委现制奶茶比较试验（51件样品均值 270 mg/L，喜茶在列）","早期消保委比较试验佐证现制原叶浓茶底奶茶普遍在 100mg/杯以上。"]]]],["heytea_coconut_coffee","heytea","fresh_tea","喜茶","喜茶·生椰拿铁 / 冰美式","HEYTEA Coconut Latte / Americano",["喜茶咖啡","喜茶冰美式","喜茶生椰拿铁"],"xcsyntbms|xckf|xcbms|xcsynt","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["heytea_coffee_reg_iced_2shot","标准杯(500mL)",500,"iced","阿拉比卡双份意式浓缩（官方红灯 >100mg）",0,2,150,[124,176],"estimated",22,0,"500mL 冰 / 双份现磨意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,[1,356.8,"mg/kg","2024-04 深圳市消委会现制冰咖啡比较试验（喜茶现磨冰咖在列）","仅作质量浓度参考，不直接乘杯容折算。"]],["heytea_coconut_coffee_auto_hot_std","标准杯(500mL)",500,"hot","阿拉比卡双份意式浓缩（官方红灯 >100mg）",0,2,150,[124,176],"estimated",22,0,"标准杯(500mL)(约500mL) / 热 / 阿拉比卡双份意式浓缩（官方红灯 >100mg）",null,null,null,"标准杯(500mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["nayuki_jasmine_milk_tea","nayuki","fresh_tea","奈雪的茶","奈雪茉莉初雪奶茶 / 八香轻乳茶","Nayuki Jasmine Snow Light Milk Tea",["茉莉初雪","奈雪轻乳茶"],"nxmlcxncbxqrc|mlcx|nxqrc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["nayuki_jasmine_milk_reg_iced","标准大杯(500mL)",500,"iced","金奖茉莉初雪绿茶原叶茶底",0,null,97,[76,124],"estimated",24,0,"500mL 标准冰 / 茉莉初雪鲜奶茶",null,null,null,"茉莉初雪浓萃绿茶底估算 97 mg（区间 76–124 mg）",null,null],["nayuki_jasmine_milk_tea_auto_hot_std","标准大杯(500mL)",500,"hot","金奖茉莉初雪绿茶原叶茶底",0,null,111,[87,143],"estimated",24,0,"标准大杯(500mL)(约500mL) / 热 / 金奖茉莉初雪绿茶原叶茶底",null,null,null,"标准大杯(500mL)热饮按茶底/抹茶实际投料比例估算 111 mg（区间 87–143 mg）",null,null]]],["nayuki_golden_mountain_treasure","nayuki","fresh_tea","奈雪的茶","金色山脉宝藏茶（黑糖珍珠鲜奶茶）","Golden Mountain Black Tea Latte",["金色山脉奶茶","奈雪宝藏茶"],"jssmbcchtzzxnc|jssmnc|nxbcc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["nayuki_golden_mountain_reg_hot","标准杯(500mL)",500,"hot","金色山脉正山小种红茶浓底",0,null,147,[110,189],"estimated",24,0,"500mL 热 / 红茶浓茶底宝藏鲜奶茶",null,null,null,"金色山脉全发酵红茶底浓萃估算 147 mg（区间 110–189 mg）",null,null],["nayuki_golden_mountain_treasure_auto_iced_std","标准杯(500mL)",500,"iced","金色山脉正山小种红茶浓底",0,null,129,[97,166],"estimated",24,0,"标准杯(500mL)(约500mL) / 冰 / 金色山脉正山小种红茶浓底",null,null,null,"标准杯(500mL)冰饮按茶底/抹茶实际投料比例估算 129 mg（区间 97–166 mg）",null,null]]],["nayuki_dancong_treasure","nayuki","fresh_tea","奈雪的茶","鸭屎香宝藏茶 / 鸭屎香轻乳茶","Ya Shi Xiang Dancong Milk Tea",["奈雪鸭屎香","鸭屎香奶茶"],"ysxbccysxqrc|nxysx|ysxnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["nayuki_dancong_reg_iced","标准杯(500mL)",500,"iced","潮州凤凰单丛（鸭屎香）乌龙茶底",0,null,127,[97,163],"estimated",24,0,"500mL 冰 / 鸭屎香单丛乌龙茶底",null,null,null,"凤凰单丛乌龙茶底高香浓泡，估算 127 mg（区间 97–163 mg）",null,null],["nayuki_dancong_treasure_auto_hot_std","标准杯(500mL)",500,"hot","潮州凤凰单丛（鸭屎香）乌龙茶底",0,null,145,[111,186],"estimated",24,0,"标准杯(500mL)(约500mL) / 热 / 潮州凤凰单丛（鸭屎香）乌龙茶底",null,null,null,"标准杯(500mL)热饮按茶底/抹茶实际投料比例估算 145 mg（区间 111–186 mg）",null,null]]],["nayuki_baqi_strawberry_oil_citrus","nayuki","fresh_tea","奈雪的茶","霸气芝士草莓 / 霸气玉油柑","Baqi Cheese Strawberry / Yu Citrus Fruit Tea",["霸气草莓","霸气橙子","霸气葡萄","霸气玉油柑"],"bqzscmbqyyg|bqcm|bqcz|bqpt|bqyyg","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["nayuki_baqi_fruit_large_iced","大杯(650mL)",650,"iced","鲜果冰沙 + 茉莉初雪茶汤基底",0,null,50,[31,74],"estimated",24,0,"650mL 霸气鲜果茶标准杯",null,null,null,"650mL 霸气鲜果茶含约 1.2 份轻果茶绿茶底，估算 50 mg（区间 31–74 mg）",null,null]]],["nayuki_americano_latte","nayuki","fresh_tea","奈雪的茶","奈雪·生椰拿铁 / 冰美式","Nayuki Americano / Coconut Latte",["奈雪美式","奈雪生椰拿铁"],"nxsyntbms|nxms|nxsynt","classic_black",["espresso"],0,"on_sale","2026-12-01",[["nayuki_coffee_large_iced_2shot","大杯(500mL)",500,"iced","阿拉比卡双份意式浓缩",0,2,150,[124,176],"estimated",24,0,"500mL 冰 / 双份现磨意式浓缩",null,null,null,"含 2 份现磨意式浓缩（150 mg，区间 124–176 mg）",null,null],["nayuki_americano_latte_auto_hot_std","大杯(500mL)",500,"hot","阿拉比卡双份意式浓缩",0,2,150,[124,176],"estimated",24,0,"大杯(500mL)(约500mL) / 热 / 阿拉比卡双份意式浓缩",null,null,null,"大杯(500mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["goodme_yunling_jasmine","goodme","fresh_tea","古茗","云岭茉莉白 / 茉莉轻乳茶","Yunling Jasmine White Light Milk Tea",["古茗云岭茉莉白","古茗轻乳茶"],"ylmlbmlqrc|gmylmlb|gmqrc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["goodme_jasmine_milk_large_iced","大杯(500mL)",500,"iced","双窨茉莉绿茶/白茶拼配原叶底",0,null,92,[72,118],"estimated",25,0,"500mL 冰 / 原叶鲜萃轻乳茶",null,null,null,"原叶茉莉茶底轻乳茶估算 92 mg（区间 72–118 mg）",null,null],["goodme_yunling_jasmine_auto_hot_std","大杯(500mL)",500,"hot","双窨茉莉绿茶/白茶拼配原叶底",0,null,106,[83,136],"estimated",25,0,"大杯(500mL)(约500mL) / 热 / 双窨茉莉绿茶/白茶拼配原叶底",null,null,null,"大杯(500mL)热饮按茶底/抹茶实际投料比例估算 106 mg（区间 83–136 mg）",null,null]]],["goodme_longjing_milk_tea","goodme","fresh_tea","古茗","龙井香青团 / 乌龙鲜奶茶","Longjing / Oolong Fresh Milk Tea",["古茗龙井奶茶","古茗大叔奶茶"],"ljxqtwlxnc|gmljnc|gmdsnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["goodme_oolong_milk_large_iced","大杯(500mL)",500,"iced","浓香乌龙/红茶拼配茶底",0,null,121,[92,155],"estimated",25,0,"500mL 冰 / 浓茶底奶茶",null,null,null,"浓萃乌龙奶茶底估算 121 mg（区间 92–155 mg）",null,null],["goodme_longjing_milk_tea_auto_hot_std","大杯(500mL)",500,"hot","浓香乌龙/红茶拼配茶底",0,null,139,[106,179],"estimated",25,0,"大杯(500mL)(约500mL) / 热 / 浓香乌龙/红茶拼配茶底",null,null,null,"大杯(500mL)热饮按茶底/抹茶实际投料比例估算 139 mg（区间 106–179 mg）",null,null]]],["goodme_cheese_grape_passion","goodme","fresh_tea","古茗","超A芝士葡萄 / 百香双重柠","Cheese Grape / Passion Fruit Double Lemon Tea",["超a芝士葡萄","百香双重柠","一杯满百香"],"cazsptbxszn|cazspt|bxszn|ybmbx","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["goodme_fruit_tea_large_iced","大杯(500–650mL)",550,"iced","茉莉毛尖绿茶果茶底",0,null,46,[29,68],"estimated",25,0,"鲜果与绿茶汤调制标准杯",null,null,null,"鲜果绿茶汤基底估算 46 mg（区间 29–68 mg）",null,null]]],["goodme_coconut_latte_orange_americano","goodme","fresh_tea","古茗","古茗·闪萃生椰拿铁 / 大橘美式","GoodMe Coconut Latte / Tangerine Americano",["古茗生椰拿铁","古茗大橘美式","古茗冰美式"],"gmscsyntdjms|gmsynt|gmdjms|gmbms","coconut_plant",["espresso"],0,"on_sale","2026-12-01",[["goodme_coffee_large_iced_2shot","大杯(500mL)",500,"iced","IIAC金奖意式浓缩双份",0,2,150,[124,176],"estimated",25,0,"大杯 / 冰 / 双份高压现萃意式浓缩",null,null,null,"古茗现磨咖啡线标准大杯含 2 份浓缩（150 mg，区间 124–176 mg）",null,null],["goodme_coconut_latte_orange_americano_auto_hot_std","大杯(500mL)",500,"hot","IIAC金奖意式浓缩双份",0,2,150,[124,176],"estimated",25,0,"大杯(500mL)(约500mL) / 热 / IIAC金奖意式浓缩双份",null,null,null,"大杯(500mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["chapanda_jasmine_milk_green","chapanda","fresh_tea","茶百道","茉莉奶绿","Jasmine Milk Green Tea",["茶百道茉莉奶绿"],"mlnl|cbdmlnl","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chapanda_jasmine_medium_iced","中杯(500mL)",500,"iced","七窨茉莉绿茶底",0,null,92,[72,118],"estimated",26,0,"500mL 中杯标准冰",null,null,null,"中杯茉莉奶绿估算 92 mg（区间 72–118 mg）",null,null],["chapanda_jasmine_large_iced","大杯(650mL)",650,"iced","七窨茉莉绿茶底",0,null,115,[90,148],"estimated",26,0,"650mL 大杯标准冰",null,null,null,"大杯茶汤增量约 1.25 倍，估算 115 mg（区间 90–148 mg）",null,null],["chapanda_jasmine_milk_green_auto_hot_std","中杯(500mL)",500,"hot","七窨茉莉绿茶底",0,null,106,[83,136],"estimated",26,0,"中杯(500mL)(约500mL) / 热 / 七窨茉莉绿茶底",null,null,null,"中杯(500mL)热饮按茶底/抹茶实际投料比例估算 106 mg（区间 83–136 mg）",null,null]]],["chapanda_taro_ball_milk_tea","chapanda","fresh_tea","茶百道","招牌芋圆奶茶 / 红茶奶茶","Signature Taro Ball Black Milk Tea",["茶百道芋圆奶茶","奥利奥奶茶"],"zpyynchcnc|cbdyync|lnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chapanda_taro_medium_hot","中杯(500mL)",500,"hot","醇香红茶浓茶底",0,null,140,[105,180],"estimated",26,0,"500mL 热 / 经典红茶底奶茶",null,null,null,"经典浓红茶底奶茶估算 140 mg（区间 105–180 mg）",null,null],["chapanda_taro_ball_milk_tea_auto_iced_std","中杯(500mL)",500,"iced","醇香红茶浓茶底",0,null,123,[92,158],"estimated",26,0,"中杯(500mL)(约500mL) / 冰 / 醇香红茶浓茶底",null,null,null,"中杯(500mL)冰饮按茶底/抹茶实际投料比例估算 123 mg（区间 92–158 mg）",null,null]]],["chapanda_tieguanyin_soy","chapanda","fresh_tea","茶百道","铁观音奶冻 / 豆乳玉麒麟","Tieguanyin Oolong Milk Jelly / Soy Milk Tea",["豆乳玉麒麟","铁观音奶冻"],"tgynddryql|dryql|tgynd","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["chapanda_oolong_medium_iced","中杯(500mL)",500,"iced","安溪铁观音/武夷玉麒麟乌龙茶底",0,null,127,[97,163],"estimated",26,0,"500mL 冰 / 焙火乌龙浓茶底",null,null,null,"焙火乌龙浓茶底估算 127 mg（区间 97–163 mg）",null,null],["chapanda_tieguanyin_soy_auto_hot_std","中杯(500mL)",500,"hot","安溪铁观音/武夷玉麒麟乌龙茶底",0,null,145,[111,186],"estimated",26,0,"中杯(500mL)(约500mL) / 热 / 安溪铁观音/武夷玉麒麟乌龙茶底",null,null,null,"中杯(500mL)热饮按茶底/抹茶实际投料比例估算 145 mg（区间 111–186 mg）",null,null]]],["chapanda_dancong_lemon_tea","chapanda","fresh_tea","茶百道","手捣鸭屎香柠檬茶","Hand-Pounded Ya Shi Xiang Lemon Tea",["鸭屎香柠檬茶","茶百道柠檬茶"],"sdysxnmc|ysxnmc|cbdnmc","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["chapanda_dancong_lemon_large_iced","大杯(650mL)",650,"iced","凤凰单丛（鸭屎香）原叶浓茶汤",0,null,132,[101,170],"estimated",26,0,"650mL 冰锤柠檬茶（约 280mL 浓单丛茶汤 + 冰块香水柠檬）",null,null,null,"手打鸭屎香柠檬茶使用高浓度单丛茶汤压制柠檬酸涩，单杯估算 132 mg（区间 101–170 mg）",null,null]]],["alittle_sijichun_macchiato","alittle","fresh_tea","1点点","四季春玛奇朵 / 四季春茶","Four Seasons Oolong Tea Macchiato",["四季春珍波椰","一点点四季春"],"sjcmqdsjcc|sjczby|yddsjc","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["alittle_sijichun_medium_iced","中杯(500mL)",500,"iced","台式现泡四季春乌龙纯茶汤 + 奶霜",0,null,127,[97,163],"estimated",27,0,"500mL 标准冰 / 大量四季春茶汤基底",null,null,null,"台式纯茶/奶盖茶茶汤体积占比高，中杯估算 127 mg（区间 97–163 mg）",null,null],["alittle_sijichun_large_iced","大杯(660mL)",660,"iced","台式现泡四季春乌龙纯茶汤 + 奶霜",0,null,161,[123,207],"estimated",27,0,"660mL 大杯标准冰",null,null,null,"660mL 大杯估算 161 mg（区间 123–207 mg）",null,null],["alittle_sijichun_macchiato_auto_hot_std","中杯(500mL)",500,"hot","台式现泡四季春乌龙纯茶汤 + 奶霜",0,null,145,[111,186],"estimated",27,0,"中杯(500mL)(约500mL) / 热 / 台式现泡四季春乌龙纯茶汤 + 奶霜",null,null,null,"中杯(500mL)热饮按茶底/抹茶实际投料比例估算 145 mg（区间 111–186 mg）",null,null]]],["alittle_boba_milk_tea","alittle","fresh_tea","1点点","波霸奶茶 / 珍珠奶茶（阿萨姆红茶底）","Classic Boba Black Milk Tea",["一点点波霸奶茶","一点点红茶拿铁","冰淇淋红茶"],"bbnczzncsmhcd|yddbbnc|yddhcnt|bqlhc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["alittle_boba_medium_iced","中杯(500mL)",500,"iced","台式焖泡阿萨姆浓红茶底",0,null,161,[121,207],"estimated",27,0,"500mL 中杯标准冰 / 经典浓红茶底",null,null,null,"台式浓泡红茶奶茶咖啡因较高，中杯估算 161 mg（区间 121–207 mg）",null,[23,270,"mg/L","上海市消保委现制奶茶比较试验（1点点样品在列，全部51件均值 270 mg/L）","历史权威比较试验显示台式浓茶底去冰奶茶咖啡因普遍偏高。"]],["alittle_boba_large_hot","大杯(640mL)",640,"hot","台式焖泡阿萨姆浓红茶底",0,null,203,[152,261],"estimated",27,0,"640mL 大杯热饮 / 无冰浓红茶底",null,null,null,"大杯无冰热奶茶估算 203 mg（区间 152–261 mg）",null,null]]],["alittle_oolong_macchiato","alittle","fresh_tea","1点点","乌龙玛奇朵 / 乌龙拿铁","Heavy Roasted Oolong Tea Latte",["一点点乌龙拿铁","乌龙奶茶"],"wlmqdwlnt|yddwlnt|wlnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["alittle_oolong_medium_iced","中杯(500mL)",500,"iced","重焙火乌龙浓茶底",0,null,138,[106,178],"estimated",27,0,"500mL 中杯标准冰",null,null,null,"重焙乌龙浓泡茶底估算 138 mg（区间 106–178 mg）",null,null],["alittle_oolong_macchiato_auto_hot_std","中杯(500mL)",500,"hot","重焙火乌龙浓茶底",0,null,159,[121,204],"estimated",27,0,"中杯(500mL)(约500mL) / 热 / 重焙火乌龙浓茶底",null,null,null,"中杯(500mL)热饮按茶底/抹茶实际投料比例估算 159 mg（区间 121–204 mg）",null,null]]],["mixue_pearl_milk_tea","mixue","fresh_tea","蜜雪冰城","珍珠奶茶 / 三拼霸霸奶茶","MIXUE Pearl Black Milk Tea",["蜜雪珍珠奶茶","雪王奶茶","椰果奶茶"],"zzncspbbnc|mxzznc|xwnc|ygnc","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["mixue_pearl_medium_iced","中杯(500mL)",500,"iced","红茶原叶泡制茶汤基底",0,null,112,[84,144],"estimated",28,0,"500mL 中杯标准冰",null,null,null,"大众风味红茶奶茶茶汤浓度适中，中杯估算 112 mg（区间 84–144 mg）",null,null],["mixue_pearl_large_hot","大杯(660mL)",660,"hot","红茶原叶泡制茶汤基底",0,null,147,[110,189],"estimated",28,0,"660mL 大杯热饮",null,null,null,"大杯热珍珠奶茶估算 147 mg（区间 110–189 mg）",null,null]]],["mixue_jasmine_milk_green","mixue","fresh_tea","蜜雪冰城","茉莉奶绿","MIXUE Jasmine Milk Green Tea",["蜜雪茉莉奶绿"],"mlnl|mxmlnl","fresh_milk_tea",["tea"],0,"on_sale","2026-12-01",[["mixue_jasmine_medium_iced","中杯(500mL)",500,"iced","茉莉绿茶底",0,null,78,[61,100],"estimated",28,0,"500mL 标准冰",null,null,null,"茉莉绿茶奶茶估算 78 mg（区间 61–100 mg）",null,null],["mixue_jasmine_milk_green_auto_hot_std","中杯(500mL)",500,"hot","茉莉绿茶底",0,null,90,[71,116],"estimated",28,0,"中杯(500mL)(约500mL) / 热 / 茉莉绿茶底",null,null,null,"中杯(500mL)热饮按茶底/抹茶实际投料比例估算 90 mg（区间 71–116 mg）",null,null]]],["mixue_peach_sijichun","mixue","fresh_tea","蜜雪冰城","蜜桃四季春 / 满杯百香果","Peach Four Seasons Oolong Fruit Tea",["蜜桃四季春","满杯百香果","棒打鲜橙"],"mtsjcmbbxg|mtsjc|mbbxg|bdxc","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["mixue_peach_oolong_reg_iced","大杯(600mL)",600,"iced","四季春乌龙/茉莉绿茶果茶底",0,null,48,[30,71],"estimated",28,0,"600mL 鲜果风味茶饮",null,null,null,"果茶轻萃茶汤基底估算 48 mg（区间 30–71 mg）",null,null]]],["mixue_pure_sijichun_tea","mixue","fresh_tea","蜜雪冰城","高山四季春 / 茉莉绿茶（纯茶）","High Mountain Four Seasons Pure Tea",["蜜雪纯茶","高山四季春"],"gssjcmllccc|mxcc|gssjc","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["mixue_pure_tea_large_iced","大杯(600mL)",600,"iced","原叶现泡纯茶汤（去冰约400mL）",0,null,80,[56,112],"estimated",28,0,"600mL 加冰纯茶",null,null,null,"扣除冰量约 400mL 纯茶汤（4 × 20 mg = 80 mg，区间 56–112 mg）",null,null],["mixue_pure_sijichun_tea_auto_hot_std","大杯(600mL)",600,"hot","原叶现泡纯茶汤（去冰约400mL）",0,null,92,[64,129],"estimated",28,0,"大杯(600mL)(约600mL) / 热 / 原叶现泡纯茶汤（去冰约400mL）",null,null,null,"大杯(600mL)热饮按茶底/抹茶实际投料比例估算 92 mg（区间 64–129 mg）",null,null]]],["mixue_americano_latte","mixue","fresh_tea","蜜雪冰城","蜜雪·现磨美式 / 拿铁咖啡","MIXUE Freshly Ground Americano / Latte",["蜜雪美式","蜜雪拿铁"],"mxxmmsntkf|mxms|mxnt","classic_black",["espresso"],0,"on_sale","2026-12-01",[["mixue_coffee_reg_iced_2shot","大杯(480mL)",480,"iced","阿拉比卡现磨浓缩",0,2,150,[124,176],"estimated",28,0,"480mL 冰 / 双份意式浓缩",null,null,null,"含 2 份意式浓缩（150 mg，区间 124–176 mg）",null,null],["mixue_americano_latte_auto_hot_std","大杯(480mL)",480,"hot","阿拉比卡现磨浓缩",0,2,150,[124,176],"estimated",28,0,"大杯(480mL)(约480mL) / 热 / 阿拉比卡现磨浓缩",null,null,null,"大杯(480mL)热饮与同规格采用相同浓缩基底，估算 150 mg（区间 124–176 mg）",null,null]]],["saturnbird_num_series_3g","saturnbird","packaged_homemade","三顿半","数字星球超即溶咖啡 1–6号 (3g经典装)","Saturnbird Number Series 1-6 (3g)",["三顿半小罐","三顿半3g","三顿半1号","三顿半2号","三顿半3号","三顿半4号","三顿半5号","三顿半6号"],"szxqcjrkf16h3gjdz|sdbxg|sdb3g|sdb1h|sdb2h|sdb3h|sdb4h|sdb5h|sdb6h","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["saturnbird_3g_iced_water_milk","单颗小罐(3g纯粉)",280,"iced","100%阿拉比卡超即溶冻干粉(1-6号通用)",0,null,126,[102,150],"estimated",29,0,"单颗 3g 纯冻干粉（兑冰水或冰牛奶整颗饮用）",null,null,null,"3g 纯阿拉比卡冻干咖啡粉完全溶解，估算 3 × 42 mg = 126 mg（合理波动 102–150 mg）",null,null],["saturnbird_3g_hot","单颗小罐(3g纯粉)",250,"hot","100%阿拉比卡超即溶冻干粉(1-6号通用)",0,null,126,[102,150],"estimated",29,0,"单颗 3g 纯冻干粉（热冲整颗饮用）",null,null,null,"3g 纯冻干咖啡粉完全溶解，估算 126 mg（区间 102–150 mg）",null,null]]],["saturnbird_basic_2g","saturnbird","packaged_homemade","三顿半","超即溶快饮装 / 基础系列 (2g小罐)","Saturnbird Super Instant (2g)",["三顿半2g","三顿半大桶装2g","三顿半快饮"],"cjrkyzjcxl2gxg|sdb2g|sdbdtz2g|sdbky","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["saturnbird_2g_ambient","单颗(2g纯粉)",220,"ambient","100%阿拉比卡冻干粉(美式/拿铁拼配)",0,null,84,[68,100],"estimated",29,0,"单颗 2g 纯冻干粉冲调",null,null,null,"2g 纯阿拉比卡冻干粉估算 2 × 42 mg = 84 mg（区间 68–100 mg）",null,null]]],["saturnbird_decaf_0","saturnbird","packaged_homemade","三顿半","0号·脱因超即溶精品咖啡 (3g)","Saturnbird No.0 Decaf (3g)",["三顿半0号","三顿半低因","脱因小罐"],"0htycjrjpkf3g|sdb0h|sdbdy|tyxg","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["saturnbird_decaf_0_3g","单颗(3g脱因粉)",260,"ambient","瑞士水法脱因阿拉比卡冻干粉",1,null,6,[3,12],"estimated",29,0,"单颗 3g 脱因纯咖啡粉（脱因率 >97%，非绝对 0 mg）",null,null,null,"3g 瑞士水法脱因冻干粉残留估算 3 × 2 mg = 6 mg（区间 3–12 mg）",null,null]]],["yongpu_flash_liquid_25g","yongpu","packaged_homemade","永璞 / 隅田川","永璞·闪萃浓缩咖啡液 (25g无糖/榛果)","Yongpu Espresso Liquid Capsule (25g)",["永璞咖啡液","闪萃咖啡液","飞碟咖啡液"],"ypscnskfy25gwtzg|ypkfy|sckfy|fdkfy","rtd_instant",["espresso"],0,"on_sale","2026-12-01",[["yongpu_liquid_25g_official","单颗(25g浓缩液)",250,"ambient","10倍闪萃意式无糖/榛果风味浓缩液",0,null,85,[70,105],"official",30,0,"单颗 25g 便携浓缩咖啡液（兑水或奶约 250mL）",85,"mg/颗",null,"永璞官方产品客服与检测说明单颗 25g 经典闪萃咖啡液含咖啡因约 85 mg/颗",null,null]]],["yongpu_cocoa_liquid_25g","yongpu","packaged_homemade","永璞 / 隅田川","永璞·黑巧摩卡闪萃咖啡液 (25g)","Yongpu Dark Cocoa Coffee Liquid",["永璞摩卡液","永璞可可咖啡液"],"yphqmksckfy25g|ypmky|ypkkkfy","mocha_cocoa",["espresso","cocoa"],0,"on_sale","2026-12-01",[["yongpu_cocoa_liquid_25g_est","单颗(25g浓缩液)",250,"ambient","闪萃咖啡液 + 可可液配料",0,null,81,[66,102],"estimated",30,0,"单颗 25g 含可可风味浓缩液",null,null,null,"约 22g 咖啡浓缩液（75 mg）叠加可可配料（6 mg），合计约 81 mg（区间 66–102 mg）",null,null]]],["yongpu_ufo_freeze_dried","yongpu","packaged_homemade","永璞 / 隅田川","永璞·飞碟冻干精品即溶咖啡 (2.5g)","Yongpu UFO Freeze-Dried Coffee (2.5g)",["永璞冻干","飞碟咖啡"],"ypfddgjpjrkf25g|ypdg|fdkf","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["yongpu_ufo_2_5g_ambient","单颗(2.5g纯粉)",240,"ambient","100%阿拉比卡飞碟冻干粉",0,null,105,[85,125],"estimated",30,0,"单颗 2.5g 冻干纯咖啡粉",null,null,null,"2.5g 纯阿拉比卡冻干粉估算 2.5 × 42 mg = 105 mg（区间 85–125 mg）",null,null]]],["tasogare_drip_bag_10g","yongpu","packaged_homemade","永璞 / 隅田川","隅田川·锁鲜挂耳咖啡 (10g/包)","Tasogare Drip Bag Coffee (10g)",["隅田川挂耳","小红袋挂耳","挂耳咖啡"],"ytcsxgekf10gb|ytcge|xhdge|gekf","cold_brew",["drip_brew"],0,"on_sale","2026-12-01",[["tasogare_drip_10g_hot","单包挂耳(10g粉)",180,"hot","100%阿拉比卡研磨挂耳粉",0,null,100,[80,120],"estimated",30,0,"单包 10g 研磨咖啡粉热冲约 150–180mL",null,null,null,"标准 10g 挂耳包热冲萃出约 10 × 10 mg = 100 mg（区间 80–120 mg）",null,null]]],["tasogare_capsule_liquid_18g","yongpu","packaged_homemade","永璞 / 隅田川","隅田川·百搭锁鲜胶囊咖啡液 (18g)","Tasogare Capsule Coffee Liquid (18g)",["隅田川咖啡液","隅田川胶囊液"],"ytcbdsxjnkfy18g|ytckfy|ytcjny","rtd_instant",["espresso"],0,"on_sale","2026-12-01",[["tasogare_liquid_18g_ambient","单颗(18g浓缩液)",200,"ambient","13倍鲜萃无糖咖啡液",0,null,61,[50,76],"estimated",30,0,"单颗 18g 胶囊咖啡液",null,null,null,"18g 鲜萃浓缩咖啡液估算 1.8 × 34 mg = 61 mg（区间 50–76 mg）",null,null]]],["nespresso_original_arabica","nespresso","packaged_homemade","Nespresso 奈斯派索","佛罗伦萨阿佩奇欧浓缩胶囊 (Arpeggio)","Nespresso Ispirazione Firenze Arpeggio",["阿佩奇欧","arpeggio","佛罗伦萨胶囊","紫管胶囊","nespresso浓缩","经典胶囊"],"fllspqonsjnarpeggio|pqo|arpeggio|fllsjn|zgjn|nespressons|jdjn","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_arabica_40ml","单颗 Espresso(40mL)",40,"hot","阿佩奇欧 Arpeggio 纯阿拉比卡深烘(强度9)",0,1,65,[58,72],"official",31,0,"单颗 Firenze Arpeggio 铝胶囊（40mL 浓缩萃取）",65,"mg/颗",null,"Nespresso 官方披露纯阿拉比卡经典浓缩阿佩奇欧（Arpeggio）单颗含咖啡因约 63–65 mg",null,null]]],["nespresso_original_intense","nespresso","packaged_homemade","Nespresso 奈斯派索","巴勒莫卡萨高因浓缩胶囊 (Kazaar)","Nespresso Ispirazione Palermo Kazaar",["卡萨","卡莎","巴勒莫","kazaar","palermo","高因胶囊","高强度浓缩胶囊"],"blmksgynsjnkazaar|ks|blm|kazaar|palermo|gyjn|gqdnsjn","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_intense_40ml","单颗 Espresso(40mL)",40,"hot","卡萨 Kazaar 水洗罗布斯塔高比例拼配(强度12)",0,1,120,[110,135],"official",31,0,"单颗 Palermo Kazaar 超高强度胶囊（25–40mL 萃取）",120,"mg/颗",null,"Nespresso 官方明确标示卡萨（Kazaar）因高比例罗布斯塔豆拼配，单颗咖啡因达约 120 mg（Original 系列最高）",null,null]]],["nespresso_orig_napoli","nespresso","packaged_homemade","Nespresso 奈斯派索","那不勒斯极深烘浓缩胶囊 (Napoli)","Nespresso Ispirazione Napoli",["那不勒斯","napoli","那不勒斯胶囊","强度13胶囊"],"nblsjshnsjnnapoli|nbls|napoli|nblsjn|qd13jn","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_napoli_40ml","单颗 Espresso(40mL)",40,"hot","那不勒斯 Napoli 乌干达罗布斯塔拼配(强度13)",0,1,109,[98,122],"official",31,0,"单颗 Ispirazione Napoli 浓缩胶囊（25–40mL 萃取）",109,"mg/颗",null,"Nespresso 官方单颗披露值：那不勒斯（Napoli）融合罗布斯塔重度深烘，单颗咖啡因约 109 mg",null,null]]],["nespresso_orig_ristretto","nespresso","packaged_homemade","Nespresso 奈斯派索","意大利芮斯崔朵浓缩胶囊 (Ristretto Italiano)","Nespresso Ispirazione Ristretto Italiano",["芮斯崔朵","ristretto italiano","ristretto胶囊","黑管胶囊","芮斯崔朵低因"],"ydlrscdnsjnristrettoitaliano|rscd|ristrettoitaliano|ristrettojn|hgjn|rscddy","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_ristretto_regular","单颗 Ristretto/Espresso(25–40mL)",40,"hot","经典芮斯崔朵(含少许罗布斯塔拼配·强度10)",0,1,75,[66,85],"official",31,0,"单颗 Ristretto Italiano 胶囊（25–40mL 萃取）",75,"mg/颗",null,"Nespresso 官方披露经典芮斯崔朵（含少量罗布斯塔提醇）单颗含咖啡因约 75 mg",null,null],["nespresso_orig_ristretto_decaf","单颗 Ristretto/Espresso(25–40mL)",40,"hot","芮斯崔朵低因款 (Ristretto Decaffeinato)",1,1,3,[2,6],"official",31,0,"单颗 Ristretto Italiano Decaffeinato 低因胶囊",3,"mg/颗",null,"Nespresso 官方标示脱因芮斯崔朵单颗残留咖啡因约 3 mg（不等于 0 mg）",null,null]]],["nespresso_orig_roma_venezia","nespresso","packaged_homemade","Nespresso 奈斯派索","罗马 / 威尼斯 / 莉梵朵经典浓缩胶囊 (Roma / Venezia / Livanto)","Nespresso Ispirazione Roma / Venezia / Genova Livanto",["罗马胶囊","威尼斯胶囊","莉梵朵","热那亚莉梵朵","roma","venezia","livanto"],"lmwnslfdjdnsjnromavenezialivanto|lmjn|wnsjn|lfd|rnylfd|roma|venezia|livanto","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_roma_40ml","单颗 Espresso(40mL)",40,"hot","罗马 Roma 均衡木质香(强度8)",0,1,63,[55,72],"official",31,0,"单颗 Ispirazione Roma 浓缩胶囊（40mL 萃取）",63,"mg/颗",null,"Nespresso 官方披露罗马（Roma）单颗咖啡因约 63 mg",null,null],["nespresso_orig_venezia_40ml","单颗 Espresso(40mL)",40,"hot","威尼斯 Venezia 醇厚焦糖烘焙香(强度8)",0,1,77,[68,88],"official",31,0,"单颗 Ispirazione Venezia 浓缩胶囊（40mL 萃取）",77,"mg/颗",null,"Nespresso 官方披露威尼斯（Venezia）单颗咖啡因约 77 mg",null,null],["nespresso_orig_livanto_40ml","单颗 Espresso(40mL)",40,"hot","热那亚莉梵朵 Genova Livanto 圆润焦糖香(强度6)",0,1,64,[56,72],"official",31,0,"单颗 Genova Livanto 浓缩胶囊（40mL 萃取）",64,"mg/颗",null,"Nespresso 官方披露莉梵朵（Livanto）纯阿拉比卡胶囊单颗咖啡因约 64 mg",null,null]]],["nespresso_orig_volluto","nespresso","packaged_homemade","Nespresso 奈斯派索","沃鲁托 / 科斯 / 卡普里乔轻中烘浓缩胶囊 (Volluto / Cosi / Capriccio)","Nespresso Espresso Volluto / Cosi / Capriccio",["沃鲁托","科斯","卡普里乔","volluto","cosi","capriccio","金管胶囊"],"wltkskplqqzhnsjnvollutocosicapriccio|wlt|ks|kplq|volluto|cosi|capriccio|jgjn","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_volluto_40ml","单颗 Espresso(40mL)",40,"hot","沃鲁托 Volluto 甜润谷物果香(强度4)",0,1,60,[52,68],"official",31,0,"单颗 Volluto 轻度烘焙浓缩胶囊（40mL 萃取）",60,"mg/颗",null,"Nespresso 官方披露沃鲁托（Volluto）虽强度仅 4，但属纯阿拉比卡轻烘，单颗仍含约 60 mg 咖啡因",null,null],["nespresso_orig_cosi_40ml","单颗 Espresso(40mL)",40,"hot","科斯 Cosi 柑橘谷物轻烘(强度4)",0,1,62,[54,70],"official",31,0,"单颗 Cosi 浓缩胶囊（40mL 萃取）",62,"mg/颗",null,"Nespresso 官方披露科斯（Cosi）纯阿拉比卡胶囊单颗含咖啡因约 62 mg",null,null],["nespresso_orig_capriccio_40ml","单颗 Espresso(40mL)",40,"hot","卡普里乔 Capriccio 谷物微酸拼配(强度5)",0,1,67,[58,76],"official",31,0,"单颗 Capriccio 浓缩胶囊（40mL 萃取）",67,"mg/颗",null,"Nespresso 官方披露卡普里乔（Capriccio，含少量罗布斯塔）单颗含咖啡因约 67 mg",null,null]]],["nespresso_original_decaf","nespresso","packaged_homemade","Nespresso 奈斯派索","Original 低因浓缩胶囊（阿佩奇欧低因 / 沃鲁托低因）","Nespresso Arpeggio / Volluto Decaffeinato",["nespresso低因","奈斯派索低因","阿佩奇欧低因","沃鲁托低因","低因胶囊","decaffeinato"],"originaldynsjnpqodywltdy|nespressody|nspsdy|pqody|wltdy|dyjn|decaffeinato","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_decaf_40ml","单颗 Espresso(40mL)",40,"hot","阿佩奇欧低因 Arpeggio Decaffeinato(水洗脱因)",1,1,4,[2,6],"official",31,0,"单颗 Arpeggio Decaffeinato 低因胶囊（40mL 萃取）",4,"mg/颗",null,"Nespresso 官方标示脱因胶囊每颗残留咖啡因约 2–6 mg（均值约 4 mg，不等于零）",null,null],["nespresso_orig_volluto_decaf_40ml","单颗 Espresso(40mL)",40,"hot","沃鲁托低因 Volluto Decaffeinato(水洗脱因)",1,1,4,[2,6],"official",31,0,"单颗 Volluto Decaffeinato 低因胶囊（40mL 萃取）",4,"mg/颗",null,"Nespresso 官方标示沃鲁托低因胶囊每颗残留约 3–5 mg（均值约 4 mg）",null,null]]],["nespresso_original_lungo","nespresso","packaged_homemade","Nespresso 奈斯派索","环游世界大杯胶囊（东京 / 上海 / 斯德哥尔摩 / 维也纳 110mL）","Nespresso World Explorations Lungo (Tokyo / Shanghai / Stockholm / Vienna)",["lungo胶囊","大杯胶囊","东京胶囊","东京唯沃托","上海胶囊","上海大杯","斯德哥尔摩","维也纳胶囊","tokyo lungo","shanghai lungo","stockholm lungo","vienna lungo"],"hysjdbjndjshsdgemwyn110ml|lungojn|dbjn|djjn|djwwt|shjn|shdb|sdgem|wynjn|tokyolungo|shanghailungo|stockholmlungo|viennalungo","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_lungo_110ml","单颗 Lungo(110mL)",110,"hot","东京唯沃托 / 上海大杯 (纯阿拉比卡约5.8g粉)",0,1,82,[74,92],"official",31,0,"单颗 Tokyo Vivalto Lungo / Shanghai Lungo 大杯胶囊（110mL 长萃）",82,"mg/颗",null,"Nespresso 官方披露东京（Tokyo）与上海（Shanghai，含中国云南豆拼配）110mL 大杯胶囊单颗含咖啡因约 82 mg",null,null],["nespresso_orig_stockholm_110ml","单颗 Lungo(110mL)",110,"hot","斯德哥尔摩馥缇奇欧 Stockholm Lungo(强度8)",0,1,80,[72,90],"official",31,0,"单颗 Stockholm Fortissio Lungo 大杯胶囊（110mL 长萃）",80,"mg/颗",null,"Nespresso 官方披露斯德哥尔摩大杯胶囊（纯阿拉比卡重度烘焙）单颗含咖啡因约 80 mg",null,null],["nespresso_orig_vienna_110ml","单颗 Lungo(110mL)",110,"hot","维也纳利尼兹欧 Vienna Linizio Lungo(强度6)",0,1,75,[66,85],"official",31,0,"单颗 Vienna Linizio Lungo 大杯胶囊（110mL 长萃）",75,"mg/颗",null,"Nespresso 官方披露维也纳大杯胶囊单颗含咖啡因约 75 mg",null,null]]],["nespresso_orig_capetown_lungo","nespresso","packaged_homemade","Nespresso 奈斯派索","环游世界高因大杯胶囊（开普敦 / 布宜诺斯艾利斯 110mL）","Nespresso Cape Town Envivo / Buenos Aires Lungo",["开普敦胶囊","开普敦恩维沃","布宜诺斯艾利斯","cape town lungo","envivo lungo","buenos aires lungo"],"hysjgydbjnkpdbynsls110ml|kpdjn|kpdeww|bynsls|capetownlungo|envivolungo|buenosaireslungo","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_capetown_110ml","单颗 Lungo(110mL)",110,"hot","开普敦恩维沃 Cape Town Envivo(含罗布斯塔·强度10)",0,1,110,[98,122],"official",31,0,"单颗 Cape Town Envivo Lungo 大杯胶囊（110mL 长萃）",110,"mg/颗",null,"Nespresso 官方披露开普敦大杯（含印度罗布斯塔豆）单颗含咖啡因约 110 mg，明显高于普通纯阿豆 Lungo",null,null],["nespresso_orig_buenos_aires_110ml","单颗 Lungo(110mL)",110,"hot","布宜诺斯艾利斯 Buenos Aires(含水洗罗豆·强度4)",0,1,104,[92,116],"official",31,0,"单颗 Buenos Aires Lungo 大杯胶囊（110mL 长萃）",104,"mg/颗",null,"Nespresso 官方披露布宜诺斯艾利斯虽浅烘（强度4），但拼配乌干达水洗罗布斯塔且粉量较大，单颗达约 104 mg",null,null]]],["nespresso_orig_master_origins","nespresso","packaged_homemade","Nespresso 奈斯派索","大师匠心单一产地胶囊（印度 / 印尼 / 哥伦比亚 / 埃塞 / 尼加拉瓜）","Nespresso Master Origins (India / Indonesia / Colombia / Ethiopia / Nicaragua)",["大师匠心","master origin","印度胶囊","印尼胶囊","哥伦比亚胶囊","埃塞俄比亚胶囊","尼加拉瓜胶囊"],"dsjxdycdjnydynglbysnjlg|dsjx|masterorigin|ydjn|ynjn|glbyjn|sebyjn|njlgjn","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_mo_india_40ml","单颗 Espresso(40mL)",40,"hot","印度 India 季风罗布斯塔拼配(强度11)",0,1,85,[72,102],"official",31,0,"单颗 Master Origin India 胶囊（40mL 萃取）",85,"mg/颗",null,"Nespresso 大师匠心印度款拼配季风处理罗布斯塔豆，单颗咖啡因约 85 mg",null,null],["nespresso_orig_mo_indonesia_40ml","单颗 Espresso(40mL)",40,"hot","印度尼西亚 Indonesia 湿刨法阿拉比卡(强度8)",0,1,72,[62,82],"official",31,0,"单颗 Master Origin Indonesia 胶囊（40mL 萃取）",72,"mg/颗",null,"Nespresso 官方披露大师匠心印尼湿刨法阿拉比卡胶囊单颗含咖啡因约 72 mg",null,null],["nespresso_orig_mo_colombia_ethiopia_40ml","单颗 Espresso(40mL)",40,"hot","哥伦比亚 / 埃塞俄比亚 / 尼加拉瓜(纯阿拉比卡)",0,1,65,[56,74],"official",31,0,"单颗 Master Origin Colombia / Ethiopia / Nicaragua 胶囊（40mL 萃取）",65,"mg/颗",null,"Nespresso 官方披露哥伦比亚、埃塞俄比亚与尼加拉瓜三款纯阿拉比卡产地胶囊单颗均值约 65 mg",null,null]]],["nespresso_orig_barista_creations","nespresso","packaged_homemade","Nespresso 奈斯派索","咖啡师创意之选·奶咖与风味胶囊（Scuro / Chiaro / Corto / 焦糖香草榛果）","Nespresso Barista Creations (Scuro / Chiaro / Corto / Caramello / Vaniglia / Nocciola)",["咖啡师创意之选","barista creations","scuro","chiaro","corto","斯库罗","奇亚罗","科尔托","焦糖胶囊","香草胶囊","榛果胶囊","caramello","vaniglia","nocciola"],"kfscyzxnkyfwjnscurochiarocortojtxczg|kfscyzx|baristacreations|scuro|chiaro|corto|skl|qyl|ket|jtjn|xcjn|zgjn|caramello|vaniglia|nocciola","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_barista_scuro_40ml","单颗浓缩基底(25–40mL)",40,"hot","斯库罗 Scuro 中深烘醇厚奶咖基底",0,1,73,[64,82],"official",31,0,"单颗 Barista Creations Scuro 胶囊（兑牛奶前后咖啡因总量一致）",73,"mg/颗",null,"Nespresso 官方披露 Original 斯库罗（Scuro）奶咖胶囊单颗含咖啡因约 73 mg",null,null],["nespresso_orig_barista_chiaro_40ml","单颗浓缩基底(25–40mL)",40,"hot","奇亚罗 Chiaro 浅烘丝滑焦糖甜感基底",0,1,49,[42,58],"official",31,0,"单颗 Barista Creations Chiaro 胶囊",49,"mg/颗",null,"Nespresso 官方披露奇亚罗（Chiaro）采用肯尼亚与印尼纯阿拉比卡轻柔短萃，单颗咖啡因仅约 49 mg",null,null],["nespresso_orig_barista_corto_40ml","单颗浓缩基底(25–40mL)",40,"hot","科尔托 Corto 重烘含罗布斯塔浓烈奶咖基底",0,1,103,[90,115],"official",31,0,"单颗 Barista Creations Corto 胶囊",103,"mg/颗",null,"Nespresso 官方披露科尔托（Corto）因含非洲罗布斯塔深烘豆，单颗咖啡因高达约 103 mg",null,null],["nespresso_orig_flavored_40ml","单颗风味胶囊(40–110mL)",40,"hot","焦糖 Caramello / 香草 Vaniglia / 烤榛果 Nocciola",0,1,62,[54,70],"official",31,0,"单颗 Barista Creations 经典风味铝胶囊（南美纯阿拉比卡拼配+天然食用风味）",62,"mg/颗",null,"Nespresso 官方披露焦糖、香草、榛果等风味胶囊统一以拉美纯阿拉比卡为基底，单颗咖啡因约 62 mg",null,null]]],["nespresso_orig_freddo_ice","nespresso","packaged_homemade","Nespresso 奈斯派索","咖啡师创意之选·冰咖啡胶囊 (Freddo Intenso / Delicato)","Nespresso Barista Creations Ice (Freddo Intenso / Freddo Delicato)",["冰咖啡胶囊","freddo intenso","freddo delicato","浓醇冰咖","清爽冰咖"],"kfscyzxbkfjnfreddointensodelicato|bkfjn|freddointenso|freddodelicato|ncbk|qsbk","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_orig_freddo_intenso_iced","单颗加冰萃饮(40mL液+冰)",120,"iced","浓醇冰咖 Freddo Intenso(南美与印尼阿拉比卡)",0,1,70,[60,80],"official",31,0,"单颗 Freddo Intenso 冰咖专用胶囊（40mL 萃于冰块上）",70,"mg/颗",null,"Nespresso 官方披露浓醇冰咖（Freddo Intenso）单颗含咖啡因约 70 mg",null,null],["nespresso_orig_freddo_delicato_iced","单颗加冰萃饮(40mL液+冰)",120,"iced","清爽果香冰咖 Freddo Delicato(肯尼亚阿拉比卡)",0,1,62,[54,70],"official",31,0,"单颗 Freddo Delicato 冰咖专用胶囊（40mL 萃于冰块上）",62,"mg/颗",null,"Nespresso 官方披露清爽冰咖（Freddo Delicato）单颗含咖啡因约 62 mg",null,null]]],["nespresso_vertuo_espresso","nespresso","packaged_homemade","Nespresso 奈斯派索","Vertuo 馥旋单份浓缩胶囊 (40mL Diavolitto / Altissio / Voltesso)","Nespresso Vertuo Espresso (Diavolitto / Altissio / Voltesso)",["vertuo浓缩","馥旋浓缩","迪亚沃利托","阿尔蒂西欧","沃特索","diavolitto","altissio","voltesso","阿尔蒂西欧低因"],"vertuofxdfnsjn40mldiavolittoaltissiovoltesso|vertuons|fxns|dywlt|edxo|wts|diavolitto|altissio|voltesso|edxody","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_vertuo_diavolitto_40ml","单颗 Espresso(40mL)",40,"hot","迪亚沃利托 Diavolitto 高因罗布斯塔拼配(强度11)",0,1,150,[135,165],"official",31,0,"单颗 Vertuo Diavolitto 40mL 离心浓缩胶囊",150,"mg/颗",null,"Nespresso 官方披露迪亚沃利托（Diavolitto）虽仅 40mL 小杯，但高比例罗布斯塔离心萃取使单颗咖啡因高达约 150 mg",null,null],["nespresso_vertuo_altissio_40ml","单颗 Espresso(40mL)",40,"hot","阿尔蒂西欧 Altissio / 沃特索 Voltesso(常规款)",0,1,72,[62,85],"official",31,0,"单颗 Vertuo Altissio / Voltesso 40mL 胶囊",72,"mg/颗",null,"Nespresso 官方披露阿尔蒂西欧与沃特索单份离心浓缩胶囊含咖啡因约 64–80 mg（均值约 72 mg）",null,null],["nespresso_vertuo_altissio_decaf_40ml","单颗 Espresso(40mL)",40,"hot","阿尔蒂西欧低因款 (Altissio Decaffeinato)",1,1,5,[3,8],"official",31,0,"单颗 Vertuo Altissio Decaffeinato 40mL 低因胶囊",5,"mg/颗",null,"Nespresso 官方标示阿尔蒂西欧脱因款单颗残留咖啡因约 5 mg",null,null]]],["nespresso_vertuo_double_espresso","nespresso","packaged_homemade","Nespresso 奈斯派索","Vertuo 馥旋双份浓缩胶囊 (80mL Scuro / Chiaro / Dolce / Bianco Doppio)","Nespresso Vertuo Double Espresso (Scuro / Chiaro / Dolce / Bianco Doppio)",["vertuo双份浓缩","馥旋双份浓缩","double espresso scuro","double espresso chiaro","double espresso dolce","bianco doppio","比安科多比奥"],"vertuofxsfnsjn80mlscurochiarodolcebiancodoppio|vertuosfns|fxsfns|doubleespressoscuro|doubleespressochiaro|doubleespressodolce|biancodoppio|bkdb","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_vertuo_double_80ml","单颗 Double Espresso(80mL)",80,"hot","双份浓缩通用基准 (Chiaro / Scuro 约10g粉)",0,2,140,[125,160],"official",31,0,"单颗 Vertuo 80mL 双份浓缩胶囊",140,"mg/颗",null,"Nespresso 官方披露 Vertuo Double Espresso 标准双份浓缩单颗含咖啡因约 135–150 mg",null,null],["nespresso_vertuo_de_scuro_80ml","单颗 Double Espresso(80mL)",80,"hot","双份浓缩·斯库罗 Double Espresso Scuro(含罗豆深烘)",0,2,150,[135,170],"official",31,0,"单颗 Vertuo Double Espresso Scuro 80mL 胶囊",150,"mg/颗",null,"Nespresso 斯库罗双份浓缩拼配中美洲罗布斯塔与阿拉比卡，单颗约 150 mg",null,null],["nespresso_vertuo_de_chiaro_dolce_80ml","单颗 Double Espresso(80mL)",80,"hot","双份浓缩·奇亚罗 Chiaro / 柔和 Dolce",0,2,132,[120,145],"official",31,0,"单颗 Vertuo Double Espresso Chiaro / Dolce 80mL 胶囊",132,"mg/颗",null,"Nespresso 官方披露奇亚罗与柔和双份浓缩单颗咖啡因约 130–135 mg",null,null],["nespresso_vertuo_bianco_doppio_80ml","单颗奶咖双份基底(80mL)",80,"hot","比安科多比奥 Bianco Doppio(专配鲜奶浅烘)",0,2,118,[105,130],"official",31,0,"单颗 Vertuo Bianco Doppio for Milk 80mL 胶囊",118,"mg/颗",null,"Nespresso 官方披露专为牛奶设计的 Bianco Doppio 双份浅烘胶囊单颗含咖啡因约 118 mg",null,null]]],["nespresso_vertuo_gran_lungo","nespresso","packaged_homemade","Nespresso 奈斯派索","Vertuo 馥旋大杯长饮胶囊 (150mL Fortado / Arondio / Inizio)","Nespresso Vertuo Gran Lungo (Fortado / Arondio / Inizio)",["gran lungo","馥旋150ml","馥塔朵","阿隆迪奥","伊尼兹奥","fortado","arondio","inizio","馥塔朵低因"],"vertuofxdbzyjn150mlfortadoarondioinizio|granlungo|fx150ml|ftd|ld|ynz|fortado|arondio|inizio|ftddy","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_vertuo_fortado_150ml","单颗 Gran Lungo(150mL)",150,"hot","馥塔朵 Fortado 印度罗布斯塔拼配高因款(强度8)",0,null,195,[180,215],"official",31,0,"单颗 Vertuo Fortado 150mL 大杯胶囊",195,"mg/颗",null,"Nespresso 官方披露馥塔朵（Fortado）采用高比例印度罗布斯塔长萃，单颗咖啡因高达约 195–200 mg（Vertuo 高因代表款）",null,null],["nespresso_vertuo_arondio_150ml","单颗 Gran Lungo(150mL)",150,"hot","阿隆迪奥 Arondio / 伊尼兹奥 Inizio(温和谷物花香)",0,null,130,[115,145],"official",31,0,"单颗 Vertuo Arondio / Inizio 150mL 胶囊",130,"mg/颗",null,"Nespresso 官方披露 Arondio 与 Inizio 150mL 胶囊单颗含咖啡因约 120–140 mg（均值约 130 mg）",null,null],["nespresso_vertuo_fortado_decaf_150ml","单颗 Gran Lungo(150mL)",150,"hot","馥塔朵低因款 (Fortado Decaffeinato)",1,null,6,[3,10],"official",31,0,"单颗 Vertuo Fortado Decaffeinato 150mL 低因胶囊",6,"mg/颗",null,"Nespresso 官方标示 150mL 馥塔朵脱因款单颗残留咖啡因约 6 mg",null,null]]],["nespresso_vertuo_mug","nespresso","packaged_homemade","Nespresso 奈斯派索","Vertuo 馥旋大杯黑咖胶囊 (230mL Stormio / Melozio / Odacio / Intenso)","Nespresso Vertuo Mug (Stormio / Melozio / Odacio / Intenso)",["vertuo大杯","馥旋大杯","离心胶囊","melozio","stormio","odacio","intenso","bianco forte","美乐兹奥","斯托米奥","奥达奇奥","茵坦索","美乐兹奥低因"],"vertuofxdbhkjn230mlstormiomelozioodaciointenso|vertuodb|fxdb|lxjn|melozio|stormio|odacio|intenso|biancoforte|mlz|stm|dq|yts|mlzdy","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_vertuo_mug_230ml","单颗 Mug(230mL)",230,"hot","斯托米奥 Stormio / 比安科馥特 Bianco Forte(强度8)",0,null,165,[150,180],"official",31,0,"单颗 Vertuo Stormio / Bianco Forte 230mL 大杯胶囊（约12.5g粉）",165,"mg/颗",null,"Nespresso 官方披露 Vertuo 230mL 深度烘焙纯阿拉比卡大杯（Stormio / Bianco Forte）单颗约 165–170 mg",null,null],["nespresso_vertuo_melozio_230ml","单颗 Mug(230mL)",230,"hot","美乐兹奥 Melozio 柔和谷物蜂蜜香(强度6)",0,null,130,[115,145],"official",31,0,"单颗 Vertuo Melozio 230mL 大杯胶囊",130,"mg/颗",null,"Nespresso 官方披露畅销款美乐兹奥（Melozio）230mL 大杯单颗含咖啡因约 130 mg",null,null],["nespresso_vertuo_odacio_230ml","单颗 Mug(230mL)",230,"hot","奥达奇奥 Odacio 活泼果香饱满款(强度7)",0,null,150,[135,165],"official",31,0,"单颗 Vertuo Odacio 230mL 大杯胶囊",150,"mg/颗",null,"Nespresso 官方披露奥达奇奥（Odacio）230mL 大杯单颗含咖啡因约 150 mg",null,null],["nespresso_vertuo_intenso_230ml","单颗 Mug(230mL)",230,"hot","茵坦索 Intenso 含罗布斯塔特浓高因款(强度9)",0,null,195,[180,210],"official",31,0,"单颗 Vertuo Intenso 230mL 大杯胶囊",195,"mg/颗",null,"Nespresso 官方披露茵坦索（Intenso）拼配危地马拉罗布斯塔豆，230mL 单颗咖啡因达约 195 mg",null,null],["nespresso_vertuo_melozio_decaf_230ml","单颗 Mug(230mL)",230,"hot","美乐兹奥低因款 (Melozio Decaffeinato)",1,null,4,[2,10],"official",31,0,"单颗 Vertuo Melozio Decaffeinato 230mL 低因大杯胶囊",4,"mg/颗",null,"Nespresso 官方标示美乐兹奥脱因大杯胶囊单颗残留咖啡因约 3–8 mg（均值约 4 mg）",null,null]]],["nespresso_starbucks_capsules","nespresso","packaged_homemade","Nespresso 奈斯派索","星巴克 × Nespresso 家享铝胶囊（浓缩 / 派克市场 / 家常 / 哥伦比亚 / 佛罗娜）","Starbucks by Nespresso Capsules (Espresso / Pike Place / House Blend / Colombia / Verona)",["星巴克胶囊","starbucks by nespresso","星巴克家享胶囊","派克市场胶囊","佛罗娜胶囊","家常咖啡胶囊","金烘浓缩胶囊","星巴克低因胶囊"],"xbknespressojxljnnspkscjcglbyfln|xbkjn|starbucksbynespresso|xbkjxjn|pkscjn|flnjn|jckfjn|jhnsjn|xbkdyjn|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","rtd_instant",["capsule_espresso"],0,"on_sale","2026-12-01",[["nespresso_sbux_espresso_roast_40ml","单颗 Espresso(40mL)",40,"hot","星巴克浓缩烘焙 Espresso Roast / 金烘 Blonde",0,1,62,[55,70],"official",31,0,"单颗雀巢出品 Starbucks by Nespresso 浓缩烘焙铝胶囊（约5.7g粉）",62,"mg/颗",null,"雀巢 Nespresso 产线出品星巴克家享浓缩烘焙/金烘浓缩铝胶囊，官方披露单颗咖啡因约 62 mg",null,null],["nespresso_sbux_pike_house_110ml","单颗 Lungo(110mL)",110,"hot","派克市场 Pike Place / 家常美式 House Blend",0,1,73,[65,82],"official",31,0,"单颗 Starbucks by Nespresso 派克市场 / 家常 110mL 大杯铝胶囊",73,"mg/颗",null,"雀巢星巴克家享大杯胶囊官方客服参数：派克市场约 71.6 mg/颗、家常美式约 74.5 mg/颗，均值约 73 mg",null,null],["nespresso_sbux_colombia_verona_40ml","单颗 Espresso/Lungo(40–110mL)",40,"hot","哥伦比亚单一产地 Colombia / 佛罗娜烘焙 Verona",0,1,68,[60,76],"official",31,0,"单颗 Starbucks by Nespresso 哥伦比亚 / 佛罗娜铝胶囊",68,"mg/颗",null,"雀巢星巴克家享胶囊参考值：哥伦比亚约 66.9 mg/颗、佛罗娜约 68.5 mg/颗，均值约 68 mg",null,null],["nespresso_sbux_decaf_espresso_40ml","单颗 Espresso(40mL)",40,"hot","星巴克低因浓缩烘焙 (Decaf Espresso Roast)",1,1,4,[2,6],"official",31,0,"单颗 Starbucks by Nespresso 低因浓缩烘焙铝胶囊",4,"mg/颗",null,"水洗脱因纯阿拉比卡铝胶囊，单颗残留咖啡因约 3–5 mg（均值约 4 mg）",null,null]]],["nescafe_chunpin_black","nescafe","packaged_homemade","雀巢咖啡","雀巢醇品黑咖啡 / 绝对深黑 (条装)","Nescafé Pure Soluble Black Coffee (1.8g-2g)",["雀巢黑咖啡","雀巢醇品","绝对深黑","健身黑咖"],"qccphkfjdshtz|qchkf|qccp|jdsh|jshk","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["nescafe_chunpin_1_8g_stick","单条(1.8g纯粉)",180,"hot","醇品商业速溶纯黑咖啡粉",0,null,63,[50,77],"estimated",32,0,"常规 1.8g 独立小条装冲调",null,null,null,"1.8g 商业拼配速溶纯黑咖啡粉估算 1.8 × 35 mg = 63 mg（区间 50–77 mg）",null,null],["nescafe_deep_black_2g_stick","深黑单条(2.0g纯粉)",200,"iced","绝对深黑速溶咖啡粉",0,null,70,[56,86],"estimated",32,0,"2.0g 绝对深黑条装冰/热冲调",null,null,null,"2.0g 纯速溶咖啡粉估算 70 mg（区间 56–86 mg）",null,null]]],["nescafe_1plus2_original","nescafe","packaged_homemade","雀巢咖啡","雀巢 1+2 原味 / 特浓三合一速溶","Nescafé 1+2 Original / Extra Instant",["雀巢1+2","三合一速溶咖啡","雀巢原味"],"qc12ywtnshysr|qc12|shysrkf|qcyw","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["nescafe_1plus2_15g_stick","单条(15g三合一)",180,"hot","速溶咖啡粉 + 植脂末糖粉调配",0,null,75,[60,90],"official",32,0,"经典 15g 单条装（内含约 1.8–2.2g 速溶纯咖啡粉）",75,"mg/条",null,"综合雀巢公开营养问答与港台消委会检测同款 1+2 条装数据，单条咖啡因约 75 mg（区间 60–90 mg）",null,null]]],["nescafe_gold_freeze_dried","nescafe","packaged_homemade","雀巢咖啡","雀巢金牌冻干纯黑咖啡 (2g)","Nescafé Gold Blend Freeze-Dried",["雀巢金牌","金牌冻干"],"qcjpdgchkf2g|qcjp|jpdg","rtd_instant",["instant_coffee"],0,"on_sale","2026-12-01",[["nescafe_gold_2g_serving","标准勺/单条(2g)",200,"hot","阿拉比卡为主冻干颗粒",0,null,84,[68,100],"estimated",32,0,"单次冲调 2g 金牌冻干咖啡颗粒",null,null,null,"2g 冻干纯咖啡颗粒估算 84 mg（区间 68–100 mg）",null,null]]],["nescafe_silky_latte_bottle","nescafe","packaged_homemade","雀巢咖啡","雀巢丝滑拿铁（268mL即饮瓶装）","Nescafé Smoovlatte RTD Bottle (268mL)",["丝滑拿铁","瓶装雀巢咖啡","丝滑摩卡"],"qcshnt268mljypz|shnt|pzqckf|shmk","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["nescafe_silky_latte_268ml","整瓶(268mL)",268,"ambient","即饮瓶装咖啡调制乳饮品",0,null,68,[55,85],"official",32,0,"268mL 经典PET瓶装整瓶（咖啡因含量 ≥200 mg/kg）",68,"mg/瓶",null,"按国标即饮咖啡饮品标准与雀巢瓶装标示（约 25mg/100mL），268mL 整瓶约含 68 mg 咖啡因",null,null]]],["rtd_tanbing_black_270ml","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","农夫山泉·炭仌无糖黑咖","Nongfu Spring Tanbing Black Coffee",["炭仌黑咖","农夫山泉黑咖啡","炭仌900ml"],"nfsqtbwthk|tbhk|nfsqhkf|tb900ml","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["rtd_tanbing_black_270ml_can","铝罐整罐(270mL)",270,"ambient","100%阿拉比卡现磨滴滤无菌灌装",0,null,null,null,"missing",33,0,"铝罐整罐(270mL)",null,null,null,"","现有资料仅涉及包装下限，缺少可核对的本批次标签及单份点估计。",null],["rtd_tanbing_black_900ml_cup","900mL大瓶倒一杯(250mL)",250,"iced","炭仌 900mL 畅饮瓶单次 250mL",0,null,null,null,"missing",33,0,"900mL大瓶倒一杯(250mL)",null,null,null,"","尚缺该规格可复核的单份咖啡因点估计。",null]]],["rtd_tanbing_latte_270ml","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","农夫山泉·炭仌低糖/无蔗糖拿铁","Tanbing RTD Latte (270mL)",["炭仌拿铁","炭仌生椰拿铁"],"nfsqtbdtwztnt|tbnt|tbsynt","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["rtd_tanbing_latte_270ml_can","铝罐整罐(270mL)",270,"ambient","阿拉比卡咖啡萃取液 + 生牛乳",0,null,null,null,"missing",33,0,"铝罐整罐(270mL)",null,null,null,"","现有资料仅涉及包装下限，缺少可核对的本批次标签及单份点估计。",null]]],["rtd_suntory_boss_black","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","三得利·CRAFT BOSS 无糖黑咖（日本版 500mL）","Suntory BOSS Craft Black Coffee (500mL)",["三得利黑咖啡","boss咖啡","伯仕咖啡"],"sdlcraftbosswthkrbb500ml|sdlhkf|bosskf|bskf","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["rtd_suntory_boss_500ml_bottle","整瓶(500mL)",500,"ambient","日本版 · 条码 4901777382718",0,null,200,null,"estimated",34,0,"仅适用于日本版 500mL、条码 4901777382718",40,"mg/100mL",null,"厂家参考浓度约 40 mg/100mL，500mL 整瓶约 200 mg。其他条码或配方请按实际标签自定义记录。",null,null]]],["rtd_starbucks_doubleshot","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","星巴克·星倍醇浓咖啡饮料 (228mL罐装)","Starbucks Doubleshot Espresso Can (228mL)",["星倍醇","小绿罐星巴克","星巴克罐装咖啡"],"xbkxbcnkfyl228mlgz|xbc|xlgxbk|xbkgzkf","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["rtd_sbux_doubleshot_228ml","整罐(228mL)",228,"ambient","星巴克浓咖啡饮料（经典浓郁/黑醇摩卡）",0,null,null,null,"missing",33,0,"整罐(228mL)",null,null,null,"","尚缺该规格可复核的单份咖啡因点估计。",null]]],["rtd_dongpeng_daka","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","东鹏大咖·生椰拿铁 / 经典拿铁","Eastroc Daka RTD Latte",["东鹏大咖","大咖拿铁"],"dpdksyntjdnt|dpdk|dknt","rtd_instant",["rtd_extract"],0,"on_sale","2026-12-01",[["rtd_dongpeng_daka_330ml","小瓶装(330mL)",330,"ambient","阿拉比卡拼配罗布斯塔咖啡液（≥200mg/kg）",0,null,null,null,"missing",35,0,"小瓶装(330mL)",null,null,null,"","原收录的标签下限为 ≥200 mg/kg；缺少净质量和单瓶点估计。尚缺该规格可复核的单份咖啡因点估计。",null],["rtd_dongpeng_daka_500ml","大瓶装(500mL)",500,"ambient","阿拉比卡拼配罗布斯塔咖啡液（≥200mg/kg）",0,null,null,null,"missing",35,0,"大瓶装(500mL)",null,null,null,"","尚缺该规格可复核的单份咖啡因点估计。",null]]],["rtd_unsweetened_tea_500ml","rtd_drinks","packaged_homemade","即饮瓶装（炭仌/三得利等）","无糖纯茶瓶装（三得利乌龙茶 / 东方树叶）","Unsweetened Bottled Tea (Suntory Oolong / Oriental Leaf 500mL)",["东方树叶","三得利乌龙茶","无糖乌龙茶","东方树叶茉莉花茶"],"wtccpzsdlwlcdfsy|dfsy|sdlwlc|wtwlc|dfsymlhc","pure_fruit_tea",["tea"],0,"on_sale","2026-12-01",[["rtd_oolong_tea_500ml","标准瓶装(500mL)",500,"ambient","乌龙茶/红茶原叶萃取纯茶汤",0,null,100,[70,140],"estimated",36,0,"500mL 无糖乌龙茶/红茶整瓶（约 20 mg/100mL）",null,null,null,"500mL 原叶无糖茶整瓶按每 100mL 约 20 mg 计算，合计 100 mg（区间 70–140 mg）",null,null],["rtd_jasmine_green_500ml","标准瓶装(500mL)",500,"ambient","茉莉花茶/绿茶原叶轻萃（约14mg/100mL）",0,null,70,[49,98],"estimated",36,0,"500mL 茉莉花茶/青柑普洱/绿茶整瓶",null,null,null,"茉莉花茶瓶装浓度略温和，整瓶 500mL 估算约 70 mg（区间 49–98 mg）",null,null]]],["home_pour_over_v60","homemade","packaged_homemade","手冲与自制基准","手冲单品咖啡 (V60 / 滤杯)","Pour-Over Filter Coffee (15g / 20g)",["自制手冲","v60手冲","手冲黑咖"],"scdpkfv60lb|zzsc|v60sc|schk|soe|dycd|dpd|dpns|xhb|yjxf|hk|gx|geisha|seby|glby|kny|bnm|yn|ynbs|xdm|wdml|mtn|hdls|lwd|gsdlj|bxdp|hxgs","cold_brew",["drip_brew"],0,"on_sale","2026-12-01",[["home_v60_15g_hot","单人壶(15g粉 / 约225mL)",225,"hot","100%阿拉比卡单品熟豆(1:15粉水比)",0,null,150,[120,180],"estimated",37,0,"15g 研磨咖啡粉标准手冲",null,null,null,"15g 阿拉比卡豆手冲释放约 15 × 10 mg = 150 mg（区间 120–180 mg）",null,null],["home_v60_20g_hot","分享壶(20g粉 / 约300mL)",300,"hot","100%阿拉比卡单品熟豆(1:15粉水比)",0,null,200,[160,240],"estimated",37,0,"20g 研磨咖啡粉手冲整壶",null,null,null,"20g 阿拉比卡豆手冲释放约 200 mg（区间 160–240 mg）",null,null]]],["home_drip_bag_10g","homemade","packaged_homemade","手冲与自制基准","通用挂耳手冲咖啡包 (10g)","Standard Drip Coffee Bag (10g)",["自冲挂耳","办公室挂耳","10g挂耳"],"tygesckfb10g|zcge|bgsge|10gge","cold_brew",["drip_brew"],0,"on_sale","2026-12-01",[["home_drip_bag_10g_hot","标准挂耳包(10g粉)",160,"hot","100%阿拉比卡挂耳粉",0,null,100,[80,120],"estimated",37,0,"10g 挂耳包热冲 150–180mL",null,null,null,"10g 挂耳粉释放约 100 mg（区间 80–120 mg）",null,null],["home_drip_bag_12g_hot","大粉量挂耳包(12g粉)",180,"hot","12g 加量装挂耳粉",0,null,120,[96,144],"estimated",37,0,"12g 加量装挂耳包热冲",null,null,null,"12g 挂耳粉释放约 120 mg（区间 96–144 mg）",null,null]]],["home_semi_auto_espresso","homemade","packaged_homemade","手冲与自制基准","家用半自动意式机自萃（美式/拿铁基底）","Home Espresso Machine (Single / Double Basket)",["自制拿铁","自制美式","18g双份粉碗"],"jybzdysjzcmsntjd|zznt|zzms|18gsffw","classic_black",["espresso"],0,"on_sale","2026-12-01",[["home_espresso_double_18g","双份粉碗(18g粉 -> 36g液)",40,"hot","100%阿拉比卡意式豆",0,2,150,[124,176],"estimated",36,0,"58mm 标准 18g 双份粉碗萃取（兑水或兑奶咖啡因总量不变）",null,null,null,"标准双份粉碗萃取约 150 mg（区间 124–176 mg）",null,null],["home_espresso_single_9g","单份粉碗(9g粉 -> 18g液)",25,"hot","100%阿拉比卡意式豆",0,1,75,[62,88],"estimated",36,0,"单份浓缩萃取",null,null,null,"单份浓缩萃取约 75 mg（区间 62–88 mg）",null,null]]],["home_moka_pot","homemade","packaged_homemade","手冲与自制基准","摩卡壶自煮咖啡（比乐蒂双阀/普通摩卡壶）","Moka Pot Stovetop Coffee",["摩卡壶","比乐蒂","bialetti"],"mkhzzkfbldsfptmkh|mkh|bld|bialetti","classic_black",["espresso"],0,"on_sale","2026-12-01",[["home_moka_pot_2cup","2人份壶(约12–14g粉)",90,"hot","阿拉比卡中深烘细粉",0,1.8,135,[112,158],"estimated",36,0,"比乐蒂 2份双阀壶装粉约 13g 全壶饮用",null,null,null,"2人份摩卡壶单人喝完约相当于 1.8 份浓缩，估算 135 mg（区间 112–158 mg）",null,null],["home_moka_pot_3cup","3人份壶(约18g粉)",130,"hot","阿拉比卡中深烘细粉",0,2.4,180,[149,211],"estimated",36,0,"3份摩卡壶装粉约 18g 高温蒸汽全萃",null,null,null,"3人份摩卡壶高温长萃释放较高，整壶估算 180 mg（区间 149–211 mg）",null,null]]],["home_cold_brew_diy","homemade","packaged_homemade","手冲与自制基准","居家冷藏自制冷萃黑咖","Homemade Cold Brew (1:12 Steeped)",["自制冷萃","冷泡咖啡"],"jjlczzlchk|zzlc|lpkf","cold_brew",["cold_brew"],0,"on_sale","2026-12-01",[["home_cold_brew_200ml","单杯净液(200mL)",200,"cold_brew","1:12 粉水比冷藏浸泡 12–16 小时滤出净液",0,null,124,[96,156],"estimated",37,0,"200mL 去冰纯冷萃液",null,null,null,"200mL 自制冷萃净液估算 2 × 62 mg = 124 mg（区间 96–156 mg）",null,null]]],["home_matcha_whisked","homemade","packaged_homemade","手冲与自制基准","自制现刷纯抹茶 / 抹茶拿铁 (3g粉)","Homemade Whisked Matcha (3g)",["自制抹茶","五十铃抹茶","青岚抹茶"],"zzxscmcmcnt3gf|zzmc|wslmc|qlmc","matcha_drink",["matcha"],0,"on_sale","2026-12-01",[["home_matcha_3g_bowl","标准茶杓2勺(约3g纯粉)",200,"hot","纯碾茶抹茶粉（无糖）",0,null,90,[72,108],"estimated",37,0,"3g 纯抹茶粉点茶或兑牛奶",null,null,null,"3g 纯抹茶粉整粉摄入，含咖啡因约 3 × 30 mg = 90 mg（区间 72–108 mg）",null,null]]]]};

function hydrateCatalog(raw) {
  const { TEMPERATURES, EVIDENCE_TYPES, CATEGORIES, SALE_STATUSES } = raw.enums;
  const srcs = raw.sources;
  const products = raw.products.map((p) => ({
    productId: p[0],
    brandId: p[1],
    brandGroup: p[2],
    brandName: p[3],
    productName: p[4],
    productNameEn: p[5],
    aliases: p[6],
    searchInitials: p[7],
    category: p[8],
    categoryLabel: CATEGORIES[p[8]],
    caffeineSources: p[9],
    isSeasonal: Boolean(p[10]),
    saleStatus: p[11],
    saleStatusLabel: SALE_STATUSES[p[11]],
    collectedAt: p[12],
    variants: p[13].map((v) => {
      const s = srcs[v[10]];
      const sup = v[18];
      const supSrc = sup ? srcs[sup[0]] : null;
      return {
        variantId: v[0],
        cupSize: v[1],
        volumeMl: v[2],
        temperature: v[3],
        temperatureLabel: TEMPERATURES[v[3]],
        beanOption: v[4],
        isDecaf: Boolean(v[5]),
        shotCount: v[6],
        caffeineMg: v[7],
        caffeineRangeMg: v[8],
        evidenceType: v[9],
        evidenceLabel: EVIDENCE_TYPES[v[9]],
        provenance: {
          sourceTitle: s[0],
          sourceOrg: s[1],
          sourceUrl: s[2],
          publishedAt: s[3],
          isHistoricalSample: Boolean(v[11]),
          applicableSpec: v[12],
          rawValue: v[13],
          rawUnit: v[14],
          sampleMassG: v[15],
          calculationNote: v[16],
          missingReason: v[17],
          supplementaryLabRef: sup ? {
            title: supSrc[0],
            url: supSrc[2],
            publishedAt: supSrc[3],
            rawValue: sup[1],
            rawUnit: sup[2],
            sampleCondition: sup[3],
            note: sup[4]
          } : null
        }
      };
    })
  }));
  return Object.assign({}, raw.meta, { products });
}

const COFFEE_CATALOG = hydrateCatalog(RAW);

module.exports = COFFEE_CATALOG;

  };
  global.CaffeineMiniCore = {
    time: requireMod("./time"),
    metabolism: requireMod("./metabolism"),
    catalog: requireMod("./catalog"),
    catalogOta: requireMod("./catalog-ota"),
    storage: requireMod("./storage"),
    backup: requireMod("./backup"),
    chartRenderer: requireMod("./chart-renderer"),
    COFFEE_CATALOG: requireMod("./coffee-catalog")
  };
})(window);