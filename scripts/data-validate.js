#!/usr/bin/env node
/**
 * scripts/data-validate.js
 * 咖啡余量 — 咖啡因源数据库强校验门禁
 *
 * 检查项：
 * 1. 12 个中国大陆固定品牌齐全，地区固定为 CN-MAINLAND，均声明已核实菜单与未核实范围
 * 2. brandId / productId / variantId 全局唯一且稳定
 * 3. 来源优先级与地区合规：严禁将海外官网（如 starbucks.com / timhortons.ca 等）作为中国大陆「官方公布」
 * 4. 单位换算合规：统一输出 mg/份；mg/kg 或 mg/L 抽样实测若缺少对应样品质量 sampleMassG，严禁直接当成每杯含量
 * 5. 估算合规：必须具备可核实 recipeBasis 且与原料参考值精确一致；严禁按杯子容量放大浓缩含量；含茶/抹茶/可可特调必须覆盖复合咖啡因来源
 * 6. 低因合规：低因饮品严禁默认等于 0 mg
 * 7. 缺失值合规：待补充（missing）必须为 null（严禁写 0），且不得伪造不确定区间
 * 8. 季节款与时效检查：季节款须记录采集日期与在售状态；超过 2 年的历史抽样须标记 isHistoricalSample
 */

'use strict';

const fs = require('fs');
const path = require('path');
const {
  REGION_CN_MAINLAND,
  BRAND_GROUPS,
  REQUIRED_BRANDS,
  EVIDENCE_TYPES,
  TEMPERATURES,
  SALE_STATUSES,
  CATEGORIES,
  CAFFEINE_SOURCES,
  OVERSEAS_OFFICIAL_HOST_PATTERNS,
  computeEstimatedFromRecipe
} = require('../data-source/schema');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data-source');

const SECONDARY_SOURCE_KEYWORDS = [
  { regex: /摩卡(?!壶)|可可|(?<!白)巧克/i, requiredSource: 'cocoa', label: '可可/摩卡' },
  { regex: /抹茶|浓抹|厚抹|抹云|matcha/i, requiredSource: 'matcha', label: '抹茶' },
  { regex: /鸳鸯|茶咖|茉莉|乌龙|龙井|红茶|伯爵|铁观音|普洱|生酪茉莉|轻乳茶|鸭屎香|单丛|四季春|绿妍/i, requiredSource: 'tea', label: '茶叶萃取基底' }
];

function loadDatasetFromDisk(dataDir = DEFAULT_DATA_DIR) {
  const sourcesFile = path.join(dataDir, 'references', 'sources.json');
  const baselinesFile = path.join(dataDir, 'references', 'ingredient-baselines.json');
  const brandsDir = path.join(dataDir, 'curated', 'brands');

  const sourcesDoc = JSON.parse(fs.readFileSync(sourcesFile, 'utf8'));
  const baselinesDoc = JSON.parse(fs.readFileSync(baselinesFile, 'utf8'));
  const brandFiles = fs.existsSync(brandsDir)
    ? fs.readdirSync(brandsDir).filter((f) => f.endsWith('.json')).sort()
    : [];

  const brandDocs = brandFiles.map((file) => {
    const fullPath = path.join(brandsDir, file);
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  });

  return { sourcesDoc, baselinesDoc, brandDocs };
}

