/**
 * tests/storage-backup.test.js
 * 本地按月分块存储、写入失败原子回滚、旧版本迁移、目录升级快照隔离、备份去重与损坏备份拦截测试
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const COFFEE_CATALOG = require('../miniprogram/data/coffee-catalog');
const { parseLocalDateTimeMs } = require('../miniprogram/core/time');
const { findVariantById, createVariantSnapshot } = require('../miniprogram/core/catalog');
const {
  KEY_META,
  KEY_LEGACY_V0,
  createMemoryStorageAdapter,
  createStorageRepo
} = require('../miniprogram/core/storage');
const {
  exportBackupJson,
  previewBackupImport,
  applyBackupRestore
} = require('../miniprogram/core/backup');

const TZ_CN = 480;

function makeSampleSnapshot() {
  const { product, variant } = findVariantById(
    COFFEE_CATALOG,
    'luckin_americano_large_iced_blend_2shot'
  );
  return createVariantSnapshot(product, variant, COFFEE_CATALOG.catalogVersion);
}

test('按月分块保存、跨月编辑搬迁、月初读取上月残留及目录更新不污染历史快照', () => {
  const adapter = createMemoryStorageAdapter();
  const repo = createStorageRepo(adapter);
  const snapV1 = makeSampleSnapshot();

  const nov30_22 = parseLocalDateTimeMs('2026-11-30', '22:30', TZ_CN);
  const dec01_09 = parseLocalDateTimeMs('2026-12-01', '09:15', TZ_CN);

  const r1 = repo.saveRecord({
    consumedAt: nov30_22,
    utcOffsetMinutes: TZ_CN,
    snapshot: snapV1,
    servings: 1,
    consumedRatio: 1
  });
  const r2 = repo.saveRecord({
    consumedAt: dec01_09,
    utcOffsetMinutes: TZ_CN,
    snapshot: snapV1,
    servings: 1,
    consumedRatio: 0.5
  });

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.deepEqual(repo.getMeta().months, ['2026-11', '2026-12']);
  assert.equal(repo.getMeta().totalRecords, 2);

  // 12月1日代谢查询应同时读出 11月30日 的跨月残留记录
  const metList = repo.listRecordsForMetabolism('2026-12-01', TZ_CN);
  assert.equal(metList.length, 2);

  // 模拟未来目录更新为 999mg，已保存记录快照仍保持 164mg
  const fakeNewCatalogSnap = { ...snapV1, baseCaffeineMg: 999, catalogVersion: '2027.01.1' };
  assert.notEqual(fakeNewCatalogSnap.baseCaffeineMg, repo.listRecordsByDate('2026-11-30', TZ_CN)[0].caffeineMg);
  assert.equal(repo.listRecordsByDate('2026-11-30', TZ_CN)[0].caffeineMg, 164);

  // 将 11月30日 的记录编辑改期到 12月01日：旧分块自动清理，总数不变
  const moved = repo.saveRecord({
    id: r1.data.id,
    consumedAt: parseLocalDateTimeMs('2026-12-01', '08:00', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: r1.data.snapshot,
    servings: 1,
    consumedRatio: 1
  });
  assert.equal(moved.ok, true);
  assert.deepEqual(repo.getMeta().months, ['2026-12']);
  assert.equal(repo.getMeta().totalRecords, 2);
});

test('存储写入失败保护：模拟配额溢出抛错时自动回滚旧分块且返回失败，绝不假报保存成功', () => {
  const baseAdapter = createMemoryStorageAdapter();
  let failOnMetaWrite = false;

  const faultyAdapter = {
    getSync: (k) => baseAdapter.getSync(k),
    keysSync: () => baseAdapter.keysSync(),
    removeSync: (k) => baseAdapter.removeSync(k),
    setSync(k, v) {
      if (failOnMetaWrite && k === KEY_META) {
        throw new Error('QuotaExceededError: storage limit reached');
      }
      baseAdapter.setSync(k, v);
    }
  };

  const repo = createStorageRepo(faultyAdapter);
  const snap = makeSampleSnapshot();
  const first = repo.saveRecord({
    consumedAt: parseLocalDateTimeMs('2026-12-01', '08:30', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: snap
  });
  assert.equal(first.ok, true);

  // 开启故障注入：分块写入成功但更新 KEY_META 时崩溃 -> 分块也必须回滚到只有 1 条记录的状态
  failOnMetaWrite = true;
  const second = repo.saveRecord({
    consumedAt: parseLocalDateTimeMs('2026-12-01', '11:00', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: snap
  });
  assert.equal(second.ok, false);
  assert.equal(second.errorCode, 'STORAGE_WRITE_FAILED');

  failOnMetaWrite = false;
  const remaining = repo.listAllRecords();
  assert.equal(remaining.length, 1, '写失败回滚后不得残留半写入脏记录');
  assert.equal(remaining[0].id, first.data.id);
});

test('数据版本迁移：支持旧版 v0 迁移至按月分块 v1，并对更高未知版本拒绝覆盖', () => {
  const snap = makeSampleSnapshot();
  const adapterV0 = createMemoryStorageAdapter({
    [KEY_LEGACY_V0]: [
      {
        id: 'legacy_1',
        consumedAt: parseLocalDateTimeMs('2026-11-15', '09:00', TZ_CN),
        utcOffsetMinutes: TZ_CN,
        localDate: '2026-11-15',
        snapshot: snap,
        servings: 1,
        consumedRatio: 1,
        caffeineMg: 164,
        countedInEstimate: true
      }
    ]
  });
  const repo = createStorageRepo(adapterV0);
  const mig = repo.migrateIfNeeded();
  assert.equal(mig.ok, true);
  assert.equal(mig.data.migratedCount, 1);
  assert.equal(repo.listAllRecords().length, 1);
  assert.equal(adapterV0.getSync(KEY_LEGACY_V0), undefined);

  // 更高版本保护
  const adapterFuture = createMemoryStorageAdapter({
    [KEY_META]: { schemaVersion: 99, months: [], totalRecords: 0 }
  });
  const repoFuture = createStorageRepo(adapterFuture);
  const migFuture = repoFuture.migrateIfNeeded();
  assert.equal(migFuture.ok, false);
  assert.equal(migFuture.errorCode, 'UNSUPPORTED_NEWER_SCHEMA');
});

test('JSON 备份导出、导入预览、重复 ID 去重、合并/覆盖恢复以及损坏备份零污染拦截', () => {
  const repoA = createStorageRepo(createMemoryStorageAdapter());
  const snap = makeSampleSnapshot();
  repoA.saveSettings({ halfLifeHours: 6.5, sleepTime: '23:30' });
  repoA.toggleFavorite('luckin_americano_large_iced_blend_2shot');

  const rec1 = repoA.saveRecord({
    id: 'fixed_rec_1',
    consumedAt: parseLocalDateTimeMs('2026-12-01', '08:00', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: snap
  }).data;
  const rec2 = repoA.saveRecord({
    id: 'fixed_rec_2',
    consumedAt: parseLocalDateTimeMs('2026-12-01', '14:00', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: snap
  }).data;

  const exported = exportBackupJson(repoA);
  const backupObj = JSON.parse(exported.json);
  // 人为在备份文件内制造一条重复 ID 记录
  backupObj.records.push({ ...rec1 });
  const dupBackupJson = JSON.stringify(backupObj);

  // 目标仓库 B 原本已有 fixed_rec_1 和另一条独有记录 local_only_3
  const repoB = createStorageRepo(createMemoryStorageAdapter());
  repoB.saveRecord(rec1);
  repoB.saveRecord({
    id: 'local_only_3',
    consumedAt: parseLocalDateTimeMs('2026-12-01', '16:00', TZ_CN),
    utcOffsetMinutes: TZ_CN,
    snapshot: snap
  });

  // 1. 损坏 JSON 与错误版本号拦截，验证 repoB 现有 2 条数据丝毫无损
  const badSyntax = previewBackupImport('{ broken json ', repoB.listAllRecords());
  assert.equal(badSyntax.valid, false);
  const badVer = previewBackupImport(
    JSON.stringify({ ...backupObj, backupVersion: 99 }),
    repoB.listAllRecords()
  );
  assert.equal(badVer.valid, false);
  const badRes = applyBackupRestore(repoB, '{ broken json ', 'replace');
  assert.equal(badRes.ok, false);
  assert.equal(repoB.listAllRecords().length, 2, '损坏备份绝不能覆盖现有本机记录');

  // 2. 正常预览与重复去重检查
  const preview = previewBackupImport(dupBackupJson, repoB.listAllRecords());
  assert.equal(preview.valid, true);
  assert.equal(preview.summary.rawRecordCount, 3);
  assert.equal(preview.summary.duplicateInBackupCount, 1);
  assert.equal(preview.summary.uniqueRecordCount, 2);
  assert.equal(preview.summary.alreadyExistingCount, 1);
  assert.equal(preview.summary.newRecordCount, 1);

  // 3. 去重合并导入（保留 local_only_3 + fixed_rec_1 + 新增 fixed_rec_2 = 3 条，重复导入幂等）
  const mergeRes = applyBackupRestore(repoB, preview, 'merge');
  assert.equal(mergeRes.ok, true);
  assert.equal(repoB.listAllRecords().length, 3);
  const mergeAgain = applyBackupRestore(repoB, dupBackupJson, 'merge');
  assert.equal(mergeAgain.ok, true);
  assert.equal(repoB.listAllRecords().length, 3, '重复导入同份备份应完全按 ID 去重');
  assert.equal(repoB.getSettings().halfLifeHours, 6.5);

  // 4. 全量覆盖恢复（仅保留备份中的 2 条唯一记录 fixed_rec_1 与 fixed_rec_2）
  const replaceRes = applyBackupRestore(repoB, dupBackupJson, 'replace');
  assert.equal(replaceRes.ok, true);
  assert.equal(repoB.listAllRecords().length, 2);
  assert.equal(repoB.listAllRecords()[1].id, rec2.id);
});

test('整库恢复任一步骤写失败时，旧记录、设置、收藏及元数据均保持原值', () => {
  const { KEY_SETTINGS, KEY_FAVORITES, RECORD_CHUNK_PREFIX } = require('../miniprogram/core/storage');
  const oldMonth = RECORD_CHUNK_PREFIX + '2026-11';
  const newMonth = RECORD_CHUNK_PREFIX + '2026-12';
  for (const failedKey of [oldMonth, newMonth, KEY_META, KEY_SETTINGS, KEY_FAVORITES]) {
    const disk = createMemoryStorageAdapter();
    let armed = false;
    function check(key) {
      if (armed && key === failedKey) throw new Error('模拟写失败');
    }
    const repo = createStorageRepo({
      ...disk,
      setSync(key, value) { check(key); disk.setSync(key, value); },
      removeSync(key) { check(key); disk.removeSync(key); }
    });
    const snapshot = makeSampleSnapshot();
    const before = () => Object.fromEntries(disk.keysSync().map(key => [key, disk.getSync(key)]));
    repo.saveRecord({ id: 'old', consumedAt: Date.UTC(2026, 10, 12), snapshot });
    repo.saveSettings({ halfLifeHours: 8 });
    repo.setFavoriteVariantIds(['old']);
    const incoming = createStorageRepo(createMemoryStorageAdapter());
    incoming.saveRecord({ id: 'new', consumedAt: Date.UTC(2026, 11, 12), snapshot });
    incoming.setFavoriteVariantIds(['new']);
    const original = before();
    armed = true;
    assert.equal(applyBackupRestore(repo, exportBackupJson(incoming).json, 'replace').ok, false);
    assert.deepEqual(before(), original, failedKey);
    assert.equal(createStorageRepo(disk).listAllRecords()[0].id, 'old');
  }
});

test('较新存储格式禁止所有写入入口', () => {
  const disk = createMemoryStorageAdapter();
  const repo = createStorageRepo(disk);
  const record = repo.saveRecord({ snapshot: makeSampleSnapshot(), consumedAt: Date.now() }).data;
  const backup = exportBackupJson(repo).json;
  disk.setSync(KEY_META, { ...repo.getMeta(), schemaVersion: 2 });
  const dump = () => disk.keysSync().map(k => [k, disk.getSync(k)]);
  const original = dump();
  for (const result of [repo.migrateIfNeeded(), repo.saveRecord(record), repo.deleteRecord(record.id),
    repo.clearAllRecords(), repo.toggleFavorite('test'), repo.saveSettings({ halfLifeHours: 7 }),
    applyBackupRestore(repo, backup, 'replace')]) {
    assert.equal(result.errorCode, 'UNSUPPORTED_NEWER_SCHEMA');
  }
  assert.deepEqual(dump(), original);
});

test('导入按时间戳和时区重建日期及月份，拒绝无效时区', () => {
  const repo = createStorageRepo(createMemoryStorageAdapter());
  repo.saveRecord({ snapshot: makeSampleSnapshot(), consumedAt: Date.UTC(2026, 11, 1), utcOffsetMinutes: 0 });
  const { payload } = exportBackupJson(repo);
  Object.assign(payload.records[0], { localDate: '2025-01-01', monthKey: '2025-01' });
  assert.equal(applyBackupRestore(repo, JSON.stringify(payload), 'replace').ok, true);
  assert.equal(repo.listRecordsByDate('2026-12-01', 0)[0].localDate, '2026-12-01');
  payload.records[0].utcOffsetMinutes = 9999;
  assert.equal(previewBackupImport(JSON.stringify(payload)).valid, false);
});
