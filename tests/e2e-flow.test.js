/**
 * tests/e2e-flow.test.js
 * 全链路业务闭环集成测试（直接加载微信小程序 App/Page 定义执行真实交互流程）：
 * 搜索饮品 -> 选择规格 -> 记录饮用时间 -> 更新曲线 -> 模拟退出重进 -> 编辑记录 -> 导出备份 -> 清空 -> 恢复备份，结果完全一致
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { createMemoryStorageAdapter } = require('../miniprogram/core/storage');
const { formatDateKey, getCurrentUtcOffsetMinutes } = require('../miniprogram/core/time');

/**
 * 轻量微信小程序全局运行时沙盒，用于在 Node.js 中真实驱动 app.js 与四个 Page 脚本
 */
function createMiniProgramHarness(sharedStorageAdapter) {
  let appConfig = null;
  let appInstance = null;
  let clipboardText = '';
  const pageConfigs = {};

  global.wx = {
    getStorageSync: (k) => {
      const v = sharedStorageAdapter.getSync(k);
      return v === undefined ? '' : v;
    },
    setStorageSync: (k, v) => sharedStorageAdapter.setSync(k, v),
    removeStorageSync: (k) => sharedStorageAdapter.removeSync(k),
    getStorageInfoSync: () => ({ keys: sharedStorageAdapter.keysSync() }),
    showToast() {},
    showModal(opts) {
      if (opts && typeof opts.success === 'function') {
        opts.success({ confirm: true, cancel: false });
      }
    },
    setClipboardData(opts) {
      clipboardText = opts.data;
      if (opts && typeof opts.success === 'function') opts.success();
    },
    getClipboardData(opts) {
      if (opts && typeof opts.success === 'function') opts.success({ data: clipboardText });
    },
    switchTab() {}
  };

  global.App = (cfg) => {
    appConfig = cfg;
  };

  global.getApp = () => appInstance;

  function loadFreshModule(relPath) {
    const abs = path.resolve(__dirname, '..', relPath);
    delete require.cache[require.resolve(abs)];
    require(abs);
  }

  loadFreshModule('miniprogram/app.js');
  appInstance = {
    ...appConfig,
    globalData: JSON.parse(JSON.stringify(appConfig.globalData))
  };
  appInstance.onLaunch();

  const pageMap = {
    today: 'miniprogram/pages/today/index.js',
    records: 'miniprogram/pages/records/index.js',
    catalog: 'miniprogram/pages/catalog/index.js',
    mine: 'miniprogram/pages/mine/index.js'
  };

  for (const [key, rel] of Object.entries(pageMap)) {
    global.Page = (cfg) => {
      pageConfigs[key] = cfg;
    };
    loadFreshModule(rel);
  }

  function mountPage(name) {
    const def = pageConfigs[name];
    const instance = {
      ...def,
      data: JSON.parse(JSON.stringify(def.data)),
      setData(patch, cb) {
        Object.assign(this.data, patch);
        if (typeof cb === 'function') cb();
      }
    };
    if (typeof instance.onLoad === 'function') instance.onLoad({});
    if (typeof instance.onShow === 'function') instance.onShow();
    return instance;
  }

  return {
    app: appInstance,
    mountPage,
    getClipboard: () => clipboardText
  };
}

