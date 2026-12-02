/**
 * miniprogram/pages/mine/index.js
 * 「我的」页：半衰期与睡觉时间设置、饮品库免发版 OTA 热更新、带版本号 JSON 备份导出与去重恢复、EFSA 说明
 */

'use strict';

const { DEFAULT_HALF_LIFE_HOURS, sanitizeHalfLife } = require('../../core/metabolism');
const { exportBackupJson, previewBackupImport, applyBackupRestore } = require('../../core/backup');
const { detectJsonKind } = require('../../core/catalog-ota');

Page({
  data: {
    halfLifeHours: DEFAULT_HALF_LIFE_HOURS,
    sleepEnabled: false,
    sleepTime: '',
    meta: {
      schemaVersion: 1,
      months: [],
      totalRecords: 0
    },
    exportedJsonPreview: '',
    importInputText: '',
    importPreview: null,
    catalogVersion: '2026.12.3',
    otaStatus: {
      isOtaActive: false,
      builtInVersion: '2026.12.3',
      activeVersion: '2026.12.3',
      brandCount: 31,
      productCount: 268,
      variantCount: 626,
      sourceLabel: '内置咖啡库',
      config: {
        customSource: '',
        autoCheck: true,
        lastStatus: ''
      }
    },
    otaSourceInput: '',
    otaChecking: false,
    otaConfigOpen: false,
    efsaRef: {
      title: '',
      url: '',
      summary: ''
    }
  },

  onLoad() {
    this.syncCatalogMeta();
  },

  onShow() {
    this.syncCatalogMeta();
    this.syncStateFromRepo();
  },

  syncCatalogMeta() {
    const app = getApp();
    const catalog = app.getCatalog();
    const otaStatus =
      typeof app.getOtaStatus === 'function'
        ? app.getOtaStatus()
        : {
            isOtaActive: false,
            builtInVersion: catalog.catalogVersion,
            activeVersion: catalog.catalogVersion,
            brandCount: (catalog.brands || []).length,
            productCount: (catalog.products || []).length,
            variantCount: (catalog.products || []).reduce((a, p) => a + (p.variants || []).length, 0),
            sourceLabel: '内置咖啡库',
            config: { customSource: '', autoCheck: true, lastStatus: '' }
          };
    this.setData({
      catalogVersion: catalog.catalogVersion,
      otaStatus,
      otaSourceInput: (otaStatus.config && otaStatus.config.customSource) || '',
      efsaRef: catalog.efsaReference
    });
  },

  syncStateFromRepo() {
    const repo = getApp().getRepo();
    const settings = repo.getSettings();
    const meta = repo.getMeta();
    this.setData({
      halfLifeHours: settings.halfLifeHours,
      sleepEnabled: Boolean(settings.sleepTime),
      sleepTime: settings.sleepTime || '',
      meta
    });
  },

  persistSettings(patch) {
    const res = getApp().getRepo().saveSettings(patch);
    if (!res.ok) {
      wx.showModal({
        title: '设置保存失败',
        content: res.message || '本机存储异常，原设置未变更',
        showCancel: false
      });
      this.syncStateFromRepo();
      return false;
    }
    this.syncStateFromRepo();
    return true;
  },

  onToggleOtaConfig() {
    this.setData({ otaConfigOpen: !this.data.otaConfigOpen });
  },

  onInputOtaSource(e) {
    this.setData({ otaSourceInput: e.detail.value });
  },

  onSaveOtaSource() {
    const app = getApp();
    if (typeof app.saveOtaSourceConfig === 'function') {
      app.saveOtaSourceConfig({ customSource: this.data.otaSourceInput });
      this.syncCatalogMeta();
      wx.showToast({
        title: this.data.otaSourceInput.trim() ? '已保存更新源配置' : '已恢复默认更新源',
        icon: 'none'
      });
    }
  },

  async onCheckCatalogOta() {
    const app = getApp();
    if (typeof app.checkCatalogUpdate !== 'function' || this.data.otaChecking) return;
    this.setData({ otaChecking: true });
    try {
      if (this.data.otaSourceInput.trim() !== (this.data.otaStatus.config.customSource || '')) {
        app.saveOtaSourceConfig({ customSource: this.data.otaSourceInput });
      }
      const res = await app.checkCatalogUpdate({ force: true });
      this.syncCatalogMeta();
      if (!res.ok) {
        wx.showModal({
          title: '检查更新提示',
          content: res.message || '暂无法连接更新源，本机咖啡库未受影响',
          showCancel: false
        });
        return;
      }
      if (res.updated && res.summary) {
        wx.showModal({
          title: `已热更至 v${res.summary.toVersion}`,
          content: `当前共收录 ${res.summary.totalProducts} 款饮品 / ${res.summary.totalVariants} 个规格${res.summary.addedProducts > 0 ? `（本次新增 ${res.summary.addedProducts} 款）` : ''}。`,
          showCancel: false
        });
      } else {
        wx.showToast({
          title: `已是最新 v${res.activeVersion}`,
          icon: 'success'
        });
      }
    } finally {
      this.setData({ otaChecking: false });
    }
  },

  onImportOtaFromClipboard() {
    wx.getClipboardData({
      success: (res) => {
        const text = (res && res.data) || '';
        const app = getApp();
        if (!text.trim()) {
          wx.showToast({ title: '剪贴板为空', icon: 'none' });
          return;
        }
        const imported = app.importCatalogUpdateText(text, '剪贴板热更包');
        if (!imported.ok) {
          wx.showModal({
            title: '饮品库导入未通过',
            content: imported.message || '请确认复制的是有效的饮品库 OTA 包或增量补丁 JSON',
            showCancel: false
          });
          return;
        }
        this.syncCatalogMeta();
        wx.showToast({
          title: `已升至 v${imported.summary.toVersion}`,
          icon: 'success'
        });
      }
    });
  },

  onResetCatalogOta() {
    wx.showModal({
      title: '恢复内置咖啡库',
      content: '将移除本地缓存的热更饮品库，回退至当前安装包内置版本（不影响任何已保存的饮用记录）。是否继续？',
      success: (res) => {
        if (!res.confirm) return;
        getApp().resetCatalogToBuiltIn();
        this.syncCatalogMeta();
        wx.showToast({ title: '已恢复内置版本', icon: 'success' });
      }
    });
  },

  onSlideHalfLife(e) {
    this.setData({ halfLifeHours: sanitizeHalfLife(e.detail.value) });
  },

  onCommitHalfLife(e) {
    const val = sanitizeHalfLife(e.detail.value);
    if (this.persistSettings({ halfLifeHours: val })) {
      wx.showToast({ title: `半衰期已设为 ${val}h`, icon: 'none' });
    }
  },

  onStepHalfLife(e) {
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    const next = sanitizeHalfLife(this.data.halfLifeHours + delta);
    if (this.persistSettings({ halfLifeHours: next })) {
      wx.showToast({ title: `半衰期已设为 ${next}h`, icon: 'none' });
    }
  },

  onResetHalfLife() {
    if (this.persistSettings({ halfLifeHours: DEFAULT_HALF_LIFE_HOURS })) {
      wx.showToast({ title: '已恢复默认 5h', icon: 'none' });
    }
  },

  onToggleSleep(e) {
    const enabled = Boolean(e.detail.value);
    const nextTime = enabled ? this.data.sleepTime || '23:00' : '';
    this.persistSettings({ sleepTime: nextTime });
  },

  onPickSleepTime(e) {
    const picked = e.detail.value;
    if (this.persistSettings({ sleepTime: picked })) {
      wx.showToast({ title: `睡觉参考时刻 ${picked}`, icon: 'none' });
    }
  },

  onExportBackup() {
    const repo = getApp().getRepo();
    const exported = exportBackupJson(repo);
    this.setData({ exportedJsonPreview: exported.json });
    wx.setClipboardData({
      data: exported.json,
      success: () => {
        wx.showToast({
          title: `已复制 ${exported.recordCount} 条记录备份`,
          icon: 'success'
        });
      }
    });
  },

  onPasteFromClipboard() {
    wx.getClipboardData({
      success: (res) => {
        const text = (res && res.data) || '';
        if (detectJsonKind(text) === 'ota') {
          const imported = getApp().importCatalogUpdateText(text, '剪贴板热更包');
          if (imported.ok) {
            this.syncCatalogMeta();
            wx.showToast({ title: `饮品库已升至 v${imported.summary.toVersion}`, icon: 'success' });
            return;
          }
        }
        this.setData({ importInputText: text }, () => {
          this.onPreviewImport();
        });
      }
    });
  },

  onInputImportText(e) {
    this.setData({
      importInputText: e.detail.value,
      importPreview: null
    });
  },

  onPreviewImport() {
    const repo = getApp().getRepo();
    const preview = previewBackupImport(this.data.importInputText, repo.listAllRecords());
    this.setData({ importPreview: preview });
  },

  onConfirmRestore(e) {
    const mode = e.currentTarget.dataset.mode === 'replace' ? 'replace' : 'merge';
    const preview = this.data.importPreview;
    if (!preview || !preview.valid) return;

    const confirmText =
      mode === 'replace'
        ? `将使用备份中的 ${preview.summary.uniqueRecordCount} 条记录覆盖当前本机数据，是否确认？`
        : `将按记录 ID 去重合并备份数据（预计新增 ${preview.summary.newRecordCount} 条，保留本机已有记录），是否确认？`;

    wx.showModal({
      title: mode === 'replace' ? '确认全量覆盖恢复' : '确认去重合并导入',
      content: confirmText,
      success: (modalRes) => {
        if (!modalRes.confirm) return;
        const repo = getApp().getRepo();
        const restoreRes = applyBackupRestore(repo, preview, mode);
        if (!restoreRes.ok) {
          wx.showModal({
            title: '恢复失败',
            content: restoreRes.message || '写入异常，已保留本机原数据不变',
            showCancel: false
          });
          return;
        }
        this.setData({
          importPreview: null,
          importInputText: ''
        });
        this.syncStateFromRepo();
        wx.showToast({
          title: `已恢复（共 ${restoreRes.data.totalRecordsAfterRestore} 条）`,
          icon: 'success'
        });
      }
    });
  },

  onClearAllRecords() {
    wx.showModal({
      title: '清空全部饮用记录',
      content: '将删除本机所有月份分块的饮用记录（不影响内置/已热更咖啡库与收藏），建议先导出备份。确认清空吗？',
      confirmColor: '#A63A2B',
      success: (res) => {
        if (!res.confirm) return;
        const clearRes = getApp().getRepo().clearAllRecords();
        if (!clearRes.ok) {
          wx.showModal({
            title: '清空失败',
            content: clearRes.message || '存储操作失败，原有记录已保留',
            showCancel: false
          });
          return;
        }
        this.syncStateFromRepo();
        wx.showToast({ title: '记录已清空', icon: 'success' });
      }
    });
  },

  onCopyEfsaUrl() {
    wx.setClipboardData({
      data: this.data.efsaRef.url,
      success: () => {
        wx.showToast({ title: '已复制参考链接', icon: 'none' });
      }
    });
  }
});
