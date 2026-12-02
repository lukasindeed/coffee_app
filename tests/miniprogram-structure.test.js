/**
 * tests/miniprogram-structure.test.js
 * 微信小程序工程结构完整性、包体积门禁（<2MB）与采集/导入工具函数单元测试
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  extractCandidatesFromHtml,
  parseManualImportFile,
  diffVariantsAgainstCurated
} = require('../scripts/data-refresh');
const { loadDatasetFromDisk } = require('../scripts/data-validate');

const ROOT = path.resolve(__dirname, '..');
const MP_ROOT = path.join(ROOT, 'miniprogram');

function calcDirBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += calcDirBytes(full);
    } else {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

test('微信小程序工程配置、四页面四元组、自定义组件、TabBar 图标及主包体积（<2MB）完整合规', () => {
  const projCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
  assert.equal(projCfg.miniprogramRoot, 'miniprogram/');
  assert.equal(projCfg.appid, 'touristappid');

  const appJson = JSON.parse(fs.readFileSync(path.join(MP_ROOT, 'app.json'), 'utf8'));
  assert.equal(appJson.window.navigationBarTitleText, '咖啡余量');
  assert.equal(appJson.pages.length, 4);
  assert.equal(appJson.tabBar.list.length, 4);

  // 检查每个页面的 .js / .json / .wxml / .wxss 四件套及引用的自定义组件
  for (const pageRoute of appJson.pages) {
    for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
      const pFile = path.join(MP_ROOT, `${pageRoute}${ext}`);
      assert.ok(fs.existsSync(pFile), `缺少页面文件: ${pFile}`);
    }
    const pageJson = JSON.parse(fs.readFileSync(path.join(MP_ROOT, `${pageRoute}.json`), 'utf8'));
    const comps = pageJson.usingComponents || {};
    for (const compRel of Object.values(comps)) {
      const compBase = path.resolve(path.dirname(path.join(MP_ROOT, pageRoute)), compRel);
      for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
        assert.ok(fs.existsSync(`${compBase}${ext}`), `缺少组件文件: ${compBase}${ext}`);
      }
    }
  }

  // 检查 TabBar 图标存在且为合法 PNG 文件头
  for (const tab of appJson.tabBar.list) {
    for (const iconKey of ['iconPath', 'selectedIconPath']) {
      const iconFull = path.join(MP_ROOT, tab[iconKey]);
      assert.ok(fs.existsSync(iconFull), `缺少 TabBar 图标: ${iconFull}`);
      const header = fs.readFileSync(iconFull).subarray(0, 8);
      assert.deepEqual([...header], [137, 80, 78, 71, 13, 10, 26, 10], '图标应为合法 PNG');
    }
  }

  // 检查研究材料未混入 miniprogram/ 且包总大小远小于微信 2MB 限制
  assert.equal(fs.existsSync(path.join(MP_ROOT, 'data-source')), false);
  const totalBytes = calcDirBytes(MP_ROOT);
  assert.ok(totalBytes < 2 * 1024 * 1024, `小程序运行包体积超标: ${totalBytes} bytes`);
});

test('数据采集与人工导入对比工具：支持 HTML 候选提取、CSV 导入解析与差异报告计算', () => {
  const html = '<div>瑞幸 生椰拿铁 橙C美式 深圳消委会实测 563 mg/kg 与 164 mg/kg</div>';
  const extracted = extractCandidatesFromHtml(
    { targetId: 't1', brandId: 'luckin', url: 'https://lkcoffee.com/products?categoryId=0' },
    html
  );
  assert.ok(extracted.extractedDrinkNames.some((n) => n.includes('生椰拿铁')));
  assert.equal(extracted.extractedMeasurements.length, 2);

  const sampleCsv = path.join(ROOT, 'data-source', 'imports', 'sample-import.csv');
  const rows = parseManualImportFile(sampleCsv);
  assert.equal(rows.length, 2);

  const dataset = loadDatasetFromDisk();
  const diff = diffVariantsAgainstCurated(rows, dataset);
  assert.equal(diff.unchangedCount, 1);
  assert.equal(diff.addedCount, 1);
});
