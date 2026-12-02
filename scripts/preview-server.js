#!/usr/bin/env node
/**
 * scripts/preview-server.js
 * 「咖啡余量」本地高保真微信小程序预览服务器（无第三方重依赖）
 *
 * 作用：
 * - 直接把 miniprogram/core/* 与 miniprogram/data/coffee-catalog.js 动态打包输出给浏览器端运行
 * - 100% 复用真实核心纯函数、真实 Canvas 2D 代谢曲线渲染器与本机分块存储引擎
 * - 支持窄屏 (320px)、常规屏 (375px)、大字号模式、底部安全区与离线断网状态验证
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PREVIEW_DIR = path.join(ROOT_DIR, 'preview');
const MP_DIR = path.join(ROOT_DIR, 'miniprogram');
const OTA_DIR = path.join(ROOT_DIR, 'dist', 'ota');
const PORT = Number(process.env.PORT) || 4173;

const BUNDLED_MODULES = [
  { id: './time', file: path.join(MP_DIR, 'core', 'time.js') },
  { id: './metabolism', file: path.join(MP_DIR, 'core', 'metabolism.js') },
  { id: './catalog', file: path.join(MP_DIR, 'core', 'catalog.js') },
  { id: './catalog-ota', file: path.join(MP_DIR, 'core', 'catalog-ota.js') },
  { id: './storage', file: path.join(MP_DIR, 'core', 'storage.js') },
  { id: './backup', file: path.join(MP_DIR, 'core', 'backup.js') },
  { id: './chart-renderer', file: path.join(MP_DIR, 'core', 'chart-renderer.js') },
  { id: './coffee-catalog', file: path.join(MP_DIR, 'data', 'coffee-catalog.js') }
];

function buildBrowserCoreBundle() {
  const parts = [
    '(function(global) {',
    '  const factories = {};',
    '  const cache = {};',
    '  function normalizeReq(req) {',
    '    const base = req.split("/").pop().replace(/\\.js$/, "");',
    '    return "./" + base;',
    '  }',
    '  function requireMod(id) {',
    '    const key = normalizeReq(id);',
    '    if (cache[key]) return cache[key].exports;',
    '    if (!factories[key]) throw new Error("Module not found in preview bundle: " + id);',
    '    const mod = { exports: {} };',
    '    cache[key] = mod;',
    '    factories[key](mod, mod.exports, requireMod);',
    '    return mod.exports;',
    '  }'
  ];

  for (const m of BUNDLED_MODULES) {
    const code = fs.readFileSync(m.file, 'utf8');
    parts.push(`  factories[${JSON.stringify(m.id)}] = function(module, exports, require) {\n${code}\n  };`);
  }

  parts.push(
    '  global.CaffeineMiniCore = {',
    '    time: requireMod("./time"),',
    '    metabolism: requireMod("./metabolism"),',
    '    catalog: requireMod("./catalog"),',
    '    catalogOta: requireMod("./catalog-ota"),',
    '    storage: requireMod("./storage"),',
    '    backup: requireMod("./backup"),',
    '    chartRenderer: requireMod("./chart-renderer"),',
    '    COFFEE_CATALOG: requireMod("./coffee-catalog")',
    '  };',
    '})(window);'
  );

  return parts.join('\n');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png'
};

const publicFiles = new Map([
  ['/', path.join(PREVIEW_DIR, 'index.html')],
  ...['index.html', 'styles.css', 'app.js'].map(name => ['/' + name, path.join(PREVIEW_DIR, name)])
]);
for (const tab of ['today', 'records', 'catalog', 'mine']) {
  for (const suffix of ['', '-active']) {
    const name = tab + suffix + '.png';
    publicFiles.set('/assets/tabs/' + name, path.join(MP_DIR, 'assets', 'tabs', name));
  }
}

function createPreviewServer() {
  return http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];

    if (cleanUrl === '/bundle.js') {
      const js = buildBrowserCoreBundle();
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(js);
      return;
    }

    if (cleanUrl === '/ota/manifest.json' || cleanUrl === '/ota/coffee-catalog.ota.json') {
      const otaFile = path.join(OTA_DIR, path.basename(cleanUrl));
      if (fs.existsSync(otaFile)) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        res.end(fs.readFileSync(otaFile));
        return;
      }
    }

    const filePath = publicFiles.get(cleanUrl);
    if (!filePath || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(fs.readFileSync(filePath));
  });
}

if (require.main === module) {
  const server = createPreviewServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`☕ 「咖啡余量」本地预览模拟器已启动: http://127.0.0.1:${PORT}`);
  });
}

module.exports = {
  createPreviewServer,
  buildBrowserCoreBundle
};
