/**
 * miniprogram/app.js
 * 「咖啡余量」小程序入口：初始化本机分块存储、版本迁移、活跃咖啡目录与可选后台免发版 OTA 饮品库热更
 */

'use strict';

const {
  createStorageRepo,
  createWxStorageAdapter,
  createMemoryStorageAdapter
} = require('./core/storage');
const catalogOta = require('./core/catalog-ota');
const COFFEE_CATALOG = require('./data/coffee-catalog');

function createWxHttpGet(wxObj) {
  return function wxHttpGet(url) {
    return new Promise((resolve) => {
      try {
        wxObj.request({
          url,
          method: 'GET',
          dataType: 'text',
          responseType: 'text',
          timeout: 9000,
          success(res) {
            const code = Number(res.statusCode) || 0;
            const body = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
            resolve({
              ok: code >= 200 && code < 300,
              statusCode: code,
              body
            });
          },
          fail(err) {
            resolve({
              ok: false,
              statusCode: 0,
              error: (err && err.errMsg) || 'WX_REQUEST_FAILED',
              body: ''
            });
          }
        });
      } catch (e) {
        resolve({ ok: false, statusCode: 0, error: e.message, body: '' });
      }
    });
  };
}

App({
  globalData: {
    repo: null,
    otaAdapter: null,
    catalog: COFFEE_CATALOG,
    otaState: {
      isOtaActive: false,
      builtInVersion: COFFEE_CATALOG.catalogVersion,
      activeVersion: COFFEE_CATALOG.catalogVersion,
      appliedAt: '',
      sourceLabel: '内置咖啡库'
    },
    migrationError: null,
    pendingRecordsDate: null,
    pendingCatalogKeyword: null
  },

  onLaunch() {
    const adapter =
      typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function'
        ? createWxStorageAdapter(wx)
        : createMemoryStorageAdapter();
    const repo = createStorageRepo(adapter);
    const migRes = repo.migrateIfNeeded();
    this.globalData.otaAdapter = adapter;
    this.globalData.repo = repo;
    if (!migRes.ok) {
      this.globalData.migrationError = migRes.message;
    }

    const active = catalogOta.resolveActiveCatalog(adapter, COFFEE_CATALOG);
    this.globalData.catalog = active.catalog;
    this.globalData.otaState = {
      isOtaActive: active.isOtaActive,
      builtInVersion: active.builtInVersion,
      activeVersion: active.activeVersion,
      appliedAt: active.appliedAt,
      sourceLabel: active.sourceLabel
    };

    // 若宿主环境支持 wx.request 且已配置更新源，执行非阻塞静默检查（24h 冷却，游客模式/无网静默降级零打扰）
    if (typeof wx !== 'undefined' && wx && typeof wx.request === 'function') {
      const urls = catalogOta.resolveOtaManifestUrls(adapter, COFFEE_CATALOG);
      if (urls.length > 0) {
        this.checkCatalogUpdate({ force: false }).catch(() => {});
      }
    }
  },

  getRepo() {
    if (!this.globalData.repo) {
      const adapter =
        typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function'
          ? createWxStorageAdapter(wx)
          : createMemoryStorageAdapter();
      this.globalData.otaAdapter = adapter;
      this.globalData.repo = createStorageRepo(adapter);
    }
    return this.globalData.repo;
  },

  getCatalog() {
    return this.globalData.catalog || COFFEE_CATALOG;
  },

  getOtaStatus() {
    const adapter = this.globalData.otaAdapter;
    const cfg = catalogOta.getOtaConfig(adapter, COFFEE_CATALOG);
    const cat = this.getCatalog();
    const variantCount = (cat.products || []).reduce((acc, p) => acc + (p.variants || []).length, 0);
    return {
      ...this.globalData.otaState,
      activeVersion: cat.catalogVersion,
      brandCount: (cat.brands || []).length,
      productCount: (cat.products || []).length,
      variantCount,
      config: cfg
    };
  },

  saveOtaSourceConfig(patch = {}) {
    const adapter = this.globalData.otaAdapter;
    return catalogOta.saveOtaConfig(adapter, patch);
  },

  async checkCatalogUpdate({ force = true } = {}) {
    const adapter = this.globalData.otaAdapter;
    const httpGet =
      typeof wx !== 'undefined' && wx && typeof wx.request === 'function'
        ? createWxHttpGet(wx)
        : null;
    const res = await catalogOta.checkAndApplyRemoteOta({
      adapter,
      builtInCatalog: COFFEE_CATALOG,
      currentCatalog: this.getCatalog(),
      httpGet,
      force
    });
    if (res.ok && res.updated && res.catalog) {
      this.globalData.catalog = res.catalog;
      this.globalData.otaState = {
        isOtaActive: true,
        builtInVersion: COFFEE_CATALOG.catalogVersion,
        activeVersion: res.catalog.catalogVersion,
        appliedAt: new Date().toISOString(),
        sourceLabel: '在线热更'
      };
    }
    return res;
  },

  importCatalogUpdateText(rawText, sourceLabel = '剪贴板导入') {
    const adapter = this.globalData.otaAdapter;
    const res = catalogOta.importOtaPayloadText(
      adapter,
      COFFEE_CATALOG,
      this.getCatalog(),
      rawText,
      { sourceLabel }
    );
    if (res.ok && res.catalog) {
      this.globalData.catalog = res.catalog;
      this.globalData.otaState = {
        isOtaActive: true,
        builtInVersion: COFFEE_CATALOG.catalogVersion,
        activeVersion: res.catalog.catalogVersion,
        appliedAt: new Date().toISOString(),
        sourceLabel
      };
    }
    return res;
  },

  resetCatalogToBuiltIn() {
    const adapter = this.globalData.otaAdapter;
    const res = catalogOta.resetToBuiltInCatalog(adapter, COFFEE_CATALOG);
    this.globalData.catalog = COFFEE_CATALOG;
    this.globalData.otaState = {
      isOtaActive: false,
      builtInVersion: COFFEE_CATALOG.catalogVersion,
      activeVersion: COFFEE_CATALOG.catalogVersion,
      appliedAt: '',
      sourceLabel: '内置咖啡库'
    };
    return res;
  }
});
