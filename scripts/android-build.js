#!/usr/bin/env node
/**
 * scripts/android-build.js
 * 一键同步核心代码与咖啡库并构建已签名的 Android APK 安装包。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { syncAndroidAssets } = require('./android-sync');

const ROOT_DIR = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT_DIR, 'android');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DEFAULT_TOOLCHAIN_DIR = path.join(
  process.env.HOME || '/home/lukasindeed',
  '.cache',
  'android-toolchain'
);

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'java'))) {
    return process.env.JAVA_HOME;
  }
  const cachedJdk = path.join(DEFAULT_TOOLCHAIN_DIR, 'jdk-17.0.2');
  if (fs.existsSync(path.join(cachedJdk, 'bin', 'java'))) {
    return cachedJdk;
  }
  return '';
}

function resolveAndroidSdk() {
  const envSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (envSdk && fs.existsSync(envSdk)) {
    return envSdk;
  }
  const cachedSdk = path.join(DEFAULT_TOOLCHAIN_DIR, 'sdk');
  if (fs.existsSync(cachedSdk)) {
    return cachedSdk;
  }
  return '';
}

function resolveGradleBinary() {
  const cachedGradle = path.join(DEFAULT_TOOLCHAIN_DIR, 'gradle-8.7', 'bin', 'gradle');
  if (fs.existsSync(cachedGradle)) {
    return cachedGradle;
  }
  const gradlew = path.join(ANDROID_DIR, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  if (fs.existsSync(gradlew)) {
    return gradlew;
  }
  return 'gradle';
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function main() {
  const isDebug = process.argv.includes('--debug');
  const syncRes = syncAndroidAssets();
  console.log(`📦 已同步核心代码与 31 品牌咖啡库 (${(syncRes.bundleBytes / 1024).toFixed(1)} KB)`);

  const javaHome = resolveJavaHome();
  const androidSdk = resolveAndroidSdk();
  const gradleBin = resolveGradleBinary();

  const env = { ...process.env };
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    env.PATH = `${path.join(javaHome, 'bin')}${path.delimiter}${env.PATH || ''}`;
  }
  if (androidSdk) {
    env.ANDROID_HOME = androidSdk;
    env.ANDROID_SDK_ROOT = androidSdk;
  }
  if (!env.GRADLE_USER_HOME && fs.existsSync(DEFAULT_TOOLCHAIN_DIR)) {
    const gradleHome = path.join(DEFAULT_TOOLCHAIN_DIR, 'gradle-home');
    fs.mkdirSync(gradleHome, { recursive: true });
    env.GRADLE_USER_HOME = gradleHome;
  }

  const taskName = isDebug ? 'assembleDebug' : 'assembleRelease';
  const hasGradleCache =
    env.GRADLE_USER_HOME && fs.existsSync(path.join(env.GRADLE_USER_HOME, 'caches'));
  const gradleArgs = [taskName, '--no-daemon'];
  if (hasGradleCache && !process.argv.includes('--online')) {
    gradleArgs.push('--offline');
  }
  console.log(`🔨 开始编译 Android 安装包 (${gradleArgs.join(' ')})...`);

  let buildRes = spawnSync(gradleBin, gradleArgs, {
    cwd: ANDROID_DIR,
    env,
    stdio: 'inherit'
  });

  if (buildRes.status !== 0 && gradleArgs.includes('--offline')) {
    console.log('⚠️ 离线缓存未命中全部依赖，自动切换联网模式重试...');
    buildRes = spawnSync(gradleBin, [taskName, '--no-daemon'], {
      cwd: ANDROID_DIR,
      env,
      stdio: 'inherit'
    });
  }

  if (buildRes.status !== 0) {
    process.exit(buildRes.status || 1);
  }

  const variantDir = isDebug ? 'debug' : 'release';
  const expectedApk = path.join(
    ANDROID_DIR,
    'app',
    'build',
    'outputs',
    'apk',
    variantDir,
    isDebug ? 'app-debug.apk' : 'app-release.apk'
  );

  if (!fs.existsSync(expectedApk)) {
    throw new Error(`未找到编译产物: ${expectedApk}`);
  }

  const metadata = JSON.parse(fs.readFileSync(path.join(path.dirname(expectedApk), 'output-metadata.json'), 'utf8'));
  const version = metadata.elements[0].versionName;
  if (!isDebug) {
    const verifierName = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';
    const verifier = androidSdk ? path.join(androidSdk, 'build-tools', '34.0.0', verifierName) : verifierName;
    const checked = spawnSync(verifier, ['verify', '--print-certs', expectedApk], { env, encoding: 'utf8' });
    const fingerprint = checked.stdout?.match(/certificate SHA-256 digest: ([0-9a-f]+)/i)?.[1];
    if (checked.status !== 0 || fingerprint !== '9eed4de20dbbc3064c9bf707b0cc1208e7b6e06303d7ba9436b55a7c85144a23') {
      throw new Error('正式 APK 的签名验证失败或与现有发行证书不一致');
    }
  }
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const cnOut = path.join(DIST_DIR, `咖啡余量-v${version}${isDebug ? '' : '-android'}.apk`);
  const enOut = path.join(DIST_DIR, `caffeine-remainder-v${version}${isDebug ? '' : '-release'}.apk`);
  fs.copyFileSync(expectedApk, cnOut);
  fs.copyFileSync(expectedApk, enOut);

  const stat = fs.statSync(cnOut);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
  const digest = sha256File(cnOut);

  console.log('\n🎉 Android APK 打包成功！');
  console.log(`   中文安装包: ${path.relative(ROOT_DIR, cnOut)} (${sizeMb} MB)`);
  console.log(`   英文别名包: ${path.relative(ROOT_DIR, enOut)} (${sizeMb} MB)`);
  console.log(`   SHA-256   : ${digest}`);
}

if (require.main === module) {
  main();
}
