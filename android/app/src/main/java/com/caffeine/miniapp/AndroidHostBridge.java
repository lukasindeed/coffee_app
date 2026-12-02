package com.caffeine.miniapp;

import android.webkit.JavascriptInterface;

/**
 * 暴露给本地离线 WebView 的 window.AndroidHost 原生能力桥接。
 */
public final class AndroidHostBridge {
    private static final String APP_VERSION = BuildConfig.VERSION_NAME;

    private final MainActivity activity;
    private final NativeKvStore store;

    public AndroidHostBridge(MainActivity activity, NativeKvStore store) {
        this.activity = activity;
        this.store = store;
    }

    @JavascriptInterface
    public boolean isNativeApp() {
        return true;
    }

    @JavascriptInterface
    public String getAppVersion() {
        return APP_VERSION;
    }

    @JavascriptInterface
    public String kvGet(String key) {
        return store.get(key);
    }

    @JavascriptInterface
    public String kvSet(String key, String rawJson) {
        try {
            store.set(key, rawJson);
            return "OK";
        } catch (Exception e) {
            return "ERR:" + (e.getMessage() != null ? e.getMessage() : "本机持久化写入失败");
        }
    }

    @JavascriptInterface
    public String kvRemove(String key) {
        try {
            store.remove(key);
            return "OK";
        } catch (Exception e) {
            return "ERR:" + (e.getMessage() != null ? e.getMessage() : "本机持久化删除失败");
        }
    }

    @JavascriptInterface
    public String kvKeysJson() {
        return store.keysJson();
    }

    @JavascriptInterface
    public boolean copyToClipboard(final String text) {
        activity.copyPlainTextToClipboard(text != null ? text : "");
        return true;
    }

    @JavascriptInterface
    public String readClipboard() {
        return activity.readPlainTextFromClipboard();
    }

    @JavascriptInterface
    public void exportBackupToFile(final String suggestedFileName, final String jsonContent) {
        activity.runOnUiThread(() -> activity.startExportBackupDocument(
            suggestedFileName != null && !suggestedFileName.trim().isEmpty()
                ? suggestedFileName.trim()
                : "咖啡余量备份.json",
            jsonContent != null ? jsonContent : ""
        ));
    }

    @JavascriptInterface
    public void importBackupFromFile() {
        activity.runOnUiThread(activity::startImportBackupDocument);
    }

    @JavascriptInterface
    public void openExternalUrl(final String url) {
        activity.runOnUiThread(() -> activity.openExternalBrowser(url));
    }

    @JavascriptInterface
    public void fetchRemoteText(final String requestId, final String url) {
        activity.fetchRemoteTextAsync(
            requestId != null ? requestId : "",
            url != null ? url.trim() : ""
        );
    }
}
