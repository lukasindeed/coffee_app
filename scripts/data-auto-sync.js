#!/usr/bin/env node
/**
 * scripts/data-auto-sync.js
 * 咖啡余量 — 全自动新品采集推断、过季归档、版本递增与 OTA 热更新构建流水线
 *
 * 支持两种工作模式：
 * 1. 单品秒录模式（免手写 JSON，1 秒录入任意品牌新品并重编全套产物）：
 *    npm run data:add -- --brand luckin --name "轻轻茉莉拿铁" [--seasonal] [--official-mg 129] [--dry-run]
 *
 * 2. 定时全自动巡检模式（供 GitHub Actions / 本地定时任务调用）：
 *    npm run data:sync -- [--apply] [--archive-days 120] [--candidates-file path/to/candidates.json]
 *    - 自动抓取各品牌公开菜单候选饮品词
 *    - 自动过滤非含因食品/纯果水与已收录同款
 *    - 高置信推断配方并通过 validateDataset() 强校验门禁，不确定项写入 staging/review-queue.json
 *    - 自动将超过 120 天的旧季节款转为 saleStatus: "archived"
 *    - 有实质变更且带 --apply 时自动递增版本号、写入 curated、构建 coffee-catalog.js + dist/ota/* 与增量补丁 patch-latest.json
 */

'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATASET_VERSION,
  bumpDatasetVersion
} = require('../data-source/schema');
const { loadDatasetFromDisk, validateDataset } = require('./data-validate');
const { runDataBuild, buildRuntimeCatalog } = require('./data-build');
const { generateCompletenessReport, renderMarkdownReport } = require('./data-report');
const { PUBLIC_TARGETS, fetchUrlText, extractCandidatesFromHtml } = require('./data-refresh');
const { loadBrandProfiles, inferProductFromCandidate } = require('./recipe-infer');
const { OTA_PATCH_SCHEMA } = require('../miniprogram/core/catalog-ota');

const ROOT_DIR = path.resolve(__dirname, '..');
const BRANDS_DIR = path.join(ROOT_DIR, 'data-source', 'curated', 'brands');
const STAGING_DIR = path.join(ROOT_DIR, 'data-source', 'staging');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
const SCHEMA_FILE = path.join(ROOT_DIR, 'data-source', 'schema.js');
const OTA_DIR = path.join(ROOT_DIR, 'dist', 'ota');

function getArgValue(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < argv.length && !argv[idx + 1].startsWith('--')) {
    return argv[idx + 1];
  }
  return null;
}

/**
 * 扫描超期季节款并归档（保持历史快照与搜索可用，仅将默认浏览顺序沉底）
 */
function archiveStaleSeasonalProducts(brandDocs, nowDateStr, maxSeasonalAgeDays = 120) {
  const nowMs = Date.parse(nowDateStr);
  const archivedIds = [];
  if (!Number.isFinite(nowMs) || maxSeasonalAgeDays <= 0) return archivedIds;

  const thresholdMs = maxSeasonalAgeDays * 86400 * 1000;
  for (const bDoc of brandDocs) {
    for (const prod of bDoc.products || []) {
      if (prod.isSeasonal && prod.saleStatus === 'seasonal' && prod.collectedAt) {
        const colMs = Date.parse(prod.collectedAt);
        if (Number.isFinite(colMs) && nowMs - colMs > thresholdMs) {
          prod.saleStatus = 'archived';
          archivedIds.push(prod.productId);
        }
      }
    }
  }
  return archivedIds;
}

function updateSchemaVersionOnDisk(nextVersion) {
  const src = fs.readFileSync(SCHEMA_FILE, 'utf8');
  const updated = src.replace(
    /const DATASET_VERSION = '[^']+';/,
    `const DATASET_VERSION = '${nextVersion}';`
  );
  fs.writeFileSync(SCHEMA_FILE, updated, 'utf8');
}

function writeModifiedBrandDocs(brandDocs, touchedBrandIds) {
  for (const bDoc of brandDocs) {
    if (!touchedBrandIds.has(bDoc.brandId)) continue;
    const outPath = path.join(BRANDS_DIR, `${bDoc.brandId}.json`);
    fs.writeFileSync(outPath, `${JSON.stringify(bDoc, null, 2)}\n`, 'utf8');
  }
}

/**
 * 在内存数据集上执行候选新品推断、超期季节归档与门禁验证（纯数据演练，不直接写盘）
 */
