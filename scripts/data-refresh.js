#!/usr/bin/env node
/**
 * scripts/data-refresh.js
 * 咖啡余量 — 公开页面采集、人工整理导入与差异对比（Diff）工具
 *
 * 设计原则：
 * 1. 所有自动抓取或外部导入结果仅进入 data-source/staging/ 候选区，并输出 reports/diff-<timestamp>.{json,md}
 * 2. 绝不未经人工审查直接覆盖 data-source/curated/ 发布源或 miniprogram/data/ 运行包
 * 3. 支持：
 *    - npm run data:refresh                       （尝试抓取公开起点 URL，无网/受限时优雅降级并输出状态）
 *    - node scripts/data-refresh.js --dry-run     （基于内置/本地快照演练解析与差异对比）
 *    - node scripts/data-refresh.js --import <file.json|file.csv> （导入人工核实清单并输出与当前库的差异报告）
 */

'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { loadDatasetFromDisk } = require('./data-validate');

const ROOT_DIR = path.resolve(__dirname, '..');
const STAGING_DIR = path.join(ROOT_DIR, 'data-source', 'staging');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');

const PUBLIC_TARGETS = [
  {
    targetId: 'luckin_products',
    brandId: 'luckin',
    title: '瑞幸咖啡官方产品页',
    url: 'https://lkcoffee.com/products?categoryId=0'
  },
  {
    targetId: 'sz_consumer_report_2024',
    brandId: 'multi',
    title: '深圳市消委会2024现制咖啡检测报告（中国消费网）',
    url: 'https://m.cqn.com.cn/pp/content/2024-04/29/content_9048856.htm'
  },
  {
    targetId: 'starbucks_cn_menu',
    brandId: 'starbucks',
    title: '星巴克中国官方饮品页',
    url: 'https://www.starbucks.com.cn/menu/beverages/'
  },
  {
    targetId: 'cotti_cn_home',
    brandId: 'cotti',
    title: '库迪咖啡官方网站',
    url: 'https://www.cotticoffee.com/'
  },
  {
    targetId: 'manner_cn_home',
    brandId: 'manner',
    title: 'Manner Coffee 官方网站',
    url: 'https://www.mannercoffee.com/'
  },
  {
    targetId: 'luckycup_cn_home',
    brandId: 'luckycup',
    title: '幸运咖官方网站',
    url: 'https://www.xingyunka.com/'
  },
  {
    targetId: 'mstand_cn_home',
    brandId: 'mstand',
    title: 'M Stand 官方网站',
    url: 'https://www.mstand.cn/'
  },
  {
    targetId: 'chagee_cn_home',
    brandId: 'chagee',
    title: '霸王茶姬官方网站',
    url: 'https://www.bwcj.com/'
  },
  {
    targetId: 'heytea_cn_home',
    brandId: 'heytea',
    title: '喜茶官方网站',
    url: 'https://www.heytea.com/'
  },
  {
    targetId: 'nayuki_cn_home',
    brandId: 'nayuki',
    title: '奈雪的茶官方网站',
    url: 'https://www.naixue.com/'
  },
  {
    targetId: 'goodme_cn_home',
    brandId: 'goodme',
    title: '古茗茶饮官方网站',
    url: 'https://www.gumingnc.com/'
  }
];

function fetchUrlText(urlStr, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const client = urlStr.startsWith('https') ? https : http;
    const req = client.get(
      urlStr,
      {
        headers: {
          'User-Agent': 'CaffeineMiniApp-DataAudit/1.0 (+local-curation)',
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8'
        },
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 400,
            statusCode: res.statusCode,
            body
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, statusCode: 0, error: 'REQUEST_TIMEOUT', body: '' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, statusCode: 0, error: err.code || err.message, body: '' });
    });
  });
}

/**
 * 从公开网页 HTML 中提取候选饮品标题与 mg/kg 检测字样（仅作线索候选，不自动入库）
 */
function extractCandidatesFromHtml(target, html) {
  const plain = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  const drinkMatches = new Set();
  const drinkRegex =
    /([\u4e00-\u9fa5A-Za-z0-9·]{2,14}(?:美式|拿铁|澳白|澳瑞白|馥芮白|醇艺白|奶铁|摩卡|卡布奇诺|冷萃|玛奇朵|冰咖|瑞纳冰|星冰乐|轻乳茶|奶茶|奶绿|宝藏茶|抹茶|柠檬茶|果茶))/g;
  let m;
  while ((m = drinkRegex.exec(plain)) !== null) {
    drinkMatches.add(m[1].trim());
    if (drinkMatches.size >= 60) break;
  }

  const labValues = [];
  const labRegex = /(\d{2,4}(?:\.\d+)?)\s*(mg\/kg|mg\/杯|mg\/L)/gi;
  while ((m = labRegex.exec(plain)) !== null) {
    labValues.push({ value: Number(m[1]), unit: m[2] });
    if (labValues.length >= 40) break;
  }

  return {
    targetId: target.targetId,
    brandId: target.brandId,
    url: target.url,
    extractedDrinkNames: [...drinkMatches],
    extractedMeasurements: labValues
  };
}

