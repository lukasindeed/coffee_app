package com.caffeine.miniapp;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;

import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

import java.lang.reflect.Field;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = {26, 30, 34}, application = CaffeineApp.class)
public class MainActivityLaunchTest {

    private static void collectText(View v, StringBuilder out) {
        if (v instanceof TextView) {
            out.append(((TextView) v).getText()).append('\n');
        }
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                collectText(g.getChildAt(i), out);
            }
        }
    }

    @Test
    public void launchesWithoutCrashAndCreatesWebView() throws Exception {
        ActivityController<MainActivity> controller = Robolectric.buildActivity(MainActivity.class);
        controller.create().start().resume().visible();
        MainActivity activity = controller.get();

        assertFalse("Activity 不应在启动时被 finish", activity.isFinishing());

        StringBuilder text = new StringBuilder();
        collectText(activity.getWindow().getDecorView(), text);
        assertFalse("启动出现错误页: " + text, text.toString().contains("初始化遇到异常"));
        assertFalse("启动出现崩溃记录页: " + text, text.toString().contains("上次运行发生了崩溃"));

        Field f = MainActivity.class.getDeclaredField("webView");
        f.setAccessible(true);
        assertNotNull("WebView 应已创建", f.get(activity));

        controller.pause().stop().destroy();
    }
}
