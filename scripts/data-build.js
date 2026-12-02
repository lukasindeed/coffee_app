#!/usr/bin/env node
/**
 * scripts/data-build.js
 * 将通过强校验的 data-source/curated 编译为小程序内置精简数据模块 miniprogram/data/coffee-catalog.js
 * 特性：
 * 1. 自动预生成中文饮品与品牌的拼音首字母索引（searchInitials），零运行时依赖加速检索
 * 2. 输出 4 大场景分组（brandGroups）与 12 细分品类（categories）聚合元数据
 * 3. 采用来源字典去重 + 紧凑表结构 + 模块加载时毫秒级还原，在扩充至 30+ 品牌 / 500+ 规格后仍保持运行包超轻量
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('node:assert/strict');
const {
  DATASET_VERSION,
  REGION_CN_MAINLAND,
  BRAND_GROUPS,
  REQUIRED_BRANDS,
  EVIDENCE_TYPES,
  TEMPERATURES,
  SALE_STATUSES,
  CATEGORIES,
  SOE_ORIGIN_KEYWORDS
} = require('../data-source/schema');
const { loadDatasetFromDisk, validateDataset } = require('./data-validate');
const {
  OTA_BUNDLE_SCHEMA,
  OTA_MANIFEST_SCHEMA,
  sha256HexUtf8,
  hydrateCompactCatalog
} = require('../miniprogram/core/catalog-ota');

const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_FILE = path.join(ROOT_DIR, 'miniprogram', 'data', 'coffee-catalog.js');
const OTA_OUT_DIR = path.join(ROOT_DIR, 'dist', 'ota');
const OTA_DEFAULTS_FILE = path.join(ROOT_DIR, 'data-source', 'references', 'ota-defaults.json');

const PINYIN_COLLATOR = new Intl.Collator('zh-Hans-CN-u-co-pinyin');
const PINYIN_BOUNDARIES = [
  ['a', '吖'], ['b', '八'], ['c', '嚓'], ['d', '咑'], ['e', '妸'], ['f', '发'], ['g', '旮'],
  ['h', '铪'], ['j', '讥'], ['k', '咔'], ['l', '垃'], ['m', '妈'], ['n', '拏'], ['o', '噢'],
  ['p', '妑'], ['q', '七'], ['r', '呥'], ['s', '仨'], ['t', '他'], ['w', '屲'], ['x', '夕'],
  ['y', '丫'], ['z', '帀']
];

function toPinyinInitials(str) {
  let out = '';
  for (const ch of String(str || '')) {
    if (/[a-zA-Z0-9]/.test(ch)) {
      out += ch.toLowerCase();
      continue;
    }
    if (!/[\u4e00-\u9fa5]/.test(ch)) continue;
    for (let i = PINYIN_BOUNDARIES.length - 1; i >= 0; i -= 1) {
      if (PINYIN_COLLATOR.compare(ch, PINYIN_BOUNDARIES[i][1]) >= 0) {
        out += PINYIN_BOUNDARIES[i][0];
        break;
      }
    }
  }
  return out;
}

function buildRuntimeCatalog(dataset) {
  const validation = validateDataset(dataset);
  if (!validation.valid) {
    throw new Error(`数据未通过校验，拒绝编译运行包：\n${validation.errors.join('\n')}`);
  }

  const sourceMap = {};
  for (const s of dataset.sourcesDoc.sources) {
    sourceMap[s.sourceId] = s;
  }

  const brandOrder = new Map(REQUIRED_BRANDS.map((b, idx) => [b.brandId, idx]));
  const sortedBrands = [...dataset.brandDocs].sort(
    (a, b) => (brandOrder.get(a.brandId) ?? 999) - (brandOrder.get(b.brandId) ?? 999)
  );

  const brands = [];
  const products = [];
  const categoryCountMap = new Map(Object.keys(CATEGORIES).map((k) => [k, 0]));
  const groupCountMap = new Map(Object.keys(BRAND_GROUPS).map((k) => [k, { brandCount: 0, productCount: 0 }]));

  for (const bDoc of sortedBrands) {
    const reqMeta = REQUIRED_BRANDS.find((x) => x.brandId === bDoc.brandId) || {};
    const brandGroup = bDoc.brandGroup || reqMeta.brandGroup || 'chain_coffee';
    let variantCount = 0;
    let coveredVariantCount = 0;

    const brandAliases = [...new Set([...(bDoc.aliases || []), ...(reqMeta.aliases || [])])];
    const brandInitials = toPinyinInitials(bDoc.brandName);
    if (brandInitials && !brandAliases.includes(brandInitials)) {
      brandAliases.push(brandInitials);
    }

    for (const prod of bDoc.products) {
      categoryCountMap.set(prod.category, (categoryCountMap.get(prod.category) || 0) + 1);
      if (groupCountMap.has(brandGroup)) {
        groupCountMap.get(brandGroup).productCount += 1;
      }

      const runtimeVariants = prod.variants.map((v) => {
        variantCount += 1;
        if (v.caffeineMg !== null) {
          coveredVariantCount += 1;
        }
        const prov = v.provenance || {};
        const src = sourceMap[prov.sourceId] || null;
        const supSrc = prov.supplementaryLabRef ? sourceMap[prov.supplementaryLabRef.sourceId] : null;

        return {
          variantId: v.variantId,
          cupSize: v.spec.cupSize,
          volumeMl: v.spec.volumeMl,
          temperature: v.spec.temperature,
          temperatureLabel: TEMPERATURES[v.spec.temperature],
          beanOption: v.spec.beanOption,
          isDecaf: Boolean(v.spec.isDecaf),
          shotCount: v.spec.shotCount,
          caffeineMg: v.caffeineMg,
          caffeineRangeMg: v.caffeineRangeMg || null,
          evidenceType: v.evidenceType,
          evidenceLabel: EVIDENCE_TYPES[v.evidenceType],
          provenance: {
            sourceTitle: prov.sourceTitle || (src ? src.title : '待补充来源'),
            sourceOrg: src ? src.organization : '',
            sourceUrl: prov.sourceUrl || (src ? src.url : ''),
            publishedAt: prov.publishedAt || (src ? src.publishedAt : bDoc.collectedAt),
            isHistoricalSample: Boolean(prov.isHistoricalSample || (src && src.isHistoricalSample)),
            applicableSpec: prov.applicableSpec || '',
            rawValue: prov.rawValue !== undefined ? prov.rawValue : null,
            rawUnit: prov.rawUnit || null,
            sampleMassG: prov.sampleMassG || null,
            calculationNote: prov.conversionNote || (prov.recipeBasis ? prov.recipeBasis.formulaText : ''),
            missingReason: prov.missingReason || null,
            supplementaryLabRef: prov.supplementaryLabRef
              ? {
                  title: supSrc ? supSrc.title : '',
                  url: supSrc ? supSrc.url : '',
                  publishedAt: supSrc ? supSrc.publishedAt : '',
                  rawValue: prov.supplementaryLabRef.rawValue,
                  rawUnit: prov.supplementaryLabRef.rawUnit,
                  sampleCondition: prov.supplementaryLabRef.sampleCondition,
                  note: prov.supplementaryLabRef.note || ''
                }
              : null
          }
        };
      });

      const hasSoe = runtimeVariants.some((rv) => /soe|单一产地|单品|小黑杯/i.test(rv.beanOption || ''));
      const prodInitials = toPinyinInitials(prod.productName);
      const aliasInitials = (prod.aliases || []).map(toPinyinInitials).filter((s) => s.length >= 2);
      const soeInitials = hasSoe
        ? SOE_ORIGIN_KEYWORDS.map(toPinyinInitials).filter((s) => s.length >= 2)
        : [];
      const searchInitials = [...new Set([prodInitials, ...aliasInitials, ...soeInitials].filter(Boolean))].join('|');

      products.push({
        productId: prod.productId,
        brandId: bDoc.brandId,
        brandGroup,
        brandName: bDoc.brandName,
        productName: prod.productName,
        productNameEn: prod.productNameEn || '',
        aliases: prod.aliases || [],
        searchInitials,
        category: prod.category,
        categoryLabel: CATEGORIES[prod.category],
        caffeineSources: prod.caffeineSources,
        isSeasonal: Boolean(prod.isSeasonal),
        saleStatus: prod.saleStatus,
        saleStatusLabel: SALE_STATUSES[prod.saleStatus],
        collectedAt: prod.collectedAt,
        variants: runtimeVariants
      });
    }

    if (groupCountMap.has(brandGroup)) {
      groupCountMap.get(brandGroup).brandCount += 1;
    }

    brands.push({
      brandId: bDoc.brandId,
      brandGroup,
      brandGroupLabel: BRAND_GROUPS[brandGroup] || '',
      brandName: bDoc.brandName,
      brandNameEn: bDoc.brandNameEn || reqMeta.brandNameEn || '',
      aliases: brandAliases,
      region: REGION_CN_MAINLAND,
      collectedAt: bDoc.collectedAt,
      productCount: bDoc.products.length,
      variantCount,
      coveredVariantCount,
      verifiedMenuScope: bDoc.verifiedMenuScope,
      unverifiedMenuScope: bDoc.unverifiedMenuScope
    });
  }

  const brandGroups = Object.entries(BRAND_GROUPS).map(([groupId, groupLabel]) => {
    const stat = groupCountMap.get(groupId) || { brandCount: 0, productCount: 0 };
    return {
      groupId,
      groupLabel,
      brandCount: stat.brandCount,
      productCount: stat.productCount
    };
  });

  const categories = Object.entries(CATEGORIES).map(([categoryId, categoryLabel]) => ({
    categoryId,
    categoryLabel,
    productCount: categoryCountMap.get(categoryId) || 0
  }));

  let otaDefaults = null;
  let fileDefaults = {};
  if (fs.existsSync(OTA_DEFAULTS_FILE)) {
    try {
      fileDefaults = JSON.parse(fs.readFileSync(OTA_DEFAULTS_FILE, 'utf8')) || {};
    } catch (_) {}
  }
  const githubRepo = String(process.env.CAFFEINE_GITHUB_REPO || fileDefaults.githubRepo || '').trim();
  const baseUrl = String(process.env.CAFFEINE_OTA_BASE_URL || fileDefaults.baseUrl || '').trim();
  if (githubRepo || baseUrl) {
    otaDefaults = { githubRepo, baseUrl };
  }

  return {
    catalogVersion: (dataset && dataset.versionOverride) || DATASET_VERSION,
    region: REGION_CN_MAINLAND,
    generatedAt: (dataset && dataset.generatedAtOverride) || new Date().toISOString().slice(0, 10),
    ...(otaDefaults ? { otaDefaults } : {}),
    efsaReference: {
      title: 'EFSA Explains Risk Assessment: Caffeine (2015)',
      url: 'https://www.efsa.europa.eu/sites/default/files/corporate_publications/files/efsaexplainscaffeine150527.pdf',
      summary: '健康成年人（非孕期）单次摄入不超过 200 mg、全天累计不超过 400 mg 通常无安全顾虑；成人咖啡因消除半衰期均值约 4 小时，但受遗传（CYP1A2）、年龄、妊娠、肝功能、药物及吸烟习惯影响，个体差异可跨越 2–8 小时甚至更广。'
    },
    brandGroups,
    categories,
    brands,
    products
  };
}

/**
 * 将 runtimeCatalog 压缩为去重字典结构，避免在 500+ 规格上重复拼接长来源标题与 URL
 */