test('完整小程序用户旅程闭环：搜索 -> 选规格 -> 记录 -> 曲线 -> 退出重进 -> 编辑 -> 备份清空恢复一致', () => {
  const persistentDisk = createMemoryStorageAdapter();

  // 第 1 次会话：进入咖啡库搜索「生椰」，选择瑞幸大杯冰生椰拿铁 (118mg) 并记录
  const session1 = createMiniProgramHarness(persistentDisk);
  const catalogPage = session1.mountPage('catalog');

  catalogPage.onSearchInput({ detail: { value: '生椰' } });
  assert.ok(catalogPage.data.products.length >= 3);

  catalogPage.onOpenProductDetail({
    currentTarget: { dataset: { id: 'luckin_coconut_latte' } }
  });
  assert.equal(catalogPage.data.detailVariant.caffeineMg, 118);

  // 切换为热饮规格（150mg），验证热饮下仍可自由切换低因豆（12mg）与拼配豆（150mg），再切回冰饮（118mg）
  catalogPage.onSwitchDetailSpec({
    currentTarget: { dataset: { dim: 'temperature', val: 'hot' } }
  });
  assert.equal(catalogPage.data.detailVariant.temperature, 'hot');
  assert.equal(catalogPage.data.detailVariant.caffeineMg, 150);

  catalogPage.onSwitchDetailSpec({
    currentTarget: { dataset: { dim: 'beanOption', val: '低因意式豆' } }
  });
  assert.equal(catalogPage.data.detailVariant.temperature, 'hot');
  assert.equal(catalogPage.data.detailVariant.beanOption, '低因意式豆');
  assert.equal(catalogPage.data.detailVariant.caffeineMg, 12);

  catalogPage.onSwitchDetailSpec({
    currentTarget: { dataset: { dim: 'beanOption', val: 'IIAC金奖拼配' } }
  });
  assert.equal(catalogPage.data.detailVariant.temperature, 'hot');
  assert.equal(catalogPage.data.detailVariant.beanOption, 'IIAC金奖拼配');
  assert.equal(catalogPage.data.detailVariant.caffeineMg, 150);

  catalogPage.onSwitchDetailSpec({
    currentTarget: { dataset: { dim: 'temperature', val: 'iced' } }
  });
  assert.equal(catalogPage.data.detailVariant.caffeineMg, 118);

  // 提交记录：1小时前饮用 1 份整杯
  const nowMs = Date.now();
  const oneHourAgo = nowMs - 3600 * 1000;
  const utcOffset = getCurrentUtcOffsetMinutes(new Date(nowMs));
  const todayStr = formatDateKey(nowMs, utcOffset);

  const { createVariantSnapshot } = require('../miniprogram/core/catalog');
  const snapshot = createVariantSnapshot(
    catalogPage.data.detailProduct,
    catalogPage.data.detailVariant,
    catalogPage.data.catalogVersion
  );

  catalogPage.onSubmitEditor({
    detail: {
      consumedAt: oneHourAgo,
      utcOffsetMinutes: utcOffset,
      snapshot,
      servings: 1,
      consumedRatio: 1,
      note: '少冰'
    }
  });

  // 打开今日页检查摄入量与曲线
  const todayPage1 = session1.mountPage('today');
  todayPage1.onHide(); // 清理定时器避免挂起测试进程
  assert.equal(todayPage1.data.summary.dailyIntakeMg, 118);
  assert.ok(todayPage1.data.summary.currentRemainingMg > 95 && todayPage1.data.summary.currentRemainingMg < 110);
  assert.ok(todayPage1.data.curve.points.length > 100);

  // 第 2 次会话：模拟完全退出小程序后重新冷启动进入（复用同一本机存储）
  const session2 = createMiniProgramHarness(persistentDisk);
  const recordsPage = session2.mountPage('records');
  // 确保定位在记录所在日期
  if (recordsPage.data.selectedDate !== todayStr) {
    recordsPage.onPickDate({ detail: { value: todayStr } });
  }
  assert.equal(recordsPage.data.records.length, 1);
  assert.equal(recordsPage.data.dayTotalMg, 118);

  // 编辑该条记录：改为只喝了半杯（consumedRatio = 0.5 => 59mg）
  const existingRec = recordsPage.data.records[0];
  recordsPage.onEditRecord({ currentTarget: { dataset: { idx: 0 } } });
  recordsPage.onSubmitEditor({
    detail: {
      id: existingRec.id,
      consumedAt: existingRec.consumedAt,
      utcOffsetMinutes: existingRec.utcOffsetMinutes,
      snapshot: existingRec.snapshot,
      servings: 1,
      consumedRatio: 0.5,
      note: '其实只喝了半杯'
    }
  });
  assert.equal(recordsPage.data.dayTotalMg, 59);

  const todayBeforeBackup = session2.mountPage('today');
  todayBeforeBackup.onHide();
  const expectedIntake = todayBeforeBackup.data.summary.dailyIntakeMg;
  const expectedCurvePeak = todayBeforeBackup.data.curve.yAxisMaxMg;
  assert.equal(expectedIntake, 59);

  // 进入「我的」页：修改半衰期为 6h -> 导出备份 -> 清空全部记录 -> 从剪贴板导入预览并恢复
  const minePage = session2.mountPage('mine');
  minePage.onCommitHalfLife({ detail: { value: 6 } });
  minePage.onExportBackup();
  assert.ok(session2.getClipboard().includes('caffeine-miniapp-backup'));

  minePage.onClearAllRecords();
  assert.equal(minePage.data.meta.totalRecords, 0);

  minePage.onPasteFromClipboard();
  assert.equal(minePage.data.importPreview.valid, true);
  assert.equal(minePage.data.importPreview.summary.uniqueRecordCount, 1);

  minePage.onConfirmRestore({ currentTarget: { dataset: { mode: 'replace' } } });
  assert.equal(minePage.data.meta.totalRecords, 1);
  assert.equal(minePage.data.halfLifeHours, 6);

  // 恢复后再次回到「今日」页，验证摄入量、曲线峰值与编辑后的记录 100% 一致
  const todayAfterRestore = session2.mountPage('today');
  todayAfterRestore.onHide();
  assert.equal(todayAfterRestore.data.summary.dailyIntakeMg, expectedIntake);
  assert.equal(todayAfterRestore.data.curve.yAxisMaxMg, expectedCurvePeak);
  assert.equal(todayAfterRestore.data.todayRecords[0].note, '其实只喝了半杯');

  // 验证咖啡库新增的场景分组、品类筛选、拼音首字母搜索与重置交互
  const catPage2 = session2.mountPage('catalog');
  catPage2.onSelectGroup({ currentTarget: { dataset: { group: 'fresh_tea' } } });
  assert.equal(catPage2.data.visibleBrands.length, 7);
  catPage2.onSelectCategory({ currentTarget: { dataset: { cat: 'fresh_milk_tea' } } });
  catPage2.onSearchInput({ detail: { value: 'byjx' } });
  assert.ok(catPage2.data.products.some((p) => p.productId === 'chagee_boya_juexian'));
  catPage2.onResetAllFilters();
  assert.equal(catPage2.data.selectedGroupId, 'all');
  assert.equal(catPage2.data.selectedCategory, 'all');
  assert.ok(catPage2.data.products.length >= 250);
});

