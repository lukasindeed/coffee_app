/**
 * miniprogram/pages/today/index.js
 * 「今日」主页：当前预计剩余咖啡因、今日摄入、30h/48h 交互曲线、快速记录与每分钟实时重算
 */

'use strict';

const { formatDateKey, formatTimeHHMM, getCurrentUtcOffsetMinutes } = require('../../core/time');
const { calculateDailySummary, buildMetabolismCurve } = require('../../core/metabolism');
const { findVariantById, createVariantSnapshot } = require('../../core/catalog');

function formatPortionText(servings, ratio) {
  const parts = [];
  if (servings !== 1) parts.push(`${servings}份`);
  if (ratio !== 1) parts.push(`${Math.round(ratio * 100)}%杯量`);
  return parts.join(' · ');
}

Page({
  data: {
    migrationError: null,
    nowTimeText: '--:--',
    spanHours: 30,
    summary: {
      halfLifeHours: 5,
      dailyIntakeMg: 0,
      dailyRangeMg: null,
      countedTodayCount: 0,
      uncountedTodayCount: 0,
      carryoverAtNowMg: 0,
      carryoverAtDayStartMg: 0,
      currentRemainingMg: 0,
      currentRangeMg: null,
      uncountedPastCount: 0,
      sleepPrediction: null
    },
    curve: null,
    metabolismRecords: [],
    todayRecords: [],
    quickChips: [],
    catalogVersion: '2026.12.5',
    brandCount: 32,
    productCount: 281,
    editorVisible: false,
    editorMode: 'create',
    editorProduct: null,
    editorVariantId: '',
    editorPresetSnapshot: null
  },

  onLoad() {
    const app = getApp();
    const cat = app.getCatalog();
    this.setData({
      migrationError: app.globalData.migrationError || null,
      catalogVersion: cat.catalogVersion,
      brandCount: (cat.brands || []).length,
      productCount: (cat.products || []).length
    });
  },

  onShow() {
    this.refreshDashboard();
    this.startMinuteTicker();
  },

  onHide() {
    this.stopMinuteTicker();
  },

  onUnload() {
    this.stopMinuteTicker();
  },

  startMinuteTicker() {
    this.stopMinuteTicker();
    // 前台每 60 秒按系统实时时间刷新一次预计剩余量与曲线分割点
    this._ticker = setInterval(() => {
      this.refreshDashboard();
    }, 60 * 1000);
  },

  stopMinuteTicker() {
    if (this._ticker) {
      clearInterval(this._ticker);
      this._ticker = null;
    }
  },

  refreshDashboard() {
    const app = getApp();
    const repo = app.getRepo();
    const catalog = app.getCatalog();
    const nowMs = Date.now();
    const utcOffset = getCurrentUtcOffsetMinutes(new Date(nowMs));
    const todayStr = formatDateKey(nowMs, utcOffset);
    const settings = repo.getSettings();

    const metabolismRecords = repo.listRecordsForMetabolism(todayStr, utcOffset);
    const rawToday = repo.listRecordsByDate(todayStr, utcOffset);
    const summary = calculateDailySummary(metabolismRecords, todayStr, nowMs, {
      ...settings,
      utcOffsetMinutes: utcOffset
    });
    const curve = buildMetabolismCurve(metabolismRecords, {
      dateStr: todayStr,
      nowMs,
      halfLifeHours: settings.halfLifeHours,
      spanHours: this.data.spanHours,
      sleepTime: settings.sleepTime,
      utcOffsetMinutes: utcOffset
    });

    const todayRecords = rawToday.map((r) => ({
      ...r,
      timeText: formatTimeHHMM(r.consumedAt, r.utcOffsetMinutes ?? utcOffset) + (r.consumedAt > nowMs ? ' · 计划' : ''),
      portionText: formatPortionText(r.servings, r.consumedRatio)
    }));

    // 组装快速记录芯片：收藏优先 + 最近常喝补充（最多展示 6 项）
    const quickChips = [];
    const seenKeys = new Set();
    const favIds = repo.getFavoriteVariantIds();

    for (const vId of favIds) {
      const found = findVariantById(catalog, vId);
      if (!found) continue;
      seenKeys.add(vId);
      quickChips.push({
        key: `fav_${vId}`,
        variantId: vId,
        product: found.product,
        snapshot: createVariantSnapshot(found.product, found.variant, catalog.catalogVersion),
        brandName: found.product.brandName,
        productName: found.product.productName,
        cupSize: found.variant.cupSize,
        temperatureLabel: found.variant.temperatureLabel,
        baseCaffeineMg: found.variant.caffeineMg
      });
      if (quickChips.length >= 6) break;
    }

    if (quickChips.length < 6) {
      const recents = repo.listRecentUniqueSnapshots(6);
      for (const item of recents) {
        if (seenKeys.has(item.key)) continue;
        seenKeys.add(item.key);
        const found = !item.snapshot.isCustom ? findVariantById(catalog, item.snapshot.variantId) : null;
        quickChips.push({
          key: `rec_${item.key}`,
          variantId: item.snapshot.variantId,
          product: found ? found.product : null,
          snapshot: item.snapshot,
          brandName: item.snapshot.brandName,
          productName: item.snapshot.productName,
          cupSize: item.snapshot.cupSize,
          temperatureLabel: item.snapshot.temperatureLabel || '标准',
          baseCaffeineMg: item.snapshot.baseCaffeineMg
        });
        if (quickChips.length >= 6) break;
      }
    }

    // 新用户尚无收藏或记录时，默认提供 4 款国民高频饮品快捷入口
    if (quickChips.length === 0) {
      const starterIds = [
        'luckin_coconut_latte_large_iced_blend_2shot',
        'luckin_americano_large_iced_blend_2shot',
        'starbucks_americano_grande_iced_classic_3shot',
        'chagee_boya_large_iced_official'
      ];
      for (const vId of starterIds) {
        const found = findVariantById(catalog, vId);
        if (!found) continue;
        quickChips.push({
          key: `starter_${vId}`,
          variantId: vId,
          product: found.product,
          snapshot: createVariantSnapshot(found.product, found.variant, catalog.catalogVersion),
          brandName: found.product.brandName,
          productName: found.product.productName,
          cupSize: found.variant.cupSize,
          temperatureLabel: found.variant.temperatureLabel,
          baseCaffeineMg: found.variant.caffeineMg
        });
      }
    }

    this.setData({
      nowTimeText: formatTimeHHMM(nowMs, utcOffset),
      catalogVersion: catalog.catalogVersion,
      brandCount: (catalog.brands || []).length,
      productCount: (catalog.products || []).length,
      summary,
      curve,
      metabolismRecords,
      todayRecords,
      quickChips
    });
  },

  onSwitchSpan(e) {
    const nextSpan = Number(e.currentTarget.dataset.span) === 48 ? 48 : 30;
    if (nextSpan === this.data.spanHours) return;
    this.setData({ spanHours: nextSpan }, () => this.refreshDashboard());
  },

  onTapQuickChip(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const chip = this.data.quickChips[idx];
    if (!chip) return;
    this.setData({
      editorVisible: true,
      editorMode: 'create',
      editorProduct: chip.product || null,
      editorVariantId: chip.variantId || '',
      editorPresetSnapshot: chip.product ? null : chip.snapshot
    });
  },

  openCustomEditor() {
    this.setData({
      editorVisible: true,
      editorMode: 'custom',
      editorProduct: null,
      editorVariantId: '',
      editorPresetSnapshot: null
    });
  },

  closeEditor() {
    this.setData({ editorVisible: false });
  },

  onSubmitEditor(e) {
    const repo = getApp().getRepo();
    const saveRes = repo.saveRecord(e.detail);
    if (!saveRes.ok) {
      // 严守存储诚实原则：写入失败绝不假报成功，保留原表单提示用户
      wx.showModal({
        title: '保存失败',
        content: saveRes.message || '本机存储写入异常，原有记录未受影响，请清理空间后重试。',
        showCancel: false
      });
      return;
    }
    if (e.detail.saveAsTemplate && e.detail.snapshot && e.detail.snapshot.isCustom && typeof repo.saveCustomTemplate === 'function') {
      repo.saveCustomTemplate(e.detail.snapshot);
    }
    this.setData({ editorVisible: false });
    wx.showToast({
      title: saveRes.data.countedInEstimate ? '已记录饮用' : '已保存（未计入估算）',
      icon: 'success'
    });
    this.refreshDashboard();
  },

  goCatalog() {
    wx.switchTab({ url: '/pages/catalog/index' });
  },

  goRecords() {
    wx.switchTab({ url: '/pages/records/index' });
  },

  goMineSettings() {
    wx.switchTab({ url: '/pages/mine/index' });
  }
});
