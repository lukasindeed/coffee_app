/**
 * miniprogram/core/backup.js
 * 带版本号的 JSON 数据备份导出、严格格式校验与导入预览、按 ID 去重恢复模块
 *
 * 保护原则：
 * - JSON 损坏、协议不匹配、版本不支持或字段越界时，导入预览直接拦截并保留现有数据零改动
 * - 备份内重复记录 ID 自动去重，与现有本机记录冲突的 ID 清晰统计展示
 * - 支持「去重合并导入 (merge)」与「全量覆盖恢复 (replace)」两种模式
 */

'use strict';

const { formatDateKey } = require('./time');
const { sanitizeHalfLife } = require('./metabolism');

const BACKUP_FORMAT = 'caffeine-miniapp-backup';
const SUPPORTED_BACKUP_VERSION = 1;

/**
 * 导出标准版本化备份 JSON 字符串与元数据
 */
function exportBackupJson(repo, exportedAtIso = new Date().toISOString()) {
  const settings = repo.getSettings();
  const favorites = repo.getFavoriteVariantIds();
  const customTemplates = typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
  const records = repo.listAllRecords();

  const payload = {
    app: '咖啡余量',
    format: BACKUP_FORMAT,
    backupVersion: SUPPORTED_BACKUP_VERSION,
    exportedAt: exportedAtIso,
    settings: {
      halfLifeHours: settings.halfLifeHours,
      sleepTime: settings.sleepTime
    },
    favorites,
    ...(customTemplates.length > 0 ? { customTemplates } : {}),
    records
  };

  return {
    payload,
    json: JSON.stringify(payload, null, 2),
    recordCount: records.length
  };
}

function validateBackupRecord(rec, idx) {
  if (!rec || typeof rec !== 'object') {
    return `第 ${idx + 1} 条记录不是合法对象`;
  }
  if (!rec.id || typeof rec.id !== 'string') {
    return `第 ${idx + 1} 条记录缺少字符串 id`;
  }
  if (typeof rec.consumedAt !== 'number' || !Number.isFinite(rec.consumedAt) || rec.consumedAt <= 0) {
    return `记录 ${rec.id} 的饮用时间戳 consumedAt 无效`;
  }
  const offset = rec.utcOffsetMinutes ?? 480;
  if (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60 ||
      !Number.isFinite(new Date(rec.consumedAt + offset * 60000).getTime())) {
    return `记录 ${rec.id} 的时区或日期无效`;
  }
  if (!rec.snapshot || typeof rec.snapshot !== 'object' || !rec.snapshot.productName) {
    return `记录 ${rec.id} 缺少饮品快照 snapshot.productName`;
  }
  if (typeof rec.servings !== 'number' || !Number.isFinite(rec.servings) || rec.servings <= 0) {
    return `记录 ${rec.id} 的份数 servings 非法`;
  }
  if (
    typeof rec.consumedRatio !== 'number' ||
    !Number.isFinite(rec.consumedRatio) ||
    rec.consumedRatio <= 0 ||
    rec.consumedRatio > 1
  ) {
    return `记录 ${rec.id} 的杯量比例 consumedRatio 非法`;
  }
  if (rec.caffeineMg !== null && (typeof rec.caffeineMg !== 'number' || !Number.isFinite(rec.caffeineMg) || rec.caffeineMg < 0)) {
    return `记录 ${rec.id} 的咖啡因数值 caffeineMg 非法`;
  }
  return null;
}

/**
 * 解析并校验备份文本，返回无副作用的导入预览结果
 */
