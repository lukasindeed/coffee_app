/**
 * android/web-src/storage-adapter.js
 * Android 原生持久化存储适配器（兼容 Node 单元测试、浏览器降级与无存储受限环境）
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CaffeineAndroidStorage = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const FALLBACK_PREFIX = 'caffeine_android_fallback__';

  function isNativeBridgeAvailable(hostObj) {
    try {
      return Boolean(hostObj && hostObj.isNativeApp());
    } catch (_) {
      return false;
    }
  }

  function createNativeBridgeStorageAdapter(hostObj) {
    return {
      mode: 'android-native-fs',
      getSync(key) {
        const raw = hostObj.kvGet(String(key));
        if (raw === null || raw === undefined || raw === '') {
          return undefined;
        }
        return JSON.parse(raw);
      },
      setSync(key, value) {
        const serialized = JSON.stringify(value);
        const status = hostObj.kvSet(String(key), serialized);
        if (typeof status !== 'string' || !status.startsWith('OK')) {
          const msg =
            typeof status === 'string' && status.startsWith('ERR:')
              ? status.slice(4)
              : 'Android 原生存储写入失败';
          throw new Error(msg);
        }
      },
      removeSync(key) {
        const status = hostObj.kvRemove(String(key));
        if (typeof status !== 'string' || !status.startsWith('OK')) {
          const msg =
            typeof status === 'string' && status.startsWith('ERR:')
              ? status.slice(4)
              : 'Android 原生存储删除失败';
          throw new Error(msg);
        }
      },
      keysSync() {
        const raw = hostObj.kvKeysJson();
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      }
    };
  }

  function createWebFallbackStorageAdapter(webStorage) {
    return {
      mode: 'web-localstorage-fallback',
      getSync(key) {
        const raw = webStorage.getItem(FALLBACK_PREFIX + key);
        if (raw === null) return undefined;
        return JSON.parse(raw);
      },
      setSync(key, value) {
        webStorage.setItem(FALLBACK_PREFIX + key, JSON.stringify(value));
      },
      removeSync(key) {
        webStorage.removeItem(FALLBACK_PREFIX + key);
      },
      keysSync() {
        const out = [];
        for (let i = 0; i < webStorage.length; i += 1) {
          const k = webStorage.key(i);
          if (k && k.startsWith(FALLBACK_PREFIX)) {
            out.push(k.slice(FALLBACK_PREFIX.length));
          }
        }
        return out;
      }
    };
  }

  function createInMemoryFallbackAdapter() {
    const mem = new Map();
    return {
      mode: 'memory-fallback',
      getSync(key) {
        return mem.has(key) ? JSON.parse(mem.get(key)) : undefined;
      },
      setSync(key, value) {
        mem.set(String(key), JSON.stringify(value));
      },
      removeSync(key) {
        mem.delete(String(key));
      },
      keysSync() {
        return [...mem.keys()].sort();
      }
    };
  }

  function safeResolveWebStorage(explicitStorage) {
    if (explicitStorage !== undefined) return explicitStorage;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const probeKey = FALLBACK_PREFIX + '__probe__';
        window.localStorage.setItem(probeKey, '1');
        window.localStorage.removeItem(probeKey);
        return window.localStorage;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function createAndroidStorageAdapter(options = {}) {
    const hostObj =
      options.hostObj !== undefined
        ? options.hostObj
        : typeof window !== 'undefined'
          ? window.AndroidHost
          : null;

    if (isNativeBridgeAvailable(hostObj)) {
      return createNativeBridgeStorageAdapter(hostObj);
    }

    const webStorage = safeResolveWebStorage(options.webStorage);
    if (webStorage) {
      return createWebFallbackStorageAdapter(webStorage);
    }

    return createInMemoryFallbackAdapter();
  }

  return {
    isNativeBridgeAvailable,
    createNativeBridgeStorageAdapter,
    createWebFallbackStorageAdapter,
    createInMemoryFallbackAdapter,
    createAndroidStorageAdapter
  };
});
