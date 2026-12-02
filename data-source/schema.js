/**
 * 咖啡余量 — 咖啡因数据库核心 Schema、常量枚举与确定性估算公式
 * 仅供离线构建/校验脚本与测试共享（运行包仅引入编译后的 miniprogram/data/coffee-catalog.js）
 */

'use strict';

const DATASET_VERSION = '2026.12.5';
const REGION_CN_MAINLAND = 'CN-MAINLAND';

const BRAND_GROUPS = {
  chain_coffee: '连锁现磨咖啡',
  boutique_convenience: '精品与便利店',
  fresh_tea: '热门现制茶饮',
  packaged_homemade: '即饮·冻干·自制'
};

const REQUIRED_BRANDS = [
  // 一、主流连锁现磨咖啡（原首批 12 品牌，ID 保持 100% 稳定兼容）
  { brandId: 'luckin', brandGroup: 'chain_coffee', brandName: '瑞幸咖啡', brandNameEn: 'Luckin Coffee', aliases: ['瑞幸', 'luckin', 'lkcoffee', '小蓝杯', 'ruixing'] },
  { brandId: 'starbucks', brandGroup: 'chain_coffee', brandName: '星巴克', brandNameEn: 'Starbucks China', aliases: ['星巴克中国', '星爸爸', 'starbucks', 'sbux', 'xingbake'] },
  { brandId: 'cotti', brandGroup: 'chain_coffee', brandName: '库迪咖啡', brandNameEn: 'COTTI COFFEE', aliases: ['库迪', 'cotti', 'kudi'] },
  { brandId: 'manner', brandGroup: 'chain_coffee', brandName: 'Manner Coffee', brandNameEn: 'Manner Coffee', aliases: ['manner', '明谦', 'manner咖啡'] },
  { brandId: 'luckycup', brandGroup: 'chain_coffee', brandName: '幸运咖', brandNameEn: 'Lucky Cup', aliases: ['luckycup', '蜜雪幸运咖', 'xingyunka'] },
  { brandId: 'nowwa', brandGroup: 'chain_coffee', brandName: '挪瓦咖啡', brandNameEn: 'NOWWA COFFEE', aliases: ['挪瓦', 'nowwa', '小马果咖', 'nuowa'] },
  { brandId: 'costa', brandGroup: 'chain_coffee', brandName: 'Costa', brandNameEn: 'COSTA COFFEE China', aliases: ['咖世家', 'costa', 'costa咖啡'] },
  { brandId: 'tims', brandGroup: 'chain_coffee', brandName: 'Tims 天好咖啡', brandNameEn: 'Tims China', aliases: ['tims', '天好咖啡', 'tim hortons', 'tianhao'] },
  { brandId: 'mccafe', brandGroup: 'chain_coffee', brandName: '麦咖啡', brandNameEn: 'McCafé China', aliases: ['mccafe', '麦当劳咖啡', '麦当劳麦咖啡', '金拱门咖啡', 'maikafei'] },
  { brandId: 'kcoffee', brandGroup: 'chain_coffee', brandName: '肯悦咖啡', brandNameEn: 'KCOFFEE', aliases: ['kcoffee', '肯德基咖啡', 'k记咖啡', '肯悦', 'kenyue'] },
  { brandId: 'peets', brandGroup: 'chain_coffee', brandName: '皮爷咖啡', brandNameEn: "Peet's Coffee China", aliases: ['peets', "peet's", '皮爷', 'piye'] },
  { brandId: 'mstand', brandGroup: 'chain_coffee', brandName: 'M Stand', brandNameEn: 'M Stand', aliases: ['mstand', 'm stand'] },

  // 二、精品连锁与便利店现磨咖啡
  { brandId: 'starbucks_reserve', brandGroup: 'boutique_convenience', brandName: '星巴克臻选', brandNameEn: 'Starbucks Reserve China', aliases: ['星巴克甄选', '臻选', '甄选', '星巴克臻选烘焙工坊', '星巴克烘焙工坊', '星巴克黑鹰', 'starbucks reserve', 'reserve', 'roastery', 'sbux reserve', 'xbkzx'] },
  { brandId: 'arabica', brandGroup: 'boutique_convenience', brandName: '% Arabica', brandNameEn: '% Arabica China', aliases: ['arabica', '百分号咖啡', '%咖啡', '阿拉比卡'] },
  { brandId: 'lavazza', brandGroup: 'boutique_convenience', brandName: 'Lavazza 拉瓦萨', brandNameEn: 'Lavazza China', aliases: ['lavazza', '拉瓦萨', 'lawasa'] },
  { brandId: 'seesaw', brandGroup: 'boutique_convenience', brandName: 'Seesaw Coffee', brandNameEn: 'Seesaw Coffee', aliases: ['seesaw', 'seesaw咖啡'] },
  { brandId: 'grid', brandGroup: 'boutique_convenience', brandName: 'Grid Coffee', brandNameEn: 'Grid Coffee', aliases: ['grid', 'grid咖啡', '单一产地'] },
  { brandId: 'parcafe', brandGroup: 'boutique_convenience', brandName: '全家湃客咖啡', brandNameEn: 'FamilyMart Parcafe', aliases: ['全家', '湃客', '湃客咖啡', 'familymart', 'parcafe'] },
  { brandId: 'convenience', brandGroup: 'boutique_convenience', brandName: '7-Eleven / 罗森现磨', brandNameEn: '7-Coffee & Lawson Coffee', aliases: ['711', '7-11', '7coffee', '7咖啡', '罗森', 'lawson', '熬点咖啡', '便利店咖啡'] },

  // 三、热门现制茶饮（官方公示/实测/浓萃原叶茶底）
  { brandId: 'chagee', brandGroup: 'fresh_tea', brandName: '霸王茶姬', brandNameEn: 'CHAGEE', aliases: ['chagee', '霸王', '茶姬', 'bawangchaji', 'bwcj'] },
  { brandId: 'heytea', brandGroup: 'fresh_tea', brandName: '喜茶', brandNameEn: 'HEYTEA', aliases: ['heytea', '喜茶go', 'xicha'] },
  { brandId: 'nayuki', brandGroup: 'fresh_tea', brandName: '奈雪的茶', brandNameEn: 'Nayuki', aliases: ['奈雪', 'nayuki', 'naixue'] },
  { brandId: 'goodme', brandGroup: 'fresh_tea', brandName: '古茗', brandNameEn: 'GoodMe', aliases: ['goodme', 'guming', '古茗茶饮', '古茗咖啡'] },
  { brandId: 'chapanda', brandGroup: 'fresh_tea', brandName: '茶百道', brandNameEn: 'ChaPanda', aliases: ['chapanda', 'chabaidao', '熊猫茶'] },
  { brandId: 'alittle', brandGroup: 'fresh_tea', brandName: '1点点', brandNameEn: 'A Little Tea', aliases: ['一点点', '1点点奶茶', 'yidiandian', 'alittle'] },
  { brandId: 'mixue', brandGroup: 'fresh_tea', brandName: '蜜雪冰城', brandNameEn: 'MIXUE', aliases: ['蜜雪', '雪王', 'mixue', 'mxbc'] },

  // 四、包装即饮、精品冻干、胶囊与居家自制
  { brandId: 'saturnbird', brandGroup: 'packaged_homemade', brandName: '三顿半', brandNameEn: 'Saturnbird Coffee', aliases: ['saturnbird', '三顿半超即溶', '小罐咖啡', 'sandunban'] },
  { brandId: 'yongpu', brandGroup: 'packaged_homemade', brandName: '永璞 / 隅田川', brandNameEn: 'Yongpu & Tasogare', aliases: ['永璞', '隅田川', '闪萃咖啡液', '飞碟冻干', 'yongpu', 'tasogare'] },
  { brandId: 'nespresso', brandGroup: 'packaged_homemade', brandName: 'Nespresso 奈斯派索', brandNameEn: 'Nespresso China', aliases: ['nespresso', '奈斯派索', '奈斯派所', '浓遇咖啡', '浓遇', '雀巢胶囊', '雀巢奈斯派索', '胶囊咖啡', 'vertuo', '馥旋', 'naisipaisuo'] },
  { brandId: 'nescafe', brandGroup: 'packaged_homemade', brandName: '雀巢咖啡', brandNameEn: 'Nescafé China', aliases: ['雀巢', 'nescafe', '1+2', '醇品', '绝对深黑', '丝滑拿铁'] },
  { brandId: 'rtd_drinks', brandGroup: 'packaged_homemade', brandName: '即饮瓶装（炭仌/三得利等）', brandNameEn: 'RTD Coffee & Tea', aliases: ['炭仌', '农夫山泉咖啡', '三得利', 'boss咖啡', '星倍醇', '东鹏大咖', '东方树叶', 'tanbing', 'suntory'] },
  { brandId: 'homemade', brandGroup: 'packaged_homemade', brandName: '手冲与自制基准', brandNameEn: 'Pour-over & Homemade', aliases: ['自制咖啡', '手冲', 'v60', '挂耳', '摩卡壶', '法压壶', '自制冷萃', '半自动意式'] }
];

