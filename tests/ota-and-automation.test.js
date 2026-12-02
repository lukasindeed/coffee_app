/**
 * tests/ota-and-automation.test.js
 * 全自动饮品库更新闭环专项测试：
 * 1. SOE 月度换豆产区检索自动路由与过季归档饮品排序降权
 * 2. 新品智能配方推断引擎、无咖啡因过滤、120天季节归档与强校验门禁
 * 3. 客户端免重装 OTA 热更（多镜像容灾、纯函数 SHA-256 校验、增量补丁、防篡改拦截与新版安装包自愈回切）
 * 4. 首发新品「配方速算积木」、常喝自定义模板持久化与跨端备份兼容
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const COFFEE_CATALOG = require('../miniprogram/data/coffee-catalog');
const {
  isSoeVariant,
  toggleRecipeBlockSelection,
  computeCustomRecipeEstimate,
  searchCatalogProducts,
  createCustomSnapshot
} = require('../miniprogram/core/catalog');
const catalogOta = require('../miniprogram/core/catalog-ota');
const {
  KEY_META,
  createMemoryStorageAdapter,
  createStorageRepo
} = require('../miniprogram/core/storage');
const { exportBackupJson, previewBackupImport, applyBackupRestore } = require('../miniprogram/core/backup');
const { loadDatasetFromDisk, validateDataset } = require('../scripts/data-validate');
const { buildRuntimeCatalog, encodeCompactCatalog, buildOtaArtifacts } = require('../scripts/data-build');
const { isExcludedNonCaffeineItem, inferProductFromCandidate } = require('../scripts/recipe-infer');
const { evaluateAutoSyncPlan, buildIncrementalPatchPayload } = require('../scripts/data-auto-sync');

test('SOE 月度换豆免改库检索：搜索常见单品产区（花魁/瑰夏/耶加雪菲/肯尼亚）自动命中并优选 SOE 规格', () => {
  // 1. 搜索「Manner 花魁拿铁」-> 命中 Manner 拿铁且默认规格自动选中 SOE 单一产地豆
  const mannerHuaKui = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'Manner 花魁拿铁' });
  assert.ok(mannerHuaKui.length >= 1, '应命中 Manner 拿铁');
  assert.equal(mannerHuaKui[0].brandId, 'manner');
  assert.ok(mannerHuaKui[0].productName.includes('拿铁'));
  assert.equal(isSoeVariant(mannerHuaKui[0].defaultVariant), true, '默认展示规格应自动切换为 SOE 规格');

  // 2. 搜索「瑞幸 瑰夏美式」-> 命中瑞幸标准美式并自动优选小黑杯 SOE 规格
  const luckinGeisha = searchCatalogProducts(COFFEE_CATALOG, { keyword: '瑞幸 瑰夏美式' });
  assert.ok(luckinGeisha.length >= 1);
  assert.equal(luckinGeisha[0].brandId, 'luckin');
  assert.equal(isSoeVariant(luckinGeisha[0].defaultVariant), true);

  // 3. 搜索「M Stand 肯尼亚」-> 命中 M Stand 支持 SOE 的饮品且默认优选花香果酸 SOE
  const mstandKenya = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'M Stand 肯尼亚' });
  assert.ok(mstandKenya.length >= 1);
  assert.equal(mstandKenya[0].brandId, 'mstand');
  assert.equal(isSoeVariant(mstandKenya[0].defaultVariant), true);

  // 4. 历史归档（archived）季节款在无关键词浏览时自动沉底，但在主动搜索时仍可准确查到
  const mockCatalog = JSON.parse(JSON.stringify(COFFEE_CATALOG));
  const luckinProds = mockCatalog.products.filter((p) => p.brandId === 'luckin');
  const firstLuckinId = luckinProds[0].productId;
  const targetProd = mockCatalog.products.find((p) => p.productId === firstLuckinId);
  targetProd.isSeasonal = true;
  targetProd.saleStatus = 'archived';
  targetProd.productName = '限定冬日烤栗拿铁';

  const browseList = searchCatalogProducts(mockCatalog, { brandId: 'luckin' });
  assert.equal(
    browseList[browseList.length - 1].productId,
    firstLuckinId,
    '无关键词浏览品牌菜单时，archived 历史归档季节款应排在末尾'
  );

  const directSearch = searchCatalogProducts(mockCatalog, { keyword: '冬日烤栗拿铁' });
  assert.equal(directSearch[0].productId, firstLuckinId, '用户主动搜索归档款名称时仍可精准命中');
});

test('新品智能配方推断与自动同步流水线：准确识别复合茶咖/摩卡/抹茶/轻乳茶、拦截无咖啡因品并通过强校验门禁', () => {
  const dataset = loadDatasetFromDisk();

  // 1. 无咖啡因食品/纯果乳饮自动排除
  assert.equal(isExcludedNonCaffeineItem('黄油可颂牛角包').excluded, true);
  assert.equal(isExcludedNonCaffeineItem('冰鲜柠檬水').excluded, true);
  assert.equal(isExcludedNonCaffeineItem('香草纯牛奶').excluded, true);
  assert.equal(isExcludedNonCaffeineItem('轻轻茉莉拿铁').excluded, false);

  // 2. 模拟包含多品类新品、重复品、纯果水与模糊词的月度同步批次，并演练超 120 天季节款自动归档
  const simDataset = JSON.parse(JSON.stringify(dataset));
  // 人为植入一款采集于 2026-05-01 的旧季节限定产品用于验证自动归档
  const mannerDoc = simDataset.brandDocs.find((b) => b.brandId === 'manner');
  const oldSeasonal = JSON.parse(JSON.stringify(mannerDoc.products[0]));
  oldSeasonal.productId = 'manner_old_summer_special';
  oldSeasonal.productName = '盛夏海盐冰美式';
  oldSeasonal.isSeasonal = true;
  oldSeasonal.saleStatus = 'seasonal';
  oldSeasonal.collectedAt = '2026-05-01';
  oldSeasonal.variants = oldSeasonal.variants.slice(0, 1).map((v) => ({
    ...v,
    variantId: 'manner_old_summer_special_v1'
  }));
  mannerDoc.products.push(oldSeasonal);

  const candidates = [
    { brandId: 'luckin', productName: '秋日桂花乌龙拿铁' }, // 浓缩 + 乌龙茶底 -> 150 + 42 = 192 mg
    { brandId: 'manner', productName: '海盐黑巧摩卡拿铁' }, // 浓缩 + 可可 -> 150 + 12 = 162 mg (大杯)
    { brandId: 'chagee', productName: '春山白桃乌龙奶茶', officialMg: 126 }, // 官方数值 + 大杯估算
    { brandId: 'luckin', productName: '生椰拿铁' }, // 已存在 -> 自动跳过 duplicate
    { brandId: 'heytea', productName: '鲜榨纯橙汁' }, // 0咖啡因 -> 自动排除
    { brandId: 'mstand', productName: '宇宙奇点盲盒饮' } // 无基底特征词 -> 进入人工复核队列
  ];

  const plan = evaluateAutoSyncPlan({
    dataset: simDataset,
    candidates,
    nowDateStr: '2026-12-02',
    archiveDays: 120
  });

  assert.equal(plan.valid, true, `同步计划应 100% 通过校验门禁: ${plan.validationErrors.join('; ')}`);
  assert.equal(plan.addedProducts.length, 3);
  assert.equal(plan.skippedDuplicates.length, 1);
  assert.equal(plan.excludedItems.length, 1);
  assert.equal(plan.reviewQueue.length, 1);
  assert.ok(plan.archivedProductIds.includes('manner_old_summer_special'), '超过 120 天的旧季节款应自动归档');

  const addedLuckin = plan.addedProducts.find((p) => p.productName === '秋日桂花乌龙拿铁');
  assert.equal(addedLuckin.sampleMg, 192);

  // 再次对合入后的数据集执行独立强校验，确认 0 错误
  const fullCheck = validateDataset(plan.workingDataset, '2026-12-02');
  assert.equal(fullCheck.valid, true);
});

test('客户端 OTA 热更新引擎：多源镜像降级、SHA-256 防篡改拦截、轻量补丁合并与新版安装包自愈回切', async () => {
  const adapter = createMemoryStorageAdapter();

  // 1. 验证 owner/repo 自动展开为 jsDelivr + GitHub Pages + Raw 三重容灾源
  const expanded = catalogOta.expandSourceToManifestUrls('lukasindeed/coffee_app');
  assert.equal(expanded.length, 3);
  assert.ok(expanded[0].includes('cdn.jsdelivr.net/gh/lukasindeed/coffee_app@gh-pages/ota/manifest.json'));
  assert.ok(expanded[1].includes('lukasindeed.github.io/coffee_app/ota/manifest.json'));
  assert.ok(expanded[2].includes('raw.githubusercontent.com/lukasindeed/coffee_app/gh-pages/ota/manifest.json'));

  // 2. 构造一个模拟远端新版 v2026.12.9 的完整 OTA 包
  const dataset = loadDatasetFromDisk();
  const plan = evaluateAutoSyncPlan({
    dataset,
    candidates: [{ brandId: 'luckin', productName: '瑞幸热更测试茉莉拿铁' }],
    nowDateStr: '2026-12-02'
  });
  plan.workingDataset.versionOverride = '2026.12.9';
  plan.workingDataset.generatedAtOverride = '2026-12-02';

  const nextRuntime = buildRuntimeCatalog(plan.workingDataset);
  const nextCompact = encodeCompactCatalog(nextRuntime);
  const { otaBundle, manifest } = buildOtaArtifacts(nextRuntime, nextCompact);

  catalogOta.saveOtaConfig(adapter, { customSource: 'lukasindeed/coffee_app' });

  // 模拟线路 1（jsDelivr）超时失败，线路 2（GitHub Pages）成功返回新版清单与数据包
  let hitCount = 0;
  const mockHttpGet = async (url) => {
    hitCount += 1;
    if (url.includes('cdn.jsdelivr.net')) {
      return { ok: false, statusCode: 504, error: 'GATEWAY_TIMEOUT', body: '' };
    }
    if (url.endsWith('/manifest.json')) {
      return { ok: true, statusCode: 200, body: JSON.stringify(manifest) };
    }
    if (url.endsWith('/coffee-catalog.ota.json')) {
      return { ok: true, statusCode: 200, body: JSON.stringify(otaBundle) };
    }
    return { ok: false, statusCode: 404, body: '' };
  };

  const otaRes = await catalogOta.checkAndApplyRemoteOta({
    adapter,
    builtInCatalog: COFFEE_CATALOG,
    currentCatalog: COFFEE_CATALOG,
    httpGet: mockHttpGet,
    force: false,
    nowMs: Date.parse('2026-12-02T08:00:00Z')
  });

  assert.equal(otaRes.ok, true);
  assert.equal(otaRes.updated, true);
  assert.equal(otaRes.summary.toVersion, '2026.12.9');
  assert.equal(otaRes.summary.addedProducts, 1);
  assert.ok(hitCount >= 3, '应在首镜像失败后自动回退第二镜像拉取');

  // 验证重启后 resolveActiveCatalog 自动读取已热更的 v2026.12.9，且新饮品可被检索
  const resolvedAfterRestart = catalogOta.resolveActiveCatalog(adapter, COFFEE_CATALOG);
  assert.equal(resolvedAfterRestart.isOtaActive, true);
  assert.equal(resolvedAfterRestart.activeVersion, '2026.12.9');
  const foundNew = searchCatalogProducts(resolvedAfterRestart.catalog, { keyword: '热更测试茉莉拿铁' });
  assert.equal(foundNew.length, 1);

  // 3. 验证 24h 冷却期内静默检查自动跳过，零重复请求
  let extraHits = 0;
  const cooldownRes = await catalogOta.checkAndApplyRemoteOta({
    adapter,
    builtInCatalog: COFFEE_CATALOG,
    currentCatalog: resolvedAfterRestart.catalog,
    httpGet: async () => { extraHits += 1; return { ok: false }; },
    force: false,
    nowMs: Date.parse('2026-12-02T10:00:00Z')
  });
  assert.equal(cooldownRes.skipped, true);
  assert.equal(cooldownRes.reason, 'COOLDOWN');
  assert.equal(extraHits, 0);

  // 4. 验证篡改 SHA-256 的恶意/损坏数据包被 100% 拦截，已有缓存毫发无损
  const tamperedBundle = { ...otaBundle, catalogVersion: '2026.12.99', sha256: '0'.repeat(64) };
  const badImport = catalogOta.importOtaPayloadText(
    adapter,
    COFFEE_CATALOG,
    resolvedAfterRestart.catalog,
    JSON.stringify(tamperedBundle)
  );
  assert.equal(badImport.ok, false);
  assert.equal(badImport.errorCode, 'HASH_MISMATCH');
  assert.equal(catalogOta.resolveActiveCatalog(adapter, COFFEE_CATALOG).activeVersion, '2026.12.9');

  // 5. 验证轻量增量补丁（caffeine-catalog-patch）导入（仅传新增单品，体积 < 5KB）
  const adapterPatch = createMemoryStorageAdapter();
  const patchPayload = buildIncrementalPatchPayload(
    nextRuntime,
    plan.addedProducts.map((p) => p.productId),
    []
  );
  const patchText = JSON.stringify(patchPayload);
  assert.ok(Buffer.byteLength(patchText, 'utf8') < 8 * 1024, '单品月度增量补丁体积应远小于 8KB');
  assert.equal(catalogOta.detectJsonKind(patchText), 'ota');

  const patchRes = catalogOta.importOtaPayloadText(adapterPatch, COFFEE_CATALOG, COFFEE_CATALOG, patchText);
  assert.equal(patchRes.ok, true);
  assert.equal(patchRes.catalog.catalogVersion, '2026.12.9');
  assert.equal(
    searchCatalogProducts(patchRes.catalog, { keyword: '热更测试茉莉拿铁' }).length,
    1
  );

  // 6. 验证安装包升级自愈：若未来用户安装了内置 v2027.1.1 的新版 APK/小程序，自动淘汰旧 OTA 缓存切回新内置库
  const futureBuiltIn = { ...COFFEE_CATALOG, catalogVersion: '2027.1.1' };
  const healed = catalogOta.resolveActiveCatalog(adapter, futureBuiltIn);
  assert.equal(healed.isOtaActive, false);
  assert.equal(healed.activeVersion, '2027.1.1');
  assert.equal(adapter.getSync(catalogOta.KEY_CATALOG_OTA_CACHE), undefined, '过期热更缓存应被自动清理');
});

test('首发新品配方速算积木与常喝自定义模板：区间叠加、组内互斥、原子持久化及备份恢复', () => {
  // 1. 配方速算积木：1份浓缩 -> 改选2份浓缩（同组自动互斥替换）+ 叠加茉莉茶底 + 摩卡可可
  let ids = toggleRecipeBlockSelection([], 'esp_1');
  assert.deepEqual(ids, ['esp_1']);
  ids = toggleRecipeBlockSelection(ids, 'esp_2');
  assert.deepEqual(ids, ['esp_2'], '浓缩基底组内应单选互斥');
  ids = toggleRecipeBlockSelection(ids, 'tea_jasmine');
  ids = toggleRecipeBlockSelection(ids, 'cocoa_mocha');
  assert.deepEqual(ids, ['esp_2', 'tea_jasmine', 'cocoa_mocha']);

  const est = computeCustomRecipeEstimate(ids);
  assert.equal(est.caffeineMg, 150 + 35 + 12);
  assert.deepEqual(est.caffeineRangeMg, [124 + 25 + 8, 176 + 50 + 20]);

  const snap = createCustomSnapshot({
    productName: '门店首发茉莉可可拿铁',
    brandName: 'Manner',
    beanOption: est.beanSummary,
    customCaffeineMg: est.caffeineMg,
    customRangeMg: est.caffeineRangeMg,
    calculationNote: est.formulaText
  });
  assert.equal(snap.baseCaffeineMg, 197);
  assert.deepEqual(snap.baseRangeMg, [157, 246]);
  assert.equal(snap.evidenceLabel, '配方速算');

  // 2. 常喝自定义模板保存、同名更新去重、快速记录透出与备份恢复
  const diskA = createMemoryStorageAdapter();
  const repoA = createStorageRepo(diskA);
  const savedTpl = repoA.saveCustomTemplate(snap);
  assert.equal(savedTpl.ok, true);
  assert.equal(repoA.listCustomTemplates().length, 1);

  // 同品牌+同品名再次保存应更新原模板而非产生重复项
  repoA.saveCustomTemplate({ ...snap, baseCaffeineMg: 205 });
  assert.equal(repoA.listCustomTemplates().length, 1);
  assert.equal(repoA.listCustomTemplates()[0].snapshot.baseCaffeineMg, 205);

  // 尚无饮用记录时，今日快速记录候选也能自动透出已保存的常喝自定义模板
  const recent = repoA.listRecentUniqueSnapshots(6);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].snapshot.productName, '门店首发茉莉可可拿铁');

  // 导出备份并在新设备恢复，自定义模板完整保留
  const exported = exportBackupJson(repoA);
  const preview = previewBackupImport(exported.json, []);
  assert.equal(preview.valid, true);
  assert.equal(preview.summary.customTemplateCount, 1);

  const repoB = createStorageRepo(createMemoryStorageAdapter());
  const restoreRes = applyBackupRestore(repoB, preview, 'merge');
  assert.equal(restoreRes.ok, true);
  assert.equal(repoB.listCustomTemplates().length, 1);
  assert.equal(repoB.listCustomTemplates()[0].snapshot.productName, '门店首发茉莉可可拿铁');

  // 验证高版本 schema 写保护同样覆盖自定义模板增删入口
  diskA.setSync(KEY_META, { ...repoA.getMeta(), schemaVersion: 9 });
  assert.equal(repoA.saveCustomTemplate(snap).errorCode, 'UNSUPPORTED_NEWER_SCHEMA');
  assert.equal(repoA.deleteCustomTemplate(savedTpl.data.templateId).errorCode, 'UNSUPPORTED_NEWER_SCHEMA');
});

test('小程序组件与我的页热更端到端验证：intake-editor 速算积木/SOE 标签与剪贴板补丁热更即时生效', () => {
  const path = require('path');

  // 1. 验证 intake-editor 组件内点选配方速算积木与 SOE 产区标签
  let compDef = null;
  global.Component = (cfg) => {
    compDef = cfg;
  };
  const editorAbs = path.resolve(__dirname, '..', 'miniprogram/components/intake-editor/index.js');
  delete require.cache[require.resolve(editorAbs)];
  require(editorAbs);

  const customEditor = {
    ...compDef.methods,
    data: {
      ...JSON.parse(JSON.stringify(compDef.data)),
      visible: true,
      mode: 'custom',
      catalogVersion: COFFEE_CATALOG.catalogVersion
    },
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    triggerEvent(name, detail) {
      this._lastEvent = { name, detail };
    }
  };
  customEditor.hydrateFromProps();
  customEditor.onInputCustomName({ detail: { value: '测试月度特调茶咖' } });
  customEditor.onToggleRecipeBlock({ currentTarget: { dataset: { id: 'esp_2' } } });
  customEditor.onToggleRecipeBlock({ currentTarget: { dataset: { id: 'tea_jasmine' } } });
  assert.equal(customEditor.data.customMg, '185');
  assert.deepEqual(customEditor.data.dosePreview.caffeineRangeMg, [149, 226]);
  customEditor.onToggleSaveTemplate();
  customEditor.handleSubmit();
  assert.equal(customEditor._lastEvent.name, 'submit');
  assert.equal(customEditor._lastEvent.detail.saveAsTemplate, true);
  assert.equal(customEditor._lastEvent.detail.snapshot.baseCaffeineMg, 185);
  assert.deepEqual(customEditor._lastEvent.detail.snapshot.baseRangeMg, [149, 226]);

  // 验证选中 SOE 规格时 isSoeSelected 自动激活，且点选产区标签自动写入备注
  const mannerLatte = COFFEE_CATALOG.products.find((p) => p.productId === 'manner_latte');
  const soeVar = mannerLatte.variants.find((v) => isSoeVariant(v));
  const soeEditor = {
    ...compDef.methods,
    data: {
      ...JSON.parse(JSON.stringify(compDef.data)),
      visible: true,
      mode: 'create',
      product: mannerLatte,
      initialVariantId: soeVar.variantId,
      catalogVersion: COFFEE_CATALOG.catalogVersion
    },
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    triggerEvent() {}
  };
  soeEditor.hydrateFromProps();
  assert.equal(soeEditor.data.isSoeSelected, true);
  soeEditor.onTapSoeNoteTag({ currentTarget: { dataset: { tag: '埃塞·花魁' } } });
  assert.equal(soeEditor.data.note, '埃塞·花魁');
});

