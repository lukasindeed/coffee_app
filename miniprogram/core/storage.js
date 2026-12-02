/**
 * miniprogram/core/storage.js
 * 按月分块（cm_records_YYYY-MM）、带数据版本号迁移与写失败原子回滚保护的本机存储层
 */

'use strict';

const {
  MS_PER_DAY,
  getCurrentUtcOffsetMinutes,
  formatDateKey,
  formatMonthKey,
  getDayBoundsMs,
  listMonthKeysBetween
} = require('./time');
const {
  DEFAULT_HALF_LIFE_HOURS,
  RESIDUAL_LOOKBACK_DAYS,
  sanitizeHalfLife,
  calculateActualDose
} = require('./metabolism');

const STORAGE_SCHEMA_VERSION = 1;
const KEY_META = 'cm_meta_v1';
const KEY_SETTINGS = 'cm_settings_v1';
const KEY_FAVORITES = 'cm_favorites_v1';
const KEY_CUSTOM_TEMPLATES = 'cm_custom_templates_v1';
const KEY_LEGACY_V0 = 'cm_records_legacy';
const RECORD_CHUNK_PREFIX = 'cm_records_';
const MAX_CUSTOM_TEMPLATES = 30;

function chunkKeyForMonth(monthKey) {
  return `${RECORD_CHUNK_PREFIX}${monthKey}`;
}