function evaluateAutoSyncPlan({
  dataset,
  candidates = [],
  nowDateStr = new Date().toISOString().slice(0, 10),
  archiveDays = 120
}) {
  const workingDataset = JSON.parse(JSON.stringify(dataset));
  const profiles = loadBrandProfiles();
  const touchedBrandIds = new Set();

  const addedProducts = [];
  const skippedDuplicates = [];
  const excludedItems = [];
  const reviewQueue = [];

  for (const cand of candidates) {
    if (!cand || !cand.brandId || !cand.productName) continue;
    const res = inferProductFromCandidate(
      {
        ...cand,
        collectedAt: cand.collectedAt || nowDateStr
      },
      workingDataset,
      profiles
    );

    if (res.status === 'duplicate') {
      skippedDuplicates.push({ brandId: cand.brandId, productName: cand.productName, existingProductId: res.existingProductId });
    } else if (res.status === 'excluded_no_caffeine') {
      excludedItems.push({ brandId: cand.brandId, productName: cand.productName, reason: res.reason });
    } else if (res.status === 'needs_review') {
      reviewQueue.push({ brandId: cand.brandId, productName: cand.productName, reason: res.reason });
    } else if (res.status === 'inferred' && res.product) {
      const targetBrand = workingDataset.brandDocs.find((b) => b.brandId === cand.brandId);
      // 先在克隆分支测试单品加入后是否通过全量强校验门禁，若违规自动降级进 reviewQueue 绝不污染主库
      targetBrand.products.push(res.product);
      const check = validateDataset(workingDataset, nowDateStr);
      if (!check.valid) {
        targetBrand.products.pop();
        reviewQueue.push({
          brandId: cand.brandId,
          productName: cand.productName,
          reason: `未通过自动校验门禁: ${check.errors[0]}`
        });
      } else {
        targetBrand.collectedAt = nowDateStr;
        touchedBrandIds.add(cand.brandId);
        addedProducts.push({
          brandId: cand.brandId,
          productId: res.product.productId,
          productName: res.product.productName,
          variantCount: res.product.variants.length,
          sampleMg: res.product.variants[0].caffeineMg
        });
      }
    }
  }

  const archivedProductIds = archiveStaleSeasonalProducts(
    workingDataset.brandDocs,
    nowDateStr,
    archiveDays
  );
  if (archivedProductIds.length > 0) {
    const archSet = new Set(archivedProductIds);
    for (const bDoc of workingDataset.brandDocs) {
      if ((bDoc.products || []).some((p) => archSet.has(p.productId))) {
        touchedBrandIds.add(bDoc.brandId);
      }
    }
  }

  const finalValidation = validateDataset(workingDataset, nowDateStr);
  const hasChanges = addedProducts.length > 0 || archivedProductIds.length > 0;
  const currentVersion = dataset.versionOverride || DATASET_VERSION;
  const nextVersion = hasChanges ? bumpDatasetVersion(currentVersion, nowDateStr) : currentVersion;

  return {
    valid: finalValidation.valid,
    validationErrors: finalValidation.errors,
    hasChanges,
    currentVersion,
    nextVersion,
    touchedBrandIds: [...touchedBrandIds],
    addedProducts,
    archivedProductIds,
    skippedDuplicates,
    excludedItems,
    reviewQueue,
    workingDataset
  };
}

function buildIncrementalPatchPayload(runtimeCatalog, addedProductIds, archivedProductIds) {
  const addedSet = new Set(addedProductIds);
  const upsertProducts = (runtimeCatalog.products || []).filter((p) => addedSet.has(p.productId));
  return {
    schema: OTA_PATCH_SCHEMA,
    formatVersion: 1,
    catalogVersion: runtimeCatalog.catalogVersion,
    generatedAt: runtimeCatalog.generatedAt,
    upsertProducts,
    archiveProductIds: archivedProductIds
  };
}

async function collectLiveWebCandidates() {
  const collected = [];
  for (const target of PUBLIC_TARGETS) {
    if (!target.brandId || target.brandId === 'multi') continue;
    const res = await fetchUrlText(target.url, 7000);
    if (!res.ok || !res.body) continue;
    const parsed = extractCandidatesFromHtml(target, res.body);
    for (const name of parsed.extractedDrinkNames) {
      // 剔除带导航杂字的过长噪音词
      if (name.length >= 3 && name.length <= 14 && !/(首页|关于|门店|加盟|联系|登录|下载|隐私|版权)/.test(name)) {
        collected.push({
          brandId: target.brandId,
          productName: name,
          isSeasonal: true,
          saleStatus: 'seasonal'
        });
      }
    }
  }
  return collected;
}

