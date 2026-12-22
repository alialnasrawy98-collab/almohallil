package com.almohallil.app;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * التحديث الذاتي: يجلب آخر إصدار منشور في GitHub ويثبته.
 * أندرويد يطلب موافقة المستخدم أول مرة، وبعدها (أندرويد 12 فما فوق) يثبت التطبيق تحديثاته بصمت.
 * النظام نفسه يرفض أي ملف غير موقّع بنفس توقيع التطبيق.
 */
public class Updater extends BroadcastReceiver {

    static final String LATEST = "https://api.github.com/repos/alialnasrawy98-collab/almohallil/releases/latest";
    static volatile File ready = null;

    static HttpURLConnection get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setRequestProperty("User-Agent", "almohallil-app");
        if (c.getResponseCode() != 200) throw new Exception("خادم التحديث " + c.getResponseCode());
        return c;
    }

    /** v1.0.12 ← 12 وهو نفسه versionCode */
    static int code(String tag) {
        try { return Integer.parseInt(tag.substring(tag.lastIndexOf('.') + 1)); } catch (Exception e) { return 0; }
    }

    /** يجلب الإصدار الأحدث إن وُجد. يعيد {ready,version,silent} */
    static synchronized JSONObject check(Context c) throws Exception {
        JSONObject out = new JSONObject();
        long mine = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode();
        JSONObject rel = new JSONObject(new String(NativeBridge.readAll(get(LATEST).getInputStream()), StandardCharsets.UTF_8));
        String tag = rel.getString("tag_name");
        out.put("version", tag);
        out.put("silent", silent(c));
        File dir = new File(c.getCacheDir(), "update"), apk = new File(dir, code(tag) + ".apk");
        if (code(tag) <= mine) {
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            return out.put("ready", false);
        }
        JSONArray as = rel.getJSONArray("assets");
        JSONObject a = null;
        for (int i = 0; i < as.length(); i++) if (as.getJSONObject(i).getString("name").endsWith(".apk")) a = as.getJSONObject(i);
        if (a == null) return out.put("ready", false);
        if (apk.length() != a.getLong("size") || !matches(apk, a.optString("digest"))) {
            dir.mkdirs();
            HttpURLConnection h = get(a.getString("browser_download_url"));
            try (InputStream in = h.getInputStream(); OutputStream os = new FileOutputStream(apk)) { copy(in, os); }
            if (!matches(apk, a.optString("digest"))) { apk.delete(); throw new Exception("ملف التحديث تالف"); }
        }
        ready = apk;
        return out.put("ready", true);
    }

    static void copy(InputStream in, OutputStream os) throws Exception {
        byte[] b = new byte[65536];
        int n;
        while ((n = in.read(b)) > 0) os.write(b, 0, n);
    }

    static boolean matches(File f, String digest) throws Exception {
        if (!f.exists()) return false;
        if (!digest.startsWith("sha256:")) return true;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) md.update(b, 0, n);
        }
        StringBuilder s = new StringBuilder();
        for (byte x : md.digest()) s.append(String.format(java.util.Locale.ROOT, "%02x", x));
        return digest.equals("sha256:" + s);
    }

    /** التثبيت الصامت متاح عندما يكون التطبيق هو من ثبّت نسخته الحالية */
    static boolean silent(Context c) {
        if (Build.VERSION.SDK_INT < 31) return false;
        try { return c.getPackageName().equals(c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getInstallingPackageName()); }
        catch (Exception e) { return false; }
    }

    static void install(Context c) throws Exception {
        File apk = ready;
        if (apk == null || !apk.exists()) throw new Exception("لا يوجد تحديث جاهز");
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream os = s.openWrite("app", 0, apk.length())) {
                copy(in, os);
                s.fsync(os);
            }
            // يجب أن يكون قابلاً للتعديل لأن النظام يضيف إليه نتيجة التثبيت
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, 3, new Intent(c, Updater.class), flags).getIntentSender());
        }
    }

    @Override
    public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null) try { c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { Log.w("Almohallil", "update", e); }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            Log.w("Almohallil", "update failed: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    }
}
