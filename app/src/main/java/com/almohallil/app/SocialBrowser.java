package com.almohallil.app;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * متصفح داخلي ظاهر للمستخدم يفتح رابط التواصل الاجتماعي (بحساب المستخدم إن سجّل الدخول)
 * ثم يلتقط الفيديو المعروض أو محتوى الصفحة. لا يملك أي وصول إلى جسر التطبيق أو المفاتيح.
 */
class SocialBrowser {

    static final int MAX_STEPS = 10;
    static final long MAX_BYTES = 1500L * 1024 * 1024;

    final MainActivity act;
    final NativeBridge bridge;
    final String cbId, target;
    final boolean pageMode;
    final Handler ui = new Handler(Looper.getMainLooper());
    final Set<String> mediaUrls = new LinkedHashSet<>();
    final JSONArray shots = new JSONArray();

    LinearLayout root;
    WebView web;
    TextView status;
    Button action;
    String probe = "", mobileUa, desktopUa;
    boolean desktop, busy = false, closed = false, stopScroll = false;
    int polls = 0;

    SocialBrowser(MainActivity act, NativeBridge bridge, String cbId, String url, boolean pageMode) {
        this.act = act;
        this.bridge = bridge;
        this.cbId = cbId;
        this.target = url;
        this.pageMode = pageMode;
        this.desktop = !pageMode; // نسخة سطح المكتب تعرض روابط الفيديو كاملة
    }

    static boolean isWeb(String u) {
        return u != null && (u.startsWith("https://") || u.startsWith("http://"));
    }

    // ---------- الواجهة ----------