/**
 * 解析人工整理的 CSV 或 JSON 导入文件
 * CSV 表头支持：variantId,brandId,productName,cupSize,temperature,beanOption,shotCount,caffeineMg,evidenceType,sourceId,applicableSpec
 */
function parseManualImportFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (filePath.endsWith('.json')) {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : parsed.variants || [];
  }

  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());

  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    return {
      variantId: row.variantId,
      brandId: row.brandId,
      productName: row.productName,
      cupSize: row.cupSize,
      temperature: row.temperature,
      beanOption: row.beanOption,
      shotCount: row.shotCount === '' ? null : Number(row.shotCount),
      caffeineMg: row.caffeineMg === '' || row.caffeineMg === 'null' ? null : Number(row.caffeineMg),
      evidenceType: row.evidenceType,
      sourceId: row.sourceId,
      applicableSpec: row.applicableSpec || ''
    };
  });
}

/**
 * 对比导入/候选规格与当前已发布 curated 库，生成差异摘要（新增、数值变更、证据变更、未变动）
 */
function diffVariantsAgainstCurated(incomingVariants, dataset) {
  const existingMap = new Map();
  for (const bDoc of dataset.brandDocs) {
    for (const prod of bDoc.products) {
      for (const v of prod.variants) {
        existingMap.set(v.variantId, {
          variantId: v.variantId,
          brandId: bDoc.brandId,
          productName: prod.productName,
          caffeineMg: v.caffeineMg,
          evidenceType: v.evidenceType
        });
      }
    }
  }

  const added = [];
  const changed = [];
  const unchanged = [];

  for (const inc of incomingVariants) {
    const cur = existingMap.get(inc.variantId);
    if (!cur) {
      added.push(inc);
    } else if (cur.caffeineMg !== inc.caffeineMg || cur.evidenceType !== inc.evidenceType) {
      changed.push({
        variantId: inc.variantId,
        brandId: inc.brandId || cur.brandId,
        productName: inc.productName || cur.productName,
        before: { caffeineMg: cur.caffeineMg, evidenceType: cur.evidenceType },
        after: { caffeineMg: inc.caffeineMg, evidenceType: inc.evidenceType }
      });
    } else {
      unchanged.push(inc.variantId);
    }
  }

  return {
    totalIncoming: incomingVariants.length,
    addedCount: added.length,
    changedCount: changed.length,
    unchangedCount: unchanged.length,
    added,
    changed
  };
}

function renderDiffMarkdown(diffReport) {
  const lines = [
    `# 咖啡库采集/导入差异报告`,
    ``,
    `- **执行时间**：\`${diffReport.executedAt}\``,
    `- **模式**：\`${diffReport.mode}\``,
    `- **注意**：本报告仅记录候选变更，未自动改写 \`data-source/curated/\` 发布源。`,
    ``
  ];

  if (diffReport.webTargets && diffReport.webTargets.length > 0) {
    lines.push(`## 公开页面抓取状态`, ``);
    lines.push(`| 目标 | 状态 | 提取候选饮品词数 | 提取数值线索数 | 说明 |`);
    lines.push(`| :--- | :---: | :---: | :---: | :--- |`);
    for (const t of diffReport.webTargets) {
      lines.push(
        `| ${t.title} | ${t.ok ? `HTTP ${t.statusCode}` : '离线/受限'} | ${t.extractedDrinkCount} | ${t.extractedMeasurementCount} | ${t.note} |`
      );
    }
    lines.push(``);
  }

  if (diffReport.importDiff) {
    const d = diffReport.importDiff;
    lines.push(`## 结构化候选与现有库对比`, ``);
    lines.push(`- 候选条目总数：**${d.totalIncoming}**`);
    lines.push(`- 新增规格候选：**${d.addedCount}**`);
    lines.push(`- 数值/证据变更候选：**${d.changedCount}**`);
    lines.push(`- 与现库完全一致：**${d.unchangedCount}**`);
    lines.push(``);
    for (const item of d.added) {
      lines.push(`- **[新增候选]** \`${item.variantId}\` (${item.productName}) -> ${item.caffeineMg ?? '待补充'} mg [${item.evidenceType}]`);
    }
    for (const item of d.changed) {
      lines.push(
        `- **[变更候选]** \`${item.variantId}\` (${item.productName}): ${item.before.caffeineMg ?? 'null'} mg (${item.before.evidenceType}) -> ${item.after.caffeineMg ?? 'null'} mg (${item.after.evidenceType})`
      );
    }
  }

  return lines.join('\n');
}

