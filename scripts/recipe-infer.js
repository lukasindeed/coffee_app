/**
 * scripts/recipe-infer.js
 * 咖啡余量 — 新品语义识别、无咖啡因饮品自动过滤与确定性配方推断引擎
 *
 * 设计目标：
 * 1. 自动识别品牌月度上新饮品的基底类型（意式浓缩 / 精萃短萃 / 冷萃 / 冰沙 / 茶咖 / 摩卡可可 / 抹茶 / 原叶轻乳茶 / 果茶）
 * 2. 100% 遵守 scripts/data-validate.js 强校验规则（复合咖啡因来源自动补全、浓缩不随杯量线性放大、低因非零）
 * 3. 自动剔除纯牛奶、纯果汁、柠檬水、烘焙点心及周边商品，并对不确定的异形特调进入人工复核队列而非盲目写库
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { REGION_CN_MAINLAND, computeEstimatedFromRecipe } = require('../data-source/schema');
const { toPinyinInitials } = require('./data-build');

const DEFAULT_PROFILES_PATH = path.resolve(__dirname, '..', 'data-source', 'references', 'brand-profiles.json');

function loadBrandProfiles(filePath = DEFAULT_PROFILES_PATH) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')).profiles || {};
}

function normalizeDrinkKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s·•\-_()（）【】[\]「」《》'"]/g, '');
}

const NON_DRINK_OR_ZERO_CAFFEINE_REGEX =
  /(贝果|吐司|可颂|牛角包|司康|蛋糕|曲奇饼|三明治|瑞士卷|泡芙|芝士条|蛋挞|华夫|软欧|面包|周边|随行杯|马克杯|保温杯|徽章|贴纸|帆布袋|咖啡豆\d+g|挂耳礼盒)/i;

const ZERO_CAFFEINE_BEVERAGE_REGEX =
  /^(纯牛奶|热牛奶|冰牛奶|宝宝奶|香草牛奶|黑糖牛乳|红糖牛乳|杨枝甘露椰奶|鲜榨橙汁|冰鲜柠檬水|满杯橙子|玉米汁|纯果昔|草莓牛乳)$/i;

const CAFFEINE_SIGNAL_REGEX =
  /(咖啡|美式|拿铁|澳白|澳瑞白|馥芮白|醇艺白|奶铁|摩卡|卡布|玛奇朵|冷萃|鲜萃|手冲|浓缩|dirty|冰咖|星冰乐|瑞纳冰|雪冰|天乐雪|鸳鸯|茶咖|轻乳茶|奶茶|奶绿|宝藏茶|抹茶|浓抹|厚抹|抹云|乌龙|茉莉|红茶|绿茶|四季春|鸭屎香|单丛|铁观音|普洱|龙井|伯爵|茶后|果茶)/i;

function isExcludedNonCaffeineItem(productName) {
  const clean = String(productName || '').trim();
  if (!clean || clean.length < 2) {
    return { excluded: true, reason: '名称为空或过短' };
  }
  if (NON_DRINK_OR_ZERO_CAFFEINE_REGEX.test(clean)) {
    return { excluded: true, reason: '属于烘焙食品或品牌周边商品' };
  }
  if (ZERO_CAFFEINE_BEVERAGE_REGEX.test(clean)) {
    return { excluded: true, reason: '属于不含茶底与咖啡因的纯乳饮/纯果水' };
  }
  if (
    /(牛乳|牛奶|柠檬水|果汁|橙汁|芒果汁|葡萄汁|西瓜汁|椰子水|气泡水|苏打水)/.test(clean) &&
    !CAFFEINE_SIGNAL_REGEX.test(clean)
  ) {
    return { excluded: true, reason: '未检测到咖啡、浓缩、抹茶或茶叶含因基底特征' };
  }
  return { excluded: false, reason: '' };
}

function findExistingProductInBrand(brandDoc, productName) {
  const targetKey = normalizeDrinkKey(productName);
  if (!targetKey) return null;
  for (const prod of (brandDoc && brandDoc.products) || []) {
    if (normalizeDrinkKey(prod.productName) === targetKey) return prod;
    if ((prod.aliases || []).some((a) => normalizeDrinkKey(a) === targetKey)) return prod;
  }
  return null;
}

function makeStableProductSlug(brandId, productName, existingIds = new Set()) {
  const initials = toPinyinInitials(productName).slice(0, 12) || 'item';
  const baseId = `${brandId}_${initials}`;
  if (!existingIds.has(baseId)) return baseId;
  const shortHash = crypto.createHash('md5').update(productName, 'utf8').digest('hex').slice(0, 4);
  return `${brandId}_${initials}_${shortHash}`;
}

/**
 * 解析饮品名称语义，输出分类、咖啡因来源与配方规则类型
 */
