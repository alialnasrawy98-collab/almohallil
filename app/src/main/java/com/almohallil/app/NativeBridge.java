package com.almohallil.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * الجسر بين واجهة التطبيق (HTML/JS) ونظام أندرويد:
 * الشبكة، رفع الملفات إلى Gemini، اختيار الملفات، الحفظ في الهاتف، والتخزين الدائم.
 */
public class NativeBridge {

    final MainActivity act;
    final WebView web;
    final Map<String, File> files = new HashMap<>();
    final Map<String, FileOutputStream> writers = new HashMap<>();
    final Map<String, File> writerFiles = new HashMap<>();

    NativeBridge(MainActivity act, WebView web) {
        this.act = act;
        this.web = web;
    }

    // ---------- أدوات داخلية ----------

    static String err(Throwable e) {
        try {
            JSONObject o = new JSONObject();
            o.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
            return o.toString();
        } catch (Exception x) {
            return "{\"error\":\"unknown\"}";
        }
    }

    void callback(String cbId, String payload) {
        final String js = "window.__nativeCb(" + JSONObject.quote(cbId) + "," + JSONObject.quote(payload) + ")";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    File dataDir() {
        File d = new File(act.getFilesDir(), "data");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    File mediaDir() {
        File d = new File(act.getFilesDir(), "media");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    static String safeName(String key) {
        return key.replaceAll("[^A-Za-z0-9_.\\-]", "_");
    }

    static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }

    String register(File f) {
        String token = UUID.randomUUID().toString();
        synchronized (files) { files.put(token, f); }
        return token;
    }

    File fileFor(String token) {
        synchronized (files) {
            File f = files.get(token);
            if (f != null) return f;
        }
        // الملفات المحفوظة دائماً تُعرَف بمسارها
        if (token != null && token.startsWith("/")) {
            File f = new File(token);
            if (f.exists()) return f;
        }
        return null;
    }

    /** ينسخ ملفاً مختاراً أو مُشاركاً إلى ذاكرة التطبيق ويعيد وصفه. */
    JSONObject importUri(Uri uri, String type) throws Exception {
        ContentResolver cr = act.getContentResolver();
        String name = "file";
        long size = -1;
        try (Cursor c = cr.query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int si = c.getColumnIndex(OpenableColumns.SIZE);
                if (ni >= 0) name = c.getString(ni);
                if (si >= 0) size = c.getLong(si);
            }
        } catch (Exception ignored) {}
        if (type == null) type = cr.getType(uri);
        if (type == null) type = "application/octet-stream";
        File out = new File(mediaDir(), System.currentTimeMillis() + "_" + safeName(name));
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            byte[] buf = new byte[262144];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        JSONObject o = new JSONObject();
        o.put("token", register(out));
        o.put("path", out.getAbsolutePath());
        o.put("url", "file://" + out.getAbsolutePath());
        o.put("name", name);
        o.put("size", size >= 0 ? size : out.length());
        o.put("mime", type);
        return o;
    }

    // ---------- اختيار الملفات ----------

    @JavascriptInterface
    public void pickFile(String cbId, String mime) {
        act.runOnUiThread(() -> act.startPick(cbId, mime));
    }

    // ---------- التحديث الذاتي ----------

    @JavascriptInterface
    public void checkUpdate(String cbId) {
        new Thread(() -> {
            try { callback(cbId, Updater.check(act).toString()); }
            catch (Throwable e) { callback(cbId, err(e)); }
        }).start();
    }

    @JavascriptInterface
    public void installUpdate(String cbId) {
        new Thread(() -> {
            try { Updater.install(act); callback(cbId, "{\"ok\":true}"); }
            catch (Throwable e) { callback(cbId, err(e)); }
        }).start();
    }

    // ---------- روابط التواصل الاجتماعي ----------

    @JavascriptInterface
    public void openSocial(String cbId, String url, boolean pageMode) {
        act.runOnUiThread(() -> act.openSocial(cbId, url, pageMode));
    }

    /** يعيد جدولة الرسالة اليومية بحسب ما حُفظ في «daily». */
    @JavascriptInterface
    public void scheduleDaily(boolean askPermission) {
        act.runOnUiThread(() -> {
            if (askPermission) act.askNotifications();
            DailyReport.schedule(act);
        });
    }

    // ---------- الشبكة ----------

    /** طلب HTTP عام. req = {method,url,headers,body,wantHeaders:[...]} */
    @JavascriptInterface
    public void http(String cbId, String reqJson) {
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                JSONObject req = new JSONObject(reqJson);
                c = (HttpURLConnection) new URL(req.getString("url")).openConnection();
                c.setConnectTimeout(30000);
                c.setReadTimeout(req.optInt("timeoutMs", 900000));
                String method = req.optString("method", "GET");
                c.setRequestMethod(method);
                JSONObject h = req.optJSONObject("headers");
                if (h != null) {
                    Iterator<String> it = h.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        c.setRequestProperty(k, h.getString(k));
                    }
                }
                if (req.has("body") && !req.isNull("body")) {
                    byte[] body = req.getString("body").getBytes(StandardCharsets.UTF_8);
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length);
                    try (OutputStream os = c.getOutputStream()) { os.write(body); }
                }
                int status = c.getResponseCode();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                String text = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
                JSONObject res = new JSONObject();
                res.put("status", status);
                res.put("body", text);
                JSONObject rh = new JSONObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty())
                        rh.put(e.getKey().toLowerCase(), e.getValue().get(0));
                }
                res.put("headers", rh);
                callback(cbId, res.toString());
            } catch (Throwable e) {
                callback(cbId, err(e));
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    /** يرفع ملفاً (فيديو أو PDF) إلى Gemini وينتظر حتى يصبح جاهزاً للتحليل. */
    @JavascriptInterface
    public void geminiUpload(String cbId, String apiKey, String token, String mime) {
        new Thread(() -> {
            try {
                File f = fileFor(token);
                if (f == null) throw new Exception("الملف غير موجود");
                String base = "https://generativelanguage.googleapis.com";
                // 1) بدء الرفع
                HttpURLConnection c = (HttpURLConnection) new URL(base + "/upload/v1beta/files").openConnection();
                c.setRequestMethod("POST");
                c.setConnectTimeout(30000);
                c.setReadTimeout(120000);
                c.setRequestProperty("x-goog-api-key", apiKey);
                c.setRequestProperty("X-Goog-Upload-Protocol", "resumable");
                c.setRequestProperty("X-Goog-Upload-Command", "start");
                c.setRequestProperty("X-Goog-Upload-Header-Content-Length", String.valueOf(f.length()));
                c.setRequestProperty("X-Goog-Upload-Header-Content-Type", mime);
                c.setRequestProperty("Content-Type", "application/json");
                byte[] meta = ("{\"file\":{\"display_name\":" + JSONObject.quote(f.getName()) + "}}").getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                try (OutputStream os = c.getOutputStream()) { os.write(meta); }
                int st = c.getResponseCode();
                if (st >= 400) throw new Exception("بدء الرفع فشل " + st + ": " + new String(readAll(c.getErrorStream()), StandardCharsets.UTF_8));
                String uploadUrl = c.getHeaderField("x-goog-upload-url");
                c.disconnect();
                if (uploadUrl == null) throw new Exception("لم يُرجع الخادم رابط الرفع");

                // 2) رفع البيانات
                HttpURLConnection u = (HttpURLConnection) new URL(uploadUrl).openConnection();
                u.setRequestMethod("POST");
                u.setConnectTimeout(30000);
                u.setReadTimeout(900000);
                u.setRequestProperty("X-Goog-Upload-Offset", "0");
                u.setRequestProperty("X-Goog-Upload-Command", "upload, finalize");
                u.setDoOutput(true);
                u.setFixedLengthStreamingMode(f.length());
                long total = f.length(), sent = 0, lastReport = 0;
                try (OutputStream os = u.getOutputStream(); InputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[262144];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        sent += n;
                        if (sent - lastReport > total / 20) {
                            lastReport = sent;
                            progress(cbId, (int) (sent * 100 / Math.max(1, total)));
                        }
                    }
                }
                int us = u.getResponseCode();
                String body = new String(readAll(us >= 400 ? u.getErrorStream() : u.getInputStream()), StandardCharsets.UTF_8);
                u.disconnect();
                if (us >= 400) throw new Exception("الرفع فشل " + us + ": " + body);
                JSONObject file = new JSONObject(body).getJSONObject("file");

                // 3) انتظار المعالجة
                String name = file.getString("name");
                for (int i = 0; i < 300 && !"ACTIVE".equals(file.optString("state", "ACTIVE")); i++) {
                    if ("FAILED".equals(file.optString("state"))) throw new Exception("فشلت معالجة الملف في Gemini");
                    Thread.sleep(3000);
                    HttpURLConnection g = (HttpURLConnection) new URL(base + "/v1beta/" + name).openConnection();
                    g.setRequestProperty("x-goog-api-key", apiKey);
                    g.setConnectTimeout(30000);
                    g.setReadTimeout(60000);
                    int gs = g.getResponseCode();
                    String gb = new String(readAll(gs >= 400 ? g.getErrorStream() : g.getInputStream()), StandardCharsets.UTF_8);
                    g.disconnect();
                    if (gs < 400) file = new JSONObject(gb);
                }
                callback(cbId, file.toString());
            } catch (Throwable e) {
                callback(cbId, err(e));
            }
        }).start();
    }

    void progress(String cbId, int pct) {
        final String js = "window.__nativeProgress && window.__nativeProgress(" + JSONObject.quote(cbId) + "," + pct + ")";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    // ---------- كتابة الملفات على دفعات (للفيديو الناتج) ----------

    @JavascriptInterface
    public String writeBegin(String name) {
        try {
            String id = UUID.randomUUID().toString();
            File f = new File(mediaDir(), System.currentTimeMillis() + "_" + safeName(name));
            synchronized (writers) {
                writers.put(id, new FileOutputStream(f));
                writerFiles.put(id, f);
            }
            return id;
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public boolean writeChunk(String id, String base64) {
        try {
            FileOutputStream os;
            synchronized (writers) { os = writers.get(id); }
            if (os == null) return false;
            os.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** يغلق الملف ويعيد {token,path,url}. */
    @JavascriptInterface
    public String writeEnd(String id) {
        try {
            FileOutputStream os;
            File f;
            synchronized (writers) {
                os = writers.remove(id);
                f = writerFiles.remove(id);
            }
            if (os == null || f == null) return "{\"error\":\"no writer\"}";
            os.close();
            JSONObject o = new JSONObject();
            o.put("token", register(f));
            o.put("path", f.getAbsolutePath());
            o.put("url", "file://" + f.getAbsolutePath());
            o.put("size", f.length());
            return o.toString();
        } catch (Exception e) {
            return err(e);
        }
    }

    /** ينسخ ملفاً إلى مجلد التنزيلات العام في الهاتف: Download/المحلل المشابه */
    @JavascriptInterface
    public void exportToDownloads(String cbId, String token, String displayName, String mime) {
        new Thread(() -> {
            try {
                File f = fileFor(token);
                if (f == null) throw new Exception("الملف غير موجود");
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, displayName);
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/المحلل المشابه");
                Uri uri = act.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("تعذر إنشاء الملف في التنزيلات");
                try (OutputStream os = act.getContentResolver().openOutputStream(uri); InputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[262144];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                }
                callback(cbId, "{\"ok\":true,\"where\":" + JSONObject.quote("التنزيلات/المحلل المشابه/" + displayName) + "}");
            } catch (Throwable e) {
                callback(cbId, err(e));
            }
        }).start();
    }

    @JavascriptInterface
    public void readBase64(String cbId, String token) {
        new Thread(() -> {
            try {
                File f = fileFor(token);
                if (f == null) throw new Exception("الملف غير موجود");
                byte[] b = readAll(new FileInputStream(f));
                callback(cbId, "{\"data\":\"" + Base64.encodeToString(b, Base64.NO_WRAP) + "\"}");
            } catch (Throwable e) {
                callback(cbId, err(e));
            }
        }).start();
    }

    @JavascriptInterface
    public boolean deleteFile(String token) {
        File f = fileFor(token);
        return f != null && f.delete();
    }

    // ---------- التخزين الدائم (الأساليب، الألعاب، الدروس) ----------

    @JavascriptInterface
    public boolean saveData(String key, String value) {
        try (OutputStream os = new FileOutputStream(new File(dataDir(), safeName(key)))) {
            os.write(value.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String loadData(String key) {
        File f = new File(dataDir(), safeName(key));
        if (!f.exists()) return null;
        try {
            return new String(readAll(new FileInputStream(f)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public String listData(String prefix) {
        JSONArray a = new JSONArray();
        File[] list = dataDir().listFiles();
        if (list != null) for (File f : list) {
            if (f.getName().startsWith(safeName(prefix))) a.put(f.getName());
        }
        return a.toString();
    }

    @JavascriptInterface
    public boolean deleteData(String key) {
        return new File(dataDir(), safeName(key)).delete();
    }

    // ---------- متفرقات ----------

    @JavascriptInterface
    public void toast(String msg) {
        act.runOnUiThread(() -> Toast.makeText(act, msg, Toast.LENGTH_LONG).show());
    }

    @JavascriptInterface
    public void keepScreenOn(boolean on) {
        act.keepScreenOn(on);
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            Vibrator v = (Vibrator) act.getSystemService(android.content.Context.VIBRATOR_SERVICE);
            if (v != null) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public String appVersion() {
        try {
            return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }
}