function previewBackupImport(rawJsonText, existingRecords = []) {
  if (typeof rawJsonText !== 'string' || !rawJsonText.trim()) {
    return {
      valid: false,
      errors: ['备份内容为空，请粘贴或选择有效的 JSON 备份文本']
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return {
      valid: false,
      errors: [`JSON 格式解析失败：${err.message}`]
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ['备份根节点必须是 JSON 对象']
    };
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      valid: false,
      errors: [`无法识别的备份格式标识 (${parsed.format || '缺失'})，要求为 ${BACKUP_FORMAT}`]
    };
  }

  if (parsed.backupVersion !== SUPPORTED_BACKUP_VERSION) {
    return {
      valid: false,
      errors: [`不支持的备份版本号 (v${parsed.backupVersion})，当前支持 v${SUPPORTED_BACKUP_VERSION}`]
    };
  }

  if (!Array.isArray(parsed.records)) {
    return {
      valid: false,
      errors: ['备份缺少 records 数组']
    };
  }

  const errors = [];
  const dedupedRecords = [];
  const seenInFile = new Set();
  let duplicateInBackupCount = 0;

  for (let i = 0; i < parsed.records.length; i += 1) {
    const r = parsed.records[i];
    const err = validateBackupRecord(r, i);
    if (err) {
      errors.push(err);
      if (errors.length >= 5) break;
      continue;
    }
    if (seenInFile.has(r.id)) {
      duplicateInBackupCount += 1;
      continue;
    }
    seenInFile.add(r.id);

    const utcOffset = typeof r.utcOffsetMinutes === 'number' ? r.utcOffsetMinutes : 480;
    const localDate = formatDateKey(r.consumedAt, utcOffset);
    const monthKey = localDate.slice(0, 7);
    dedupedRecords.push({
      ...r,
      utcOffsetMinutes: utcOffset,
      localDate,
      monthKey,
      countedInEstimate: r.caffeineMg !== null && r.caffeineMg !== undefined
    });
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors
    };
  }

  const existingIdSet = new Set((existingRecords || []).map((x) => x.id));
  let alreadyExistingCount = 0;
  let newRecordCount = 0;

  for (const r of dedupedRecords) {
    if (existingIdSet.has(r.id)) {
      alreadyExistingCount += 1;
    } else {
      newRecordCount += 1;
    }
  }

  dedupedRecords.sort((a, b) => a.consumedAt - b.consumedAt);
  const dateRange =
    dedupedRecords.length > 0
      ? {
          firstDate: dedupedRecords[0].localDate,
          lastDate: dedupedRecords[dedupedRecords.length - 1].localDate
        }
      : null;

  const rawSettings = parsed.settings || {};
  const cleanSettings = {
    halfLifeHours: sanitizeHalfLife(rawSettings.halfLifeHours ?? 5),
    sleepTime:
      typeof rawSettings.sleepTime === 'string' && /^\d{2}:\d{2}$/.test(rawSettings.sleepTime)
        ? rawSettings.sleepTime
        : ''
  };

  const cleanFavorites = Array.isArray(parsed.favorites)
    ? [...new Set(parsed.favorites.filter((x) => typeof x === 'string'))]
    : [];

  const cleanTemplates = Array.isArray(parsed.customTemplates)
    ? parsed.customTemplates.filter(
        (t) =>
          t &&
          typeof t === 'object' &&
          typeof t.templateId === 'string' &&
          t.snapshot &&
          typeof t.snapshot === 'object' &&
          typeof t.snapshot.productName === 'string' &&
          t.snapshot.productName.trim().length > 0
      )
    : [];

  return {
    valid: true,
    errors: [],
    summary: {
      backupVersion: parsed.backupVersion,
      exportedAt: parsed.exportedAt || '',
      rawRecordCount: parsed.records.length,
      uniqueRecordCount: dedupedRecords.length,
      duplicateInBackupCount,
      alreadyExistingCount,
      newRecordCount,
      dateRange,
      halfLifeHours: cleanSettings.halfLifeHours,
      sleepTime: cleanSettings.sleepTime,
      favoriteCount: cleanFavorites.length,
      customTemplateCount: cleanTemplates.length
    },
    normalized: {
      settings: cleanSettings,
      favorites: cleanFavorites,
      customTemplates: cleanTemplates,
      records: dedupedRecords
    }
  };
}

/**
 * 执行备份恢复（必须传入通过 previewBackupImport 校验的结果或原始 JSON）
 * @param {object} repo - storage 仓库实例
 * @param {string|object} previewOrJson - 预览结果或原始 JSON 文本
 * @param {'merge'|'replace'} mode - 'merge' 按 ID 去重合并（保留本机已有记录）；'replace' 全量覆盖恢复
 */
function applyBackupRestore(repo, previewOrJson, mode = 'merge') {
  const existing = repo.listAllRecords();
  const preview =
    typeof previewOrJson === 'string'
      ? previewBackupImport(previewOrJson, existing)
      : previewOrJson;

  if (!preview || !preview.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_BACKUP',
      message: (preview && preview.errors && preview.errors[0]) || '备份格式校验未通过，未修改现有数据'
    };
  }

  let finalRecords;
  if (mode === 'replace') {
    finalRecords = preview.normalized.records;
  } else {
    // merge 模式：保留现有记录，仅追加本机尚未存在的 ID
    const byId = new Map();
    for (const r of existing) {
      byId.set(r.id, r);
    }
    for (const r of preview.normalized.records) {
      if (!byId.has(r.id)) {
        byId.set(r.id, r);
      }
    }
    finalRecords = [...byId.values()].sort((a, b) => a.consumedAt - b.consumedAt);
  }

  const nextFavs =
    mode === 'replace'
      ? preview.normalized.favorites
      : [...new Set([...repo.getFavoriteVariantIds(), ...preview.normalized.favorites])];
  const incomingTpls = preview.normalized.customTemplates || [];
  const existingTpls = typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
  let nextTemplates = [];
  if (mode === 'replace') {
    nextTemplates = incomingTpls;
  } else if (incomingTpls.length > 0 || existingTpls.length > 0) {
    const seenTplIds = new Set();
    for (const t of [...existingTpls, ...incomingTpls]) {
      if (!seenTplIds.has(t.templateId)) {
        seenTplIds.add(t.templateId);
        nextTemplates.push(t);
      }
    }
  }
  const result = repo.replaceAllRecordsAtomically(finalRecords, {
    favorites: nextFavs,
    settings: preview.normalized.settings,
    ...(nextTemplates.length > 0 ? { customTemplates: nextTemplates } : {})
  });
  if (!result.ok) return result;

  return {
    ok: true,
    data: {
      mode,
      totalRecordsAfterRestore: finalRecords.length,
      importedUniqueCount: preview.summary.uniqueRecordCount,
      deduplicatedInFileCount: preview.summary.duplicateInBackupCount
    }
  };
}

module.exports = {
  BACKUP_FORMAT,
  SUPPORTED_BACKUP_VERSION,
  exportBackupJson,
  previewBackupImport,
  applyBackupRestore
};
