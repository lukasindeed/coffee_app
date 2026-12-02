package com.caffeine.miniapp;

import android.content.Context;
import android.util.Base64;

import org.json.JSONArray;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 基于 Android 应用内部私有持久化目录 (filesDir/caffeine_kv) 的原子键值存储。
 *
 * 特性：
 * 1. 存储在 getFilesDir() 而非缓存目录，系统「清理缓存」不会清除记录。
 * 2. 每次写入采用「写临时文件 -> fd.sync() 刷盘 -> 原子重命名」流程，断电/崩溃不损坏旧数据。
 * 3. 启动时加载至内存字典，读取零磁盘阻塞，与小程序按月分块存储引擎 (cm_records_YYYY-MM) 无缝配合。
 */
public final class NativeKvStore {
    private static final String DIR_NAME = "caffeine_kv";
    private static final String FILE_PREFIX = "k_";
    private static final String FILE_SUFFIX = ".kv";

    private final File storeDir;
    private final ConcurrentHashMap<String, String> cache = new ConcurrentHashMap<>();
    private final Object writeLock = new Object();

    public NativeKvStore(Context context) {
        this.storeDir = new File(context.getFilesDir(), DIR_NAME);
        loadFromDisk();
    }

    private void loadFromDisk() {
        if (!storeDir.exists() && !storeDir.mkdirs()) {
            return;
        }
        File[] files = storeDir.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            String name = file.getName();
            if (name.endsWith(".tmp")) {
                // 清理异常中断遗留的临时文件，保护正式文件不受影响
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                continue;
            }
            if (!name.startsWith(FILE_PREFIX) || !name.endsWith(FILE_SUFFIX) || !file.isFile()) {
                continue;
            }
            try {
                byte[] bytes = readFileBytes(file);
                String text = new String(bytes, StandardCharsets.UTF_8);
                int nl = text.indexOf('\n');
                if (nl > 0) {
                    String key = text.substring(0, nl);
                    String rawJson = text.substring(nl + 1);
                    cache.put(key, rawJson);
                }
            } catch (Exception ignored) {
                // 单个损坏条目不阻塞其余数据读取
            }
        }
    }

    private static byte[] readFileBytes(File file) throws IOException {
        long len = file.length();
        if (len > 32L * 1024L * 1024L) {
            throw new IOException("KV entry too large");
        }
        byte[] buf = new byte[(int) len];
        try (FileInputStream fis = new FileInputStream(file)) {
            int offset = 0;
            while (offset < buf.length) {
                int read = fis.read(buf, offset, buf.length - offset);
                if (read < 0) break;
                offset += read;
            }
            if (offset == buf.length) {
                return buf;
            }
            byte[] exact = new byte[offset];
            System.arraycopy(buf, 0, exact, 0, offset);
            return exact;
        }
    }

    private static void validateKey(String key) throws IOException {
        if (key == null || key.isEmpty() || key.length() > 256) {
            throw new IOException("存储键名长度无效");
        }
        if (key.indexOf('\n') >= 0 || key.indexOf('\r') >= 0) {
            throw new IOException("存储键名包含非法换行符");
        }
    }

    private File fileForKey(String key) {
        String encoded = Base64.encodeToString(
            key.getBytes(StandardCharsets.UTF_8),
            Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING
        );
        return new File(storeDir, FILE_PREFIX + encoded + FILE_SUFFIX);
    }

    public String get(String key) {
        if (key == null || key.isEmpty()) {
            return null;
        }
        return cache.get(key);
    }

    public void set(String key, String rawJsonValue) throws IOException {
        validateKey(key);
        if (rawJsonValue == null) {
            remove(key);
            return;
        }
        synchronized (writeLock) {
            if (!storeDir.exists() && !storeDir.mkdirs()) {
                throw new IOException("无法创建应用存储目录");
            }
            File targetFile = fileForKey(key);
            File tmpFile = new File(storeDir, targetFile.getName() + ".tmp");
            byte[] payload = (key + "\n" + rawJsonValue).getBytes(StandardCharsets.UTF_8);

            try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                fos.write(payload);
                fos.flush();
                fos.getFD().sync();
            }

            if (!tmpFile.renameTo(targetFile)) {
                Files.move(
                    tmpFile.toPath(),
                    targetFile.toPath(),
                    StandardCopyOption.REPLACE_EXISTING
                );
            }
            cache.put(key, rawJsonValue);
        }
    }

    public void remove(String key) throws IOException {
        validateKey(key);
        synchronized (writeLock) {
            File targetFile = fileForKey(key);
            if (targetFile.exists()) {
                Files.deleteIfExists(targetFile.toPath());
            }
            cache.remove(key);
        }
    }

    public String keysJson() {
        List<String> keys = new ArrayList<>(cache.keySet());
        Collections.sort(keys);
        JSONArray arr = new JSONArray();
        for (String k : keys) {
            arr.put(k);
        }
        return arr.toString();
    }
}
