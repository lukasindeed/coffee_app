/**
 * tests/catalog-quality.test.js
 * 咖啡与茶饮数据库质量、31 品牌全场景覆盖、科学校验门禁反例拦截与多维检索单元测试
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const COFFEE_CATALOG = require('../miniprogram/data/coffee-catalog');
const { REQUIRED_BRANDS, BRAND_GROUPS } = require('../data-source/schema');
const { loadDatasetFromDisk, validateDataset } = require('../scripts/data-validate');
const { generateCompletenessReport } = require('../scripts/data-report');
const {
  searchCatalogProducts,
  findVariantById,
  resolveVariantSelection
} = require('../miniprogram/core/catalog');

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

test('内置发布咖啡与茶饮库通过全部数据质量校验，完整覆盖 32 个品牌四大场景且数值覆盖率 >= 99%', () => {
  const dataset = loadDatasetFromDisk();
  const validation = validateDataset(dataset);
  assert.equal(validation.valid, true, `校验错误: ${validation.errors.join('; ')}`);

  assert.equal(COFFEE_CATALOG.brands.length, REQUIRED_BRANDS.length);
  assert.ok(COFFEE_CATALOG.products.length >= 250, '扩充后饮品数应不少于 250 款');

  const catalogBrandIds = new Set(COFFEE_CATALOG.brands.map((b) => b.brandId));
  for (const req of REQUIRED_BRANDS) {
    assert.ok(catalogBrandIds.has(req.brandId), `缺少品牌 ${req.brandName}`);
  }

  // 检查四大场景分组齐全
  assert.equal(COFFEE_CATALOG.brandGroups.length, Object.keys(BRAND_GROUPS).length);

  const report = generateCompletenessReport(dataset);
  assert.equal(report.brands.length, REQUIRED_BRANDS.length);
  assert.ok(report.totals.totalVariants >= 500, '扩充后规格总数应不少于 500 条');
  assert.ok(
    report.overallVariantValueCoveragePercent >= 99,
    `有效咖啡因数值覆盖率应 >= 99%，实际 ${report.overallVariantValueCoveragePercent}%`
  );

  for (const b of report.brands) {
    assert.ok(b.counts.verifiedProducts > 0);
    assert.ok(b.counts.totalVariants > 0);
    assert.ok(b.unverifiedMenuScope.length > 5, `${b.brandName} 必须说明未核实菜单范围`);
  }
});

test('校验器拦截违规数据：海外官网冒充大陆官方、mg/kg 缺样品质量直转、按杯量放大浓缩、低因归零、茶咖漏源、缺失值填0', () => {
  const baseDataset = loadDatasetFromDisk();

  // 1. 海外官网（starbucks.com）冒充中国大陆 official
  {
    const ds = clone(baseDataset);
    const sb = ds.brandDocs.find((b) => b.brandId === 'starbucks');
    sb.products[0].variants[0].evidenceType = 'official';
    sb.products[0].variants[0].provenance = {
      sourceId: 'src_luckin_official_web',
      sourceUrl: 'https://www.starbucks.com/menu/product/406/hot',
      applicableSpec: 'Grande',
      rawValue: 225,
      rawUnit: 'mg/cup'
    };
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('海外官网')));
  }

  // 2. mg/kg 检测值缺少对应饮品质量 sampleMassG 却直接当成每杯含量
  {
    const ds = clone(baseDataset);
    const manner = ds.brandDocs.find((b) => b.brandId === 'manner');
    manner.products[0].variants[0].evidenceType = 'tested';
    manner.products[0].variants[0].caffeineMg = 563;
    manner.products[0].variants[0].provenance = {
      sourceId: 'src_sz_consumer_council_2024',
      applicableSpec: '冰美式',
      rawValue: 563,
      rawUnit: 'mg/kg'
      // 故意不给 sampleMassG
    };
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('sampleMassG')));
  }

  // 3. 同一产品浓缩份数相同（2份），却按杯容量 473mL vs 592mL 放大咖啡因
  {
    const ds = clone(baseDataset);
    const sb = ds.brandDocs.find((b) => b.brandId === 'starbucks');
    const latte = sb.products.find((p) => p.productId === 'starbucks_latte');
    const venti = latte.variants.find((v) => v.variantId === 'starbucks_latte_venti_hot_classic_2shot');
    venti.caffeineMg = 188; // 违规按容量放大
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
  }

  // 4. 低因咖啡默认设为 0 mg
  {
    const ds = clone(baseDataset);
    const sb = ds.brandDocs.find((b) => b.brandId === 'starbucks');
    const decafVar = sb.products[0].variants.find((v) => v.spec.isDecaf);
    decafVar.caffeineMg = 0;
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('低因咖啡严禁默认设为 0')));
  }

  // 5. 含茶/抹茶/可可特调漏算非咖啡来源
  {
    const ds = clone(baseDataset);
    const lk = ds.brandDocs.find((b) => b.brandId === 'luckin');
    const mocha = lk.products.find((p) => p.productId === 'luckin_mocha');
    mocha.caffeineSources = ['espresso']; // 故意漏掉 cocoa
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('cocoa')));
  }

  // 6. 缺失值（missing）违规填 0 而非 null
  {
    const ds = clone(baseDataset);
    const sb = ds.brandDocs.find((b) => b.brandId === 'starbucks');
    const cb = sb.products.find((p) => p.productId === 'starbucks_cold_brew');
    cb.variants[0].evidenceType = 'missing';
    cb.variants[0].caffeineMg = 0;
    cb.variants[0].caffeineRangeMg = null;
    cb.variants[0].provenance = { missingReason: '测试缺失值违规填 0 拦截' };
    const res = validateDataset(ds);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('必须为 null')));
  }
});

test('咖啡与茶饮库检索：支持场景分组、细分品类、中英文、别名、拼音首字母与豆种过滤', () => {
  // 英文名检索
  const byEn = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'Flat White' });
  assert.ok(byEn.length >= 6, 'Flat White 应匹配多品牌馥芮白/澳瑞白/醇艺白/澳白');

  // 别名组合检索
  const byAlias = searchCatalogProducts(COFFEE_CATALOG, { keyword: '星爸爸 澳白' });
  assert.equal(byAlias.length, 1);
  assert.equal(byAlias[0].productId, 'starbucks_flat_white');

  // 拼音首字母检索（如 byjx -> 伯牙绝弦，wlml -> 万里木兰，xbynt -> 西班牙拿铁）
  const byPinyinBoya = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'byjx' });
  assert.ok(byPinyinBoya.some((p) => p.productId === 'chagee_boya_juexian'));

  const byPinyinMulan = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'wlml' });
  assert.ok(byPinyinMulan.some((p) => p.productId === 'chagee_wanli_mulan'));

  const byPinyinSpanish = searchCatalogProducts(COFFEE_CATALOG, { keyword: 'xbynt' });
  assert.ok(byPinyinSpanish.some((p) => p.productId === 'arabica_spanish_latte'));

  // 场景分组 + 品类联合筛选
  const freshTeaMilk = searchCatalogProducts(COFFEE_CATALOG, {
    brandGroup: 'fresh_tea',
    category: 'fresh_milk_tea'
  });
  assert.ok(freshTeaMilk.length >= 15);
  assert.ok(freshTeaMilk.every((p) => p.brandGroup === 'fresh_tea' && p.category === 'fresh_milk_tea'));

  // 豆种特征检索自动将匹配规格置为默认预览（如搜“瑞幸 低因”展示低因毫克数）
  const luckinDecaf = searchCatalogProducts(COFFEE_CATALOG, {
    brandId: 'luckin',
    keyword: '低因'
  });
  assert.ok(luckinDecaf.length >= 5);
  assert.equal(luckinDecaf[0].defaultVariant.isDecaf, true);
  assert.equal(luckinDecaf[0].defaultVariant.caffeineMg, 12);

  // 品牌 + 证据类型过滤
  const chageeOfficial = searchCatalogProducts(COFFEE_CATALOG, {
    brandId: 'chagee',
    evidenceType: 'official'
  });
  assert.ok(chageeOfficial.length >= 5);

  // 不存在的饮品返回空数组
  const noHit = searchCatalogProducts(COFFEE_CATALOG, { keyword: '不存在的火星特调XYZ999' });
  assert.equal(noHit.length, 0);

  // 多维规格切换：星巴克拿铁从 1份中杯 切换到 超大杯 Venti 仍为 2份 150mg（而非按容量放大）
  const sbLatte = COFFEE_CATALOG.products.find((p) => p.productId === 'starbucks_latte');
  const resolvedVenti = resolveVariantSelection(sbLatte, {
    cupSize: '超大杯 Venti',
    temperature: 'hot',
    beanOption: '经典浓缩烘焙'
  });
  assert.equal(resolvedVenti.selectedVariant.caffeineMg, 150);

  // 星巴克冷萃冰咖啡现已具备完整三杯型估算值
  const sbColdBrew = findVariantById(COFFEE_CATALOG, 'starbucks_cold_brew_grande_iced');
  assert.equal(sbColdBrew.variant.caffeineMg, 186);

  const exactFound = findVariantById(COFFEE_CATALOG, 'costa_vanilla_latte_massimo_hot_tested');
  assert.equal(exactFound.variant.caffeineMg, 363);
  assert.equal(exactFound.variant.evidenceType, 'tested');

  // Nespresso 奈斯派索 / 奈斯派所 / 浓遇咖啡 / 馥旋胶囊多别名与细分规格检索
  const byNaisipaisuoTypo = searchCatalogProducts(COFFEE_CATALOG, { keyword: '奈斯派所' });
  assert.equal(byNaisipaisuoTypo.length, 17, '搜「奈斯派所」应命中全部 17 款 Nespresso 胶囊系列');

  const byNaisipaisuo = searchCatalogProducts(COFFEE_CATALOG, { keyword: '奈斯派索 那不勒斯' });
  assert.equal(byNaisipaisuo.length, 1);
  assert.equal(byNaisipaisuo[0].defaultVariant.caffeineMg, 109);

  const byFuxuanDiavolitto = searchCatalogProducts(COFFEE_CATALOG, { keyword: '馥旋 Diavolitto' });
  assert.equal(byFuxuanDiavolitto.length, 1);
  assert.equal(byFuxuanDiavolitto[0].defaultVariant.caffeineMg, 150);

  // 星巴克臻选 / 星巴克甄选（同音字容错）/ Starbucks Reserve 检索与规格核验
  const byReserveTypo = searchCatalogProducts(COFFEE_CATALOG, { keyword: '星巴克甄选' });
  assert.equal(byReserveTypo.length, 13, '搜「星巴克甄选」应命中全部 13 款星巴克臻选饮品');
  assert.ok(byReserveTypo.every((p) => p.brandId === 'starbucks_reserve'));

  const byReserveBarrel = searchCatalogProducts(COFFEE_CATALOG, { keyword: '甄选 威士忌桶酿冷萃' });
  assert.equal(byReserveBarrel.length, 1);
  assert.equal(byReserveBarrel[0].productId, 'sbux_reserve_whiskey_barrel_cold_brew');
  assert.equal(byReserveBarrel[0].defaultVariant.caffeineMg, 136);

  const byReserveNitro = searchCatalogProducts(COFFEE_CATALOG, { keyword: '星巴克甄选 氮气冷萃' });
  assert.equal(byReserveNitro.length, 1);
  assert.equal(byReserveNitro[0].productId, 'sbux_reserve_nitro_cold_brew');
  assert.equal(byReserveNitro[0].defaultVariant.caffeineMg, 220);

  const byReservePourOver = searchCatalogProducts(COFFEE_CATALOG, { keyword: '甄选手冲' });
  assert.ok(byReservePourOver.length >= 1);
  assert.equal(byReservePourOver[0].productId, 'sbux_reserve_pour_over');
  assert.equal(byReservePourOver[0].defaultVariant.caffeineMg, 150);
});

test('模糊检索：忽略大小写/空格/标点/全角，容忍多打少打、错别字与无空格连打', () => {
  const ids = (kw) => searchCatalogProducts(COFFEE_CATALOG, { keyword: kw }).map((p) => p.productId);
  const top = (kw) => ids(kw)[0];

  // 大小写、多余空格、全角、拆字空格
  assert.ok(ids('FLAT  WHITE').length >= 6);
  assert.deepEqual(ids('flatwhite'), ids('Flat White'));
  assert.ok(ids(' B Y J X ').includes('chagee_boya_juexian'));
  assert.ok(ids('Ｍ　Ｓｔａｎｄ').length >= 10);
  assert.ok(ids('Mc Cafe').length >= 10);

  // 无空格品牌+饮品 / 品牌+规格+饮品 / 末尾多打“咖啡”
  assert.equal(top('瑞幸生椰拿铁'), 'luckin_coconut_latte');
  assert.equal(top('瑞幸超大杯生椰拿铁'), 'luckin_coconut_latte');
  assert.equal(top('生椰拿铁咖啡'), 'luckin_coconut_latte');
  assert.ok(ids('霸王伯牙').includes('chagee_boya_juexian'));
  assert.ok(ids('Manner澳白').length >= 1);
  assert.ok(ids('伯牙绝弦去冰三分糖').includes('chagee_boya_juexian'));

  // 错字 / 同音字 / 叠字 / 英文拼写
  assert.equal(top('瑞辛生椰拿铁'), 'luckin_coconut_latte');
  assert.equal(top('生椰拿铁铁'), 'luckin_coconut_latte');
  assert.ok(ids('馥瑞白').length >= 1);
  assert.ok(ids('cappucino').length >= 1);
  assert.ok(ids('amercano').length >= 1);

  // 跳字少打
  assert.ok(ids('水泥拿铁').length >= 1);

  // 仍应拦截无关词
  assert.equal(ids('不存在的火星特调XYZ999').length, 0);
});

test('热饮与冰饮规格均可自由切换全部咖啡豆选项，且全库任意规格维度点击零失效', () => {
  // 典型场景 1：瑞幸生椰拿铁在「热」与「冰」状态下均可在两种豆子间自由切换且保持冷热不变
  const coconutLatte = COFFEE_CATALOG.products.find((p) => p.productId === 'luckin_coconut_latte');
  const hotBlend = resolveVariantSelection(coconutLatte, {
    cupSize: '大杯',
    temperature: 'hot',
    beanOption: 'IIAC金奖拼配',
    changedDim: 'temperature'
  }).selectedVariant;
  assert.equal(hotBlend.temperature, 'hot');
  assert.equal(hotBlend.beanOption, 'IIAC金奖拼配');
  assert.equal(hotBlend.caffeineMg, 150);

  const hotDecaf = resolveVariantSelection(coconutLatte, {
    cupSize: hotBlend.cupSize,
    temperature: hotBlend.temperature,
    beanOption: '低因意式豆',
    changedDim: 'beanOption'
  }).selectedVariant;
  assert.equal(hotDecaf.temperature, 'hot');
  assert.equal(hotDecaf.beanOption, '低因意式豆');
  assert.equal(hotDecaf.caffeineMg, 12);

  const hotBackToBlend = resolveVariantSelection(coconutLatte, {
    cupSize: hotDecaf.cupSize,
    temperature: hotDecaf.temperature,
    beanOption: 'IIAC金奖拼配',
    changedDim: 'beanOption'
  }).selectedVariant;
  assert.equal(hotBackToBlend.temperature, 'hot');
  assert.equal(hotBackToBlend.beanOption, 'IIAC金奖拼配');

  // 典型场景 2：瑞幸标准美式在「热」状态下可自由切换拼配、SOE 与低因三种豆子
  const lkAmericano = COFFEE_CATALOG.products.find((p) => p.productId === 'luckin_standard_americano');
  for (const bean of ['IIAC金奖拼配', 'SOE耶加雪菲（小黑杯）', '低因意式豆']) {
    const picked = resolveVariantSelection(lkAmericano, {
      cupSize: '大杯',
      temperature: 'hot',
      beanOption: bean,
      changedDim: 'beanOption'
    }).selectedVariant;
    assert.equal(picked.temperature, 'hot');
    assert.equal(picked.beanOption, bean);
  }

  // 全库不变量：任意产品在任意规格下点击任一 杯型 / 冷热 / 豆种 芯片均立即生效，且现磨浓缩咖啡切豆不跳冷热
  for (const p of COFFEE_CATALOG.products) {
    const { options } = resolveVariantSelection(p, {});
    const isEspressoCoffee = (p.caffeineSources || []).every(
      (s) => s === 'espresso' || s === 'ristretto'
    );
    for (const v of p.variants) {
      for (const c of options.cupSizes) {
        const res = resolveVariantSelection(p, {
          cupSize: c,
          temperature: v.temperature,
          beanOption: v.beanOption,
          changedDim: 'cupSize'
        });
        assert.equal(res.selectedVariant.cupSize, c, `[${p.productId}] 点击杯型 ${c} 未生效`);
      }
      for (const t of options.temperatures) {
        const res = resolveVariantSelection(p, {
          cupSize: v.cupSize,
          temperature: t.value,
          beanOption: v.beanOption,
          changedDim: 'temperature'
        });
        assert.equal(res.selectedVariant.temperature, t.value, `[${p.productId}] 点击冷热 ${t.value} 未生效`);
      }
      for (const b of options.beanOptions) {
        const res = resolveVariantSelection(p, {
          cupSize: v.cupSize,
          temperature: v.temperature,
          beanOption: b,
          changedDim: 'beanOption'
        });
        assert.equal(res.selectedVariant.beanOption, b, `[${p.productId}] 点击豆种 ${b} 未生效`);
        if (isEspressoCoffee) {
          assert.equal(
            res.selectedVariant.temperature,
            v.temperature,
            `[${p.productId}] 在 ${v.temperature} 下切换豆种 ${b} 时冷热被意外重置`
          );
        }
      }
    }
  }
});
