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
