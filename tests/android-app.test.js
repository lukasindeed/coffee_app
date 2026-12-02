'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storage = require('../miniprogram/core/storage');
const backup = require('../miniprogram/core/backup');
const catalogCore = require('../miniprogram/core/catalog');
const COFFEE_CATALOG = require('../miniprogram/data/coffee-catalog');
const androidStorage = require('../android/web-src/storage-adapter');
const { syncAndroidAssets, ANDROID_ASSETS_WWW_DIR } = require('../scripts/android-sync');

function createMockAndroidHost(options = {}) {
  const map = new Map();
  let failOnKey = options.failOnKey || '';

  return {
    _rawMap: map,
    setFailOnKey(k) {
      failOnKey = k;
    },
    isNativeApp() {
      return true;
    },
    getAppVersion() {
      return '1.2.0';
    },
    kvGet(key) {
      return map.has(key) ? map.get(key) : null;
    },
    kvSet(key, rawJson) {
      if (failOnKey && key === failOnKey) {
        return 'ERR:模拟磁盘空间不足';
      }
      map.set(String(key), String(rawJson));
      return 'OK';
    },
    kvRemove(key) {
      if (failOnKey && key === failOnKey) {
        return 'ERR:模拟文件占用无法删除';
      }
      map.delete(String(key));
      return 'OK';
    },
    kvKeysJson() {
      return JSON.stringify([...map.keys()].sort());
    }
  };
}

test('Android 原生存储桥接适配器支持按月分块读写、写失败原子回滚与跨端备份兼容', () => {
  const host = createMockAndroidHost();
  const adapter = androidStorage.createAndroidStorageAdapter({ hostObj: host });
  assert.equal(adapter.mode, 'android-native-fs');

  const repo = storage.createStorageRepo(adapter);
  repo.migrateIfNeeded();

  const found = catalogCore.findVariantById(
    COFFEE_CATALOG,
    'luckin_coconut_latte_large_iced_blend_2shot'
  );
  assert.ok(found, '内置咖啡库应包含生椰拿铁大杯冰规格');
  const snap = catalogCore.createVariantSnapshot(
    found.product,
    found.variant,
    COFFEE_CATALOG.catalogVersion
  );

  // 写入 11 月与 12 月两条跨月记录
  const r1 = repo.saveRecord({
    consumedAt: Date.parse('2026-11-30T14:30:00+08:00'),
    utcOffsetMinutes: 480,
    snapshot: snap,
    servings: 1,
    consumedRatio: 1,
    note: '月底下午提神'
  });
  assert.equal(r1.ok, true);

  const r2 = repo.saveRecord({
    consumedAt: Date.parse('2026-12-01T09:15:00+08:00'),
    utcOffsetMinutes: 480,
    snapshot: snap,
    servings: 1,
    consumedRatio: 0.5,
    note: '早起半杯'
  });
  assert.equal(r2.ok, true);

  const meta = repo.getMeta();
  assert.equal(meta.totalRecords, 2);
  assert.deepEqual(meta.months, ['2026-11', '2026-12']);

  // 模拟更新元数据时底层原生写入失败，验证存储层自动回滚新分块
  host.setFailOnKey(storage.KEY_META);
  const failedSave = repo.saveRecord({
    consumedAt: Date.parse('2026-10-15T10:00:00+08:00'),
    utcOffsetMinutes: 480,
    snapshot: snap,
    servings: 1,
    consumedRatio: 1
  });
  assert.equal(failedSave.ok, false);
  assert.equal(repo.getMeta().totalRecords, 2);
  assert.equal(host.kvGet('cm_records_2026-10'), null, '写失败后新月份分块应被原子回滚清理');

  host.setFailOnKey('');
  repo.saveSettings({ halfLifeHours: 6.5, sleepTime: '23:30' });
  repo.toggleFavorite(found.variant.variantId);

  // 导出 JSON 备份并在全新 Android 实例上恢复，验证与小程序备份协议 100% 互通
  const exported = backup.exportBackupJson(repo);
  assert.equal(exported.recordCount, 2);

  const secondHost = createMockAndroidHost();
  const secondRepo = storage.createStorageRepo(
    androidStorage.createAndroidStorageAdapter({ hostObj: secondHost })
  );
  const preview = backup.previewBackupImport(exported.json, secondRepo.listAllRecords());
  assert.equal(preview.valid, true);
  assert.equal(preview.summary.uniqueRecordCount, 2);

  const restoreRes = backup.applyBackupRestore(secondRepo, preview, 'merge');
  assert.equal(restoreRes.ok, true);
  assert.equal(secondRepo.listAllRecords().length, 2);
  assert.equal(secondRepo.getSettings().halfLifeHours, 6.5);
  assert.deepEqual(secondRepo.getFavoriteVariantIds(), [found.variant.variantId]);
});

test('android-sync 脚本可将完整核心模块、32 品牌咖啡库与离线界面同步至 Android assets', () => {
  const res = syncAndroidAssets();
  assert.ok(res.bundleBytes > 100 * 1024, 'bundle.js 应包含完整核心代码与咖啡库');

  const requiredFiles = [
    'index.html',
    'styles.css',
    'bundle.js',
    'storage-adapter.js',
    'app.js',
    'assets/tabs/today.png',
    'assets/tabs/today-active.png'
  ];
  for (const rel of requiredFiles) {
    assert.equal(
      fs.existsSync(path.join(ANDROID_ASSETS_WWW_DIR, rel)),
      true,
      `Android assets 缺少文件: ${rel}`
    );
  }

  // 在隔离沙箱中加载编译出的 bundle.js，确认 CaffeineMiniCore 挂载无误
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  const bundleCode = fs.readFileSync(path.join(ANDROID_ASSETS_WWW_DIR, 'bundle.js'), 'utf8');
  vm.runInContext(bundleCode, sandbox);

  assert.ok(sandbox.window.CaffeineMiniCore, 'window.CaffeineMiniCore 应成功挂载');
  assert.equal(sandbox.window.CaffeineMiniCore.COFFEE_CATALOG.brands.length, COFFEE_CATALOG.brands.length);
  assert.equal(sandbox.window.CaffeineMiniCore.COFFEE_CATALOG.products.length, COFFEE_CATALOG.products.length);
});
