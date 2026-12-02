/**
 * miniprogram/core/catalog.js
 * 咖啡与茶饮库检索、多维规格筛选（场景分组/品牌/品类/来源/拼音首字母）、快照生成纯函数模块
 */

'use strict';

const HOMOPHONE_REPLACEMENTS = [
  ['奥瑞白', '澳瑞白'],
  ['奥白', '澳白'],
  ['馥瑞', '馥芮'],
  ['富芮', '馥芮'],
  ['复芮', '馥芮'],
  ['生耶', '生椰'],
  ['那铁', '拿铁'],
  ['摩咔', '摩卡'],
  ['抹卡', '摩卡'],
  ['卡布其', '卡布奇'],
  ['卡步奇', '卡布奇'],
  ['玛其', '玛奇'],
  ['马奇朵', '玛奇朵'],
  ['玛奇多', '玛奇朵'],
  ['美氏', '美式'],
  ['冷翠', '冷萃'],
  ['鲜翠', '鲜萃'],
  ['闪翠', '闪萃'],
  ['精翠', '精萃'],
  ['伯芽', '伯牙'],
  ['博牙', '伯牙'],
  ['绝玄', '绝弦'],
  ['丝荣', '丝绒'],
  ['鸳阳', '鸳鸯'],
  ['焦唐', '焦糖'],
  ['瑞辛', '瑞幸'],
  ['瑞星', '瑞幸'],
  ['星巴客', '星巴克'],
  ['库笛', '库迪'],
  ['酷迪', '库迪'],
  ['喜荼', '喜茶'],
  ['蜜雪冰成', '蜜雪冰城'],
  ['茶佰道', '茶百道'],
  ['奈斯派所', '奈斯派索'],
  ['甄选', '臻选']
];

// 用户常随手输入但未必出现在标准品名中的定制词/后缀词（多打字容错）
const SOFT_MODIFIERS = [
  '不另外加糖',
  '少少冰',
  '少少糖',
  '少少甜',
  '正常冰',
  '标准冰',
  '标准糖',
  '正常糖',
  '三分糖',
  '五分糖',
  '七分糖',
  '超大杯',
  '标准杯',
  '去冰',
  '少冰',
  '多冰',
  '飞冰',
  '走冰',
  '温热',
  '常温',
  '微糖',
  '半糖',
  '少糖',
  '少甜',
  '多糖',
  '全糖',
  '无糖',
  '零糖',
  '代糖',
  '0糖',
  '大杯',
  '中杯',
  '小杯',
  '单杯',
  '双杯',
  '一杯',
  '饮品',
  '饮料',
  '咖啡',
  '奶茶',
  '茶饮',
  '现磨',
  'venti',
  'grande',
  'tall',
  'regular',
  'large',
  'medium',
  'small',
  'iced',
  'hot',
  '的',
  '杯',
  '份',
  '呀',
  '呢',
  '吧'
];

// 真实规格修饰词（剥离时若产品确实具备对应规格，可给予轻微同级优选加分）
const REAL_SPEC_MODIFIERS = new Set([
  '超大杯',
  '大杯',
  '中杯',
  '小杯',
  '标准杯',
  '常温',
  'venti',
  'grande',
  'tall',
  'iced',
  'hot'
]);

// 冻干/浓缩液/胶囊类产品常被用户搜“三顿半美式”“永璞拿铁”等冲调喝法词
const PREP_DRINK_WORDS = new Set([
  '美式',
  '冰美式',
  '热美式',
  '美式咖啡',
  '黑咖',
  '黑咖啡',
  '冰黑咖',
  '拿铁',
  '冰拿铁',
  '热拿铁',
  '拿铁咖啡',
  '奶咖',
  '冰咖',
  'americano',
  'latte'
]);

const OPPOSITE_PAIRS = [
  ['冰', '热'],
  ['大', '小'],
  ['大', '中'],
  ['黑', '白']
];

// 各家每月更新的 SOE 单一产地豆常见产区/豆种词（支持免改库直接路由到对应饮品的 SOE 规格）
const SOE_ORIGIN_TERMS = [
  '单一产地',
  '单品浓缩',
  '单品豆',
  '耶加雪菲',
  '埃塞俄比亚',
  '哥斯达黎加',
  '花香果酸',
  '云南保山',
  '危地马拉',
  '洪都拉斯',
  '哥伦比亚',
  '巴西单品',
  '小黑杯',
  '西达摩',
  '曼特宁',
  '肯尼亚',
  '巴拿马',
  '卢旺达',
  'geisha',
  '花魁',
  '瑰夏',
  '埃塞',
  '云南',
  '单品',
  'soe'
];

const SOE_QUICK_NOTE_TAGS = [
  '埃塞·花魁',
  '埃塞·耶加雪菲',
  '巴拿马·瑰夏',
  '哥伦比亚',
  '肯尼亚',
  '云南保山',
  '危地马拉',
  '柑橘花香调',
  '莓果酒香调'
];

// 首发新品「配方速算积木」（基于 EFSA / USDA 原料基准，支持浓缩基底单选 + 复合配料叠加）
const CUSTOM_RECIPE_BLOCKS = [
  { id: 'esp_1', group: 'coffee_base', label: '1份浓缩', mg: 75, range: [62, 88] },
  { id: 'esp_2', group: 'coffee_base', label: '2份浓缩', mg: 150, range: [124, 176] },
  { id: 'esp_3', group: 'coffee_base', label: '3份浓缩', mg: 225, range: [186, 264] },
  { id: 'rist_2', group: 'coffee_base', label: '2份精萃Ristretto', mg: 130, range: [108, 152] },
  { id: 'robusta_2', group: 'coffee_base', label: '2份罗布斯塔拼配', mg: 176, range: [150, 210] },
  { id: 'coldbrew_200', group: 'coffee_base', label: '冷萃净液200mL', mg: 124, range: [96, 156] },
  { id: 'pourover_15g', group: 'coffee_base', label: '手冲15g粉', mg: 150, range: [120, 180] },
  { id: 'decaf_2', group: 'coffee_base', label: '低因浓缩2份', mg: 12, range: [6, 24] },
  { id: 'tea_jasmine', group: 'addon', label: '+茉莉/绿茶底', mg: 35, range: [25, 50] },
  { id: 'tea_oolong', group: 'addon', label: '+红茶/乌龙茶底', mg: 42, range: [30, 58] },
  { id: 'cocoa_mocha', group: 'addon', label: '+摩卡可可酱', mg: 12, range: [8, 20] },
  { id: 'matcha_3g', group: 'addon', label: '+纯抹茶粉3g', mg: 90, range: [72, 108] },
  { id: 'milktea_green', group: 'tea_only', label: '轻乳茶·绿茶/茉莉', mg: 92, range: [72, 118] },
  { id: 'milktea_oolong', group: 'tea_only', label: '轻乳茶·乌龙/单丛', mg: 115, range: [88, 148] },
  { id: 'milktea_black', group: 'tea_only', label: '浓红茶/普洱奶茶', mg: 140, range: [105, 180] },
  { id: 'fruittea_base', group: 'tea_only', label: '鲜果茶轻茶底', mg: 42, range: [26, 62] }
];