function classifyDrinkPattern(productName, brandProfile = {}) {
  const name = String(productName || '').trim();
  const hasCocoa = /摩卡(?!壶)|可可|(?<!白)巧克/i.test(name);
  const hasMatcha = /抹茶|浓抹|厚抹|抹云|matcha/i.test(name);
  const hasTeaKw = /鸳鸯|茶咖|茉莉|乌龙|龙井|红茶|伯爵|铁观音|普洱|生酪茉莉|轻乳茶|鸭屎香|单丛|四季春|绿妍/i.test(name);
  const isOolongOrBlackTea = /乌龙|红茶|伯爵|铁观音|普洱|鸭屎香|单丛|岩茶|大红袍|锡兰|万里木兰|桂馥兰香|鸳鸯/i.test(name);

  const hasCoffeeKw = /咖啡|美式|澳白|澳瑞白|馥芮白|醇艺白|奶铁|摩卡|卡布|玛奇朵|冷萃|鲜萃|手冲|浓缩|dirty|冰咖|星冰乐|瑞纳冰|雪冰|天乐雪|茶咖|鸳鸯/i.test(name);
  const hasLatteWord = /拿铁/i.test(name);

  // 注意：在茶饮品牌中“抹茶拿铁/红茶拿铁/乌龙拿铁”若无咖啡词通常指鲜奶调制茶饮；在咖啡连锁中“茉莉花香拿铁”则是浓缩+茶咖或风味浓缩奶咖
  const isCoffeeDrink =
    hasCoffeeKw ||
    (hasLatteWord && !brandProfile.isTeaPrimary && !(/^纯?抹茶拿铁$/.test(name)));

  // 1. 纯抹茶饮品（不含浓缩咖啡）
  if (hasMatcha && !isCoffeeDrink && !hasCoffeeKw && (!hasLatteWord || /^.*抹茶.*拿铁$/.test(name))) {
    const sources = ['matcha'];
    if (hasCocoa) sources.push('cocoa');
    if (hasTeaKw) sources.push('tea');
    return {
      confident: true,
      kind: 'pure_matcha',
      category: 'matcha_drink',
      caffeineSources: sources,
      temps: ['iced', 'hot'],
      hasCocoa,
      hasTeaKw,
      isOolongOrBlackTea
    };
  }

  // 2. 咖啡饮品（含黑咖、奶咖、生椰、果咖、茶咖、摩卡、抹茶咖、冷萃、沙冰）
  if (isCoffeeDrink) {
    const sources = [];
    let kind = 'espresso_milk';
    let category = 'milk_coffee';
    let temps = ['iced', 'hot'];

    if (/冷萃/i.test(name)) {
      kind = 'cold_brew';
      category = 'cold_brew';
      sources.push('cold_brew');
      temps = ['cold_brew'];
    } else if (/星冰乐|瑞纳冰|雪冰|天乐雪|冰沙/i.test(name)) {
      kind = 'blended_coffee';
      category = 'specialty';
      sources.push('blended_base');
      temps = ['blended'];
    } else if (/澳白|澳瑞白|馥芮白|醇艺白|奶铁|dirty/i.test(name)) {
      kind = 'ristretto_milk';
      category = 'milk_coffee';
      sources.push('ristretto');
      temps = /dirty/i.test(name) ? ['iced'] : ['hot', 'iced'];
    } else if (/美式|黑咖|冰咖/i.test(name)) {
      kind = 'americano';
      category = /(橙|柠|柚|桃|莓|果|气泡|椰青|凤梨|苹果|葡萄|梨)/.test(name)
        ? 'fruit_sparkling'
        : 'classic_black';
      sources.push('espresso');
      temps = /冰咖|气泡|冷/.test(name) ? ['iced'] : ['iced', 'hot'];
    } else {
      kind = 'espresso_milk';
      category = /椰|燕麦|巴旦木|豆乳|米乳|植物/.test(name) ? 'coconut_plant' : 'milk_coffee';
      sources.push('espresso');
    }

    if (hasCocoa) {
      if (!sources.includes('cocoa')) sources.push('cocoa');
      category = 'mocha_cocoa';
    }
    if (hasMatcha) {
      if (!sources.includes('matcha')) sources.push('matcha');
    }
    if (hasTeaKw) {
      if (!sources.includes('tea')) sources.push('tea');
      if (category === 'milk_coffee' || category === 'classic_black') {
        category = 'tea_coffee';
      }
    }

    return {
      confident: true,
      kind,
      category,
      caffeineSources: sources,
      temps,
      hasCocoa,
      hasMatcha,
      hasTeaKw,
      isOolongOrBlackTea
    };
  }

  // 3. 现制原叶茶饮（轻乳茶 / 浓茶奶茶 / 鲜果茶 / 纯茶）
  if (hasTeaKw || /奶茶|奶绿|宝藏茶|果茶|柠檬茶|茶后|绝弦|木兰|兰香|糯山/i.test(name)) {
    const sources = ['tea'];
    if (hasCocoa) sources.push('cocoa');
    if (hasMatcha) sources.push('matcha');

    const isFruitTea = /(多肉|霸气|芝士葡萄|莓|桃|柠|芒|百香|果茶|甘露|桑葚|芭乐|柑|橘|橙)/.test(name) && !/奶茶|奶绿|轻乳/.test(name);
    const isPureTea = /(纯茶|茶后|原叶纯茶|无糖纯茶)/.test(name);

    return {
      confident: true,
      kind: isPureTea ? 'pure_tea' : isFruitTea ? 'fruit_tea' : 'milk_tea',
      category: isPureTea || isFruitTea ? 'pure_fruit_tea' : 'fresh_milk_tea',
      caffeineSources: sources,
      temps: isFruitTea ? ['iced'] : ['iced', 'hot'],
      hasCocoa,
      hasMatcha,
      hasTeaKw: true,
      isOolongOrBlackTea
    };
  }

  return {
    confident: false,
    reason: '无法从名称高置信判定咖啡/茶饮配方基底，建议转入人工核实队列'
  };
}