function encodeCompactCatalog(runtimeCatalog) {
  const srcTable = [];
  const srcIndexMap = new Map();

  function internSource(title, org, url, publishedAt) {
    const key = `${title}\u0000${org}\u0000${url}\u0000${publishedAt}`;
    if (!srcIndexMap.has(key)) {
      srcIndexMap.set(key, srcTable.length);
      srcTable.push([title, org, url, publishedAt]);
    }
    return srcIndexMap.get(key);
  }

  const compactProducts = runtimeCatalog.products.map((p) => {
    const compactVars = p.variants.map((v) => {
      const pr = v.provenance;
      const sIdx = internSource(pr.sourceTitle, pr.sourceOrg, pr.sourceUrl, pr.publishedAt);
      let supCompact = null;
      if (pr.supplementaryLabRef) {
        const sup = pr.supplementaryLabRef;
        const supIdx = internSource(sup.title, '', sup.url, sup.publishedAt);
        supCompact = [supIdx, sup.rawValue, sup.rawUnit, sup.sampleCondition, sup.note];
      }
      return [
        v.variantId,
        v.cupSize,
        v.volumeMl,
        v.temperature,
        v.beanOption,
        v.isDecaf ? 1 : 0,
        v.shotCount,
        v.caffeineMg,
        v.caffeineRangeMg,
        v.evidenceType,
        sIdx,
        pr.isHistoricalSample ? 1 : 0,
        pr.applicableSpec,
        pr.rawValue,
        pr.rawUnit,
        pr.sampleMassG,
        pr.calculationNote,
        pr.missingReason,
        supCompact
      ];
    });

    return [
      p.productId,
      p.brandId,
      p.brandGroup,
      p.brandName,
      p.productName,
      p.productNameEn,
      p.aliases,
      p.searchInitials,
      p.category,
      p.caffeineSources,
      p.isSeasonal ? 1 : 0,
      p.saleStatus,
      p.collectedAt,
      compactVars
    ];
  });

  return {
    meta: {
      catalogVersion: runtimeCatalog.catalogVersion,
      region: runtimeCatalog.region,
      generatedAt: runtimeCatalog.generatedAt,
      ...(runtimeCatalog.otaDefaults ? { otaDefaults: runtimeCatalog.otaDefaults } : {}),
      efsaReference: runtimeCatalog.efsaReference,
      brandGroups: runtimeCatalog.brandGroups,
      categories: runtimeCatalog.categories,
      brands: runtimeCatalog.brands
    },
    enums: {
      TEMPERATURES,
      EVIDENCE_TYPES,
      CATEGORIES,
      SALE_STATUSES
    },
    sources: srcTable,
    products: compactProducts
  };
}