function isSoeVariant(variant) {
  if (!variant || !variant.beanOption) return false;
  return /soe|单一产地|单品|小黑杯/i.test(String(variant.beanOption));
}

function foldText(str) {
  let s = String(str || '');
  if (!s) return '';
  // 仅在含全角/重音符等扩展字符时执行 NFKD 分解，大幅加速热路径
  if (/[^\u0000-\u007f\u4e00-\u9fa5]/.test(s)) {
    s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }
  s = s.toLowerCase();
  if (/[\u4e00-\u9fa5]/.test(s)) {
    for (let i = 0; i < HOMOPHONE_REPLACEMENTS.length; i += 1) {
      const [from, to] = HOMOPHONE_REPLACEMENTS[i];
      if (s.includes(from)) {
        s = s.split(from).join(to);
      }
    }
  }
  return s;
}

function normalizeToken(str, keepSymbols = false) {
  const folded = foldText(str);
  return keepSymbols
    ? folded.replace(/[^a-z0-9\u4e00-\u9fa5+%]+/g, '')
    : folded.replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

function isPureAscii(str) {
  return /^[a-z0-9]+$/.test(str);
}

function isPureCjk(str) {
  return /^[\u4e00-\u9fa5]+$/.test(str);
}

function dedupeAdjacentChars(str) {
  return String(str || '').replace(/(.)\1+/g, '$1');
}

function extractLatinWords(str) {
  return foldText(str)
    .replace(/['’`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

/**
 * 解析搜索词：兼容大小写、全半角、重音符、多余空格、无空格中英混排、单字拆空格（如 "b y j x" / "生 椰"）
 */
function parseSearchQuery(rawKeyword) {
  const folded = foldText(rawKeyword);
  const keepSymbols = /[%+]/.test(folded);
  const compact = normalizeToken(folded, keepSymbols);
  if (!compact) {
    return { empty: true, compact: '', tokens: [], keepSymbols, rawFolded: folded };
  }

  const rawParts = folded
    .replace(/['’`]/g, '')
    .split(/[\s,.;:!?/\\|·•\-_"“”()（）【】[\]「」《》~&]+/)
    .map((p) => normalizeToken(p, keepSymbols))
    .filter(Boolean);

  // 合并用户多打空格拆散的单字符序列（如 "b y j x" -> "byjx"，"生 椰 拿 铁" -> "生椰拿铁"，"peet s" -> "peets"）
  const mergedSingletons = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const cur = rawParts[i];
    const prev = mergedSingletons[mergedSingletons.length - 1];
    if (
      prev &&
      cur.length === 1 &&
      ((isPureAscii(prev) && cur === 's') ||
        (isPureAscii(prev) && isPureAscii(cur) && (prev.length === 1 || rawParts[i - 1].length === 1)) ||
        (isPureCjk(prev) && isPureCjk(cur) && (prev.length === 1 || rawParts[i - 1].length === 1)))
    ) {
      mergedSingletons[mergedSingletons.length - 1] = prev + cur;
    } else {
      mergedSingletons.push(cur);
    }
  }

  // 在无空格中英混排边界切分，如 "Manner澳白" -> ["manner", "澳白"]，"nespresso那不勒斯" -> ["nespresso", "那不勒斯"]
  const tokens = [];
  for (const chunk of mergedSingletons) {
    const sub = chunk.match(/[a-z]{2,}|[\u4e00-\u9fa5]+|[a-z0-9+%]+/g) || [chunk];
    if (sub.length > 1 && sub.every((s) => isPureAscii(s) || isPureCjk(s))) {
      for (const s of sub) {
        if (s) tokens.push(s);
      }
    } else {
      tokens.push(chunk);
    }
  }

  return {
    empty: false,
    compact,
    tokens: tokens.length > 0 ? tokens : [compact],
    keepSymbols,
    rawFolded: folded
  };
}

/**
 * 带阈值的 Damerau-Levenshtein 编辑距离（覆盖多打字、漏字、错字与相邻字母颠倒）
 */
function damerauLevenshtein(a, b, maxDist = 2) {
  const la = a.length;
  const lb = b.length;
  if (a === b) return 0;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb <= maxDist ? lb : maxDist + 1;
  if (lb === 0) return la <= maxDist ? la : maxDist + 1;

  const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0][j] = j;

  for (let i = 1; i <= la; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[la][lb];
}

function hasOppositeConflict(a, b) {
  for (let i = 0; i < OPPOSITE_PAIRS.length; i += 1) {
    const [x, y] = OPPOSITE_PAIRS[i];
    if ((a.includes(x) && !a.includes(y) && b.includes(y) && !b.includes(x)) ||
        (a.includes(y) && !a.includes(x) && b.includes(x) && !b.includes(y))) {
      return true;
    }
  }
  return false;
}

/**
 * 顺序子序列匹配（覆盖跳字/少打字，如“水泥拿铁”->“水泥芝士拿铁”，“农夫炭仌”->“农夫山泉炭仌无糖黑咖”，“bjx”->“byjx”）
 */
function matchSubsequence(query, target) {
  if (!query || !target || query.length > target.length) return false;
  let qi = 0;
  let firstHit = -1;
  let lastHit = -1;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (target[ti] === query[qi]) {
      if (firstHit === -1) firstHit = ti;
      lastHit = ti;
      qi += 1;
    }
  }
  if (qi < query.length) return false;
  const span = lastHit - firstHit + 1;
  const gaps = span - query.length;
  if (query.length === 2) {
    return gaps <= 2;
  }
  return query.length / span >= 0.45;
}

function buildProductSearchEntry(product, brand, keepSymbols) {
  const norm = (s) => normalizeToken(s, keepSymbols);

  const prodName = norm(product.productName);
  const prodNameEn = norm(product.productNameEn);
  const prodSubParts = String(product.productName || '')
    .split(/[/·•（()）]+/)
    .map(norm)
    .filter((s) => s.length >= 2);
  const prodAliases = (product.aliases || []).map(norm).filter(Boolean);
  const prodPrimaryList = [...new Set([prodName, ...prodSubParts, ...prodAliases, prodNameEn].filter(Boolean))];

  const prodEnWords = [
    ...new Set([
      ...extractLatinWords(product.productNameEn),
      ...(product.aliases || []).flatMap(extractLatinWords)
    ])
  ];

  const prodInitials = (product.searchInitials || '')
    .split('|')
    .map(norm)
    .filter(Boolean);

  const rawBrandList = [
    product.brandName,
    brand && brand.brandNameEn,
    brand && brand.brandGroupLabel,
    ...((brand && brand.aliases) || []),
    ...String(product.brandName || '').split(/[/·•（()）\s]+/)
  ];

  // 自动提取常见后缀裁剪后的品牌简称（如“霸王茶姬”->“霸王”、“蜜雪冰城”->“蜜雪”、“奈雪的茶”->“奈雪”）
  const derivedBrandStems = [];
  for (const rawB of [product.brandName, ...((brand && brand.aliases) || [])]) {
    const cleanedB = norm(rawB);
    if (isPureCjk(cleanedB) && cleanedB.length >= 3) {
      const stripped = cleanedB.replace(/(咖啡|的茶|茶姬|冰城|茶饮|中国)$/, '');
      if (stripped.length >= 2 && stripped !== cleanedB) {
        derivedBrandStems.push(stripped);
      }
    }
  }

  const brandTerms = [
    ...new Set([...rawBrandList.map(norm), ...derivedBrandStems].filter(Boolean))
  ].sort((a, b) => b.length - a.length);

  const brandNameEnWords = [
    ...new Set([
      ...extractLatinWords(product.brandName),
      ...extractLatinWords(brand && brand.brandNameEn)
    ])
  ];

  const brandEnWords = [
    ...new Set([
      ...brandNameEnWords,
      ...(((brand && brand.aliases) || []).flatMap(extractLatinWords))
    ])
  ];

  const brandInitials = [];
  for (const bt of brandTerms) {
    if (/^[a-z0-9]{2,6}$/.test(bt) && !brandNameEnWords.includes(bt)) {
      brandInitials.push(bt);
      if (bt.length === 4 && /(kf|dc|cj|bc)$/.test(bt)) {
        brandInitials.push(bt.slice(0, 2));
      }
    }
  }

  const primaryInitial = prodInitials[0] || '';
  const compositePrimaryInitials = [];
  const compositeInitials = [];
  for (const bi of brandInitials) {
    if (primaryInitial) {
      compositePrimaryInitials.push(bi + primaryInitial);
    }
    for (const pi of prodInitials) {
      compositeInitials.push(bi + pi);
    }
  }

  const variants = product.variants || [];
  const hasDecaf = variants.some((v) => v.isDecaf);
  const hasSoeVariant = variants.some(isSoeVariant);
  const specTerms = [
    ...new Set([
      norm(product.categoryLabel),
      ...variants.map((v) => norm(v.cupSize)),
      ...variants.map((v) => norm(v.temperatureLabel)),
      ...variants.map((v) => norm(v.temperature)),
      ...variants.map((v) => norm(v.beanOption)),
      ...(hasDecaf ? ['低因', '脱因', 'decaf'] : []),
      ...(hasSoeVariant ? SOE_ORIGIN_TERMS : [])
    ].filter(Boolean))
  ];

  const specEnWords = [
    ...new Set(
      variants.flatMap((v) => [
        ...extractLatinWords(v.cupSize),
        ...extractLatinWords(v.beanOption),
        ...extractLatinWords(v.temperature)
      ])
    )
  ];

  const brandMain = norm(product.brandName);
  const compositeNames = [
    ...new Set([
      brandMain + prodName,
      ...derivedBrandStems.slice(0, 2).map((s) => s + prodName)
    ].filter(Boolean))
  ];

  const productAndSpecCorpus = [...prodPrimaryList, ...specTerms].join('|');
  const isInstantOrBaseCoffee =
    ['rtd_instant', 'capsule', 'pour_over'].includes(product.category) &&
    (product.caffeineSources || []).some((s) =>
      ['instant_coffee', 'espresso', 'ristretto', 'drip_coffee', 'cold_brew', 'rtd_extract'].includes(s)
    );

  return {
    product,
    prodName,
    prodNameEn,
    prodPrimaryList,
    prodEnWords,
    primaryInitial,
    prodInitials,
    brandMain,
    brandTerms,
    brandEnWords,
    compositePrimaryInitials,
    compositeInitials,
    compositeNames,
    specTerms,
    specEnWords,
    productAndSpecCorpus,
    isInstantOrBaseCoffee,
    hasSoeVariant
  };
}

const PRODUCT_ENTRY_CACHE = new WeakMap();

function getCachedProductSearchEntry(product, brand, keepSymbols) {
  const prodNameRaw = product.productName || '';
  const brandNameRaw = (brand && brand.brandName) || product.brandName || '';
  let record = PRODUCT_ENTRY_CACHE.get(product);
  if (!record || record.prodNameRaw !== prodNameRaw || record.brandNameRaw !== brandNameRaw) {
    record = {
      prodNameRaw,
      brandNameRaw,
      normal: null,
      symbol: null
    };
    PRODUCT_ENTRY_CACHE.set(product, record);
  }
  if (keepSymbols) {
    if (!record.symbol) {
      record.symbol = buildProductSearchEntry(product, brand, true);
    }
    return record.symbol;
  }
  if (!record.normal) {
    record.normal = buildProductSearchEntry(product, brand, false);
  }
  return record.normal;
}

/**
 * 评估核心词片段（不含品牌前缀）对产品名/别名/首字母/规格的直接与模糊匹配得分
 */
function scoreCoreFragment(entry, frag) {
  if (!frag || frag === '%' || frag === '+') return 0;

  // 1. 精确与子串匹配（最高优先级）
  if (entry.prodName === frag) return 185;
  if (entry.compositePrimaryInitials.includes(frag)) return 172;
  if (entry.prodPrimaryList.includes(frag)) return 168;
  if (entry.primaryInitial && entry.primaryInitial === frag) return 162;
  if (entry.prodInitials.includes(frag)) return 155;
  if (entry.compositeInitials.includes(frag)) return 158;
  if (entry.prodEnWords.includes(frag)) return 152;

  if (entry.prodName.startsWith(frag)) return 142;
  if (entry.prodName.includes(frag)) return 132;
  if (isPureAscii(frag) && frag.length >= 3 && entry.prodEnWords.some((w) => w.startsWith(frag))) {
    return 126;
  }
  if (!isPureAscii(frag) && entry.prodPrimaryList.some((p) => p.includes(frag))) return 122;
  if (isPureAscii(frag) && frag.length >= 4 && entry.prodPrimaryList.some((p) => p.includes(frag))) {
    return 118;
  }
  if (isPureAscii(frag) && frag.length >= 2) {
    if (entry.primaryInitial && entry.primaryInitial.includes(frag)) return 104;
    if (entry.prodInitials.some((ini) => ini.includes(frag))) return 88;
  }
  if (entry.specTerms.some((s) => s === frag)) return 94;
  if (frag.length >= 2 && entry.specTerms.some((s) => s.includes(frag))) return 84;
  if (!isPureAscii(frag) && entry.specTerms.some((s) => s.includes(frag))) return 84;

  // 2. 中文叠字手滑去重容错（如“生椰拿铁铁”->“生椰拿铁”）
  if (isPureCjk(frag) && frag.length >= 3) {
    const deduped = dedupeAdjacentChars(frag);
    if (deduped !== frag && deduped.length >= 2) {
      if (entry.prodPrimaryList.some((p) => p.includes(deduped))) return 108;
    }
  }

  // 3. 顺序跳字子序列匹配（如“水泥拿铁”->“水泥芝士拿铁”，“bjx”->“byjx”）
  if (isPureCjk(frag) && frag.length >= 2 && !hasOppositeConflict(frag, entry.prodName)) {
    if (entry.prodPrimaryList.some((p) => matchSubsequence(frag, p))) {
      return frag.length >= 3 ? 90 : 76;
    }
  }
  if (isPureAscii(frag) && frag.length >= 3) {
    if (
      entry.primaryInitial &&
      frag.length < entry.primaryInitial.length &&
      frag.length / entry.primaryInitial.length >= 0.6 &&
      frag[0] === entry.primaryInitial[0] &&
      matchSubsequence(frag, entry.primaryInitial)
    ) {
      return 98;
    }
    for (const ini of entry.prodInitials) {
      if (
        frag.length < ini.length &&
        frag.length / ini.length >= 0.6 &&
        frag[0] === ini[0] &&
        matchSubsequence(frag, ini)
      ) {
        return 82;
      }
    }
  }

  // 4. 英文拼写容错（漏字母/多字母/字母颠倒，如 cappucino / amercano / lattee / latet / ybjx）
  if (isPureAscii(frag) && frag.length >= 4) {
    const maxDist = frag.length >= 7 ? 2 : 1;
    for (const word of entry.prodEnWords) {
      if (word.length < 3) continue;
      if (damerauLevenshtein(frag, word, maxDist) <= maxDist) {
        return 80;
      }
      if (frag.length >= 5 && word.length > frag.length) {
        const prefix = word.slice(0, frag.length);
        if (damerauLevenshtein(frag, prefix, 1) <= 1) {
          return 72;
        }
      }
    }
    for (const ini of entry.prodInitials) {
      if (ini.length >= 3 && damerauLevenshtein(frag, ini, maxDist) <= maxDist) {
        return 76;
      }
    }
    for (const sw of entry.specEnWords) {
      if (sw.length >= 3 && damerauLevenshtein(frag, sw, maxDist) <= maxDist) {
        return 70;
      }
    }
  }

  // 5. 中文近似拼写与多字片段覆盖（如 3 字以上错一字，或长短语乱序/多打后缀如“黑糖宝藏茶”、“生椰拿铁好喝”）
  if (isPureCjk(frag) && frag.length >= 3) {
    for (const cand of entry.prodPrimaryList) {
      if (!isPureCjk(cand) || cand.length < 3) continue;
      if (hasOppositeConflict(frag, cand)) continue;
      if (damerauLevenshtein(frag, cand, 1) <= 1) {
        let shared = 0;
        for (const ch of new Set(frag)) {
          if (cand.includes(ch)) shared += 1;
        }
        if (shared >= 2) return 74;
      }
    }
  }

  if (isPureCjk(frag) && frag.length >= 4) {
    const totalBigrams = frag.length - 1;
    let hitBigrams = 0;
    for (let i = 0; i < totalBigrams; i += 1) {
      const bg = frag.slice(i, i + 2);
      if (entry.productAndSpecCorpus.includes(bg)) {
        hitBigrams += 1;
      }
    }
    if (hitBigrams >= 2 && hitBigrams / totalBigrams >= 0.6) {
      return 68;
    }
  }

  return 0;
}

/**
 * 评估品牌匹配得分
 */
function scoreBrandFragment(entry, frag) {
  if (!frag || frag === '+') return 0;
  if (entry.brandMain === frag) return 96;
  if (entry.brandTerms.includes(frag)) return 90;
  if (entry.brandEnWords.includes(frag)) return 88;
  if (isPureAscii(frag) && frag.length >= 4 && entry.brandEnWords.some((bw) => bw.startsWith(frag))) {
    return 83;
  }
  if (frag.length >= 2 && entry.brandTerms.some((b) => b.includes(frag))) return 72;

  if (isPureCjk(frag) && frag.length >= 3) {
    const deduped = dedupeAdjacentChars(frag);
    if (deduped !== frag && deduped.length >= 2 && entry.brandTerms.some((b) => b.includes(deduped))) {
      return 68;
    }
  }

  if (isPureAscii(frag) && frag.length >= 4) {
    const maxDist = frag.length >= 7 ? 2 : 1;
    for (const bw of entry.brandEnWords) {
      if (bw.length >= 3 && damerauLevenshtein(frag, bw, maxDist) <= maxDist) {
        return 64;
      }
    }
  }

  if (isPureCjk(frag) && frag.length >= 3) {
    for (const bt of entry.brandTerms) {
      if (isPureCjk(bt) && bt.length >= 3 && damerauLevenshtein(frag, bt, 1) <= 1) {
        let shared = 0;
        for (const ch of new Set(frag)) {
          if (bt.includes(ch)) shared += 1;
        }
        if (shared >= 2) return 60;
      }
    }
  }

  return 0;
}

/**
 * 剥离常见修饰词/定制词/泛词（如“大杯”“冰”“去冰”“三分糖”“咖啡”），同时记录是否命中真实规格加分
 */
function peelModifiers(entry, str) {
  let rem = str;
  let specBonus = 0;
  let peeledAny = false;
  let guard = 0;

  while (rem.length > 0 && guard < 8) {
    guard += 1;
    let changed = false;
    for (let i = 0; i < SOFT_MODIFIERS.length; i += 1) {
      const mod = SOFT_MODIFIERS[i];
      if (rem === mod) break; // 保留最后一个核心词不清空
      if (rem.startsWith(mod)) {
        if (
          (REAL_SPEC_MODIFIERS.has(mod) || mod === '冰' || mod === '热') &&
          entry.specTerms.some((s) => s.includes(mod))
        ) {
          specBonus += 4;
        }
        rem = rem.slice(mod.length);
        peeledAny = true;
        changed = true;
        break;
      }
      if (rem.endsWith(mod)) {
        if (
          (REAL_SPEC_MODIFIERS.has(mod) || mod === '冰' || mod === '热') &&
          entry.specTerms.some((s) => s.includes(mod))
        ) {
          specBonus += 4;
        }
        rem = rem.slice(0, rem.length - mod.length);
        peeledAny = true;
        changed = true;
        break;
      }
    }
    // 支持剥离 SOE 单一产地产区前缀/后缀词（如“花魁拿铁”->“拿铁”、“瑰夏美式”->“美式”），仅对具备 SOE 规格的产品生效并奖励规格分
    if (!changed && entry.hasSoeVariant) {
      for (let j = 0; j < SOE_ORIGIN_TERMS.length; j += 1) {
        const soeMod = SOE_ORIGIN_TERMS[j];
        if (rem === soeMod) break;
        if (rem.startsWith(soeMod) && rem.length > soeMod.length) {
          specBonus += 8;
          rem = rem.slice(soeMod.length);
          peeledAny = true;
          changed = true;
          break;
        }
        if (rem.endsWith(soeMod) && rem.length > soeMod.length) {
          specBonus += 8;
          rem = rem.slice(0, rem.length - soeMod.length);
          peeledAny = true;
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }

  return { rem, specBonus: Math.min(specBonus, 10), peeledAny };
}

/**
 * 评估单个词元或整句紧凑串（支持无空格“品牌+规格+饮品+后缀”自动拆解与跨字段子序列）
 */
function scoreTermAgainstEntry(entry, term, allowCompositeSubseq = false) {
  if (!term) return 0;

  let best = 0;

  // A. 直接匹配产品/规格 或 品牌
  const directCore = scoreCoreFragment(entry, term);
  if (directCore > best) best = directCore;

  // 若整词同时出现在产品名与品牌名（如集合品牌下的“隅田川”“东方树叶”“罗森”），由于 directCore 更高自然排在前面
  const directBrand = scoreBrandFragment(entry, term);
  if (directBrand > best) best = directBrand;

  // B. 剥离杯型/冷热/甜度/“咖啡”等修饰词后再匹配（如“生椰拿铁咖啡”“大杯冰生椰拿铁”“伯牙绝弦去冰三分糖”）
  const peeledDirect = peelModifiers(entry, term);
  if (peeledDirect.peeledAny && peeledDirect.rem) {
    const coreAfterPeel = scoreCoreFragment(entry, peeledDirect.rem);
    if (coreAfterPeel > 0) {
      const candidateScore = coreAfterPeel + peeledDirect.specBonus - 6;
      if (candidateScore > best) best = candidateScore;
    }
    const brandAfterPeel = scoreBrandFragment(entry, peeledDirect.rem);
    if (brandAfterPeel > 0) {
      const candidateScore = brandAfterPeel + peeledDirect.specBonus - 6;
      if (candidateScore > best) best = candidateScore;
    }
  }

  // C. 无空格“品牌 + 饮品/规格”复合拆解（如“瑞幸生椰拿铁”“星巴克大杯冰美式”“霸王伯牙”“bwbyjx”“三顿半美式”）
  for (const bt of entry.brandTerms) {
    if (bt.length < 2 && bt !== '%') continue;
    if (bt.length >= term.length) continue;

    let rest = '';
    if (term.startsWith(bt)) {
      rest = term.slice(bt.length);
    } else if (term.endsWith(bt)) {
      rest = term.slice(0, term.length - bt.length);
    } else {
      continue;
    }

    const restCore = scoreCoreFragment(entry, rest);
    if (restCore > 0) {
      const combined = 80 + restCore;
      if (combined > best) best = combined;
    }

    const peeledRest = peelModifiers(entry, rest);
    if (peeledRest.peeledAny) {
      if (!peeledRest.rem) {
        const combined = 82 + peeledRest.specBonus;
        if (combined > best) best = combined;
      } else {
        const peeledCore = scoreCoreFragment(entry, peeledRest.rem);
        if (peeledCore > 0) {
          const combined = 76 + peeledCore + peeledRest.specBonus;
          if (combined > best) best = combined;
        } else if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(peeledRest.rem)) {
          const prepScore = (entry.prodName.includes(bt) ? 125 : 95) + peeledRest.specBonus;
          if (prepScore > best) best = prepScore;
        }
      }
    }

    if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(rest)) {
      const prepScore = entry.prodName.includes(bt) ? 125 : 95;
      if (prepScore > best) best = prepScore;
    }
  }

  // D. 整句跨“品牌+品名”顺序跳字子序列与首字母复合子序列（如“农夫炭仌”“rxsy”“bwby”）
  if (allowCompositeSubseq && best === 0) {
    if (isPureCjk(term) && term.length >= 3) {
      for (const comp of entry.compositeNames) {
        if (!hasOppositeConflict(term, comp) && matchSubsequence(term, comp)) {
          // 确保不仅是品牌部分命中：除去品牌字后至少命中 1 个产品核心字
          const nonBrandHits = [...term].filter((ch) => entry.prodName.includes(ch)).length;
          if (nonBrandHits >= 1) {
            best = Math.max(best, 84);
            break;
          }
        }
      }
    }
    if (isPureAscii(term) && term.length >= 4) {
      for (const cIni of entry.compositeInitials) {
        if (term.length <= cIni.length && term[0] === cIni[0] && matchSubsequence(term, cIni)) {
          best = Math.max(best, 80);
          break;
        }
      }
    }
  }

  return best;
}

const SOFT_MODIFIER_SET = new Set(SOFT_MODIFIERS);

/**
 * 计算产品对完整查询的综合匹配分（0 表示不命中，分值越高相关度越强）
 */
function scoreProductAgainstQuery(entry, parsedQuery) {
  if (parsedQuery.empty) return 1;

  // 路径 1：去空格紧凑整体匹配（解决多打空格如 "Mc Cafe"、"M  Stand"、"生 椰 拿 铁" 及无空格复合词）
  let bestScore = scoreTermAgainstEntry(entry, parsedQuery.compact, true);

  // 路径 2：多词分词联合匹配（解决组合检索如 "星爸爸 澳白"、"霸王 byjx"、"伯牙绝弦 去冰 三分糖"）
  if (parsedQuery.tokens.length >= 2) {
    let sumScore = 0;
    let substantiveMatched = 0;
    let brandHit = false;
    let prepPending = 0;
    let allValid = true;

    for (const tok of parsedQuery.tokens) {
      const tokScore = scoreTermAgainstEntry(entry, tok, false);
      if (tokScore > 0) {
        sumScore += tokScore;
        substantiveMatched += 1;
        if (scoreBrandFragment(entry, tok) > 0) brandHit = true;
      } else if (entry.isInstantOrBaseCoffee && PREP_DRINK_WORDS.has(tok)) {
        prepPending += 1;
      } else if (SOFT_MODIFIER_SET.has(tok)) {
        sumScore -= 4;
      } else {
        allValid = false;
        break;
      }
    }

    if (allValid && prepPending > 0 && !brandHit && substantiveMatched === 0) {
      allValid = false;
    }

    if (allValid && substantiveMatched > 0) {
      const avg = sumScore / parsedQuery.tokens.length + Math.min(substantiveMatched * 18, 54);
      if (avg > bestScore) bestScore = avg;
    }
  }

  return bestScore > 0 ? bestScore : 0;
}

/**
 * 根据用户搜索词中的豆种/低因/杯型/冷热线索，智能优选列表默认展示规格
 */
function pickPreferredVariant(prod, filteredVariants, parsedQuery) {
  if (!filteredVariants || filteredVariants.length === 0) return null;
  if (parsedQuery.empty) return filteredVariants[0];

  const q = parsedQuery.compact;
  const prodNorm = normalizeToken(prod.productName, parsedQuery.keepSymbols);
  // 若搜索词本身完全等于标准品名（不含额外规格词），保持默认首推规格不变
  if (q === prodNorm) {
    return filteredVariants[0];
  }

  const wantsDecaf = /(低因|脱因|decaf)/.test(q);
  const wantsSoe = SOE_ORIGIN_TERMS.some((term) => q.includes(term));
  const wantsIced = /(少冰|去冰|多冰|正常冰|标准冰|iced)/.test(q) || (q.includes('冰') && !prodNorm.includes('冰'));
  const wantsHot = /(温热|hot)/.test(q) || (q.includes('热') && !prodNorm.includes('热'));
  const wantsSuperLarge = /(超大杯|venti)/.test(q);
  const wantsLarge = !wantsSuperLarge && /(大杯|grande|16oz)/.test(q);
  const wantsMedium = /(中杯|tall|12oz)/.test(q);
  const wantsSmall = /(小杯|short|8oz)/.test(q);

  let bestVar = filteredVariants[0];
  let bestVarScore = 0;

  for (const v of filteredVariants) {
    let s = 0;
    const beanNorm = normalizeToken(v.beanOption, parsedQuery.keepSymbols);
    const cupNorm = normalizeToken(v.cupSize, parsedQuery.keepSymbols);

    if (wantsDecaf && v.isDecaf) s += 45;
    if (wantsSoe && isSoeVariant(v)) s += 40;
    for (const tok of parsedQuery.tokens) {
      if (tok.length >= 2 && !prodNorm.includes(tok) && beanNorm.includes(tok)) {
        s += 32;
      }
    }
    if (q.length >= 2 && !prodNorm.includes(q) && beanNorm.includes(q)) {
      s += 32;
    }
    if (wantsSuperLarge && (cupNorm.includes('超大杯') || cupNorm.includes('venti'))) s += 24;
    if (wantsLarge && (cupNorm.includes('大杯') && !cupNorm.includes('超大杯'))) s += 24;
    if (wantsMedium && (cupNorm.includes('中杯') || cupNorm.includes('tall'))) s += 24;
    if (wantsSmall && (cupNorm.includes('小杯') || cupNorm.includes('8oz'))) s += 24;
    if (wantsIced && v.temperature === 'iced') s += 16;
    if (wantsHot && v.temperature === 'hot') s += 16;

    if (s > bestVarScore) {
      bestVarScore = s;
      bestVar = v;
    }
  }

  return bestVar;
}

/**
 * 判断产品是否命中搜索关键词（支持大小写/空格/标点全忽略、同音字纠错、无空格连打、跳字子序列、拼写编辑距离容错）
 */
function matchesKeyword(product, brandMap, rawKeyword) {
  const parsed = parseSearchQuery(rawKeyword);
  if (parsed.empty) return true;
  const brand = brandMap.get(product.brandId);
  const entry = getCachedProductSearchEntry(product, brand, parsed.keepSymbols);
  return scoreProductAgainstQuery(entry, parsed) > 0;
}

/**
 * 搜索与筛选饮品列表
 */
function searchCatalogProducts(catalog, filters = {}) {
  const {
    brandGroup = 'all',
    brandId = 'all',
    category = 'all',
    keyword = '',
    evidenceType = 'all',
    favoritesOnly = false,
    favoriteVariantIds = []
  } = filters;

  const favSet = new Set(favoriteVariantIds || []);
  const brandMap = new Map((catalog.brands || []).map((b) => [b.brandId, b]));
  const parsedQuery = parseSearchQuery(keyword);

  let matched = [];
  let maxRawScore = 0;
  const list = catalog.products || [];
  for (let idx = 0; idx < list.length; idx += 1) {
    const prod = list[idx];
    const brand = brandMap.get(prod.brandId);
    const prodGroup = prod.brandGroup || (brand && brand.brandGroup) || 'chain_coffee';
    if (brandGroup && brandGroup !== 'all' && prodGroup !== brandGroup) {
      continue;
    }
    if (brandId && brandId !== 'all' && prod.brandId !== brandId) {
      continue;
    }
    if (category && category !== 'all' && prod.category !== category) {
      continue;
    }

    let matchScore = 1;
    if (!parsedQuery.empty) {
      const entry = getCachedProductSearchEntry(prod, brand, parsedQuery.keepSymbols);
      matchScore = scoreProductAgainstQuery(entry, parsedQuery);
      if (matchScore <= 0) {
        continue;
      }
      if (matchScore > maxRawScore) {
        maxRawScore = matchScore;
      }
    }

    const filteredVariants = prod.variants.filter((v) => {
      if (evidenceType && evidenceType !== 'all' && v.evidenceType !== evidenceType) {
        return false;
      }
      if (favoritesOnly && !favSet.has(v.variantId)) {
        return false;
      }
      return true;
    });

    if (filteredVariants.length === 0) {
      continue;
    }

    const preferredVariant = pickPreferredVariant(prod, filteredVariants, parsedQuery);
    const hasFavorite = prod.variants.some((v) => favSet.has(v.variantId));
    const isArchived = prod.saleStatus === 'archived';

    matched.push({
      ...prod,
      matchedVariants: filteredVariants,
      defaultVariant: preferredVariant,
      hasFavorite,
      _isArchived: isArchived,
      _rawScore: matchScore,
      _score: matchScore + (hasFavorite ? 45 : 0) - (isArchived ? 18 : 0),
      _order: idx
    });
  }

  // 当已有高置信精确/跨字段匹配（如“瑞幸生椰拿铁”）时，裁剪掉仅靠弱二元模糊擦边的外品牌尾项
  if (!parsedQuery.empty && maxRawScore >= 160) {
    matched = matched.filter((item) => item._rawScore >= 82);
  }

  // 存在关键词时，按相关度得分（含收藏加权与归档微降权）降序排列；无关键词时将过季归档饮品沉底，常驻与当季限定保持菜单原序
  if (!parsedQuery.empty) {
    matched.sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score;
      return a._order - b._order;
    });
  } else {
    matched.sort((a, b) => {
      if (a._isArchived !== b._isArchived) return a._isArchived ? 1 : -1;
      return a._order - b._order;
    });
  }

  return matched.map(({ _isArchived, _rawScore, _score, _order, ...rest }) => rest);
}

/**
 * 根据 variantId 精确查找产品与规格
 */
function findVariantById(catalog, variantId) {
  if (!catalog || !variantId) return null;
  for (const product of catalog.products || []) {
    for (const variant of product.variants || []) {
      if (variant.variantId === variantId) {
        return { product, variant };
      }
    }
  }
  return null;
}

/**
 * 提取产品的规格维度选项（杯型、冷热、豆种、浓缩份数）并匹配最优规格
 */
function resolveVariantSelection(product, desired = {}) {
  const variants = (product && product.variants) || [];
  if (variants.length === 0) return null;

  const cupSizes = [...new Set(variants.map((v) => v.cupSize))];
  const temperatures = [...new Set(variants.map((v) => v.temperature))];
  const beanOptions = [...new Set(variants.map((v) => v.beanOption))];

  let current = null;
  if (desired.variantId) {
    current = variants.find((v) => v.variantId === desired.variantId) || null;
  }

  if (!current) {
    // 按匹配维度得分挑选最贴近用户点击项的有效规格组合；优先满足用户本次主动点击的维度 (changedDim)
    const activeDim = desired.changedDim;
    let bestScore = -1;
    for (const v of variants) {
      let score = 0;
      if (activeDim && desired[activeDim] !== undefined && v[activeDim] === desired[activeDim]) {
        score += 64;
      }
      if (desired.cupSize && v.cupSize === desired.cupSize) score += 8;
      if (desired.temperature && v.temperature === desired.temperature) score += 4;
      if (desired.beanOption && v.beanOption === desired.beanOption) score += 2;
      if (desired.shotCount !== undefined && v.shotCount === desired.shotCount) score += 1;
      if (score > bestScore) {
        bestScore = score;
        current = v;
      }
    }
  }

  return {
    selectedVariant: current || variants[0],
    options: {
      cupSizes,
      temperatures: temperatures.map((t) => {
        const sample = variants.find((v) => v.temperature === t);
        return { value: t, label: (sample && sample.temperatureLabel) || t };
      }),
      beanOptions
    }
  };
}

/**
 * 从目录规格创建不可变的历史记录快照（目录版本后续升级不会篡改历史记录）
 */
function createVariantSnapshot(product, variant, catalogVersion = '2026.12.2') {
  const prov = variant.provenance || {};
  return {
    variantId: variant.variantId,
    productId: product.productId,
    isCustom: false,
    brandId: product.brandId,
    brandName: product.brandName,
    productName: product.productName,
    cupSize: variant.cupSize,
    volumeMl: variant.volumeMl,
    temperature: variant.temperature,
    temperatureLabel: variant.temperatureLabel,
    beanOption: variant.beanOption,
    isDecaf: Boolean(variant.isDecaf),
    shotCount: variant.shotCount,
    baseCaffeineMg: variant.caffeineMg,
    baseRangeMg: variant.caffeineRangeMg ? [...variant.caffeineRangeMg] : null,
    evidenceType: variant.evidenceType,
    evidenceLabel: variant.evidenceLabel,
    sourceTitle: prov.sourceTitle || '',
    sourceUrl: prov.sourceUrl || '',
    calculationNote: prov.calculationNote || prov.missingReason || '',
    catalogVersion
  };
}

/**
 * 基于「配方速算积木」选择计算首发新品单份咖啡因估算值、合理波动区间与公式说明
 * 规则：coffee_base 与 tea_only 组内互斥（自动保留最后选中项），addon 组可自由叠加
 */
function toggleRecipeBlockSelection(currentIds = [], clickedId) {
  const blockMap = new Map(CUSTOM_RECIPE_BLOCKS.map((b) => [b.id, b]));
  const target = blockMap.get(clickedId);
  if (!target) return [...currentIds];

  const exists = currentIds.includes(clickedId);
  if (exists) {
    return currentIds.filter((id) => id !== clickedId);
  }

  let cleaned = currentIds.filter((id) => blockMap.has(id));
  if (target.group === 'coffee_base') {
    cleaned = cleaned.filter((id) => {
      const g = blockMap.get(id).group;
      return g !== 'coffee_base' && g !== 'tea_only';
    });
  } else if (target.group === 'tea_only') {
    cleaned = cleaned.filter((id) => {
      const g = blockMap.get(id).group;
      return g !== 'tea_only' && g !== 'coffee_base';
    });
  }
  return [...cleaned, clickedId];
}

function computeCustomRecipeEstimate(selectedBlockIds = []) {
  const blockMap = new Map(CUSTOM_RECIPE_BLOCKS.map((b) => [b.id, b]));
  const chosen = [];
  const seen = new Set();
  for (const id of selectedBlockIds || []) {
    if (!seen.has(id) && blockMap.has(id)) {
      seen.add(id);
      chosen.push(blockMap.get(id));
    }
  }
  if (chosen.length === 0) {
    return null;
  }

  let sumMg = 0;
  let sumMin = 0;
  let sumMax = 0;
  const parts = [];
  for (const b of chosen) {
    sumMg += b.mg;
    sumMin += b.range[0];
    sumMax += b.range[1];
    parts.push(`${b.label.replace(/^\+/, '')}(${b.mg}mg)`);
  }

  const caffeineMg = Math.round(sumMg);
  const caffeineRangeMg = [Math.round(sumMin), Math.round(sumMax)];
  const formulaText = `配方速算：${parts.join(' + ')} = ${caffeineMg} mg（参考区间 ${caffeineRangeMg[0]}–${caffeineRangeMg[1]} mg）`;

  return {
    selectedIds: chosen.map((b) => b.id),
    caffeineMg,
    caffeineRangeMg,
    beanSummary: chosen.map((b) => b.label.replace(/^\+/, '')).join(' + '),
    formulaText
  };
}

/**
 * 为未收录饮品创建自定义记录快照（支持手动输入、配方速算积木区间带，或留空作为“未计入估算”记录保存）
 */
function createCustomSnapshot({
  productName,
  brandName = '自定义饮品',
  cupSize = '标准份',
  temperature = 'iced',
  temperatureLabel = '冰',
  beanOption = '自定义',
  customCaffeineMg = null,
  customRangeMg = null,
  calculationNote = ''
}) {
  const trimmedName = String(productName || '').trim();
  if (!trimmedName) {
    throw new Error('请输入自定义饮品名称');
  }

  let baseMg = null;
  if (customCaffeineMg !== null && customCaffeineMg !== undefined && String(customCaffeineMg).trim() !== '') {
    const num = Number(customCaffeineMg);
    if (!Number.isFinite(num) || num < 0 || num > 2000) {
      throw new Error('自定义咖啡因含量须在 0–2000 mg 之间，若不确定请留空');
    }
    baseMg = Math.round(num * 10) / 10;
  }

  let cleanRange = null;
  if (
    baseMg !== null &&
    Array.isArray(customRangeMg) &&
    customRangeMg.length === 2 &&
    Number.isFinite(Number(customRangeMg[0])) &&
    Number.isFinite(Number(customRangeMg[1])) &&
    Number(customRangeMg[0]) >= 0 &&
    Number(customRangeMg[1]) >= Number(customRangeMg[0])
  ) {
    cleanRange = [Math.round(Number(customRangeMg[0])), Math.round(Number(customRangeMg[1]))];
  }

  const isRecipeEstimated = baseMg !== null && Boolean(cleanRange);

  return {
    variantId: 'custom',
    isCustom: true,
    brandId: 'custom',
    brandName: String(brandName || '自定义饮品').trim() || '自定义饮品',
    productName: trimmedName,
    cupSize: String(cupSize || '标准份').trim() || '标准份',
    volumeMl: null,
    temperature,
    temperatureLabel,
    beanOption: String(beanOption || (isRecipeEstimated ? '配方速算基底' : '自定义')).trim() || '自定义',
    isDecaf: /低因|decaf/i.test(`${trimmedName} ${beanOption || ''}`),
    shotCount: null,
    baseCaffeineMg: baseMg,
    baseRangeMg: cleanRange,
    evidenceType: baseMg === null ? 'missing' : isRecipeEstimated ? 'estimated' : 'custom',
    evidenceLabel: baseMg === null ? '待补充' : isRecipeEstimated ? '配方速算' : '自定义录入',
    sourceTitle:
      baseMg === null
        ? '用户记录未填含量（未计入估算）'
        : isRecipeEstimated
          ? '依据 EFSA / USDA 原料基准执行新品配方速算'
          : '用户自定义手动输入含量',
    sourceUrl: '',
    calculationNote:
      baseMg === null
        ? '未提供咖啡因含量数值，已保存饮用记录但未计入代谢估算'
        : String(calculationNote || '').trim() || `用户设定单份 ${baseMg} mg`,
    catalogVersion: 'custom'
  };
}

module.exports = {
  SOE_ORIGIN_TERMS,
  SOE_QUICK_NOTE_TAGS,
  CUSTOM_RECIPE_BLOCKS,
  isSoeVariant,
  toggleRecipeBlockSelection,
  computeCustomRecipeEstimate,
  searchCatalogProducts,
  findVariantById,
  resolveVariantSelection,
  createVariantSnapshot,
  createCustomSnapshot
};