    @SuppressLint("SetJavaScriptEnabled")
    void open() throws Exception {
        probe = new String(NativeBridge.readAll(act.getAssets().open("www/js/social-probe.js")), StandardCharsets.UTF_8);

        root = new LinearLayout(act);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0E1020"));
        root.setFitsSystemWindows(true);
        root.setClickable(true);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        status = new TextView(act);
        status.setTextColor(Color.WHITE);
        status.setTextSize(13);
        status.setPadding(dp(14), dp(10), dp(14), dp(4));
        say(pageMode
                ? "إذا طُلب منك تسجيل الدخول فسجّل، وعندما تظهر الصفحة اضغط «حلّل هذه الصفحة»."
                : "أبحث عن الفيديو... إذا طُلب منك تسجيل الدخول فسجّل ثم اضغط ↻.");
        root.addView(status);

        LinearLayout bar = new LinearLayout(act);
        bar.setPadding(dp(8), 0, dp(8), dp(6));
        action = button(pageMode ? "حلّل هذه الصفحة" : "حلّل هذا الفيديو", v -> onAction());
        bar.addView(action, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(button("↻", v -> { if (!busy) { polls = 0; web.loadUrl(target); } }), new LinearLayout.LayoutParams(dp(54), ViewGroup.LayoutParams.WRAP_CONTENT));
        bar.addView(button("🖥", v -> toggleDesktop()), new LinearLayout.LayoutParams(dp(54), ViewGroup.LayoutParams.WRAP_CONTENT));
        bar.addView(button("✕", v -> cancel()), new LinearLayout.LayoutParams(dp(54), ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(bar);

        web = new WebView(act);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        mobileUa = s.getUserAgentString().replace("; wv", "").replace("Version/4.0 ", "");
        desktopUa = mobileUa.replaceFirst("\\([^)]*\\)", "(X11; Linux x86_64)").replace(" Mobile ", " ");
        s.setUserAgentString(desktop ? desktopUa : mobileUa);
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !isWeb(r.getUrl().toString()); // امنع فتح التطبيقات (fb:// و intent://)
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                String p = r.getUrl().getPath();
                if (isWeb(u) && p != null && (p.contains(".mp4") || p.contains("/video/tos/"))) {
                    String clean = u.replaceAll("&(bytestart|byteend)=\\d*", "").replaceAll("\\?(bytestart|byteend)=\\d*&?", "?");
                    synchronized (mediaUrls) { mediaUrls.remove(clean); mediaUrls.add(clean); }
                }
                return null;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap icon) {
                synchronized (mediaUrls) { mediaUrls.clear(); }
                v.evaluateJavascript(probe, null);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                v.evaluateJavascript(probe, null);
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        act.addContentView(root, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(target);
        if (!pageMode) ui.postDelayed(this::poll, 2500);
    }

    int dp(int v) { return Math.round(v * act.getResources().getDisplayMetrics().density); }

    Button button(String t, View.OnClickListener l) {
        Button b = new Button(act);
        b.setText(t);
        b.setAllCaps(false);
        b.setGravity(Gravity.CENTER);
        b.setOnClickListener(l);
        return b;
    }

    void say(String m) { ui.post(() -> { if (!closed) status.setText(m); }); }

    void toggleDesktop() {
        if (busy) return;
        desktop = !desktop;
        web.getSettings().setUserAgentString(desktop ? desktopUa : mobileUa);
        web.reload();
    }

    void close() {
        if (closed) return;
        closed = true;
        ui.removeCallbacksAndMessages(null);
        CookieManager.getInstance().flush();
        ((ViewGroup) root.getParent()).removeView(root);
        web.destroy();
        act.social = null;
    }

    void cancel() {
        if (closed) return;
        close();
        for (int i = 0; i < shots.length(); i++) bridge.deleteFile(shots.optString(i));
        bridge.callback(cbId, "{\"cancelled\":true}");
    }

    void back() {
        if (!busy && web.canGoBack()) web.goBack();
        else cancel();
    }

    void finish(JSONObject result) {
        ui.post(() -> {
            if (closed) return;
            close();
            bridge.callback(cbId, result.toString());
        });
    }

    interface OnJson { void run(JSONObject o); }

    /** ينفذ دالة من ملف الالتقاط ويعيد ناتجها. */
    void ask(String expr, OnJson then) {
        if (closed) return;
        web.evaluateJavascript(probe + ";JSON.stringify(" + expr + ")", v -> {
            if (closed) return;
            JSONObject o = new JSONObject();
            try {
                Object s = new JSONTokener(v).nextValue();
                if (s instanceof String) o = new JSONObject((String) s);
            } catch (Exception ignored) {}
            then.run(o);
        });
    }

    void onAction() {
        if (busy) { stopScroll = true; return; }
        if (pageMode) startPage(); else grab(true);
    }

    // ---------- التقاط الفيديو ----------

    void poll() {
        if (closed || busy) return;
        if (++polls == 10) say("لم ألتقط الفيديو تلقائياً. سجّل الدخول إن طُلب، شغّل الفيديو، ثم اضغط «حلّل هذا الفيديو».");
        grab(false);
        ui.postDelayed(this::poll, 2000);
    }

    /** manual: ضغط المستخدم الزر، فنقبل الفيديو الظاهر حتى دون مطابقة رقم المنشور. */
    void grab(boolean manual) {
        ask("window.__amh.findVideo()", o -> {
            if (busy) return;
            String page = o.optString("page", web.getUrl());
            if (manual && o.optBoolean("youtube")) {
                JSONObject r = new JSONObject();
                try { r.put("youtube", page); } catch (Exception ignored) {}
                finish(r);
                return;
            }
            if (!manual && !o.optBoolean("sure")) return;
            List<String> direct = new ArrayList<>(), seen = new ArrayList<>();
            if (isWeb(o.optString("url"))) direct.add(o.optString("url"));
            if (manual) synchronized (mediaUrls) { seen.addAll(mediaUrls); }
            if (direct.isEmpty() && seen.isEmpty()) {
                if (manual) say("لم أجد فيديو بعد. شغّل الفيديو لثوانٍ ثم اضغط الزر مرة أخرى، أو جرّب زر 🖥.");
                return;
            }
            busy = true;
            action.setEnabled(false);
            say("وجدت الفيديو، جارٍ جلبه...");
            String title = o.optString("title"), ua = web.getSettings().getUserAgentString();
            new Thread(() -> fetch(direct, seen, page, title, ua)).start();
        });
    }

    void fetch(List<String> direct, List<String> seen, String page, String title, String ua) {
        List<File> temp = new ArrayList<>();
        File out = null;
        try {
            boolean audio = false;
            Exception last = null;
            for (String u : direct) {
                try {
                    File f = download(u, page, ua, temp);
                    if (track(f, "video/") >= 0) { out = f; audio = track(f, "audio/") >= 0; break; }
                } catch (Exception e) { last = e; }
            }
            // المنصات التي تفصل الصوت عن الصورة: اجلب آخر المسارات وادمجها
            if (out == null || !audio) {
                File video = out, sound = null;
                List<File> sounds = new ArrayList<>();
                for (int i = seen.size() - 1, n = 0; i >= 0 && n < 8; i--, n++) {
                    try {
                        File f = download(seen.get(i), page, ua, temp);
                        boolean hv = track(f, "video/") >= 0, ha = track(f, "audio/") >= 0;
                        if (hv && ha && video == null) { video = f; sound = f; break; }
                        if (hv && video == null) video = f;
                        if (ha && !hv) sounds.add(f);
                    } catch (Exception e) { last = e; }
                }
                if (video == null) throw last != null ? last : new Exception("لم أستطع جلب الفيديو من هذه المنصة");
                if (sound == video) { out = video; audio = true; }
                else {
                    out = video;
                    for (File s : sounds) if (Math.abs(duration(s, "audio/") - duration(video, "video/")) < 1500000L) { sound = s; break; }
                    if (sound != null) {
                        File m = newFile("mp4");
                        temp.add(m);
                        try { mux(video, sound, m); out = m; audio = true; } catch (Exception ignored) {}
                    }
                }
            }
            if (closed) { out = null; return; }
            JSONObject r = new JSONObject();
            r.put("token", bridge.register(out));
            r.put("path", out.getAbsolutePath());
            r.put("size", out.length());
            r.put("mime", "video/mp4");
            r.put("name", title.isEmpty() ? "فيديو" : title);
            r.put("page", page);
            r.put("audio", audio);
            finish(r);
        } catch (Throwable e) {
            out = null;
            ui.post(() -> { busy = false; if (!closed) action.setEnabled(true); });
            say("تعذر جلب الفيديو (" + e.getMessage() + "). شغّله ثم اضغط الزر مرة أخرى.");
        } finally {
            for (File f : temp) if (f != out) f.delete();
        }
    }

    File newFile(String ext) {
        return new File(bridge.mediaDir(), System.currentTimeMillis() + "_" + (int) (Math.random() * 100000) + "_social." + ext);
    }

    File download(String url, String page, String ua, List<File> temp) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(30000);
            c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", ua);
            URL p = new URL(page);
            c.setRequestProperty("Referer", p.getProtocol() + "://" + p.getHost() + "/");
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) c.setRequestProperty("Cookie", ck);
            if (c.getResponseCode() >= 400) throw new Exception("رفض الخادم " + c.getResponseCode());
            long total = c.getContentLengthLong(), got = 0, shown = 0;
            if (total > MAX_BYTES) throw new Exception("الفيديو كبير جداً");
            File f = newFile("mp4");
            temp.add(f);
            try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(f)) {
                byte[] buf = new byte[262144];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (closed) throw new Exception("أُلغي");
                    os.write(buf, 0, n);
                    got += n;
                    if (got > MAX_BYTES) throw new Exception("الفيديو كبير جداً");
                    if (got - shown > 1000000) {
                        shown = got;
                        say("جلب الفيديو: " + (total > 0 ? got * 100 / total + "%" : got / 1000000 + " م.ب"));
                    }
                }
            }
            return f;
        } finally {
            c.disconnect();
        }
    }

    static int track(MediaExtractor x, String type) {
        for (int i = 0; i < x.getTrackCount(); i++) {
            String m = x.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
            if (m != null && m.startsWith(type)) return i;
        }
        return -1;
    }

    static int track(File f, String type) {
        MediaExtractor x = new MediaExtractor();
        try { x.setDataSource(f.getAbsolutePath()); return track(x, type); }
        catch (Exception e) { return -1; }
        finally { x.release(); }
    }

    static long duration(File f, String type) {
        MediaExtractor x = new MediaExtractor();
        try {
            x.setDataSource(f.getAbsolutePath());
            return x.getTrackFormat(track(x, type)).getLong(MediaFormat.KEY_DURATION);
        } catch (Exception e) { return Long.MIN_VALUE / 4; }
        finally { x.release(); }
    }

    /** يدمج مسار صورة ومسار صوت في ملف MP4 واحد دون إعادة ترميز. */
    static void mux(File video, File audio, File out) throws Exception {
        MediaExtractor v = new MediaExtractor(), a = new MediaExtractor();
        MediaMuxer m = null;
        try {
            v.setDataSource(video.getAbsolutePath());
            a.setDataSource(audio.getAbsolutePath());
            int vi = track(v, "video/"), ai = track(a, "audio/");
            v.selectTrack(vi);
            a.selectTrack(ai);
            m = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            int vo = m.addTrack(v.getTrackFormat(vi)), ao = m.addTrack(a.getTrackFormat(ai));
            m.start();
            ByteBuffer buf = ByteBuffer.allocate(4 * 1024 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean vd = false, ad = false;
            while (!vd || !ad) {
                boolean useV = !vd && (ad || v.getSampleTime() <= a.getSampleTime());
                MediaExtractor x = useV ? v : a;
                int n = x.readSampleData(buf, 0);
                if (n < 0) { if (useV) vd = true; else ad = true; continue; }
                info.set(0, n, x.getSampleTime(), (x.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0);
                m.writeSampleData(useV ? vo : ao, buf, info);
                if (!x.advance()) { if (useV) vd = true; else ad = true; }
            }
            m.stop();
        } finally {
            v.release();
            a.release();
            if (m != null) m.release();
        }
    }

    // ---------- التقاط الصفحة ----------

    void startPage() {
        busy = true;
        stopScroll = false;
        action.setText("أوقف وحلّل ما جمعته");
        ask("window.__amh.pageStart()", o -> ui.postDelayed(() -> step(0), 900));
    }

    void step(int i) {
        if (closed) return;
        say("أتصفح الصفحة وأجمع المنشورات... " + (i + 1) + " من " + MAX_STEPS + "، لا تلمس الشاشة.");
        shot(() -> ask("window.__amh.pageStep()", o -> {
            if (stopScroll || i + 1 >= MAX_STEPS || o.optBoolean("end")) endPage();
            else ui.postDelayed(() -> step(i + 1), 2200);
        }));
    }

    void shot(Runnable then) {
        int[] at = new int[2];
        web.getLocationInWindow(at);
        int w = web.getWidth(), h = web.getHeight();
        if (w <= 0 || h <= 0) { then.run(); return; }
        float k = Math.min(1f, 800f / w);
        Bitmap b = Bitmap.createBitmap(Math.round(w * k), Math.round(h * k), Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(act.getWindow(), new Rect(at[0], at[1], at[0] + w, at[1] + h), b, res -> {
                if (closed) return;
                if (res == PixelCopy.SUCCESS) {
                    File f = newFile("jpg");
                    try (OutputStream os = new FileOutputStream(f)) {
                        b.compress(Bitmap.CompressFormat.JPEG, 72, os);
                        shots.put(f.getAbsolutePath());
                    } catch (Exception ignored) {}
                }
                b.recycle();
                then.run();
            }, ui);
        } catch (Exception e) {
            then.run();
        }
    }

    void endPage() {
        ask("window.__amh.pageEnd()", o -> {
            try { o.put("shots", shots); } catch (Exception ignored) {}
            finish(o);
        });
    }
}
