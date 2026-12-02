package com.caffeine.miniapp;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.net.ssl.HttpsURLConnection;

/**
 * 「咖啡余量」Android 主承载 Activity（兼容 Android 8.0 – Android 16 / vivo OriginOS / 小米澎湃等系统）：
 * - 先执行 setContentView 初始化 DecorView，再安全配置状态栏/导航栏与 WindowInsets，避免 Android 11+ 空指针闪退
 * - 纯本机离线加载 file:///android_asset/www/index.html，零联网权限
 * - 适配挖孔屏、状态栏、底部手势导航条与软键盘安全区
 * - 原生桥接 filesDir 持久化存储与系统文件选择器 (.json 备份导出/恢复)
 */
public class MainActivity extends Activity {
    private static final int REQ_EXPORT_BACKUP = 1001;
    private static final int REQ_IMPORT_BACKUP = 1002;
    private static final int MAX_BACKUP_FILE_BYTES = 16 * 1024 * 1024;
    private static final int MAX_OTA_FETCH_BYTES = 4 * 1024 * 1024;
    private static final String PENDING_EXPORT_CACHE_FILE = "pending_backup_export.json";
    private static final String HOME_ASSET_URL = "file:///android_asset/www/index.html";

    private WebView webView;
    private long lastExitBackPressMs = 0L;
    private final ExecutorService otaHttpExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FAF6F0"));

        // 关键：必须先调用 setContentView 创建 DecorView，之后才能调用 getDecorView() / getWindowInsetsController()
        setContentView(root);
        configureSystemBarsAndInsets(root);

        String previousCrash = readPreviousCrashReport();
        if (previousCrash != null) {
            showCrashReportView(root, previousCrash);
            return;
        }