test('今日记录弹窗 intake-editor：选热饮后可在多种咖啡豆间自由切换并实时更新咖啡因预览', () => {
  let compDef = null;
  global.Component = (cfg) => {
    compDef = cfg;
  };
  const editorAbs = path.resolve(__dirname, '..', 'miniprogram/components/intake-editor/index.js');
  delete require.cache[require.resolve(editorAbs)];
  require(editorAbs);

  const COFFEE_CATALOG = require('../miniprogram/data/coffee-catalog');
  const mstandAmericano = COFFEE_CATALOG.products.find((p) => p.productId === 'mstand_americano');

  const editor = {
    ...compDef.methods,
    data: {
      ...JSON.parse(JSON.stringify(compDef.data)),
      visible: true,
      mode: 'create',
      product: mstandAmericano,
      initialVariantId: mstandAmericano.variants[0].variantId,
      presetSnapshot: null,
      editingRecord: null,
      defaultDateStr: '',
      catalogVersion: COFFEE_CATALOG.catalogVersion
    },
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    triggerEvent() {}
  };

  editor.hydrateFromProps();
  assert.equal(editor.data.selectedVariant.temperature, 'iced');
  assert.equal(editor.data.selectedVariant.beanOption, '坚果黑巧意式拼配');

  // 选「热」之后切换至「花香果酸 SOE」，再切回「坚果黑巧意式拼配」
  editor.onChangeSpecDim({ currentTarget: { dataset: { dim: 'temperature', val: 'hot' } } });
  assert.equal(editor.data.selectedVariant.temperature, 'hot');

  editor.onChangeSpecDim({ currentTarget: { dataset: { dim: 'beanOption', val: '花香果酸 SOE' } } });
  assert.equal(editor.data.selectedVariant.temperature, 'hot');
  assert.equal(editor.data.selectedVariant.beanOption, '花香果酸 SOE');
  assert.equal(editor.data.snapshotPreview.beanOption, '花香果酸 SOE');

  editor.onChangeSpecDim({ currentTarget: { dataset: { dim: 'beanOption', val: '坚果黑巧意式拼配' } } });
  assert.equal(editor.data.selectedVariant.temperature, 'hot');
  assert.equal(editor.data.selectedVariant.beanOption, '坚果黑巧意式拼配');
});

test('从历史日进入咖啡库带入所选日期，独立进入时恢复默认日期', () => {
  const session = createMiniProgramHarness(createMemoryStorageAdapter());
  const records = session.mountPage('records');
  records.onPickDate({ detail: { value: '2026-11-30' } });
  records.goCatalogToPick();
  const catalog = session.mountPage('catalog');
  assert.equal(catalog.data.catalogDate, '2026-11-30');
  catalog.onShow();
  assert.equal(catalog.data.catalogDate, '');
});
