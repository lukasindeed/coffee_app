/**
 * miniprogram/core/catalog-ota.js
 * 三端共享（微信小程序 / Android 离线客户端 / 浏览器预览）的免重装咖啡库热更新与增量补丁引擎
 *
 * 核心安全与工程边界：
 * 1. 纯 JSON 解析与结构/枚举/SHA-256 强校验，零 eval / Function 动态代码执行
 * 2. 独立键缓存（cm_catalog_ota_v1），与用户按月饮用记录完全物理隔离，清空记录或恢复备份不影响已更新饮品库
 * 3. 版本自愈：当未来安装新版小程序/APK 且内置库版本 >= 本地热更缓存版本时，自动切回新版内置库并清理旧缓存
 * 4. 多源容灾：支持 GitHub 仓库简称自动展开（jsDelivr 国内镜像 -> GitHub Pages -> Raw）及自定义 HTTPS 地址，断网静默降级
 */

'use strict';

const OTA_BUNDLE_SCHEMA = 'caffeine-catalog-ota';
const OTA_MANIFEST_SCHEMA = 'caffeine-catalog-manifest';
const OTA_PATCH_SCHEMA = 'caffeine-catalog-patch';

const KEY_CATALOG_OTA_CACHE = 'cm_catalog_ota_v1';
const KEY_CATALOG_OTA_CONFIG = 'cm_catalog_ota_cfg_v1';
const DEFAULT_CHECK_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function utf8ToBytes(str) {
  const bytes = [];
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    let code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

/**
 * 零依赖跨端纯函数 SHA-256（用于校验远端 OTA 数据包完整性，兼容无 WebCrypto 的小程序与 file:// WebView）
 */
function sha256HexUtf8(str) {
  const msg = utf8ToBytes(str);
  const bitLenHi = Math.floor((msg.length * 8) / 0x100000000);
  const bitLenLo = (msg.length * 8) >>> 0;

  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  msg.push(
    (bitLenHi >>> 24) & 0xff, (bitLenHi >>> 16) & 0xff, (bitLenHi >>> 8) & 0xff, bitLenHi & 0xff,
    (bitLenLo >>> 24) & 0xff, (bitLenLo >>> 16) & 0xff, (bitLenLo >>> 8) & 0xff, bitLenLo & 0xff
  );

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array(64);
  for (let offset = 0; offset < msg.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = ((msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function compareCatalogVersions(verA, verB) {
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

function hydrateCompactCatalog(raw) {
  if (!raw || typeof raw !== 'object' || !raw.meta || !raw.enums || !Array.isArray(raw.sources) || !Array.isArray(raw.products)) {
    throw new Error('紧凑咖啡库结构缺失关键字段');
  }
  const { TEMPERATURES, EVIDENCE_TYPES, CATEGORIES, SALE_STATUSES } = raw.enums;
  if (!TEMPERATURES || !EVIDENCE_TYPES || !CATEGORIES || !SALE_STATUSES) {
    throw new Error('紧凑咖啡库缺少枚举定义');
  }
  const srcs = raw.sources;
  const products = raw.products.map((p) => {
    if (!Array.isArray(p) || p.length < 14 || !Array.isArray(p[13])) {
      throw new Error('饮品紧凑记录格式异常');
    }
    return {
      productId: p[0],
      brandId: p[1],
      brandGroup: p[2],
      brandName: p[3],
      productName: p[4],
      productNameEn: p[5],
      aliases: p[6] || [],
      searchInitials: p[7] || '',
      category: p[8],
      categoryLabel: CATEGORIES[p[8]] || p[8],
      caffeineSources: p[9] || [],
      isSeasonal: Boolean(p[10]),
      saleStatus: p[11],
      saleStatusLabel: SALE_STATUSES[p[11]] || p[11],
      collectedAt: p[12],
      variants: p[13].map((v) => {
        const s = srcs[v[10]] || ['', '', '', ''];
        const sup = v[18];
        const supSrc = sup ? srcs[sup[0]] || ['', '', '', ''] : null;
        return {
          variantId: v[0],
          cupSize: v[1],
          volumeMl: v[2],
          temperature: v[3],
          temperatureLabel: TEMPERATURES[v[3]] || v[3],
          beanOption: v[4],
          isDecaf: Boolean(v[5]),
          shotCount: v[6],
          caffeineMg: v[7],
          caffeineRangeMg: v[8],
          evidenceType: v[9],
          evidenceLabel: EVIDENCE_TYPES[v[9]] || v[9],
          provenance: {
            sourceTitle: s[0],
            sourceOrg: s[1],
            sourceUrl: s[2],
            publishedAt: s[3],
            isHistoricalSample: Boolean(v[11]),
            applicableSpec: v[12],
            rawValue: v[13],
            rawUnit: v[14],
            sampleMassG: v[15],
            calculationNote: v[16],
            missingReason: v[17],
            supplementaryLabRef: sup
              ? {
                  title: supSrc[0],
                  url: supSrc[2],
                  publishedAt: supSrc[3],
                  rawValue: sup[1],
                  rawUnit: sup[2],
                  sampleCondition: sup[3],
                  note: sup[4]
                }
              : null
          }
        };
      })
    };
  });

  const hydrated = Object.assign({}, raw.meta, { products });
  validateRuntimeCatalogStructure(hydrated);
  return hydrated;
}

function encodeRuntimeCatalogToCompact(runtimeCatalog, explicitEnums = null) {
  const srcTable = [];
  const srcIndexMap = new Map();

  const TEMPERATURES = (explicitEnums && explicitEnums.TEMPERATURES) || {
    hot: '热',
    iced: '冰',
    blended: '沙冰',
    cold_brew: '冷萃',
    ambient: '常温/即饮'
  };
  const EVIDENCE_TYPES = (explicitEnums && explicitEnums.EVIDENCE_TYPES) || {
    official: '官方公布',
    tested: '抽样实测',
    estimated: '配方估算',
    missing: '待补充'
  };
  const SALE_STATUSES = (explicitEnums && explicitEnums.SALE_STATUSES) || {
    on_sale: '在售',
    seasonal: '季节限定',
    archived: '历史归档',
    unverified: '待门店核实'
  };
  const CATEGORIES = (explicitEnums && explicitEnums.CATEGORIES) ||
    Object.fromEntries((runtimeCatalog.categories || []).map((c) => [c.categoryId, c.categoryLabel]));

  function internSource(title, org, url, publishedAt) {
    const key = `${title || ''}\u0000${org || ''}\u0000${url || ''}\u0000${publishedAt || ''}`;
    if (!srcIndexMap.has(key)) {
      srcIndexMap.set(key, srcTable.length);
      srcTable.push([title || '', org || '', url || '', publishedAt || '']);
    }
    return srcIndexMap.get(key);
  }

  const compactProducts = (runtimeCatalog.products || []).map((p) => {
    const compactVars = (p.variants || []).map((v) => {
      const pr = v.provenance || {};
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
        pr.applicableSpec || '',
        pr.rawValue !== undefined ? pr.rawValue : null,
        pr.rawUnit || null,
        pr.sampleMassG || null,
        pr.calculationNote || '',
        pr.missingReason || null,
        supCompact
      ];
    });

    return [
      p.productId,
      p.brandId,
      p.brandGroup,
      p.brandName,
      p.productName,
      p.productNameEn || '',
      p.aliases || [],
      p.searchInitials || '',
      p.category,
      p.caffeineSources || [],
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

function validateRuntimeCatalogStructure(catalog) {
  if (!catalog || typeof catalog !== 'object') {
    throw new Error('目录数据不是有效对象');
  }
  if (typeof catalog.catalogVersion !== 'string' || !/^\d{4}\.\d{1,2}\.\d+$/.test(catalog.catalogVersion.trim())) {
    throw new Error(`目录版本号格式非法: ${catalog.catalogVersion}`);
  }
  if (!Array.isArray(catalog.brands) || catalog.brands.length < 12) {
    throw new Error('目录品牌数量异常（少于 12 个基础品牌）');
  }
  if (!Array.isArray(catalog.products) || catalog.products.length < 50) {
    throw new Error('目录饮品数量异常（少于 50 款）');
  }

  const seenProdIds = new Set();
  const seenVarIds = new Set();
  for (const p of catalog.products) {
    if (!p || !p.productId || !p.brandId || !p.productName) {
      throw new Error('存在缺少必填标识的饮品条目');
    }
    if (seenProdIds.has(p.productId)) {
      throw new Error(`重复的饮品 ID: ${p.productId}`);
    }
    seenProdIds.add(p.productId);
    if (!Array.isArray(p.variants) || p.variants.length === 0) {
      throw new Error(`饮品 ${p.productId} 缺少规格数组`);
    }
    for (const v of p.variants) {
      if (!v || !v.variantId || !v.cupSize || !v.temperature || !v.beanOption) {
        throw new Error(`饮品 ${p.productId} 存在不完整规格`);
      }
      if (seenVarIds.has(v.variantId)) {
        throw new Error(`重复的规格 ID: ${v.variantId}`);
      }
      seenVarIds.add(v.variantId);
      if (
        v.caffeineMg !== null &&
        (typeof v.caffeineMg !== 'number' || !Number.isFinite(v.caffeineMg) || v.caffeineMg < 0 || v.caffeineMg > 2000)
      ) {
        throw new Error(`规格 ${v.variantId} 咖啡因数值越界: ${v.caffeineMg}`);
      }
    }
  }
}

function recomputeCatalogAggregates(catalog) {
  const brandProducts = new Map();
  const catCounts = new Map();
  const groupProdCounts = new Map();

  for (const p of catalog.products) {
    if (!brandProducts.has(p.brandId)) brandProducts.set(p.brandId, []);
    brandProducts.get(p.brandId).push(p);
    catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    if (p.brandGroup) {
      groupProdCounts.set(p.brandGroup, (groupProdCounts.get(p.brandGroup) || 0) + 1);
    }
  }

  const brands = (catalog.brands || []).map((b) => {
    const prods = brandProducts.get(b.brandId) || [];
    let variantCount = 0;
    let coveredVariantCount = 0;
    for (const prod of prods) {
      for (const v of prod.variants || []) {
        variantCount += 1;
        if (v.caffeineMg !== null) coveredVariantCount += 1;
      }
    }
    return {
      ...b,
      productCount: prods.length,
      variantCount,
      coveredVariantCount
    };
  });

  const categories = (catalog.categories || []).map((c) => ({
    ...c,
    productCount: catCounts.get(c.categoryId) || 0
  }));

  const brandGroups = (catalog.brandGroups || []).map((g) => ({
    ...g,
    productCount: groupProdCounts.get(g.groupId) || 0
  }));

  return {
    ...catalog,
    brands,
    categories,
    brandGroups
  };
}

/**
 * 将轻量增量补丁（caffeine-catalog-patch）合并至基准目录，适合小体积月度新品推送或剪贴板分享
 */
function applyCatalogPatch(baseCatalog, patchObj) {
  if (!patchObj || patchObj.schema !== OTA_PATCH_SCHEMA) {
    throw new Error('增量补丁 schema 不匹配');
  }
  if (!patchObj.catalogVersion || compareCatalogVersions(patchObj.catalogVersion, baseCatalog.catalogVersion) <= 0) {
    throw new Error(`补丁版本 (${patchObj.catalogVersion || '未知'}) 不高于当前版本 (${baseCatalog.catalogVersion})`);
  }

  const cloned = JSON.parse(JSON.stringify(baseCatalog));
  const archiveSet = new Set(Array.isArray(patchObj.archiveProductIds) ? patchObj.archiveProductIds : []);
  const upsertList = Array.isArray(patchObj.upsertProducts) ? patchObj.upsertProducts : [];
  const upsertMap = new Map(upsertList.map((p) => [p.productId, p]));

  const nextProducts = [];
  const handled = new Set();

  for (const prod of cloned.products) {
    if (upsertMap.has(prod.productId)) {
      nextProducts.push(upsertMap.get(prod.productId));
      handled.add(prod.productId);
    } else if (archiveSet.has(prod.productId)) {
      nextProducts.push({
        ...prod,
        saleStatus: 'archived',
        saleStatusLabel: '历史归档'
      });
    } else {
      nextProducts.push(prod);
    }
  }

  for (const incoming of upsertList) {
    if (!handled.has(incoming.productId)) {
      nextProducts.push(incoming);
    }
  }

  const merged = recomputeCatalogAggregates({
    ...cloned,
    catalogVersion: patchObj.catalogVersion,
    generatedAt: patchObj.generatedAt || cloned.generatedAt,
    products: nextProducts
  });
  validateRuntimeCatalogStructure(merged);
  return merged;
}

/**
 * 自动识别一段 JSON 文本是「饮用记录备份」还是「饮品库热更包/补丁」
 */
function detectJsonKind(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return 'empty';
  try {
    const obj = JSON.parse(rawText);
    if (!obj || typeof obj !== 'object') return 'unknown';
    if (obj.format === 'caffeine-miniapp-backup') return 'backup';
    if (obj.schema === OTA_BUNDLE_SCHEMA || obj.schema === OTA_PATCH_SCHEMA) return 'ota';
    return 'unknown';
  } catch (_) {
    return 'invalid_json';
  }
}

function getOtaConfig(adapter, builtInCatalog = null) {
  const defaults = (builtInCatalog && builtInCatalog.otaDefaults) || {};
  let saved = {};
  try {
    saved = (adapter && adapter.getSync(KEY_CATALOG_OTA_CONFIG)) || {};
  } catch (_) {}

  return {
    customSource: typeof saved.customSource === 'string' ? saved.customSource.trim() : '',
    defaultRepo: typeof defaults.githubRepo === 'string' ? defaults.githubRepo.trim() : '',
    defaultBaseUrl: typeof defaults.baseUrl === 'string' ? defaults.baseUrl.trim() : '',
    autoCheck: saved.autoCheck !== false,
    lastCheckAt: Number(saved.lastCheckAt) || 0,
    lastStatus: typeof saved.lastStatus === 'string' ? saved.lastStatus : '',
    appliedVersion: typeof saved.appliedVersion === 'string' ? saved.appliedVersion : '',
    appliedAt: typeof saved.appliedAt === 'string' ? saved.appliedAt : '',
    sourceLabel: typeof saved.sourceLabel === 'string' ? saved.sourceLabel : ''
  };
}

function saveOtaConfig(adapter, patch = {}) {
  if (!adapter) return null;
  const prev = getOtaConfig(adapter);
  const next = {
    customSource: patch.customSource !== undefined ? String(patch.customSource || '').trim() : prev.customSource,
    autoCheck: patch.autoCheck !== undefined ? Boolean(patch.autoCheck) : prev.autoCheck,
    lastCheckAt: patch.lastCheckAt !== undefined ? Number(patch.lastCheckAt) || 0 : prev.lastCheckAt,
    lastStatus: patch.lastStatus !== undefined ? String(patch.lastStatus || '') : prev.lastStatus,
    appliedVersion: patch.appliedVersion !== undefined ? String(patch.appliedVersion || '') : prev.appliedVersion,
    appliedAt: patch.appliedAt !== undefined ? String(patch.appliedAt || '') : prev.appliedAt,
    sourceLabel: patch.sourceLabel !== undefined ? String(patch.sourceLabel || '') : prev.sourceLabel
  };
  adapter.setSync(KEY_CATALOG_OTA_CONFIG, next);
  return next;
}

/**
 * 将「GitHub 仓库简称（owner/repo）」或「完整 URL」解析为多线路容灾的 manifest.json 候选列表
 */
function expandSourceToManifestUrls(sourceStr) {
  const s = String(sourceStr || '').trim();
  if (!s) return [];

  if (/^https?:\/\//i.test(s) || s.startsWith('/')) {
    if (s.endsWith('.json')) return [s];
    return [`${s.replace(/\/+$/, '')}/manifest.json`];
  }

  // 匹配 GitHub owner/repo 简写（如 "lukasindeed/coffee_app"）
  const repoMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(s);
  if (repoMatch) {
    const [, owner, repo] = repoMatch;
    return [
      `https://cdn.jsdelivr.net/gh/${owner}/${repo}@gh-pages/ota/manifest.json`,
      `https://${owner.toLowerCase()}.github.io/${repo}/ota/manifest.json`,
      `https://raw.githubusercontent.com/${owner}/${repo}/gh-pages/ota/manifest.json`
    ];
  }

  return [];
}

function resolveOtaManifestUrls(adapter, builtInCatalog, extraManifestUrls = []) {
  const cfg = getOtaConfig(adapter, builtInCatalog);
  const urls = [];
  const pushUnique = (list) => {
    for (const u of list) {
      if (u && !urls.includes(u)) urls.push(u);
    }
  };

  if (cfg.customSource) {
    pushUnique(expandSourceToManifestUrls(cfg.customSource));
  }
  if (cfg.defaultBaseUrl) {
    pushUnique(expandSourceToManifestUrls(cfg.defaultBaseUrl));
  }
  if (cfg.defaultRepo) {
    pushUnique(expandSourceToManifestUrls(cfg.defaultRepo));
  }
  pushUnique(extraManifestUrls);
  return urls;
}

function resolveSiblingUrl(manifestUrl, fileName = 'coffee-catalog.ota.json') {
  if (/^https?:\/\//i.test(fileName) || fileName.startsWith('/')) {
    return fileName;
  }
  const slashIdx = manifestUrl.lastIndexOf('/');
  if (slashIdx < 0) return fileName;
  return `${manifestUrl.slice(0, slashIdx + 1)}${fileName}`;
}

/**
 * 启动时解析当前应生效的咖啡库：
 * 若本地存在热更缓存且版本 > 安装包内置版本，返回热更目录；否则自动采用新版内置库并清理过期缓存
 */
function resolveActiveCatalog(adapter, builtInCatalog) {
  if (!adapter) {
    return {
      catalog: builtInCatalog,
      isOtaActive: false,
      builtInVersion: builtInCatalog.catalogVersion,
      activeVersion: builtInCatalog.catalogVersion,
      appliedAt: '',
      sourceLabel: '内置咖啡库'
    };
  }

  let cached = null;
  try {
    cached = adapter.getSync(KEY_CATALOG_OTA_CACHE);
  } catch (_) {
    cached = null;
  }

  if (cached && cached.compact && cached.catalogVersion) {
    if (compareCatalogVersions(cached.catalogVersion, builtInCatalog.catalogVersion) > 0) {
      try {
        const hydrated = hydrateCompactCatalog(cached.compact);
        return {
          catalog: hydrated,
          isOtaActive: true,
          builtInVersion: builtInCatalog.catalogVersion,
          activeVersion: hydrated.catalogVersion,
          appliedAt: cached.appliedAt || '',
          sourceLabel: cached.sourceLabel || '在线热更'
        };
      } catch (_) {
        try {
          adapter.removeSync(KEY_CATALOG_OTA_CACHE);
        } catch (__) {}
      }
    } else {
      // 安装包内置库已追平或超越旧热更缓存，自动清理旧缓存
      try {
        adapter.removeSync(KEY_CATALOG_OTA_CACHE);
      } catch (_) {}
    }
  }

  return {
    catalog: builtInCatalog,
    isOtaActive: false,
    builtInVersion: builtInCatalog.catalogVersion,
    activeVersion: builtInCatalog.catalogVersion,
    appliedAt: '',
    sourceLabel: '内置咖啡库'
  };
}

function summarizeCatalogDiff(prevCatalog, nextCatalog) {
  const prevProdIds = new Set((prevCatalog.products || []).map((p) => p.productId));
  let addedProducts = 0;
  const addedNames = [];
  for (const p of nextCatalog.products || []) {
    if (!prevProdIds.has(p.productId)) {
      addedProducts += 1;
      if (addedNames.length < 4) {
        addedNames.push(`${p.brandName}·${p.productName}`);
      }
    }
  }
  const totalVariants = (nextCatalog.products || []).reduce((acc, p) => acc + (p.variants || []).length, 0);
  return {
    fromVersion: prevCatalog.catalogVersion,
    toVersion: nextCatalog.catalogVersion,
    addedProducts,
    addedSampleNames: addedNames,
    totalBrands: (nextCatalog.brands || []).length,
    totalProducts: (nextCatalog.products || []).length,
    totalVariants
  };
}

/**
 * 导入并持久化完整 OTA 数据包或增量补丁 JSON 文本（支持预期 SHA-256 强校验）
 */
function importOtaPayloadText(adapter, builtInCatalog, currentCatalog, rawJsonText, options = {}) {
  const { expectedSha256 = '', sourceLabel = '本地更新包', nowIso = new Date().toISOString() } = options;
  const activeBase = currentCatalog || builtInCatalog;

  if (typeof rawJsonText !== 'string' || !rawJsonText.trim()) {
    return { ok: false, errorCode: 'EMPTY_PAYLOAD', message: '更新包内容为空' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return { ok: false, errorCode: 'INVALID_JSON', message: `更新包 JSON 解析失败: ${err.message}` };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, errorCode: 'INVALID_ROOT', message: '更新包根节点无效' };
  }

  try {
    let hydrated;
    let compactToStore;

    if (parsed.schema === OTA_BUNDLE_SCHEMA) {
      if (!parsed.compact) {
        return { ok: false, errorCode: 'MISSING_COMPACT', message: 'OTA 数据包缺少 compact 主体' };
      }
      const compactJson = JSON.stringify(parsed.compact);
      const computedHash = sha256HexUtf8(compactJson);
      if (parsed.sha256 && parsed.sha256.toLowerCase() !== computedHash) {
        return { ok: false, errorCode: 'HASH_MISMATCH', message: '数据包 SHA-256 摘要不匹配，已拒绝导入' };
      }
      if (expectedSha256 && expectedSha256.toLowerCase() !== computedHash) {
        return { ok: false, errorCode: 'MANIFEST_HASH_MISMATCH', message: '数据包与清单 SHA-256 不一致，已拦截' };
      }
      hydrated = hydrateCompactCatalog(parsed.compact);
      compactToStore = parsed.compact;
    } else if (parsed.schema === OTA_PATCH_SCHEMA) {
      hydrated = applyCatalogPatch(activeBase, parsed);
      compactToStore = encodeRuntimeCatalogToCompact(hydrated);
    } else {
      return {
        ok: false,
        errorCode: 'UNSUPPORTED_SCHEMA',
        message: `不支持的更新包类型 (${parsed.schema || parsed.format || '未知'})`
      };
    }

    if (compareCatalogVersions(hydrated.catalogVersion, builtInCatalog.catalogVersion) <= 0) {
      return {
        ok: false,
        errorCode: 'OLDER_THAN_BUILTIN',
        message: `该更新包版本 (${hydrated.catalogVersion}) 不高于当前安装包内置版本 (${builtInCatalog.catalogVersion})`
      };
    }

    const summary = summarizeCatalogDiff(activeBase, hydrated);

    if (adapter) {
      adapter.setSync(KEY_CATALOG_OTA_CACHE, {
        catalogVersion: hydrated.catalogVersion,
        appliedAt: nowIso,
        sourceLabel,
        compact: compactToStore
      });
      saveOtaConfig(adapter, {
        lastCheckAt: Date.now(),
        lastStatus: `已更新至 v${hydrated.catalogVersion}`,
        appliedVersion: hydrated.catalogVersion,
        appliedAt: nowIso,
        sourceLabel
      });
    }

    return {
      ok: true,
      catalog: hydrated,
      summary
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'VALIDATION_FAILED',
      message: `更新包校验未通过：${err.message}`
    };
  }
}

/**
 * 在线检查并应用远端静态 OTA 更新（支持冷却节流与多镜像自动降级切换）
 * @param {object} params
 * @param {function(string): Promise<{ok: boolean, statusCode?: number, body?: string, error?: string}>} params.httpGet
 */
async function checkAndApplyRemoteOta({
  adapter,
  builtInCatalog,
  currentCatalog,
  httpGet,
  force = false,
  nowMs = Date.now(),
  cooldownMs = DEFAULT_CHECK_COOLDOWN_MS,
  extraManifestUrls = []
}) {
  const activeCat = currentCatalog || builtInCatalog;
  const cfg = getOtaConfig(adapter, builtInCatalog);

  if (!force && !cfg.autoCheck) {
    return { ok: true, skipped: true, reason: 'AUTO_CHECK_DISABLED', activeVersion: activeCat.catalogVersion };
  }
  if (!force && cfg.lastCheckAt > 0 && nowMs - cfg.lastCheckAt < cooldownMs) {
    return { ok: true, skipped: true, reason: 'COOLDOWN', activeVersion: activeCat.catalogVersion };
  }

  if (typeof httpGet !== 'function') {
    return { ok: false, errorCode: 'NO_HTTP_ADAPTER', message: '当前运行环境不支持在线网络请求' };
  }

  const manifestUrls = resolveOtaManifestUrls(adapter, builtInCatalog, extraManifestUrls);
  if (manifestUrls.length === 0) {
    return {
      ok: false,
      errorCode: 'NO_SOURCE_CONFIGURED',
      message: '尚未配置饮品库在线更新源（可在「我的」页填入 GitHub 仓库名 owner/repo 或静态地址），也可直接导入本地 .json 更新包'
    };
  }

  const errors = [];
  for (let i = 0; i < manifestUrls.length; i += 1) {
    const mUrl = manifestUrls[i];
    let mRes;
    try {
      mRes = await httpGet(mUrl);
    } catch (e) {
      errors.push(`${mUrl}: ${e.message || '请求异常'}`);
      continue;
    }

    if (!mRes || !mRes.ok || !mRes.body) {
      errors.push(`${mUrl}: ${(mRes && (mRes.error || `HTTP ${mRes.statusCode}`)) || '无响应'}`);
      continue;
    }

    let manifest;
    try {
      manifest = JSON.parse(mRes.body);
    } catch (_) {
      errors.push(`${mUrl}: 清单不是有效 JSON`);
      continue;
    }

    if (!manifest || manifest.schema !== OTA_MANIFEST_SCHEMA || !manifest.catalogVersion) {
      errors.push(`${mUrl}: 清单 schema 不匹配`);
      continue;
    }

    if (compareCatalogVersions(manifest.catalogVersion, activeCat.catalogVersion) <= 0) {
      saveOtaConfig(adapter, {
        lastCheckAt: nowMs,
        lastStatus: `当前已是最新 v${activeCat.catalogVersion}`
      });
      return {
        ok: true,
        updated: false,
        upToDate: true,
        activeVersion: activeCat.catalogVersion,
        remoteVersion: manifest.catalogVersion,
        mirrorUrl: mUrl
      };
    }

    const bundleUrl = resolveSiblingUrl(mUrl, manifest.bundleFile || 'coffee-catalog.ota.json');
    let bRes;
    try {
      bRes = await httpGet(bundleUrl);
    } catch (e) {
      errors.push(`${bundleUrl}: ${e.message || '下载数据包失败'}`);
      continue;
    }

    if (!bRes || !bRes.ok || !bRes.body) {
      errors.push(`${bundleUrl}: ${(bRes && (bRes.error || `HTTP ${bRes.statusCode}`)) || '下载为空'}`);
      continue;
    }

    let hostLabel = '在线热更源';
    try {
      hostLabel = mUrl.startsWith('/') ? '本地预览源' : new URL(mUrl).hostname;
    } catch (_) {}

    const imported = importOtaPayloadText(adapter, builtInCatalog, activeCat, bRes.body, {
      expectedSha256: manifest.sha256 || '',
      sourceLabel: hostLabel,
      nowIso: new Date(nowMs).toISOString()
    });

    if (!imported.ok) {
      errors.push(`${bundleUrl}: ${imported.message}`);
      continue;
    }

    return {
      ok: true,
      updated: true,
      upToDate: false,
      catalog: imported.catalog,
      summary: imported.summary,
      mirrorUrl: mUrl
    };
  }

  if (force && adapter) {
    saveOtaConfig(adapter, {
      lastStatus: '检查失败，已保留本地咖啡库'
    });
  }

  return {
    ok: false,
    errorCode: 'ALL_MIRRORS_FAILED',
    message: `暂无法连接更新源（本机现有饮品库不受影响）`,
    details: errors
  };
}

function resetToBuiltInCatalog(adapter, builtInCatalog) {
  if (adapter) {
    try {
      adapter.removeSync(KEY_CATALOG_OTA_CACHE);
      saveOtaConfig(adapter, {
        appliedVersion: '',
        appliedAt: '',
        sourceLabel: '内置咖啡库',
        lastStatus: `已恢复安装包内置版本 v${builtInCatalog.catalogVersion}`
      });
    } catch (_) {}
  }
  return {
    ok: true,
    catalog: builtInCatalog
  };
}

module.exports = {
  OTA_BUNDLE_SCHEMA,
  OTA_MANIFEST_SCHEMA,
  OTA_PATCH_SCHEMA,
  KEY_CATALOG_OTA_CACHE,
  KEY_CATALOG_OTA_CONFIG,
  DEFAULT_CHECK_COOLDOWN_MS,
  sha256HexUtf8,
  compareCatalogVersions,
  hydrateCompactCatalog,
  encodeRuntimeCatalogToCompact,
  validateRuntimeCatalogStructure,
  applyCatalogPatch,
  detectJsonKind,
  getOtaConfig,
  saveOtaConfig,
  expandSourceToManifestUrls,
  resolveOtaManifestUrls,
  resolveActiveCatalog,
  importOtaPayloadText,
  checkAndApplyRemoteOta,
  resetToBuiltInCatalog
};
