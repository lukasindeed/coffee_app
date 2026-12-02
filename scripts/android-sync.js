#!/usr/bin/env node
/**
 * scripts/android-sync.js
 * 将 miniprogram/core/*、miniprogram/data/coffee-catalog.js、TabBar 图标与 android/web-src/*
 * 同步打包至 android/app/src/main/assets/www/，确保小程序与安卓 App 共享唯一核心代码源。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { buildBrowserCoreBundle } = require('./preview-server');

const ROOT_DIR = path.resolve(__dirname, '..');
const MP_TABS_DIR = path.join(ROOT_DIR, 'miniprogram', 'assets', 'tabs');
const WEB_SRC_DIR = path.join(ROOT_DIR, 'android', 'web-src');
const ANDROID_ASSETS_WWW_DIR = path.join(
  ROOT_DIR,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'www'
);

const WEB_SRC_FILES = [
  'index.html',
  'styles.css',
  'storage-adapter.js',
  'app.js'
];

const TAB_ICON_FILES = [
  'today.png',
  'today-active.png',
  'records.png',
  'records-active.png',
  'catalog.png',
  'catalog-active.png',
  'mine.png',
  'mine-active.png'
];

function syncAndroidAssets() {
  const tabsOutDir = path.join(ANDROID_ASSETS_WWW_DIR, 'assets', 'tabs');
  fs.mkdirSync(tabsOutDir, { recursive: true });

  const bundleJs = buildBrowserCoreBundle();
  const bundlePath = path.join(ANDROID_ASSETS_WWW_DIR, 'bundle.js');
  fs.writeFileSync(bundlePath, bundleJs, 'utf8');

  for (const fileName of WEB_SRC_FILES) {
    const src = path.join(WEB_SRC_DIR, fileName);
    const dest = path.join(ANDROID_ASSETS_WWW_DIR, fileName);
    if (!fs.existsSync(src)) {
      throw new Error(`缺少 Android 前端源文件: ${src}`);
    }
    fs.copyFileSync(src, dest);
  }

  for (const iconName of TAB_ICON_FILES) {
    const src = path.join(MP_TABS_DIR, iconName);
    const dest = path.join(tabsOutDir, iconName);
    if (!fs.existsSync(src)) {
      throw new Error(`缺少 TabBar 图标资源: ${src}`);
    }
    fs.copyFileSync(src, dest);
  }

  return {
    outputDir: ANDROID_ASSETS_WWW_DIR,
    bundleBytes: Buffer.byteLength(bundleJs, 'utf8'),
    copiedWebFiles: WEB_SRC_FILES.length,
    copiedIcons: TAB_ICON_FILES.length
  };
}

if (require.main === module) {
  const res = syncAndroidAssets();
  const kb = (res.bundleBytes / 1024).toFixed(1);
  console.log(
    `✅ Android 离线资源同步完成 -> ${path.relative(ROOT_DIR, res.outputDir)} (核心包 bundle.js: ${kb} KB)`
  );
}

module.exports = {
  syncAndroidAssets,
  ANDROID_ASSETS_WWW_DIR
};
