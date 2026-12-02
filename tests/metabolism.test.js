/**
 * tests/metabolism.test.js
 * 代谢模型计算正确性、跨午夜残留、分杯计算、缺失值隔离与 Canvas 2D 曲线渲染单元测试
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseLocalDateTimeMs } = require('../miniprogram/core/time');
const {
  calculateActualDose,
  calculateRemainingAt,
  calculateDailySummary,
  buildMetabolismCurve,
  inspectCurveAtRatio
} = require('../miniprogram/core/metabolism');
const { renderMetabolismCanvas } = require('../miniprogram/core/chart-renderer');

const TZ_CN = 480; // UTC+8

test('基准验收用例：默认 H=5h 下 08:00 摄入 100mg -> 13:00 剩 50mg；再喝 100mg 合 150mg -> 18:00 剩 75mg', () => {
  const t08 = parseLocalDateTimeMs('2026-12-01', '08:00', TZ_CN);
  const t13 = parseLocalDateTimeMs('2026-12-01', '13:00', TZ_CN);
  const t18 = parseLocalDateTimeMs('2026-12-01', '18:00', TZ_CN);

  const records = [
    { id: 'r1', consumedAt: t08, caffeineMg: 100, countedInEstimate: true }
  ];

  const at13Before = calculateRemainingAt(records, t13, 5);
  assert.equal(at13Before.remainingMg, 50);
  assert.equal(at13Before.rangeMg, null, '无区间依据时不应凭空生成误差范围');

  records.push({ id: 'r2', consumedAt: t13, caffeineMg: 100, countedInEstimate: true });

  const at13After = calculateRemainingAt(records, t13, 5);
  assert.equal(at13After.remainingMg, 150);

  const at18 = calculateRemainingAt(records, t18, 5);
  assert.equal(at18.remainingMg, 75);
});

test('跨午夜计算：午夜仅重置今日摄入量，前一日未代谢完的残留继续计入次日剩余量', () => {
  const prev20 = parseLocalDateTimeMs('2026-11-30', '20:00', TZ_CN);
  const dec01_01 = parseLocalDateTimeMs('2026-12-01', '01:00', TZ_CN); // 经过 5h
  const records = [
    { id: 'prev1', consumedAt: prev20, caffeineMg: 160, countedInEstimate: true }
  ];

  const summary = calculateDailySummary(records, '2026-12-01', dec01_01, {
    halfLifeHours: 5,
    sleepTime: '23:00',
    utcOffsetMinutes: TZ_CN
  });

  assert.equal(summary.dailyIntakeMg, 0, '次日尚未喝咖啡时，今日摄入量必须重置为 0');
  assert.equal(summary.currentRemainingMg, 80, '前日 20:00 的 160mg 到次日 01:00 (5h) 应剩余 80mg');
  assert.equal(summary.carryoverAtNowMg, 80);
  assert.ok(summary.carryoverAtDayStartMg > 80 && summary.carryoverAtDayStartMg < 100);
});

test('同刻多杯、多份与部分饮用（半杯/四分之一杯）剂量与消除叠加准确', () => {
  const t10 = parseLocalDateTimeMs('2026-12-01', '10:00', TZ_CN);
  const t15 = parseLocalDateTimeMs('2026-12-01', '15:00', TZ_CN);

  // 杯1：单杯 160mg，喝半杯 (0.5) => 80mg
  const d1 = calculateActualDose({ baseCaffeineMg: 160, servings: 1, consumedRatio: 0.5 });
  assert.equal(d1.caffeineMg, 80);

  // 杯2：同一时刻 10:00 再记录单份 80mg × 1.5份 => 120mg（附带区间 [60, 100] => [90, 150]）
  const d2 = calculateActualDose({
    baseCaffeineMg: 80,
    baseRangeMg: [60, 100],
    servings: 1.5,
    consumedRatio: 1
  });
  assert.equal(d2.caffeineMg, 120);
  assert.deepEqual(d2.caffeineRangeMg, [90, 150]);

  const records = [
    { id: 'a', consumedAt: t10, caffeineMg: d1.caffeineMg, caffeineRangeMg: null, countedInEstimate: true },
    { id: 'b', consumedAt: t10, caffeineMg: d2.caffeineMg, caffeineRangeMg: d2.caffeineRangeMg, countedInEstimate: true }
  ];

  // 10:00 同刻合计 200mg，区间 [80+90, 80+150] = [170, 230]
  const at10 = calculateRemainingAt(records, t10, 5);
  assert.equal(at10.remainingMg, 200);
  assert.deepEqual(at10.rangeMg, [170, 230]);

  // 15:00 经过 1 个半衰期 => 100mg，区间 [85, 115]
  const at15 = calculateRemainingAt(records, t15, 5);
  assert.equal(at15.remainingMg, 100);
  assert.deepEqual(at15.rangeMg, [85, 115]);
});

test('缺失含量记录（待补充 null）保存但明确不计入估算，绝不按 0 混淆，且未来时刻记录不提前计入', () => {
  const t09 = parseLocalDateTimeMs('2026-12-01', '09:00', TZ_CN);
  const t10 = parseLocalDateTimeMs('2026-12-01', '10:00', TZ_CN);
  const t12 = parseLocalDateTimeMs('2026-12-01', '12:00', TZ_CN);

  const missingDose = calculateActualDose({ baseCaffeineMg: null, servings: 1, consumedRatio: 1 });
  assert.equal(missingDose.caffeineMg, null);
  assert.equal(missingDose.countedInEstimate, false);

  const records = [
    { id: 'm1', consumedAt: t09, caffeineMg: null, countedInEstimate: false },
    { id: 'c1', consumedAt: t09, caffeineMg: 120, countedInEstimate: true },
    { id: 'f1', consumedAt: t12, caffeineMg: 200, countedInEstimate: true } // 系统时间回拨或未来时刻记录
  ];

  // 在 10:00 时刻查看：f1 (12:00) 不计入，m1 记为 uncountedPastCount=1
  const summaryAt10 = calculateDailySummary(records, '2026-12-01', t10, {
    halfLifeHours: 5,
    utcOffsetMinutes: TZ_CN
  });
  assert.equal(summaryAt10.uncountedTodayCount, 1);
  assert.equal(summaryAt10.uncountedPastCount, 1);
  assert.ok(summaryAt10.currentRemainingMg < 120 && summaryAt10.currentRemainingMg > 100, '12:00 的未来记录不应计入 10:00 当前余量');
});

test('曲线生成与 Canvas 2D 渲染：支持 30h/48h、过去实线+未来虚线、睡眠参考线与触摸查询', () => {
  const t09 = parseLocalDateTimeMs('2026-12-01', '09:00', TZ_CN);
  const now14 = parseLocalDateTimeMs('2026-12-01', '14:00', TZ_CN);
  const records = [
    {
      id: 'c1',
      consumedAt: t09,
      caffeineMg: 160,
      caffeineRangeMg: [140, 180],
      countedInEstimate: true,
      snapshot: { brandName: '瑞幸咖啡', productName: '标准美式' }
    }
  ];

  const curve30 = buildMetabolismCurve(records, {
    dateStr: '2026-12-01',
    nowMs: now14,
    halfLifeHours: 5,
    spanHours: 30,
    sleepTime: '23:00',
    utcOffsetMinutes: TZ_CN
  });

  assert.equal(curve30.spanHours, 30);
  assert.equal(curve30.hasUncertaintyBand, true);
  assert.ok(curve30.pastPoints.length > 0);
  assert.ok(curve30.futurePoints.length > 0);
  assert.equal(
    curve30.pastPoints[curve30.pastPoints.length - 1].timestampMs,
    curve30.futurePoints[0].timestampMs,
    '过去实线与未来虚线在当前时刻无缝衔接'
  );
  assert.ok(curve30.sleepMarker);

  const curve48 = buildMetabolismCurve(records, {
    dateStr: '2026-12-01',
    nowMs: now14,
    halfLifeHours: 5,
    spanHours: 48,
    utcOffsetMinutes: TZ_CN
  });
  assert.equal(curve48.spanHours, 48);

  // 触摸 09:00 附近 (9 / 30 = 0.3) 应吸附到饮用事件并返回 160mg
  const scrub = inspectCurveAtRatio(records, curve30, 9 / 30);
  assert.equal(scrub.remainingMg, 160);
  assert.ok(scrub.snappedMarker);

  // 使用轻量录制 Context 验证过去实线 [] 与未来虚线 [6, 5] 均被实际绘制
  const dashCalls = [];
  const mockCtx = {
    save() {},
    restore() {},
    clearRect() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    arc() {},
    quadraticCurveTo() {},
    fillText() {},
    measureText: (txt) => ({ width: txt.length * 6 }),
    setLineDash(arr) {
      dashCalls.push(arr.join(','));
    }
  };
  renderMetabolismCanvas(mockCtx, {
    width: 320,
    height: 210,
    curve: curve30,
    activeScrub: scrub,
    fontScale: 1
  });
  assert.ok(dashCalls.includes(''), '应包含实线绘制调用');
  assert.ok(dashCalls.includes('6,5'), '未来预测曲线必须使用虚线绘制');
});

test('未来饮用仅参与预测，当前累计摄入只计已发生的饮用', () => {
  const { calculateDailySummary, calculateRemainingAt } = require('../miniprogram/core/metabolism');
  const now = Date.UTC(2026, 11, 1, 10);
  const next = now + 3600000;
  const records = [now, next].map(consumedAt => ({ consumedAt, caffeineMg: 100 }));
  const summary = calculateDailySummary(records, '2026-12-01', now, { utcOffsetMinutes: 0 });
  assert.equal(summary.dailyIntakeMg, 100);
  assert.equal(summary.countedTodayCount, 1);
  assert.ok(calculateRemainingAt(records, next).remainingMg > 100);
});

test('只改备注保留原时区及毫秒，手动改时间仍按原时区解析', () => {
  const { resolveEditorTime } = require('../miniprogram/core/time');
  const original = { consumedAt: Date.UTC(2026, 11, 1, 7, 0, 12, 345), utcOffsetMinutes: 480 };
  assert.deepEqual(resolveEditorTime('2026-12-01', '15:00', original), original);
  assert.equal(resolveEditorTime('2026-12-01', '16:00', original).consumedAt, Date.UTC(2026, 11, 1, 8));
});