function parseHostname(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isValidDateStr(dateStr) {
  return typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && !Number.isNaN(Date.parse(dateStr));
}

/**
 * 纯函数校验入口，便于单元测试直接喂入正反例夹具
 */
function validateDataset({ sourcesDoc, baselinesDoc, brandDocs }, referenceDateStr = '2026-12-01') {
  const errors = [];
  const warnings = [];

  const sourceMap = {};
  for (const src of (sourcesDoc && sourcesDoc.sources) || []) {
    if (!src.sourceId) {
      errors.push('sources.json 存在缺少 sourceId 的条目');
      continue;
    }
    if (sourceMap[src.sourceId]) {
      errors.push(`sources.json 存在重复 sourceId: ${src.sourceId}`);
    }
    sourceMap[src.sourceId] = src;
  }

  const baselineMap = {};
  for (const base of (baselinesDoc && baselinesDoc.baselines) || []) {
    if (!base.baselineId) {
      errors.push('ingredient-baselines.json 存在缺少 baselineId 的条目');
      continue;
    }
    if (baselineMap[base.baselineId]) {
      errors.push(`ingredient-baselines.json 存在重复 baselineId: ${base.baselineId}`);
    }
    baselineMap[base.baselineId] = base;
  }

  const seenBrands = new Map();
  const seenProductIds = new Set();
  const seenVariantIds = new Set();

  for (const brandDoc of brandDocs || []) {
    const bId = brandDoc.brandId;
    if (!bId) {
      errors.push('品牌文件缺少 brandId');
      continue;
    }
    if (seenBrands.has(bId)) {
      errors.push(`重复品牌定义: ${bId}`);
      continue;
    }
    seenBrands.set(bId, brandDoc);

    if (brandDoc.brandGroup && !BRAND_GROUPS[brandDoc.brandGroup]) {
      errors.push(`[${bId}] 非法品牌分组 brandGroup: ${brandDoc.brandGroup}`);
    }
    if (brandDoc.region !== REGION_CN_MAINLAND) {
      errors.push(`[${bId}] 品牌 region 必须为 ${REGION_CN_MAINLAND}，实际为 ${brandDoc.region}`);
    }
    if (!brandDoc.verifiedMenuScope || typeof brandDoc.verifiedMenuScope !== 'string' || brandDoc.verifiedMenuScope.trim().length < 5) {
      errors.push(`[${bId}] 缺少已核实菜单说明 verifiedMenuScope`);
    }
    if (!brandDoc.unverifiedMenuScope || typeof brandDoc.unverifiedMenuScope !== 'string' || brandDoc.unverifiedMenuScope.trim().length < 5) {
      errors.push(`[${bId}] 缺少未能核实的菜单范围说明 unverifiedMenuScope`);
    }
    if (!isValidDateStr(brandDoc.collectedAt)) {
      errors.push(`[${bId}] 缺少合法采集日期 collectedAt (YYYY-MM-DD)`);
    }
    if (!Array.isArray(brandDoc.products) || brandDoc.products.length === 0) {
      errors.push(`[${bId}] 已录入产品列表不能为空`);
      continue;
    }

    for (const product of brandDoc.products) {
      const pId = product.productId;
      if (!pId) {
        errors.push(`[${bId}] 存在缺少 productId 的产品`);
        continue;
      }
      if (seenProductIds.has(pId)) {
        errors.push(`重复 productId: ${pId}`);
      }
      seenProductIds.add(pId);

      if (!product.productName || typeof product.productName !== 'string') {
        errors.push(`[${pId}] 缺少中文名称 productName`);
      }
      if (!CATEGORIES[product.category]) {
        errors.push(`[${pId}] 非法分类 category: ${product.category}`);
      }
      if (!SALE_STATUSES[product.saleStatus]) {
        errors.push(`[${pId}] 非法在售状态 saleStatus: ${product.saleStatus}`);
      }
      if (!isValidDateStr(product.collectedAt)) {
        errors.push(`[${pId}] 产品缺少合法采集日期 collectedAt`);
      }
      if (product.isSeasonal && !['seasonal', 'archived', 'on_sale'].includes(product.saleStatus)) {
        errors.push(`[${pId}] 季节限定产品必须明确在售状态 saleStatus`);
      }
      if (!Array.isArray(product.caffeineSources) || product.caffeineSources.length === 0) {
        errors.push(`[${pId}] 必须声明至少一种咖啡因来源 caffeineSources`);
      } else {
        for (const cs of product.caffeineSources) {
          if (!CAFFEINE_SOURCES.has(cs)) {
            errors.push(`[${pId}] 未知咖啡因来源类型: ${cs}`);
          }
        }
      }

      // 检查饮品名是否暗含复合咖啡因来源（可可/抹茶/茶叶）但漏标 caffeineSources
      const combinedName = `${product.productName} ${product.productNameEn || ''}`;
      for (const kw of SECONDARY_SOURCE_KEYWORDS) {
        if (kw.regex.test(combinedName) && !(product.caffeineSources || []).includes(kw.requiredSource)) {
          errors.push(`[${pId}] 饮品「${product.productName}」涉及${kw.label}，caffeineSources 必须包含 "${kw.requiredSource}"`);
        }
      }

      if (!Array.isArray(product.variants) || product.variants.length === 0) {
        errors.push(`[${pId}] 产品至少需要包含 1 个规格 ProductVariant`);
        continue;
      }

      // 用于检测“相同浓缩份数与豆种，却随杯子毫升数线性放大咖啡因”的违规估算
      const sameShotTracker = new Map();

      for (const variant of product.variants) {
        const vId = variant.variantId;
        if (!vId || typeof vId !== 'string') {
          errors.push(`[${pId}] 存在缺少 variantId 的规格`);
          continue;
        }
        if (seenVariantIds.has(vId)) {
          errors.push(`重复 variantId: ${vId}`);
        }
        seenVariantIds.add(vId);

        if (variant.region && variant.region !== REGION_CN_MAINLAND) {
          errors.push(`[${vId}] 规格 region 必须为 ${REGION_CN_MAINLAND}`);
        }

        const spec = variant.spec || {};
        if (!spec.cupSize || !TEMPERATURES[spec.temperature] || !spec.beanOption) {
          errors.push(`[${vId}] 规格必须完整包含 cupSize、合法 temperature 与 beanOption`);
        }
        if (spec.volumeMl !== null && (typeof spec.volumeMl !== 'number' || spec.volumeMl <= 0)) {
          errors.push(`[${vId}] volumeMl 必须为正数或 null`);
        }
        if (spec.shotCount !== null && (typeof spec.shotCount !== 'number' || spec.shotCount <= 0)) {
          errors.push(`[${vId}] shotCount 必须为正数或 null`);
        }

        const isDecaf = Boolean(spec.isDecaf) || /低因|decaf/i.test(`${spec.beanOption || ''} ${product.productName}`);
        if (isDecaf && !spec.isDecaf) {
          errors.push(`[${vId}] 豆种或名称含低因字样时，spec.isDecaf 必须显式设为 true`);
        }

        if (!EVIDENCE_TYPES[variant.evidenceType]) {
          errors.push(`[${vId}] 非法证据标记 evidenceType: ${variant.evidenceType}`);
          continue;
        }

        const prov = variant.provenance || {};

        // 低因咖啡严禁默认等于 0
        if (isDecaf && variant.caffeineMg === 0) {
          errors.push(`[${vId}] 低因咖啡严禁默认设为 0 mg（须给出有依据的残留值或保留 null 待补充）`);
        }

        if (variant.evidenceType === 'missing') {
          if (variant.caffeineMg !== null) {
            errors.push(`[${vId}] 待补充 (missing) 规格的 caffeineMg 必须为 null，严禁填写 ${variant.caffeineMg}`);
          }
          if (variant.caffeineRangeMg !== null && variant.caffeineRangeMg !== undefined) {
            errors.push(`[${vId}] 待补充 (missing) 规格不得附带不确定区间 caffeineRangeMg`);
          }
          if (!prov.missingReason || typeof prov.missingReason !== 'string' || prov.missingReason.trim().length < 5) {
            errors.push(`[${vId}] 待补充 (missing) 规格必须说明缺失原因 provenance.missingReason`);
          }
        } else {
          // 非缺失值：必须有正数 mg/份
          if (typeof variant.caffeineMg !== 'number' || !Number.isFinite(variant.caffeineMg) || variant.caffeineMg <= 0) {
            errors.push(`[${vId}] ${variant.evidenceType} 规格的 caffeineMg 必须为正数 mg/份，实际为 ${variant.caffeineMg}`);
          }
          if (variant.caffeineRangeMg !== null && variant.caffeineRangeMg !== undefined) {
            if (
              !Array.isArray(variant.caffeineRangeMg) ||
              variant.caffeineRangeMg.length !== 2 ||
              variant.caffeineRangeMg[0] <= 0 ||
              variant.caffeineRangeMg[0] > variant.caffeineMg ||
              variant.caffeineRangeMg[1] < variant.caffeineMg
            ) {
              errors.push(`[${vId}] caffeineRangeMg 区间不合法: ${JSON.stringify(variant.caffeineRangeMg)} (均值 ${variant.caffeineMg})`);
            }
          }

          const src = sourceMap[prov.sourceId];
          if (!src) {
            errors.push(`[${vId}] 引用了不存在的 sourceId: ${prov.sourceId}`);
          } else {
            // 时效检查（非科学常青基准且超过 730 天须标注历史样品说明）
            const refMs = Date.parse(referenceDateStr);
            const pubMs = Date.parse(src.publishedAt);
            if (src.sourceType !== 'scientific_reference' && Number.isFinite(refMs) && Number.isFinite(pubMs) && (refMs - pubMs) > 730 * 86400 * 1000) {
              if (!src.isHistoricalSample && !prov.isHistoricalSample) {
                warnings.push(`[${vId}] 来源 ${src.sourceId} 发布于 ${src.publishedAt}（超过2年），建议标记历史参考说明`);
              }
            }

            if (variant.evidenceType === 'official') {
              if (src.region !== REGION_CN_MAINLAND || src.sourceType !== 'official') {
                errors.push(`[${vId}] 官方公布 (official) 必须引用中国大陆官方披露来源，当前来源为 ${src.sourceId} (${src.region}/${src.sourceType})`);
              }
              const host = parseHostname(prov.sourceUrl || src.url);
              for (const pattern of OVERSEAS_OFFICIAL_HOST_PATTERNS) {
                if (pattern.test(host)) {
                  errors.push(`[${vId}] 严禁将海外官网 (${host}) 数据直接作为中国大陆官方公布`);
                }
              }
              if (typeof prov.rawValue !== 'number' || !prov.rawUnit || !prov.applicableSpec) {
                errors.push(`[${vId}] 官方公布必须保留 rawValue、rawUnit 与 applicableSpec`);
              }
            }

            if (variant.evidenceType === 'tested') {
              if (src.sourceType !== 'tested') {
                errors.push(`[${vId}] 抽样实测 (tested) 必须引用检测报告类型来源，实际为 ${src.sourceType}`);
              }
              if (!prov.applicableSpec || !prov.rawUnit || typeof prov.rawValue !== 'number') {
                errors.push(`[${vId}] 抽样实测必须保留 rawValue、rawUnit 与明确样品条件 applicableSpec`);
              }
              const normUnit = String(prov.rawUnit || '').toLowerCase();
              if (normUnit === 'mg/kg' || normUnit === 'mg/l' || normUnit === 'mg/100g' || normUnit === 'mg/100ml') {
                if (typeof prov.sampleMassG !== 'number' || prov.sampleMassG <= 0) {
                  errors.push(`[${vId}] 原始检测单位为 ${prov.rawUnit} 时缺少对应饮品样品质量 sampleMassG，严禁直接当成每杯含量`);
                } else {
                  const factor = (normUnit === 'mg/kg' || normUnit === 'mg/l')
                    ? (prov.sampleMassG / 1000)
                    : (prov.sampleMassG / 100);
                  const expectedMg = Math.round(prov.rawValue * factor);
                  if (Math.abs(expectedMg - variant.caffeineMg) > 1) {
                    errors.push(`[${vId}] 单位换算不一致：${prov.rawValue} ${prov.rawUnit} × ${prov.sampleMassG}g 应约为 ${expectedMg} mg，实际录入 ${variant.caffeineMg} mg`);
                  }
                }
              }
            }

            if (variant.evidenceType === 'estimated') {
              if (src.sourceType === 'manufacturer_concentration') {
                const expected = src.caffeineMgPer100Ml * src.volumeMl / 100;
                if (!src.packageBarcode || prov.packageBarcode !== src.packageBarcode ||
                    src.volumeMl !== spec.volumeMl || prov.rawUnit !== 'mg/100mL' ||
                    prov.rawValue !== src.caffeineMgPer100Ml || variant.caffeineMg !== expected ||
                    variant.caffeineRangeMg != null || !prov.applicableSpec?.includes(src.packageBarcode)) {
                  errors.push(`[${vId}] 包装换算必须匹配厂商条码、规格和原始浓度`);
                }
              } else if (!prov.recipeBasis) {
                errors.push(`[${vId}] 配方估算 (estimated) 必须提供可核实的 provenance.recipeBasis`);
              } else {
                try {
                  const computed = computeEstimatedFromRecipe(prov.recipeBasis, baselineMap);
                  if (computed.caffeineMg !== variant.caffeineMg) {
                    errors.push(`[${vId}] 配方估算值 (${variant.caffeineMg} mg) 与公式计算结果 (${computed.caffeineMg} mg) 不一致`);
                  }
                  if (
                    !Array.isArray(variant.caffeineRangeMg) ||
                    variant.caffeineRangeMg[0] !== computed.caffeineRangeMg[0] ||
                    variant.caffeineRangeMg[1] !== computed.caffeineRangeMg[1]
                  ) {
                    errors.push(`[${vId}] 配方估算区间 ${JSON.stringify(variant.caffeineRangeMg)} 与公式区间 ${JSON.stringify(computed.caffeineRangeMg)} 不一致`);
                  }

                  // 检查浓缩份数一致性与禁止按容量放大
                  const coveredSourceTypes = new Set();
                  for (const comp of prov.recipeBasis.components) {
                    const base = baselineMap[comp.baselineId];
                    if (!base) continue;
                    coveredSourceTypes.add(base.sourceType);
                    if ((base.sourceType === 'espresso' || base.sourceType === 'ristretto') && spec.shotCount !== null) {
                      if (comp.quantity !== spec.shotCount) {
                        errors.push(`[${vId}] 配方中浓缩份数 (${comp.quantity}) 与规格 spec.shotCount (${spec.shotCount}) 不符，禁止脱离实际浓缩份数按杯量缩放`);
                      }
                    }
                    if (isDecaf && (base.sourceType === 'espresso' || base.sourceType === 'ristretto') && comp.baselineId !== 'espresso_decaf_shot') {
                      errors.push(`[${vId}] 低因规格必须引用低因浓缩基准 espresso_decaf_shot`);
                    }
                    if (isDecaf && base.sourceType === 'instant_coffee' && comp.baselineId !== 'freeze_dried_decaf_gram') {
                      errors.push(`[${vId}] 低因冻干/速溶规格必须引用脱因基准 freeze_dried_decaf_gram`);
                    }
                  }

                  // 检查复合咖啡因来源是否全部纳入配方计算
                  for (const reqSource of product.caffeineSources) {
                    if (!coveredSourceTypes.has(reqSource)) {
                      errors.push(`[${vId}] 产品含咖啡因来源 "${reqSource}"，但配方估算组件未覆盖该来源（无法核实时应标为 missing）`);
                    }
                  }
                } catch (err) {
                  errors.push(`[${vId}] 配方估算校验异常: ${err.message}`);
                }
              }

              // 同产品下若浓缩份数、豆种相同且仅由浓缩提供咖啡因，不同 volumeMl 的估算值不得随容量放大
              if (
                spec.shotCount !== null &&
                product.caffeineSources.every((s) => s === 'espresso' || s === 'ristretto')
              ) {
                const trackKey = `${spec.beanOption}__${spec.shotCount}`;
                if (sameShotTracker.has(trackKey)) {
                  const prev = sameShotTracker.get(trackKey);
                  if (prev.caffeineMg !== variant.caffeineMg && prev.volumeMl !== spec.volumeMl) {
                    errors.push(`[${vId}] 与同浓缩份数规格 ${prev.variantId} 均为 ${spec.shotCount} 份浓缩，但咖啡因数值随杯型容量变化 (${prev.caffeineMg} vs ${variant.caffeineMg})，违反禁止按杯容量放大规则`);
                  }
                } else {
                  sameShotTracker.set(trackKey, {
                    variantId: vId,
                    volumeMl: spec.volumeMl,
                    caffeineMg: variant.caffeineMg
                  });
                }
              }
            }
          }
        }

        // 检查补充参考检测记录（如深圳消委会 mg/kg 数据）格式完整性
        if (prov.supplementaryLabRef) {
          const ref = prov.supplementaryLabRef;
          if (!sourceMap[ref.sourceId] || !ref.rawUnit || typeof ref.rawValue !== 'number' || !ref.sampleCondition) {
            errors.push(`[${vId}] supplementaryLabRef 必须包含有效 sourceId、rawValue、rawUnit 与 sampleCondition`);
          }
        }
      }
    }
  }

  // 检查 12 个固定品牌是否全部覆盖
  for (const reqBrand of REQUIRED_BRANDS) {
    if (!seenBrands.has(reqBrand.brandId)) {
      errors.push(`缺少首批必选中国大陆品牌: ${reqBrand.brandName} (${reqBrand.brandId})`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      brandCount: seenBrands.size,
      productCount: seenProductIds.size,
      variantCount: seenVariantIds.size
    }
  };
}

if (require.main === module) {
  const dataset = loadDatasetFromDisk();
  const result = validateDataset(dataset);
  if (result.warnings.length > 0) {
    console.log(`⚠️ 发现 ${result.warnings.length} 条提示：`);
    for (const w of result.warnings) {
      console.log(`  - ${w}`);
    }
  }
  if (!result.valid) {
    console.error(`❌ 数据校验未通过（共 ${result.errors.length} 处错误）：`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `✅ 咖啡与茶饮数据库强校验通过！覆盖品牌: ${result.stats.brandCount}/${REQUIRED_BRANDS.length}, 已核实饮品: ${result.stats.productCount} 款, 规格条目: ${result.stats.variantCount} 条。`
  );
}

module.exports = {
  loadDatasetFromDisk,
  validateDataset
};