const EVIDENCE_TYPES = {
  official: '官方公布',
  tested: '抽样实测',
  estimated: '配方估算',
  missing: '待补充'
};

const TEMPERATURES = {
  hot: '热',
  iced: '冰',
  blended: '沙冰',
  cold_brew: '冷萃',
  ambient: '常温/即饮'
};

const SALE_STATUSES = {
  on_sale: '在售',
  seasonal: '季节限定',
  archived: '历史归档',
  unverified: '待门店核实'
};

const CATEGORIES = {
  classic_black: '经典黑咖',
  milk_coffee: '经典奶咖',
  coconut_plant: '生椰与植物基',
  fruit_sparkling: '果咖与气泡咖',
  tea_coffee: '茶咖与鸳鸯',
  mocha_cocoa: '摩卡与可可',
  cold_brew: '冷萃与手冲',
  specialty: '冰沙与特调',
  fresh_milk_tea: '原叶鲜奶茶',
  pure_fruit_tea: '纯茶与果茶',
  matcha_drink: '抹茶饮品',
  rtd_instant: '即饮·冻干·胶囊'
};

const CAFFEINE_SOURCES = new Set([
  'espresso',
  'ristretto',
  'cold_brew',
  'drip_brew',
  'instant_coffee',
  'capsule_espresso',
  'rtd_extract',
  'blended_base',
  'tea',
  'matcha',
  'cocoa'
]);