        try {
            NativeKvStore kvStore = new NativeKvStore(getApplicationContext());

            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#FAF6F0"));
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            configureWebView(webView, kvStore);

            root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            webView.loadUrl(HOME_ASSET_URL);
        } catch (Throwable e) {
            showFallbackErrorView(root, e);
        }
    }

    private String readPreviousCrashReport() {
        try {
            File f = new File(getFilesDir(), CaffeineApp.CRASH_FILE_NAME);
            if (!f.exists() || f.length() == 0) return null;
            byte[] bytes = readAllBytesWithLimit(new FileInputStream(f), 256 * 1024);
            return new String(bytes, StandardCharsets.UTF_8);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void showCrashReportView(final FrameLayout root, final String report) {
        android.widget.LinearLayout col = new android.widget.LinearLayout(this);
        col.setOrientation(android.widget.LinearLayout.VERTICAL);
        col.setPadding(32, 32, 32, 32);

        TextView title = new TextView(this);
        title.setText("上次运行发生了崩溃（请点「复制」后发给开发者）");
        title.setTextColor(Color.parseColor("#A63A2B"));
        title.setTextSize(16f);
        col.addView(title);

        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        TextView body = new TextView(this);
        body.setText(report);
        body.setTextColor(Color.parseColor("#2C1A12"));
        body.setTextSize(11f);
        body.setTextIsSelectable(true);
        scroll.addView(body);
        col.addView(scroll, new android.widget.LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        android.widget.LinearLayout row = new android.widget.LinearLayout(this);
        android.widget.Button copy = new android.widget.Button(this);
        copy.setText("复制");
        copy.setOnClickListener(v -> copyPlainTextToClipboard(report));
        android.widget.Button retry = new android.widget.Button(this);
        retry.setText("清除记录并重试");
        retry.setOnClickListener(v -> {
            //noinspection ResultOfMethodCallIgnored
            new File(getFilesDir(), CaffeineApp.CRASH_FILE_NAME).delete();
            recreate();
        });
        row.addView(copy, new android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(retry, new android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        col.addView(row);

        root.addView(col, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showFallbackErrorView(FrameLayout root, Throwable error) {
        TextView tv = new TextView(this);
        tv.setTextColor(Color.parseColor("#2C1A12"));
        tv.setTextSize(15f);
        tv.setPadding(48, 96, 48, 48);
        tv.setGravity(Gravity.START);
        tv.setText("应用初始化遇到异常（请确认系统 Android System WebView 未被停用）：\n\n"
            + error.getClass().getSimpleName() + ": " + error.getMessage());
        root.addView(tv, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    @SuppressWarnings("deprecation")
    private void configureSystemBarsAndInsets(FrameLayout root) {
        try {
            Window window = getWindow();
            if (window == null) return;

            View decor = window.getDecorView();
            window.setStatusBarColor(Color.parseColor("#FAF6F0"));
            window.setNavigationBarColor(Color.parseColor("#FFFDF9"));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController controller = decor.getWindowInsetsController();
                if (controller != null) {
                    int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    controller.setSystemBarsAppearance(mask, mask);
                }
            } else {
                int flags = decor.getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
                decor.setSystemUiVisibility(flags);
            }

            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (insets == null) return null;
                int left;
                int top;
                int right;
                int bottom;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars()
                            | WindowInsets.Type.displayCutout()
                            | WindowInsets.Type.ime()
                    );
                    left = bars.left;
                    top = bars.top;
                    right = bars.right;
                    bottom = bars.bottom;
                } else {
                    left = insets.getSystemWindowInsetLeft();
                    top = insets.getSystemWindowInsetTop();
                    right = insets.getSystemWindowInsetRight();
                    bottom = insets.getSystemWindowInsetBottom();
                }
                v.setPadding(left, top, right, bottom);
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowInsets.CONSUMED
                    : insets.consumeSystemWindowInsets();
            });
        } catch (Throwable ignored) {
            // 忽略特定厂商 ROM 的状态栏定制差异，确保不闪退
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void configureWebView(WebView wv, NativeKvStore kvStore) {
        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // WebView 页面本身保持严格断网沙箱，所有静态饮品库在线更新均走原生只读 HttpsURLConnection
        settings.setBlockNetworkLoads(true);

        wv.addJavascriptInterface(new AndroidHostBridge(this, kvStore), "AndroidHost");
        wv.setWebChromeClient(new android.webkit.WebChromeClient());

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) {
                    return false;
                }
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("file".equalsIgnoreCase(scheme)
                    && uri.toString().startsWith("file:///android_asset/")) {
                    return false;
                }
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    openExternalBrowser(uri.toString());
                }
                return true;
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript(
                "window.__onAndroidAppResume && window.__onAndroidAppResume()",
                null
            );
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
            "(function(){ return window.__handleAndroidBack ? String(window.__handleAndroidBack()) : 'EXIT'; })()",
            value -> {
                if (value == null || value.contains("EXIT")) {
                    long now = System.currentTimeMillis();
                    if (now - lastExitBackPressMs < 2000L) {
                        finish();
                    } else {
                        lastExitBackPressMs = now;
                        webView.evaluateJavascript(
                            "window.__showAndroidToast && window.__showAndroidToast('再按一次返回桌面')",
                            null
                        );
                    }
                }
            }
        );
    }

    @Override
    protected void onDestroy() {
        try {
            otaHttpExecutor.shutdownNow();
        } catch (Throwable ignored) {
        }
        if (webView != null) {
            try {
                webView.removeJavascriptInterface("AndroidHost");
                webView.destroy();
            } catch (Throwable ignored) {
            }
            webView = null;
        }
        super.onDestroy();
    }

    public void copyPlainTextToClipboard(final String text) {
        runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("咖啡余量", text));
                }
            } catch (Exception ignored) {
            }
        });
    }

    public String readPlainTextFromClipboard() {
        final AtomicReference<String> result = new AtomicReference<>("");
        final CountDownLatch latch = new CountDownLatch(1);
        runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null
                    && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence cs = cm.getPrimaryClip().getItemAt(0).coerceToText(MainActivity.this);
                    if (cs != null) {
                        result.set(cs.toString());
                    }
                }
            } catch (Exception ignored) {
            } finally {
                latch.countDown();
            }
        });
        try {
            //noinspection ResultOfMethodCallIgnored
            latch.await(1500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return result.get();
    }

    public void openExternalBrowser(String url) {
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    public void startExportBackupDocument(String suggestedFileName, String jsonContent) {
        File cacheFile = new File(getCacheDir(), PENDING_EXPORT_CACHE_FILE);
        try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
            fos.write(jsonContent.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        } catch (IOException e) {
            dispatchExportResult(false, false, "", "准备备份数据失败：" + e.getMessage());
            return;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, suggestedFileName);
            startActivityForResult(intent, REQ_EXPORT_BACKUP);
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            cacheFile.delete();
            dispatchExportResult(false, false, "", "无法打开系统文件保存器：" + e.getMessage());
        }
    }

    public void startImportBackupDocument() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "application/json",
                "text/json",
                "text/plain",
                "application/octet-stream"
            });
            startActivityForResult(intent, REQ_IMPORT_BACKUP);
        } catch (Exception e) {
            dispatchImportResult(false, false, "", "", "无法打开系统文件选择器：" + e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_EXPORT_BACKUP) {
            handleExportActivityResult(resultCode, data);
        } else if (requestCode == REQ_IMPORT_BACKUP) {
            handleImportActivityResult(resultCode, data);
        }
    }

    private void handleExportActivityResult(int resultCode, Intent data) {
        File cacheFile = new File(getCacheDir(), PENDING_EXPORT_CACHE_FILE);
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            //noinspection ResultOfMethodCallIgnored
            cacheFile.delete();
            dispatchExportResult(false, true, "", "");
            return;
        }

        Uri uri = data.getData();
        if (!cacheFile.exists()) {
            dispatchExportResult(false, false, "", "待导出的临时备份已过期，请重试");
            return;
        }

        try {
            byte[] payload = readAllBytesWithLimit(new FileInputStream(cacheFile), MAX_BACKUP_FILE_BYTES);
            OutputStream os;
            try {
                os = getContentResolver().openOutputStream(uri, "wt");
            } catch (Exception fallbackErr) {
                os = getContentResolver().openOutputStream(uri, "w");
            }
            if (os == null) {
                throw new IOException("无法写入所选文件路径");
            }
            try (OutputStream out = os) {
                out.write(payload);
                out.flush();
            }
            String fileName = resolveDisplayName(uri, "咖啡余量备份.json");
            dispatchExportResult(true, false, fileName, "");
        } catch (Exception e) {
            dispatchExportResult(false, false, "", "写入文件失败：" + e.getMessage());
        } finally {
            //noinspection ResultOfMethodCallIgnored
            cacheFile.delete();
        }
    }

    private void handleImportActivityResult(int resultCode, Intent data) {
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            dispatchImportResult(false, true, "", "", "");
            return;
        }

        Uri uri = data.getData();
        try {
            InputStream is = getContentResolver().openInputStream(uri);
            if (is == null) {
                throw new IOException("无法读取所选文件");
            }
            byte[] bytes = readAllBytesWithLimit(is, MAX_BACKUP_FILE_BYTES);
            String text = new String(bytes, StandardCharsets.UTF_8);
            if (!text.isEmpty() && text.charAt(0) == '\uFEFF') {
                text = text.substring(1);
            }
            String fileName = resolveDisplayName(uri, "备份文件.json");
            dispatchImportResult(true, false, fileName, text, "");
        } catch (Exception e) {
            dispatchImportResult(false, false, "", "", "读取备份文件失败：" + e.getMessage());
        }
    }

    private static byte[] readAllBytesWithLimit(InputStream input, int maxBytes) throws IOException {
        try (InputStream in = input; ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IOException("文件体积超过 16MB 安全上限");
                }
                bos.write(buffer, 0, read);
            }
            return bos.toByteArray();
        }
    }

    private String resolveDisplayName(Uri uri, String fallbackName) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return fallbackName;
    }

    private void dispatchExportResult(boolean ok, boolean cancelled, String fileName, String message) {
        if (webView == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("cancelled", cancelled);
            obj.put("fileName", fileName);
            obj.put("message", message);
            final String js = "window.__onAndroidBackupExportResult && window.__onAndroidBackupExportResult("
                + obj.toString() + ")";
            runOnUiThread(() -> {
                if (webView != null) webView.evaluateJavascript(js, null);
            });
        } catch (Exception ignored) {
        }
    }

    private void dispatchImportResult(boolean ok, boolean cancelled, String fileName, String content, String message) {
        if (webView == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("cancelled", cancelled);
            obj.put("fileName", fileName);
            obj.put("content", content);
            obj.put("message", message);
            final String js = "window.__onAndroidBackupImportResult && window.__onAndroidBackupImportResult("
                + obj.toString() + ")";
            runOnUiThread(() -> {
                if (webView != null) webView.evaluateJavascript(js, null);
            });
        } catch (Exception ignored) {
        }
    }

    /**
     * 只读 HTTPS 静态 JSON 拉取（仅供饮品库 OTA 热更新使用：强制 https://、仅 GET、禁 Cookie、限 4MB）
     */
    public void fetchRemoteTextAsync(final String requestId, final String urlStr) {
        if (urlStr == null || !urlStr.toLowerCase().startsWith("https://")) {
            dispatchOtaHttpResult(requestId, false, 0, "", "仅支持安全的 https:// 静态更新地址");
            return;
        }
        try {
            otaHttpExecutor.execute(() -> {
                String currentUrl = urlStr;
                HttpURLConnection conn = null;
                try {
                    for (int redirectCount = 0; redirectCount <= 3; redirectCount++) {
                        URL parsedUrl = new URL(currentUrl);
                        if (!"https".equalsIgnoreCase(parsedUrl.getProtocol())) {
                            dispatchOtaHttpResult(requestId, false, 0, "", "拒绝重定向至非 HTTPS 地址");
                            return;
                        }
                        conn = (HttpsURLConnection) parsedUrl.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(8000);
                        conn.setReadTimeout(10000);
                        conn.setUseCaches(false);
                        conn.setRequestProperty("Accept", "application/json,text/plain;q=0.9,*/*;q=0.8");
                        conn.setRequestProperty("User-Agent", "CaffeineRemainder-AndroidOTA/1.2");

                        int status = conn.getResponseCode();
                        if (status == HttpURLConnection.HTTP_MOVED_PERM
                            || status == HttpURLConnection.HTTP_MOVED_TEMP
                            || status == HttpURLConnection.HTTP_SEE_OTHER
                            || status == 307 || status == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null || loc.trim().isEmpty()) {
                                dispatchOtaHttpResult(requestId, false, status, "", "重定向缺少目标地址");
                                return;
                            }
                            URL nextUrl = new URL(parsedUrl, loc.trim());
                            currentUrl = nextUrl.toString();
                            continue;
                        }

                        if (status >= 200 && status < 300) {
                            InputStream is = conn.getInputStream();
                            byte[] bytes = readAllBytesWithLimit(is, MAX_OTA_FETCH_BYTES);
                            String body = new String(bytes, StandardCharsets.UTF_8);
                            if (!body.isEmpty() && body.charAt(0) == '\uFEFF') {
                                body = body.substring(1);
                            }
                            dispatchOtaHttpResult(requestId, true, status, body, "");
                        } else {
                            dispatchOtaHttpResult(requestId, false, status, "", "HTTP " + status);
                        }
                        return;
                    }
                    dispatchOtaHttpResult(requestId, false, 0, "", "重定向次数过多");
                } catch (Exception e) {
                    dispatchOtaHttpResult(
                        requestId,
                        false,
                        0,
                        "",
                        e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "网络请求失败")
                    );
                } finally {
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        } catch (Exception e) {
            dispatchOtaHttpResult(requestId, false, 0, "", "无法启动后台检查线程");
        }
    }

    private void dispatchOtaHttpResult(
        final String requestId,
        final boolean ok,
        final int statusCode,
        final String body,
        final String error
    ) {
        if (webView == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("requestId", requestId != null ? requestId : "");
            obj.put("ok", ok);
            obj.put("statusCode", statusCode);
            obj.put("body", body != null ? body : "");
            obj.put("error", error != null ? error : "");
            final String js = "window.__onAndroidHttpResult && window.__onAndroidHttpResult("
                + obj.toString() + ")";
            runOnUiThread(() -> {
                if (webView != null) webView.evaluateJavascript(js, null);
            });
        } catch (Exception ignored) {
        }
    }
}
