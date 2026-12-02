/**
 * miniprogram/pages/records/index.js
 * 「记录」页：按日查看、补记、编辑、删除、一键再次记录同款（保留历史规格快照隔离）
 */

'use strict';

const {
  formatDateKey,
  formatTimeHHMM,
  shiftDateKey,
  getCurrentUtcOffsetMinutes
} = require('../../core/time');

Page({
  data: {
    todayDate: '',
    selectedDate: '',
    isToday: true,
    records: [],
    dayTotalMg: 0,
    countedCount: 0,
    uncountedCount: 0,
    editorVisible: false,
    editorMode: 'create',
    editorPresetSnapshot: null,
    editingRecord: null
  },

  onLoad() {
    const nowMs = Date.now();
    const today = formatDateKey(nowMs, getCurrentUtcOffsetMinutes(new Date(nowMs)));
    this.setData({
      todayDate: today,
      selectedDate: today,
      isToday: true
    });
  },

  onShow() {
    const app = getApp();
    const nowMs = Date.now();
    const today = formatDateKey(nowMs, getCurrentUtcOffsetMinutes(new Date(nowMs)));
    let targetDate = this.data.selectedDate || today;
    if (app.globalData.pendingRecordsDate) {
      targetDate = app.globalData.pendingRecordsDate;
      app.globalData.pendingRecordsDate = null;
    }
    this.setData(
      {
        todayDate: today,
        selectedDate: targetDate,
        isToday: targetDate === today
      },
      () => this.loadDayRecords()
    );
  },

  loadDayRecords() {
    const repo = getApp().getRepo();
    const utcOffset = getCurrentUtcOffsetMinutes();
    const rawList = repo.listRecordsByDate(this.data.selectedDate, utcOffset);

    let sumMg = 0;
    let countedCount = 0;
    let uncountedCount = 0;

    const now = Date.now();
    const formatted = rawList.map((r) => {
      const planned = r.consumedAt > now;
      if (!planned && r.countedInEstimate && typeof r.caffeineMg === 'number') {
        sumMg += r.caffeineMg;
        countedCount += 1;
      } else if (!planned) {
        uncountedCount += 1;
      }
      return {
        ...r,
        timeText: formatTimeHHMM(r.consumedAt, r.utcOffsetMinutes ?? utcOffset) + (planned ? ' · 计划' : ''),
        ratioPercent: Math.round((r.consumedRatio || 1) * 100)
      };
    });

    this.setData({
      records: formatted,
      dayTotalMg: Math.round(sumMg * 10) / 10,
      countedCount,
      uncountedCount
    });
  },

  onPrevDay() {
    const nextDate = shiftDateKey(this.data.selectedDate, -1);
    this.setData(
      {
        selectedDate: nextDate,
        isToday: nextDate === this.data.todayDate
      },
      () => this.loadDayRecords()
    );
  },

  onNextDay() {
    const nextDate = shiftDateKey(this.data.selectedDate, 1);
    this.setData(
      {
        selectedDate: nextDate,
        isToday: nextDate === this.data.todayDate
      },
      () => this.loadDayRecords()
    );
  },

  onPickDate(e) {
    const picked = e.detail.value;
    this.setData(
      {
        selectedDate: picked,
        isToday: picked === this.data.todayDate
      },
      () => this.loadDayRecords()
    );
  },

  onBackToday() {
    const nowMs = Date.now();
    const today = formatDateKey(nowMs, getCurrentUtcOffsetMinutes(new Date(nowMs)));
    this.setData(
      {
        todayDate: today,
        selectedDate: today,
        isToday: true
      },
      () => this.loadDayRecords()
    );
  },

  goCatalogToPick() {
    getApp().globalData.pendingCatalogDate = this.data.selectedDate;
    wx.switchTab({ url: '/pages/catalog/index' });
  },

  openCustomBackfill() {
    this.setData({
      editorVisible: true,
      editorMode: 'custom',
      editorPresetSnapshot: null,
      editingRecord: null
    });
  },

  onRepeatSame(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rec = this.data.records[idx];
    if (!rec) return;
    // 复用该条记录的规格快照打开新增确认框（默认时间为当前时刻或所选日）
    this.setData({
      editorVisible: true,
      editorMode: 'create',
      editorPresetSnapshot: rec.snapshot,
      editingRecord: null
    });
  },

  onEditRecord(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rec = this.data.records[idx];
    if (!rec) return;
    this.setData({
      editorVisible: true,
      editorMode: 'edit',
      editorPresetSnapshot: null,
      editingRecord: rec
    });
  },

  onDeleteRecord(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.showModal({
      title: '确认删除',
      content: '删除后该杯咖啡将不再参与代谢曲线计算，是否确认？',
      confirmColor: '#A63A2B',
      success: (res) => {
        if (!res.confirm) return;
        const delRes = getApp().getRepo().deleteRecord(id);
        if (!delRes.ok) {
          wx.showModal({
            title: '删除失败',
            content: delRes.message || '本机存储异常，现有记录未变更',
            showCancel: false
          });
          return;
        }
        wx.showToast({ title: '已删除', icon: 'success' });
        this.loadDayRecords();
      }
    });
  },

  closeEditor() {
    this.setData({ editorVisible: false });
  },

  onSubmitEditor(e) {
    const repo = getApp().getRepo();
    const saveRes = repo.saveRecord(e.detail);
    if (!saveRes.ok) {
      wx.showModal({
        title: '保存失败',
        content: saveRes.message || '本机存储写入失败，已保留旧数据',
        showCancel: false
      });
      return;
    }
    if (e.detail.saveAsTemplate && e.detail.snapshot && e.detail.snapshot.isCustom && typeof repo.saveCustomTemplate === 'function') {
      repo.saveCustomTemplate(e.detail.snapshot);
    }
    const savedDate = saveRes.data.localDate;
    this.setData(
      {
        editorVisible: false,
        selectedDate: savedDate,
        isToday: savedDate === this.data.todayDate
      },
      () => {
        wx.showToast({
          title: this.data.editorMode === 'edit' ? '已更新记录' : '已保存记录',
          icon: 'success'
        });
        this.loadDayRecords();
      }
    );
  }
});