/**
 * 单一产地浓缩（SOE）常见产区、豆种与风味检索词（月更单品豆免改库自动路由）
 */
const SOE_ORIGIN_KEYWORDS = [
  'soe',
  '单一产地',
  '单品豆',
  '单品浓缩',
  '小黑杯',
  '耶加雪菲',
  '花魁',
  '瑰夏',
  'geisha',
  '埃塞俄比亚',
  '埃塞',
  '哥伦比亚',
  '肯尼亚',
  '巴拿马',
  '云南',
  '云南保山',
  '西达摩',
  '危地马拉',
  '曼特宁',
  '洪都拉斯',
  '卢旺达',
  '哥斯达黎加',
  '巴西单品',
  '花香果酸'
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

/**
 * 比较两个目录版本号（格式如 "2026.12.3"）：a > b 返回 1，a < b 返回 -1，相等返回 0
 */
function compareDatasetVersions(verA, verB) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0));
  const a = parse(verA);
  const b = parse(verB);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = a[i] || 0;
    const db = b[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

/**
 * 根据当前日期（YYYY-MM-DD）自动递增目录版本号：同年月 patch + 1，跨月重置为 YYYY.MM.1
 */
function bumpDatasetVersion(currentVersion, nowDateStr = new Date().toISOString().slice(0, 10)) {
  const m = /^(\d{4})-(\d{2})/.exec(String(nowDateStr || ''));
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const month = m ? Number(m[2]) : new Date().getMonth() + 1;
  const parts = String(currentVersion || '')
    .trim()
    .split('.')
    .map((x) => Number(x) || 0);

  if (parts[0] === year && parts[1] === month) {
    return `${year}.${month}.${(parts[2] || 0) + 1}`;
  }
  const candidate = `${year}.${month}.1`;
  if (compareDatasetVersions(candidate, currentVersion) > 0) {
    return candidate;
  }
  return `${parts[0] || year}.${parts[1] || month}.${(parts[2] || 0) + 1}`;
}

/**
 * 严禁作为中国大陆（CN-MAINLAND）「官方公布 (official)」依据的海外官网域名模式
 */
const OVERSEAS_OFFICIAL_HOST_PATTERNS = [
  /(^|\.)starbucks\.com$/i,
  /(^|\.)starbucks\.co\.uk$/i,
  /(^|\.)starbucks\.ca$/i,
  /(^|\.)starbucks\.com\.hk$/i,
  /(^|\.)starbucks\.com\.tw$/i,
  /(^|\.)timhortons\.ca$/i,
  /(^|\.)timhortons\.com$/i,
  /(^|\.)timhortons\.sg$/i,
  /(^|\.)mcdonalds\.com$/i,
  /(^|\.)mcdonalds\.com\.hk$/i,
  /(^|\.)costa\.co\.uk$/i,
  /(^|\.)peets\.com$/i,
  /(^|\.)kfc\.com$/i
];

/**
 * 根据配方组件与权威原料基准表，确定性计算单份估算咖啡因（mg）与合理范围（[min, max]）
 * @param {object} recipeBasis - { components: [{ baselineId, quantity, unit }], formulaText }
 * @param {Record<string, object>} baselineMap - 以 baselineId 为键的原料参考值字典
 * @returns {{ caffeineMg: number, caffeineRangeMg: [number, number] }}
 */
function computeEstimatedFromRecipe(recipeBasis, baselineMap) {
  if (!recipeBasis || !Array.isArray(recipeBasis.components) || recipeBasis.components.length === 0) {
    throw new Error('recipeBasis.components 不能为空');
  }
  let sumMid = 0;
  let sumMin = 0;
  let sumMax = 0;

  for (const comp of recipeBasis.components) {
    const base = baselineMap[comp.baselineId];
    if (!base) {
      throw new Error(`未知的原料基准 ID: ${comp.baselineId}`);
    }
    if (typeof comp.quantity !== 'number' || !Number.isFinite(comp.quantity) || comp.quantity <= 0) {
      throw new Error(`原料数量非法 (${comp.baselineId}): ${comp.quantity}`);
    }
    if (comp.unit !== base.unit) {
      throw new Error(`原料单位不匹配 (${comp.baselineId}): 期望 ${base.unit}, 实际 ${comp.unit}`);
    }
    sumMid += base.caffeineMgPerUnit * comp.quantity;
    sumMin += base.rangeMgPerUnit[0] * comp.quantity;
    sumMax += base.rangeMgPerUnit[1] * comp.quantity;
  }

  return {
    caffeineMg: Math.round(sumMid),
    caffeineRangeMg: [Math.round(sumMin), Math.round(sumMax)]
  };
}

module.exports = {
  DATASET_VERSION,
  REGION_CN_MAINLAND,
  BRAND_GROUPS,
  REQUIRED_BRANDS,
  EVIDENCE_TYPES,
  TEMPERATURES,
  SALE_STATUSES,
  CATEGORIES,
  CAFFEINE_SOURCES,
  SOE_ORIGIN_KEYWORDS,
  SOE_QUICK_NOTE_TAGS,
  OVERSEAS_OFFICIAL_HOST_PATTERNS,
  computeEstimatedFromRecipe,
  compareDatasetVersions,
  bumpDatasetVersion
};
