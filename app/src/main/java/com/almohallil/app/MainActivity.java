package com.almohallil.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {

    static final int REQ_PICK = 4101;

    WebView web;
    NativeBridge bridge;
    boolean pageReady = false;
    final List<String> pendingShares = new ArrayList<>();
    String pendingPickCb = null;
    SocialBrowser social = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // المتصفح الداخلي قد يحمل تسجيل دخول المستخدم، فلا نفتح التصحيح إلا في نسخة التطوير
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        // أندرويد 15 يمد الواجهة تحت شريط الساعة، فنترك مساحته
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(getColor(R.color.bg));
        frame.setFitsSystemWindows(true);
        frame.addView(web);
        setContentView(frame);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        bridge = new NativeBridge(this, web);
        web.addJavascriptInterface(bridge, "Native");

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d("Almohallil", m.message() + " @" + m.lineNumber());
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                for (String js : pendingShares) view.evaluateJavascript(js, null);
                pendingShares.clear();
            }
        });

        web.loadUrl("file:///android_asset/www/index.html");
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    /** يستقبل ما يشاركه المستخدم من يوتيوب أو تيك توك أو من الملفات. */
    void handleIntent(Intent intent) {
        if (intent != null && "training".equals(intent.getStringExtra("screen"))) {
            intent.removeExtra("screen");
            String js = "window.App && App.go('training')";
            if (pageReady) web.evaluateJavascript(js, null);
            else pendingShares.add(js);
            return;
        }
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        try {
            JSONObject o = new JSONObject();
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream != null) {
                JSONObject f = bridge.importUri(stream, intent.getType());
                o.put("type", "file");
                o.put("file", f);
            } else if (text != null) {
                o.put("type", "text");
                o.put("text", text);
                String subj = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if (subj != null) o.put("subject", subj);
            } else return;
            String js = "window.App && App.onShared(" + o.toString() + ")";
            if (pageReady) web.evaluateJavascript(js, null);
            else pendingShares.add(js);
        } catch (Exception e) {
            Log.e("Almohallil", "share", e);
        }
    }

    /** يفتح المتصفح الداخلي لالتقاط فيديو أو صفحة. */
    void openSocial(String cbId, String url, boolean pageMode) {
        if (social != null) { bridge.callback(cbId, "{\"error\":\"المتصفح مفتوح مسبقاً\"}"); return; }
        if (!SocialBrowser.isWeb(url)) { bridge.callback(cbId, "{\"error\":\"الرابط غير صحيح\"}"); return; }
        try {
            social = new SocialBrowser(this, bridge, cbId, url, pageMode);
            social.open();
        } catch (Exception e) {
            social = null;
            bridge.callback(cbId, NativeBridge.err(e));
        }
    }

    void askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4102);
    }

    void startPick(String cbId, String mime) {
        pendingPickCb = cbId;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime == null || mime.isEmpty() ? "*/*" : mime);
        try {
            startActivityForResult(i, REQ_PICK);
        } catch (Exception e) {
            bridge.callback(cbId, "{\"error\":\"لا يوجد تطبيق لاختيار الملفات\"}");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_PICK || pendingPickCb == null) return;
        final String cb = pendingPickCb;
        pendingPickCb = null;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            bridge.callback(cb, "{\"cancelled\":true}");
            return;
        }
        final Uri uri = data.getData();
        final String type = getContentResolver().getType(uri);
        new Thread(() -> {
            try {
                JSONObject f = bridge.importUri(uri, type);
                bridge.callback(cb, f.toString());
            } catch (Exception e) {
                bridge.callback(cb, NativeBridge.err(e));
            }
        }).start();
    }

    // يثبت التحديث الجاهز بصمت بعد دقيقة من مغادرة التطبيق، إن لم يكن هناك عمل جارٍ
    final Handler later = new Handler(Looper.getMainLooper());
    final Runnable quietUpdate = () -> {
        if (Updater.ready == null || !Updater.silent(this) || social != null || pendingPickCb != null) return;
        web.evaluateJavascript("(window.App && App.idle()) ? '1' : '0'", v -> {
            if (v != null && v.contains("1")) new Thread(() -> {
                try { Updater.install(this); } catch (Exception e) { Log.w("Almohallil", "update", e); }
            }).start();
        });
    };

    @Override
    protected void onStop() {
        super.onStop();
        later.postDelayed(quietUpdate, 60000);
    }

    @Override
    protected void onStart() {
        super.onStart();
        later.removeCallbacks(quietUpdate);
    }

    void keepScreenOn(boolean on) {
        runOnUiThread(() -> {
            if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @Override
    public void onBackPressed() {
        if (social != null) { social.back(); return; }
        if (!pageReady) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.App && App.back()) ? '1' : '0'", value -> {
            if (value == null || !value.contains("1")) finish();
        });
    }
}