async function runAutoSyncCli(argv = process.argv.slice(2)) {
  const isAddMode = argv.includes('--add');
  const isDryRun = argv.includes('--dry-run');
  const shouldApply = isAddMode ? !isDryRun : argv.includes('--apply') && !isDryRun;
  const nowDateStr = getArgValue(argv, '--date') || new Date().toISOString().slice(0, 10);
  const archiveDays = Number(getArgValue(argv, '--archive-days') || 120);
  const candidatesFile = getArgValue(argv, '--candidates-file');

  let candidates = [];
  if (isAddMode) {
    const brandId = getArgValue(argv, '--brand');
    const productName = getArgValue(argv, '--name');
    const productNameEn = getArgValue(argv, '--name-en') || '';
    const officialMgRaw = getArgValue(argv, '--official-mg');
    const isPermanent = argv.includes('--permanent');

    if (!brandId || !productName) {
      console.error('用法: npm run data:add -- --brand <brandId> --name "<新品名称>" [--official-mg <mg>] [--permanent] [--dry-run]');
      process.exit(1);
    }

    candidates.push({
      brandId,
      productName,
      productNameEn,
      officialMg: officialMgRaw !== null ? Number(officialMgRaw) : null,
      isSeasonal: !isPermanent,
      saleStatus: isPermanent ? 'on_sale' : 'seasonal',
      collectedAt: nowDateStr
    });
  } else if (candidatesFile) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), candidatesFile), 'utf8'));
    candidates = Array.isArray(raw) ? raw : raw.candidates || [];
  } else {
    candidates = await collectLiveWebCandidates();
  }

  const dataset = loadDatasetFromDisk();
  const plan = evaluateAutoSyncPlan({
    dataset,
    candidates,
    nowDateStr,
    archiveDays
  });

  fs.mkdirSync(STAGING_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  if (plan.reviewQueue.length > 0) {
    fs.writeFileSync(
      path.join(STAGING_DIR, 'review-queue.json'),
      JSON.stringify({ updatedAt: new Date().toISOString(), items: plan.reviewQueue }, null, 2),
      'utf8'
    );
  }

  if (!plan.valid) {
    console.error('❌ 自动同步校验未通过，已中止写盘:', plan.validationErrors);
    process.exit(1);
  }

  if (!plan.hasChanges) {
    console.log(`ℹ️ 巡检完成：未发现需新增的高置信饮品或超期季节款（当前版本 v${plan.currentVersion}，已跳过重复 ${plan.skippedDuplicates.length} 项，待复核 ${plan.reviewQueue.length} 项）`);
    return plan;
  }

  if (!shouldApply) {
    console.log(
      `🔍 [预览模式，未写盘] 预计版本 v${plan.currentVersion} -> v${plan.nextVersion}：` +
        `新增饮品 ${plan.addedProducts.length} 款，归档超期季节款 ${plan.archivedProductIds.length} 款（传入 --apply 执行落盘编译）`
    );
    for (const p of plan.addedProducts) {
      console.log(`   + [${p.brandId}] ${p.productName} (${p.variantCount} 规格，首推 ${p.sampleMg} mg)`);
    }
    return plan;
  }

  // 正式落盘：更新品牌 JSON -> 更新版本号 -> 编译内置库与 OTA 包 -> 生成轻量增量补丁 -> 更新完整性报告与 Android 资产
  writeModifiedBrandDocs(plan.workingDataset.brandDocs, new Set(plan.touchedBrandIds));
  updateSchemaVersionOnDisk(plan.nextVersion);

  plan.workingDataset.versionOverride = plan.nextVersion;
  plan.workingDataset.generatedAtOverride = nowDateStr;
  const buildRes = runDataBuild(plan.workingDataset);

  const patchPayload = buildIncrementalPatchPayload(
    buildRes.runtimeCatalog,
    plan.addedProducts.map((x) => x.productId),
    plan.archivedProductIds
  );
  fs.mkdirSync(OTA_DIR, { recursive: true });
  fs.writeFileSync(path.join(OTA_DIR, 'patch-latest.json'), JSON.stringify(patchPayload, null, 2), 'utf8');

  const compReport = generateCompletenessReport(plan.workingDataset);
  fs.writeFileSync(path.join(REPORTS_DIR, 'completeness-report.json'), JSON.stringify(compReport, null, 2), 'utf8');
  fs.writeFileSync(path.join(REPORTS_DIR, 'completeness-report.md'), renderMarkdownReport(compReport), 'utf8');

  try {
    const { syncAndroidAssets } = require('./android-sync');
    syncAndroidAssets();
  } catch (_) {}

  console.log(
    `✅ 自动入库与编译完成！版本已升至 v${plan.nextVersion}：\n` +
      `  - 新增饮品: ${plan.addedProducts.map((p) => `${p.productName}(${p.sampleMg}mg)`).join('、') || '无'}\n` +
      `  - 归档季节款: ${plan.archivedProductIds.length} 款\n` +
      `  - 静态热更包: dist/ota/manifest.json + coffee-catalog.ota.json + patch-latest.json`
  );
  return { ...plan, buildRes, patchPayload };
}

if (require.main === module) {
  runAutoSyncCli().catch((err) => {
    console.error('❌ data-auto-sync 执行异常:', err);
    process.exit(1);
  });
}

module.exports = {
  archiveStaleSeasonalProducts,
  evaluateAutoSyncPlan,
  buildIncrementalPatchPayload,
  runAutoSyncCli
};