function renderCatalogModuleJs(compact) {
  return [
    '/**',
    ' * 自动生成的精简咖啡与茶饮咖啡因数据库（请勿手工编辑本文件）',
    ' * 生成命令：npm run data:build',
    ` * 数据版本：${compact.meta.catalogVersion} | 地区：${compact.meta.region}`,
    ' */',
    '',
    `'use strict';`,
    '',
    `const RAW = ${JSON.stringify(compact)};`,
    '',
    'function hydrateCatalog(raw) {',
    '  const { TEMPERATURES, EVIDENCE_TYPES, CATEGORIES, SALE_STATUSES } = raw.enums;',
    '  const srcs = raw.sources;',
    '  const products = raw.products.map((p) => ({',
    '    productId: p[0],',
    '    brandId: p[1],',
    '    brandGroup: p[2],',
    '    brandName: p[3],',
    '    productName: p[4],',
    '    productNameEn: p[5],',
    '    aliases: p[6],',
    '    searchInitials: p[7],',
    '    category: p[8],',
    '    categoryLabel: CATEGORIES[p[8]],',
    '    caffeineSources: p[9],',
    '    isSeasonal: Boolean(p[10]),',
    '    saleStatus: p[11],',
    '    saleStatusLabel: SALE_STATUSES[p[11]],',
    '    collectedAt: p[12],',
    '    variants: p[13].map((v) => {',
    '      const s = srcs[v[10]];',
    '      const sup = v[18];',
    '      const supSrc = sup ? srcs[sup[0]] : null;',
    '      return {',
    '        variantId: v[0],',
    '        cupSize: v[1],',
    '        volumeMl: v[2],',
    '        temperature: v[3],',
    '        temperatureLabel: TEMPERATURES[v[3]],',
    '        beanOption: v[4],',
    '        isDecaf: Boolean(v[5]),',
    '        shotCount: v[6],',
    '        caffeineMg: v[7],',
    '        caffeineRangeMg: v[8],',
    '        evidenceType: v[9],',
    '        evidenceLabel: EVIDENCE_TYPES[v[9]],',
    '        provenance: {',
    '          sourceTitle: s[0],',
    '          sourceOrg: s[1],',
    '          sourceUrl: s[2],',
    '          publishedAt: s[3],',
    '          isHistoricalSample: Boolean(v[11]),',
    '          applicableSpec: v[12],',
    '          rawValue: v[13],',
    '          rawUnit: v[14],',
    '          sampleMassG: v[15],',
    '          calculationNote: v[16],',
    '          missingReason: v[17],',
    '          supplementaryLabRef: sup ? {',
    '            title: supSrc[0],',
    '            url: supSrc[2],',
    '            publishedAt: supSrc[3],',
    '            rawValue: sup[1],',
    '            rawUnit: sup[2],',
    '            sampleCondition: sup[3],',
    '            note: sup[4]',
    '          } : null',
    '        }',
    '      };',
    '    })',
    '  }));',
    '  return Object.assign({}, raw.meta, { products });',
    '}',
    '',
    'const COFFEE_CATALOG = hydrateCatalog(RAW);',
    '',
    'module.exports = COFFEE_CATALOG;',
    ''
  ].join('\n');
}