function deepClone(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function generateRecordId(nowMs = Date.now()) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rec_${nowMs}_${rand}`;
}

/**
 * 创建基于内存字典的存储适配器（供单元测试或无 wx 环境使用）
 */
function createMemoryStorageAdapter(initialData = {}) {
  const store = new Map(Object.entries(initialData));
  return {
    getSync(key) {
      return deepClone(store.get(key));
    },
    setSync(key, value) {
      store.set(key, deepClone(value));
    },
    removeSync(key) {
      store.delete(key);
    },
    keysSync() {
      return [...store.keys()];
    }
  };
}

/**
 * 创建绑定微信小程序 wx.*StorageSync 的默认适配器
 */
function createWxStorageAdapter(wxObj) {
  return {
    getSync(key) {
      const val = wxObj.getStorageSync(key);
      return val === '' ? undefined : val;
    },
    setSync(key, value) {
      wxObj.setStorageSync(key, value);
    },
    removeSync(key) {
      wxObj.removeStorageSync(key);
    },
    keysSync() {
      const info = wxObj.getStorageInfoSync();
      return (info && info.keys) || [];
    }
  };
}

/**
 * 构造完整存储仓库实例
 */
function createStorageRepo(customAdapter) {
  const adapter =
    customAdapter ||
    (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function'
      ? createWxStorageAdapter(wx)
      : createMemoryStorageAdapter());

  function versionError(meta) {
    if (!meta || !(meta.schemaVersion > STORAGE_SCHEMA_VERSION)) return null;
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_NEWER_SCHEMA',
      message: `本机数据格式为 v${meta.schemaVersion}，请升级应用后再修改记录或设置`
    };
  }

  /**
   * 事务辅助：记录修改前各键快照，若执行过程中任何 setSync/removeSync 抛错则自动回滚旧值，绝不假报成功
   */
  function runAtomicWrite(keysToBackup, mutatorFn) {
    const blocked = versionError(adapter.getSync(KEY_META));
    if (blocked) return blocked;
    const backup = new Map();
    for (const key of keysToBackup) {
      backup.set(key, deepClone(adapter.getSync(key)));
    }
    try {
      const data = mutatorFn();
      return { ok: true, data };
    } catch (err) {
      // 尽力恢复先前快照
      let rollbackFailed = false;
      // 先释放本次新增的键，避免恢复旧分块时被配额卡住。
      const entries = [...backup].sort((a, b) => Number(a[1] !== undefined) - Number(b[1] !== undefined));
      for (const [key, prevVal] of entries) {
        try {
          if (JSON.stringify(adapter.getSync(key)) === JSON.stringify(prevVal)) continue;
          if (prevVal === undefined) {
            adapter.removeSync(key);
          } else {
            adapter.setSync(key, prevVal);
          }
        } catch (_) {
          rollbackFailed = true;
        }
      }
      return {
        ok: false,
        errorCode: rollbackFailed ? 'STORAGE_ROLLBACK_FAILED' : 'STORAGE_WRITE_FAILED',
        message: rollbackFailed ? '本机存储异常，恢复原数据失败，请检查存储空间并从备份恢复。' :
          (err && err.message) || '本机存储写入失败，已保留原有数据不变'
      };
    }
  }

  function getMeta() {
    const raw = adapter.getSync(KEY_META);
    if (!raw || typeof raw !== 'object') {
      return {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [],
        totalRecords: 0,
        updatedAt: 0
      };
    }
    return {
      schemaVersion: raw.schemaVersion || STORAGE_SCHEMA_VERSION,
      months: Array.isArray(raw.months) ? [...new Set(raw.months)].sort() : [],
      totalRecords: Number(raw.totalRecords) || 0,
      updatedAt: Number(raw.updatedAt) || 0
    };
  }

  function readMonthChunk(monthKey) {
    const chunk = adapter.getSync(chunkKeyForMonth(monthKey));
    if (!chunk || !Array.isArray(chunk.records)) {
      return [];
    }
    return chunk.records;
  }

  /**
   * 数据版本检查与旧版单键（v0）自动分块迁移
   */
  function migrateIfNeeded() {
    const existingMeta = adapter.getSync(KEY_META);
    const blocked = versionError(existingMeta);
    if (blocked) return blocked;

    const legacyRecords = adapter.getSync(KEY_LEGACY_V0);
    if (Array.isArray(legacyRecords) && legacyRecords.length > 0 && !existingMeta) {
      const grouped = new Map();
      for (const r of legacyRecords) {
        if (!r || typeof r.consumedAt !== 'number') continue;
        const mKey = r.monthKey || formatMonthKey(r.consumedAt, r.utcOffsetMinutes ?? 480);
        if (!grouped.has(mKey)) grouped.set(mKey, []);
        grouped.get(mKey).push({ ...r, monthKey: mKey });
      }
      const keysToTouch = [KEY_META, KEY_LEGACY_V0, ...[...grouped.keys()].map(chunkKeyForMonth)];
      return runAtomicWrite(keysToTouch, () => {
        const months = [...grouped.keys()].sort();
        let count = 0;
        for (const mKey of months) {
          const list = grouped.get(mKey).sort((a, b) => a.consumedAt - b.consumedAt);
          count += list.length;
          adapter.setSync(chunkKeyForMonth(mKey), {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            month: mKey,
            records: list
          });
        }
        adapter.setSync(KEY_META, {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          months,
          totalRecords: count,
          updatedAt: Date.now()
        });
        adapter.removeSync(KEY_LEGACY_V0);
        return { migratedCount: count };
      });
    }

    return { ok: true, data: { migratedCount: 0 } };
  }

  /**
   * 构建并校验标准的 IntakeRecord 对象
   */
  function buildIntakeRecord(input, existingRecord = null) {
    const nowMs = Date.now();
    const consumedAt = Number(input.consumedAt);
    if (!Number.isFinite(consumedAt) || consumedAt <= 0) {
      throw new Error('饮用时间无效');
    }
    const utcOffsetMinutes =
      input.utcOffsetMinutes !== undefined
        ? Number(input.utcOffsetMinutes)
        : existingRecord
          ? existingRecord.utcOffsetMinutes
          : getCurrentUtcOffsetMinutes(new Date(consumedAt));

    const snapshot = deepClone(input.snapshot || (existingRecord && existingRecord.snapshot));
    if (!snapshot || !snapshot.productName) {
      throw new Error('缺少饮品规格快照信息');
    }

    const servings = input.servings !== undefined ? Number(input.servings) : 1;
    const consumedRatio = input.consumedRatio !== undefined ? Number(input.consumedRatio) : 1;
    const dose = calculateActualDose({
      baseCaffeineMg: snapshot.baseCaffeineMg,
      baseRangeMg: snapshot.baseRangeMg,
      servings,
      consumedRatio
    });

    const localDate = formatDateKey(consumedAt, utcOffsetMinutes);
    const monthKey = formatMonthKey(consumedAt, utcOffsetMinutes);

    return {
      id: (existingRecord && existingRecord.id) || input.id || generateRecordId(nowMs),
      consumedAt,
      utcOffsetMinutes,
      localDate,
      monthKey,
      snapshot,
      servings,
      consumedRatio,
      caffeineMg: dose.caffeineMg,
      caffeineRangeMg: dose.caffeineRangeMg,
      countedInEstimate: dose.countedInEstimate,
      evidenceType: snapshot.evidenceType || (dose.countedInEstimate ? 'custom' : 'missing'),
      sourceSummary: `${snapshot.evidenceLabel || '未知来源'} · ${snapshot.cupSize || ''}${snapshot.temperatureLabel ? `/${snapshot.temperatureLabel}` : ''}`,
      note: String(input.note !== undefined ? input.note : (existingRecord && existingRecord.note) || '').slice(0, 120),
      createdAt: (existingRecord && existingRecord.createdAt) || nowMs,
      updatedAt: nowMs
    };
  }

  /**
   * 新增或更新记录（自动处理同月更新与跨月修改饮用时间后的分块搬迁）
   */
  function saveRecord(input) {
    let existing = null;
    let oldMonthKey = null;
    const meta = getMeta();

    if (input && input.id) {
      for (const mKey of meta.months) {
        const chunk = readMonthChunk(mKey);
        const found = chunk.find((r) => r.id === input.id);
        if (found) {
          existing = found;
          oldMonthKey = mKey;
          break;
        }
      }
    }

    let nextRecord;
    try {
      nextRecord = buildIntakeRecord(input, existing);
    } catch (err) {
      return {
        ok: false,
        errorCode: 'INVALID_RECORD_INPUT',
        message: err.message
      };
    }

    const targetMonthKey = nextRecord.monthKey;
    const keysToBackup = new Set([KEY_META, chunkKeyForMonth(targetMonthKey)]);
    if (oldMonthKey) {
      keysToBackup.add(chunkKeyForMonth(oldMonthKey));
    }

    return runAtomicWrite([...keysToBackup], () => {
      const monthSet = new Set(meta.months);
      let deltaCount = existing ? 0 : 1;

      if (oldMonthKey && oldMonthKey !== targetMonthKey) {
        const prevList = readMonthChunk(oldMonthKey).filter((r) => r.id !== nextRecord.id);
        if (prevList.length === 0) {
          adapter.removeSync(chunkKeyForMonth(oldMonthKey));
          monthSet.delete(oldMonthKey);
        } else {
          adapter.setSync(chunkKeyForMonth(oldMonthKey), {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            month: oldMonthKey,
            records: prevList
          });
        }
      }

      const targetList = readMonthChunk(targetMonthKey).filter((r) => r.id !== nextRecord.id);
      targetList.push(nextRecord);
      targetList.sort((a, b) => a.consumedAt - b.consumedAt);
      monthSet.add(targetMonthKey);

      adapter.setSync(chunkKeyForMonth(targetMonthKey), {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        month: targetMonthKey,
        records: targetList
      });

      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [...monthSet].sort(),
        totalRecords: Math.max(0, meta.totalRecords + deltaCount),
        updatedAt: Date.now()
      });

      return nextRecord;
    });
  }

  /**
   * 删除指定记录
   */
  function deleteRecord(recordId) {
    if (!recordId) {
      return { ok: false, errorCode: 'MISSING_ID', message: '缺少记录 ID' };
    }
    const meta = getMeta();
    let ownerMonth = null;
    for (const mKey of meta.months) {
      const list = readMonthChunk(mKey);
      if (list.some((r) => r.id === recordId)) {
        ownerMonth = mKey;
        break;
      }
    }
    if (!ownerMonth) {
      return { ok: false, errorCode: 'NOT_FOUND', message: '未找到该条饮用记录' };
    }

    return runAtomicWrite([KEY_META, chunkKeyForMonth(ownerMonth)], () => {
      const monthSet = new Set(meta.months);
      const nextList = readMonthChunk(ownerMonth).filter((r) => r.id !== recordId);
      if (nextList.length === 0) {
        adapter.removeSync(chunkKeyForMonth(ownerMonth));
        monthSet.delete(ownerMonth);
      } else {
        adapter.setSync(chunkKeyForMonth(ownerMonth), {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          month: ownerMonth,
          records: nextList
        });
      }
      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: [...monthSet].sort(),
        totalRecords: Math.max(0, meta.totalRecords - 1),
        updatedAt: Date.now()
      });
      return { deletedId: recordId };
    });
  }

  /**
   * 读取指定毫秒时间窗口 [startMs, endMs] 内的全部记录（自动跨越多个月份分块）
   */
  function listRecordsInWindow(startMs, endMs, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const meta = getMeta();
    if (meta.months.length === 0) return [];

    // 放宽前后各 1 天以兼容跨时区边界记录
    const neededMonths = new Set(
      listMonthKeysBetween(startMs - MS_PER_DAY, endMs + MS_PER_DAY, utcOffsetMinutes)
    );
    const out = [];
    for (const mKey of meta.months) {
      if (!neededMonths.has(mKey)) continue;
      const chunk = readMonthChunk(mKey);
      for (const r of chunk) {
        if (r.consumedAt >= startMs && r.consumedAt <= endMs) {
          out.push(r);
        }
      }
    }
    out.sort((a, b) => a.consumedAt - b.consumedAt);
    return out;
  }

  /**
   * 读取某日用于代谢曲线与残余计算的完整记录集（前推 7 天残留 + 所选日起 48 小时）
   */
  function listRecordsForMetabolism(dateStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const { startMs } = getDayBoundsMs(dateStr, utcOffsetMinutes);
    const lookbackStart = startMs - RESIDUAL_LOOKBACK_DAYS * MS_PER_DAY;
    const windowEnd = startMs + 2 * MS_PER_DAY;
    return listRecordsInWindow(lookbackStart, windowEnd, utcOffsetMinutes);
  }

  /**
   * 按日读取记录列表（按时间倒序或正序）
   */
  function listRecordsByDate(dateStr, utcOffsetMinutes = getCurrentUtcOffsetMinutes()) {
    const { startMs, endMs } = getDayBoundsMs(dateStr, utcOffsetMinutes);
    return listRecordsInWindow(startMs, endMs - 1, utcOffsetMinutes);
  }

  /**
   * 获取全量历史记录（供备份导出或最近常喝统计使用）
   */
  function listAllRecords() {
    const meta = getMeta();
    const all = [];
    for (const mKey of meta.months) {
      all.push(...readMonthChunk(mKey));
    }
    all.sort((a, b) => a.consumedAt - b.consumedAt);
    return all;
  }

  /**
   * 批量写入整套已校验记录集（供备份恢复合并/替换调用，整库原子回滚）
   */
  function replaceAllRecordsAtomically(validatedRecords, preferences = null) {
    const meta = getMeta();
    const grouped = new Map();
    for (const rec of validatedRecords) {
      const mKey = rec.monthKey || formatMonthKey(rec.consumedAt, rec.utcOffsetMinutes ?? 480);
      if (!grouped.has(mKey)) grouped.set(mKey, []);
      grouped.get(mKey).push({ ...rec, monthKey: mKey });
    }

    const allChunkKeys = new Set([
      ...meta.months.map(chunkKeyForMonth),
      ...[...grouped.keys()].map(chunkKeyForMonth)
    ]);

    const keys = [KEY_META, ...allChunkKeys];
    const hasIncomingTemplates =
      preferences &&
      Array.isArray(preferences.customTemplates) &&
      (preferences.customTemplates.length > 0 || adapter.getSync(KEY_CUSTOM_TEMPLATES) !== undefined);
    if (preferences) {
      keys.push(KEY_SETTINGS, KEY_FAVORITES);
      if (hasIncomingTemplates) keys.push(KEY_CUSTOM_TEMPLATES);
    }
    return runAtomicWrite(keys, () => {
      for (const oldM of meta.months) {
        if (!grouped.has(oldM)) {
          adapter.removeSync(chunkKeyForMonth(oldM));
        }
      }
      const nextMonths = [...grouped.keys()].sort();
      let total = 0;
      for (const mKey of nextMonths) {
        const list = grouped.get(mKey).sort((a, b) => a.consumedAt - b.consumedAt);
        total += list.length;
        adapter.setSync(chunkKeyForMonth(mKey), {
          schemaVersion: STORAGE_SCHEMA_VERSION,
          month: mKey,
          records: list
        });
      }
      adapter.setSync(KEY_META, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        months: nextMonths,
        totalRecords: total,
        updatedAt: Date.now()
      });
      if (preferences) {
        adapter.setSync(KEY_SETTINGS, { ...preferences.settings, schemaVersion: STORAGE_SCHEMA_VERSION });
        adapter.setSync(KEY_FAVORITES, { schemaVersion: STORAGE_SCHEMA_VERSION, variantIds: preferences.favorites });
        if (hasIncomingTemplates) {
          adapter.setSync(KEY_CUSTOM_TEMPLATES, {
            schemaVersion: STORAGE_SCHEMA_VERSION,
            templates: preferences.customTemplates.slice(0, MAX_CUSTOM_TEMPLATES)
          });
        }
      }
      return { totalRecords: total, months: nextMonths };
    });
  }

  /**
   * 清空全部饮用记录（不影响咖啡库与半衰期设置，带事务回滚）
   */
  function clearAllRecords() {
    return replaceAllRecordsAtomically([]);
  }

  function getSettings() {
    const raw = adapter.getSync(KEY_SETTINGS) || {};
    return {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      halfLifeHours: sanitizeHalfLife(raw.halfLifeHours ?? DEFAULT_HALF_LIFE_HOURS),
      sleepTime: typeof raw.sleepTime === 'string' && /^\d{2}:\d{2}$/.test(raw.sleepTime) ? raw.sleepTime : ''
    };
  }

  function saveSettings(patch = {}) {
    const prev = getSettings();
    const next = {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      halfLifeHours:
        patch.halfLifeHours !== undefined ? sanitizeHalfLife(patch.halfLifeHours) : prev.halfLifeHours,
      sleepTime:
        patch.sleepTime !== undefined
          ? patch.sleepTime === '' || /^\d{2}:\d{2}$/.test(patch.sleepTime)
            ? patch.sleepTime
            : prev.sleepTime
          : prev.sleepTime
    };
    return runAtomicWrite([KEY_SETTINGS], () => {
      adapter.setSync(KEY_SETTINGS, next);
      return next;
    });
  }

  function getFavoriteVariantIds() {
    const raw = adapter.getSync(KEY_FAVORITES);
    if (!raw || !Array.isArray(raw.variantIds)) return [];
    return [...new Set(raw.variantIds.filter((x) => typeof x === 'string'))];
  }

  function setFavoriteVariantIds(ids) {
    const clean = [...new Set((ids || []).filter((x) => typeof x === 'string'))];
    return runAtomicWrite([KEY_FAVORITES], () => {
      adapter.setSync(KEY_FAVORITES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        variantIds: clean
      });
      return clean;
    });
  }

  function toggleFavorite(variantId) {
    if (!variantId) return { ok: false, message: '缺少规格 ID' };
    const current = getFavoriteVariantIds();
    const exists = current.includes(variantId);
    const next = exists ? current.filter((x) => x !== variantId) : [variantId, ...current];
    const res = setFavoriteVariantIds(next);
    if (!res.ok) return res;
    return { ok: true, data: { favorited: !exists, variantIds: res.data } };
  }

  /**
   * 个人常喝自定义饮品模板管理（支持将配方速算的首发新品存为一键复用模板）
   */
  function listCustomTemplates() {
    const raw = adapter.getSync(KEY_CUSTOM_TEMPLATES);
    if (!raw || !Array.isArray(raw.templates)) return [];
    return raw.templates
      .filter((t) => t && typeof t === 'object' && t.templateId && t.snapshot && t.snapshot.productName)
      .map((t) => deepClone(t));
  }

  function saveCustomTemplate(snapshotInput) {
    if (!snapshotInput || !snapshotInput.productName) {
      return { ok: false, errorCode: 'INVALID_TEMPLATE', message: '自定义模板缺少饮品名称' };
    }
    const snap = deepClone({ ...snapshotInput, isCustom: true, variantId: 'custom' });
    const normKey = `${String(snap.brandName || '').trim().toLowerCase()}__${String(snap.productName || '').trim().toLowerCase()}`;
    const existing = listCustomTemplates();
    const matchedIdx = existing.findIndex((t) => {
      const k = `${String(t.snapshot.brandName || '').trim().toLowerCase()}__${String(t.snapshot.productName || '').trim().toLowerCase()}`;
      return k === normKey;
    });

    const nowMs = Date.now();
    const entry = {
      templateId: matchedIdx >= 0 ? existing[matchedIdx].templateId : `tpl_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      updatedAt: nowMs,
      snapshot: snap
    };

    const next = [entry, ...existing.filter((_, idx) => idx !== matchedIdx)].slice(0, MAX_CUSTOM_TEMPLATES);
    return runAtomicWrite([KEY_CUSTOM_TEMPLATES], () => {
      adapter.setSync(KEY_CUSTOM_TEMPLATES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        templates: next
      });
      return entry;
    });
  }

  function deleteCustomTemplate(templateId) {
    if (!templateId) return { ok: false, message: '缺少模板 ID' };
    const existing = listCustomTemplates();
    const next = existing.filter((t) => t.templateId !== templateId);
    return runAtomicWrite([KEY_CUSTOM_TEMPLATES], () => {
      adapter.setSync(KEY_CUSTOM_TEMPLATES, {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        templates: next
      });
      return next;
    });
  }

  /**
   * 获取最近常喝的去重饮品快照列表（优先纳入最近喝过的记录，不足时补充已存自定义模板）
   */
  function listRecentUniqueSnapshots(limit = 6) {
    const all = listAllRecords();
    const seen = new Set();
    const recent = [];
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const r = all[i];
      if (!r || !r.snapshot) continue;
      const key = r.snapshot.isCustom
        ? `custom__${r.snapshot.productName}__${r.snapshot.baseCaffeineMg}`
        : r.snapshot.variantId;
      if (seen.has(key)) continue;
      seen.add(key);
      recent.push({
        key,
        snapshot: deepClone(r.snapshot),
        lastServings: r.servings,
        lastConsumedRatio: r.consumedRatio
      });
      if (recent.length >= limit) break;
    }

    if (recent.length < limit) {
      const templates = listCustomTemplates();
      for (const tpl of templates) {
        const key = `custom__${tpl.snapshot.productName}__${tpl.snapshot.baseCaffeineMg}`;
        if (seen.has(key)) continue;
        seen.add(key);
        recent.push({
          key,
          snapshot: deepClone(tpl.snapshot),
          lastServings: 1,
          lastConsumedRatio: 1
        });
        if (recent.length >= limit) break;
      }
    }
    return recent;
  }

  return {
    STORAGE_SCHEMA_VERSION,
    getMeta,
    migrateIfNeeded,
    saveRecord,
    deleteRecord,
    listRecordsInWindow,
    listRecordsForMetabolism,
    listRecordsByDate,
    listAllRecords,
    replaceAllRecordsAtomically,
    clearAllRecords,
    getSettings,
    saveSettings,
    getFavoriteVariantIds,
    setFavoriteVariantIds,
    toggleFavorite,
    listCustomTemplates,
    saveCustomTemplate,
    deleteCustomTemplate,
    listRecentUniqueSnapshots
  };
}

module.exports = {
  STORAGE_SCHEMA_VERSION,
  KEY_META,
  KEY_SETTINGS,
  KEY_FAVORITES,
  KEY_CUSTOM_TEMPLATES,
  KEY_LEGACY_V0,
  RECORD_CHUNK_PREFIX,
  createMemoryStorageAdapter,
  createWxStorageAdapter,
  createStorageRepo
};