function buildBaselineMap(baselinesDoc) {
  const map = {};
  for (const b of (baselinesDoc && baselinesDoc.baselines) || []) {
    map[b.baselineId] = b;
  }
  return map;
}

/**
 * 为候选新品自动构建符合 curated/brands/*.json Schema 的完整产品对象
 */
function inferProductFromCandidate(candidate, dataset, brandProfiles = null) {
  const profiles = brandProfiles || loadBrandProfiles();
  const {
    brandId,
    productName,
    productNameEn = '',
    aliases = [],
    isSeasonal = true,
    saleStatus = isSeasonal ? 'seasonal' : 'on_sale',
    officialMg = null,
    collectedAt = new Date().toISOString().slice(0, 10)
  } = candidate || {};

  const brandDoc = (dataset.brandDocs || []).find((b) => b.brandId === brandId);
  if (!brandDoc) {
    return { status: 'needs_review', reason: `未知品牌 ID: ${brandId}` };
  }

  const profile = profiles[brandId];
  if (!profile) {
    return { status: 'needs_review', reason: `品牌 ${brandId} 尚未配置自动杯型档案` };
  }

  const excl = isExcludedNonCaffeineItem(productName);
  if (excl.excluded) {
    return { status: 'excluded_no_caffeine', reason: excl.reason };
  }

  const dup = findExistingProductInBrand(brandDoc, productName);
  if (dup) {
    return { status: 'duplicate', existingProductId: dup.productId };
  }

  const cls = classifyDrinkPattern(productName, profile);
  if (!cls.confident) {
    return { status: 'needs_review', reason: cls.reason };
  }

  const baselineMap = buildBaselineMap(dataset.baselinesDoc);
  const allExistingProductIds = new Set();
  const allExistingVariantIds = new Set();
  for (const b of dataset.brandDocs || []) {
    for (const p of b.products || []) {
      allExistingProductIds.add(p.productId);
      for (const v of p.variants || []) {
        allExistingVariantIds.add(v.variantId);
      }
    }
  }

  const productId = makeStableProductSlug(brandId, productName, allExistingProductIds);
  const isExplicitDecaf = /低因|脱因|decaf/i.test(productName);
  const variants = [];

  for (const cup of profile.cups) {
    for (const temp of cls.temps) {
      const tempLabel = temp === 'iced' ? '冰' : temp === 'hot' ? '热' : temp === 'cold_brew' ? '冷萃' : '沙冰';
      const shots =
        cls.kind === 'americano' && cup.americanoShots
          ? cup.americanoShots
          : temp === 'iced' && cup.icedShots
            ? cup.icedShots
            : cup.shots || 2;

      let components = [];
      let beanOption = isExplicitDecaf ? '低因意式豆' : profile.defaultBean;
      let shotCount = null;
      let formulaParts = [];

      if (cls.kind === 'pure_matcha') {
        const grams = cup.teaScale && cup.teaScale > 1.15 ? 4 : 3;
        beanOption = '现调纯抹茶粉';
        components.push({ baselineId: 'matcha_powder_gram', quantity: grams, unit: 'g_matcha' });
        formulaParts.push(`${grams}g 纯抹茶粉`);
      } else if (cls.kind === 'cold_brew') {
        const netMl100 = Math.round(((cup.volumeMl || 360) * 0.6) / 10) / 10;
        beanOption = '低温慢萃单品/拼配豆';
        components.push({ baselineId: 'cold_brew_arabica_100ml', quantity: netMl100, unit: '100ml_cold_brew' });
        formulaParts.push(`约 ${Math.round(netMl100 * 100)}mL 去冰冷萃净液`);
      } else if (cls.kind === 'blended_coffee') {
        const srv = cup.teaScale || 1;
        beanOption = '咖啡冰沙基底';
        components.push({ baselineId: 'frappe_roast_coffee_base_serving', quantity: srv, unit: 'serving' });
        formulaParts.push(`${srv} 份咖啡冰沙基底`);
      } else if (cls.kind === 'ristretto_milk' || cls.kind === 'americano' || cls.kind === 'espresso_milk') {
        shotCount = shots;
        const baseId = isExplicitDecaf
          ? 'espresso_decaf_shot'
          : cls.kind === 'ristretto_milk'
            ? profile.ristrettoBaseline || 'espresso_ristretto_shot'
            : profile.espressoBaseline || 'espresso_standard_shot_arabica';
        components.push({ baselineId: baseId, quantity: shots, unit: 'shot' });
        formulaParts.push(`${shots} 份${isExplicitDecaf ? '低因' : cls.kind === 'ristretto_milk' ? '精萃' : '意式'}浓缩`);
      } else if (cls.kind === 'milk_tea') {
        const scale = cup.teaScale || 1;
        const teaBaseId = cls.isOolongOrBlackTea
          ? 'tea_fresh_milk_tea_oolong_dancong_cup'
          : 'tea_fresh_milk_tea_jasmine_green_cup';
        components.push({ baselineId: teaBaseId, quantity: scale, unit: 'serving' });
        formulaParts.push(`${scale} 标准份现萃${cls.isOolongOrBlackTea ? '乌龙/红茶' : '茉莉/绿茶'}浓茶底`);
      } else if (cls.kind === 'fruit_tea') {
        const scale = cup.teaScale || 1;
        components.push({ baselineId: 'tea_fruit_tea_light_base_cup', quantity: scale, unit: 'serving' });
        formulaParts.push(`${scale} 份鲜果茶轻萃茶底`);
      } else if (cls.kind === 'pure_tea') {
        const ml100 = Math.round(((cup.volumeMl || 500) * (temp === 'iced' ? 0.7 : 0.9)) / 10) / 10;
        components.push({ baselineId: 'tea_pure_brewed_100ml', quantity: ml100, unit: '100ml_tea' });
        formulaParts.push(`约 ${Math.round(ml100 * 100)}mL 原叶纯茶汤`);
      }

      // 叠加复合咖啡因配料（严格对齐校验门禁）
      if (cls.hasCocoa) {
        components.push({ baselineId: 'mocha_cocoa_sauce_serving', quantity: 1, unit: 'serving' });
        formulaParts.push('1 份摩卡可可配料');
      }
      if (cls.hasMatcha && cls.kind !== 'pure_matcha') {
        components.push({ baselineId: 'matcha_powder_gram', quantity: 2.5, unit: 'g_matcha' });
        formulaParts.push('2.5g 纯抹茶粉');
      }
      if (cls.hasTeaKw && (cls.kind === 'americano' || cls.kind === 'espresso_milk' || cls.kind === 'ristretto_milk')) {
        const teaAddon = cls.isOolongOrBlackTea ? 'tea_base_black_oolong_150ml' : 'tea_base_jasmine_green_150ml';
        components.push({ baselineId: teaAddon, quantity: 1, unit: 'serving' });
        formulaParts.push(`150mL ${cls.isOolongOrBlackTea ? '红茶/乌龙' : '茉莉/绿茶'}茶汤基底`);
      }

      const est = computeEstimatedFromRecipe({ components }, baselineMap);
      const useOfficial =
        officialMg !== null &&
        Number.isFinite(Number(officialMg)) &&
        Number(officialMg) > 0 &&
        profile.allowOfficial &&
        cup.id === profile.cups[0].id &&
        temp === cls.temps[0];

      let variantId = `${productId}_${cup.id}_${temp}`;
      if (allExistingVariantIds.has(variantId)) {
        variantId = `${variantId}_v2`;
      }
      allExistingVariantIds.add(variantId);

      variants.push({
        variantId,
        region: REGION_CN_MAINLAND,
        spec: {
          cupSize: cup.cupSize,
          volumeMl: cup.volumeMl,
          temperature: temp,
          beanOption,
          isDecaf: isExplicitDecaf,
          shotCount
        },
        caffeineMg: useOfficial ? Math.round(Number(officialMg)) : est.caffeineMg,
        caffeineRangeMg: useOfficial ? null : est.caffeineRangeMg,
        evidenceType: useOfficial ? 'official' : 'estimated',
        provenance: useOfficial
          ? {
              sourceId: profile.sourceId,
              applicableSpec: `${cup.cupSize} / ${tempLabel} / 官方营养公示参考值`,
              rawValue: Math.round(Number(officialMg)),
              rawUnit: 'mg/cup',
              conversionNote: `依据品牌中国大陆官方小程序/营养表公示单杯参考值录入（${Math.round(Number(officialMg))} mg）`,
              supplementaryLabRef: null,
              missingReason: null
            }
          : {
              sourceId: profile.sourceId,
              applicableSpec: `${cup.cupSize} / ${tempLabel} / ${beanOption}`,
              recipeBasis: {
                components,
                formulaText: `${brandDoc.brandName}「${productName}」（${cup.cupSize}·${tempLabel}）按 ${formulaParts.join(' + ')} 估算为 ${est.caffeineMg} mg（区间 ${est.caffeineRangeMg[0]}–${est.caffeineRangeMg[1]} mg）`
              },
              supplementaryLabRef: null,
              missingReason: null
            }
      });

      // 若该品牌支持切换 SOE 单品豆且当前为常规纯阿拉比卡浓缩黑咖/奶咖首杯型，额外提供 SOE 切换规格
      if (
        !isExplicitDecaf &&
        profile.soeBean &&
        (cls.kind === 'americano' || cls.kind === 'espresso_milk') &&
        cup.id === profile.cups[0].id
      ) {
        const soeComponents = components.map((c) =>
          c.baselineId === 'espresso_mocha_italia_shot'
            ? { ...c, baselineId: 'espresso_standard_shot_arabica' }
            : c
        );
        const soeEst = computeEstimatedFromRecipe({ components: soeComponents }, baselineMap);
        const soeVarId = `${productId}_${cup.id}_${temp}_soe`;
        allExistingVariantIds.add(soeVarId);
        variants.push({
          variantId: soeVarId,
          region: REGION_CN_MAINLAND,
          spec: {
            cupSize: cup.cupSize,
            volumeMl: cup.volumeMl,
            temperature: temp,
            beanOption: profile.soeBean,
            isDecaf: false,
            shotCount
          },
          caffeineMg: soeEst.caffeineMg,
          caffeineRangeMg: soeEst.caffeineRangeMg,
          evidenceType: 'estimated',
          provenance: {
            sourceId: profile.sourceId,
            applicableSpec: `${cup.cupSize} / ${tempLabel} / 切换${profile.soeBean}`,
            recipeBasis: {
              components: soeComponents,
              formulaText: `${cup.cupSize}${tempLabel}${productName}切换「${profile.soeBean}」（${soeEst.caffeineMg} mg，区间 ${soeEst.caffeineRangeMg[0]}–${soeEst.caffeineRangeMg[1]} mg）`
            },
            supplementaryLabRef: null,
            missingReason: null
          }
        });
      }
    }
  }

  const product = {
    productId,
    productName: String(productName).trim(),
    productNameEn: String(productNameEn || '').trim(),
    aliases: [...new Set([`${brandDoc.brandName.replace(/咖啡|的茶/g, '')}${productName}`, ...(aliases || [])])],
    category: cls.category,
    caffeineSources: cls.caffeineSources,
    isSeasonal: Boolean(isSeasonal),
    saleStatus,
    collectedAt,
    variants
  };

  return {
    status: 'inferred',
    confidence: 'high',
    product
  };
}

module.exports = {
  loadBrandProfiles,
  isExcludedNonCaffeineItem,
  findExistingProductInBrand,
  classifyDrinkPattern,
  inferProductFromCandidate
};