function buildOtaArtifacts(runtimeCatalog, compact) {
  const compactJson = JSON.stringify(compact);
  const nodeSha = crypto.createHash('sha256').update(compactJson, 'utf8').digest('hex');
  const pureJsSha = sha256HexUtf8(compactJson);
  assert.equal(pureJsSha, nodeSha, '跨端纯函数 SHA-256 与 Node OpenSSL SHA-256 计算结果不一致');

  const totalVariants = runtimeCatalog.products.reduce((acc, p) => acc + p.variants.length, 0);
  const bundleFile = 'coffee-catalog.ota.json';

  const otaBundle = {
    schema: OTA_BUNDLE_SCHEMA,
    formatVersion: 1,
    catalogVersion: runtimeCatalog.catalogVersion,
    generatedAt: runtimeCatalog.generatedAt,
    sha256: nodeSha,
    brandCount: runtimeCatalog.brands.length,
    productCount: runtimeCatalog.products.length,
    variantCount: totalVariants,
    compact
  };

  const manifest = {
    schema: OTA_MANIFEST_SCHEMA,
    formatVersion: 1,
    catalogVersion: runtimeCatalog.catalogVersion,
    generatedAt: runtimeCatalog.generatedAt,
    sha256: nodeSha,
    bundleFile,
    brandCount: runtimeCatalog.brands.length,
    productCount: runtimeCatalog.products.length,
    variantCount: totalVariants
  };

  return { otaBundle, manifest, sha256: nodeSha, totalVariants };
}

