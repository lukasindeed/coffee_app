package com.caffeine.miniapp;

import android.app.Application;
import android.os.Build;
import android.webkit.WebView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.Date;

/**
 * 全局未捕获异常记录：闪退时把堆栈与设备信息写入 filesDir/last_crash.txt，
 * 下次启动时由 MainActivity 直接显示，方便定位真机（如 vivo OriginOS）上的启动问题。
 */
public class CaffeineApp extends Application {
    public static final String CRASH_FILE_NAME = "last_crash.txt";

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                writeCrashReport(thread, throwable);
            } catch (Throwable ignored) {
            }
            if (previous != null) {
                previous.uncaughtException(thread, throwable);
            }
        });
    }

    private void writeCrashReport(Thread thread, Throwable throwable) throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append("咖啡余量 崩溃记录\n");
        sb.append("时间: ").append(new Date()).append('\n');
        sb.append("应用版本: ").append(BuildConfig.VERSION_NAME).append('\n');
        sb.append("设备: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append('\n');
        sb.append("系统: Android ").append(Build.VERSION.RELEASE)
            .append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.content.pm.PackageInfo pi = WebView.getCurrentWebViewPackage();
                if (pi != null) {
                    sb.append("WebView: ").append(pi.packageName).append(' ').append(pi.versionName).append('\n');
                } else {
                    sb.append("WebView: 未找到（系统 WebView 组件缺失或被停用）\n");
                }
            }
        } catch (Throwable t) {
            sb.append("WebView: 读取失败 ").append(t).append('\n');
        }
        sb.append("线程: ").append(thread != null ? thread.getName() : "?").append("\n\n");
        StringWriter sw = new StringWriter();
        throwable.printStackTrace(new PrintWriter(sw));
        sb.append(sw);

        File f = new File(getFilesDir(), CRASH_FILE_NAME);
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            fos.flush();
            fos.getFD().sync();
        }
    }
}