async function runCli(argv = process.argv.slice(2)) {
  const isDryRun = argv.includes('--dry-run');
  const importIdx = argv.indexOf('--import');
  const importFile = importIdx >= 0 ? argv[importIdx + 1] : null;

  const dataset = loadDatasetFromDisk();
  fs.mkdirSync(STAGING_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportObj = {
    executedAt: new Date().toISOString(),
    mode: importFile ? 'manual_import' : isDryRun ? 'dry_run' : 'web_refresh',
    webTargets: [],
    importDiff: null
  };

  if (importFile) {
    const resolved = path.resolve(process.cwd(), importFile);
    const incoming = parseManualImportFile(resolved);
    reportObj.importDiff = diffVariantsAgainstCurated(incoming, dataset);
    fs.writeFileSync(
      path.join(STAGING_DIR, `imported-${stamp}.json`),
      JSON.stringify(incoming, null, 2),
      'utf8'
    );
  } else if (isDryRun) {
    // 干跑演练：使用内置模拟公开页面片段验证 HTML 解析与 Diff 报告流程（不依赖外网）
    const sampleHtml = `
      <html><body>
        <div>经典美式 生椰拿铁 橙C美式 小黄油美式 茉莉花香拿铁</div>
        <p>深圳市消费者委员会24款现制冰咖啡实测含量在 164 mg/kg 至 563 mg/kg 之间，冰美式均值 429.9 mg/kg。</p>
      </body></html>
    `;
    const parsed = extractCandidatesFromHtml(PUBLIC_TARGETS[0], sampleHtml);
    reportObj.webTargets.push({
      targetId: parsed.targetId,
      title: '干跑快照解析验证（瑞幸 + 深圳消委会样例）',
      ok: true,
      statusCode: 200,
      extractedDrinkCount: parsed.extractedDrinkNames.length,
      extractedMeasurementCount: parsed.extractedMeasurements.length,
      note: `识别候选词: ${parsed.extractedDrinkNames.join('、')}`
    });
  } else {
    for (const target of PUBLIC_TARGETS) {
      const res = await fetchUrlText(target.url);
      if (res.ok) {
        const parsed = extractCandidatesFromHtml(target, res.body);
        fs.writeFileSync(
          path.join(STAGING_DIR, `${target.targetId}-latest.json`),
          JSON.stringify(parsed, null, 2),
          'utf8'
        );
        reportObj.webTargets.push({
          targetId: target.targetId,
          title: target.title,
          ok: true,
          statusCode: res.statusCode,
          extractedDrinkCount: parsed.extractedDrinkNames.length,
          extractedMeasurementCount: parsed.extractedMeasurements.length,
          note: '已保存候选线索至 data-source/staging/'
        });
      } else {
        reportObj.webTargets.push({
          targetId: target.targetId,
          title: target.title,
          ok: false,
          statusCode: res.statusCode,
          extractedDrinkCount: 0,
          extractedMeasurementCount: 0,
          note: `网络不可达或目标限制 (${res.error || res.statusCode})，已保留现有 curated 数据不变`
        });
      }
    }
  }

  const diffJsonPath = path.join(REPORTS_DIR, `diff-${stamp}.json`);
  const diffMdPath = path.join(REPORTS_DIR, `diff-${stamp}.md`);
  fs.writeFileSync(diffJsonPath, JSON.stringify(reportObj, null, 2), 'utf8');
  fs.writeFileSync(diffMdPath, renderDiffMarkdown(reportObj), 'utf8');

  console.log(`✅ 采集/对比执行完成，差异报告已生成:\n  - ${path.relative(ROOT_DIR, diffMdPath)}\n  - ${path.relative(ROOT_DIR, diffJsonPath)}`);
  return reportObj;
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('❌ data-refresh 执行失败:', err);
    process.exit(1);
  });
}

module.exports = {
  PUBLIC_TARGETS,
  fetchUrlText,
  extractCandidatesFromHtml,
  parseManualImportFile,
  diffVariantsAgainstCurated,
  runCli
};