function runDataBuild(datasetInput = null) {
  const dataset = datasetInput || loadDatasetFromDisk();
  const runtimeCatalog = buildRuntimeCatalog(dataset);
  const compact = encodeCompactCatalog(runtimeCatalog);
  const jsSource = renderCatalogModuleJs(compact);

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, jsSource, 'utf8');

  // 强一致性自检：确保紧凑模块与 catalog-ota 还原结果与完整结构 100% 等价
  delete require.cache[require.resolve(OUTPUT_FILE)];
  const hydrated = require(OUTPUT_FILE);
  assert.deepEqual(hydrated, runtimeCatalog, '紧凑字典还原结果与完整目录结构不一致');
  assert.deepEqual(hydrateCompactCatalog(compact), runtimeCatalog, 'OTA 解码器还原结果与完整目录结构不一致');

  // 同步输出免重装静态热更新包（dist/ota/manifest.json + coffee-catalog.ota.json）
  const { otaBundle, manifest, totalVariants } = buildOtaArtifacts(runtimeCatalog, compact);
  fs.mkdirSync(OTA_OUT_DIR, { recursive: true });
  const otaBundlePath = path.join(OTA_OUT_DIR, 'coffee-catalog.ota.json');
  const otaManifestPath = path.join(OTA_OUT_DIR, 'manifest.json');
  const otaBundleJson = JSON.stringify(otaBundle);
  fs.writeFileSync(otaBundlePath, otaBundleJson, 'utf8');
  fs.writeFileSync(otaManifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  const sizeKb = (Buffer.byteLength(jsSource, 'utf8') / 1024).toFixed(1);
  const otaKb = (Buffer.byteLength(otaBundleJson, 'utf8') / 1024).toFixed(1);
  return {
    runtimeCatalog,
    compact,
    otaBundle,
    manifest,
    sizeKb,
    otaKb,
    totalVariants,
    outputFile: OUTPUT_FILE,
    otaOutDir: OTA_OUT_DIR
  };
}

if (require.main === module) {
  const res = runDataBuild();
  console.log(
    `✅ 已编译生成运行包与 OTA 静态热更包:\n` +
      `  - 内置模块: ${path.relative(ROOT_DIR, res.outputFile)} (${res.sizeKb} KB)\n` +
      `  - 热更目录: ${path.relative(ROOT_DIR, res.otaOutDir)}/manifest.json + coffee-catalog.ota.json (${res.otaKb} KB)\n` +
      `  - 统计规模: 版本 v${res.runtimeCatalog.catalogVersion} | 品牌 ${res.runtimeCatalog.brands.length} 个 | 饮品 ${res.runtimeCatalog.products.length} 款 | 规格 ${res.totalVariants} 条`
  );
}

module.exports = {
  buildRuntimeCatalog,
  encodeCompactCatalog,
  buildOtaArtifacts,
  runDataBuild,
  toPinyinInitials
};
