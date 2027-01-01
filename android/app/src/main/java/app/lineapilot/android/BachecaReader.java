package app.lineapilot.android;
import android.app.Activity;
import android.app.Dialog;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;

/** Reads the shift of the day from the company's Bacheca (bacheca.js). The driver signs in on
 *  the real page, shown by login(); name and password are never read nor stored here: what
 *  stays on the phone is the page's own access (cookies), deleted by logout() and with the app.
 *  The page is opened only from its own domain and has no bridge to the app. */
final class BachecaReader {
    static final String DOMAIN = "fsbusitalia.com";
    /** {"page": text of the script} | {"error": true} | {"closed": true} */
    interface Result { void on(JSONObject data); }

    private final Activity activity;
    private final ViewGroup root;
    private final Result result;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private Dialog dialog;
    private String script = "", target = "";
    private int ticks, returns, quiet;
    private boolean busy, loading;
    private final Runnable look = this::look;

    BachecaReader(Activity activity, ViewGroup root, Result result) { this.activity = activity; this.root = root; this.result = result; }

    /** The sign-in window is open. */
    boolean showing() { return dialog != null; }

    static boolean allowed(String scheme, String host) {
        if (!"https".equals(scheme) || host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        return h.equals(DOMAIN) || h.endsWith("." + DOMAIN);
    }
    private static boolean allowed(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url); return allowed(u.getScheme(), u.getHost());
    }

    /** Reads without showing anything: the answer may be that a sign-in is needed. */
    void check(String url, String script) {
        if (dialog != null || !allowed(url)) return;
        open(url, script);
        web.setVisibility(View.INVISIBLE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    /** The page itself, for the driver to sign in; closes by itself on the shift of the day. */
    void login(String url, String script) {
        if (!allowed(url)) { finish("closed", true); return; }
        open(url, script);
        LinearLayout box = new LinearLayout(activity); box.setOrientation(LinearLayout.VERTICAL); box.setBackgroundColor(0xffffffff);
        box.setOnApplyWindowInsetsListener((v, i) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) { android.graphics.Insets s = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); v.setPadding(s.left, s.top, s.right, s.bottom); }
            else v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i;
        });
        LinearLayout head = new LinearLayout(activity); head.setGravity(Gravity.CENTER_VERTICAL); head.setPadding(dp(16), dp(4), dp(4), dp(4));
        TextView title = new TextView(activity); title.setText("Bacheca aziendale"); title.setTextSize(18); title.setTextColor(0xff0f172a); title.setTypeface(null, android.graphics.Typeface.BOLD);
        TextView close = new TextView(activity); close.setText("Chiudi"); close.setTextSize(16); close.setTextColor(0xff1d5fd1); close.setGravity(Gravity.CENTER);
        close.setMinHeight(dp(48)); close.setMinWidth(dp(72)); close.setOnClickListener(v -> finish("closed", true));
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1)); head.addView(close, new LinearLayout.LayoutParams(-2, -2));
        TextView note = new TextView(activity); note.setText("Accedi e attiva «Resta Connesso». LineaPilot non legge e non salva nome utente e password.");
        note.setTextSize(13); note.setTextColor(0xff475569); note.setPadding(dp(16), 0, dp(16), dp(8));
        box.addView(head); box.addView(note); box.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        dialog = new Dialog(activity, android.R.style.Theme_Material_Light_NoActionBar);
        dialog.setContentView(box);
        dialog.setOnCancelListener(d -> finish("closed", true));
        dialog.show();
    }

    /** Deletes everything the Bacheca left on this phone (the app itself uses no cookies). */
    void logout() {
        close();
        CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush();
        WebStorage.getInstance().getOrigins(all -> { if (all != null) for (Object o : all.keySet()) if (allowed(String.valueOf(o))) WebStorage.getInstance().deleteOrigin(String.valueOf(o)); });
    }

    void close() {
        handler.removeCallbacks(look);
        Dialog d = dialog; dialog = null;
        if (d != null) { d.setOnCancelListener(null); d.dismiss(); }
        WebView w = web; web = null;
        if (w != null) { w.stopLoading(); if (w.getParent() instanceof ViewGroup) ((ViewGroup) w.getParent()).removeView(w); w.destroy(); }
    }

    private void open(String url, String script) {
        close();
        this.script = script; target = url; ticks = 0; returns = 0; quiet = 0; busy = false; loading = true;
        web = new WebView(activity);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
        s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return r.isForMainFrame() && !allowed(r.getUrl().toString()); }
            @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap b) { loading = true; }
            @Override public void onPageFinished(WebView v, String u) { loading = false; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame() && v == web) handler.post(() -> { if (v == web) finish("error", true); }); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { if (v == web) finish("error", true); return true; }
        });
        web.loadUrl(url);
        handler.postDelayed(look, 700);
    }

    private void look() {
        WebView w = web; if (w == null) return;
        handler.postDelayed(look, 700);
        if (busy) return;
        // About 35 seconds for a silent check; the sign-in window waits for the driver.
        if (dialog == null && ++ticks > 50) { finish("error", true); return; }
        if (loading || !allowed(w.getUrl())) return;
        busy = true;
        w.evaluateJavascript(script, value -> {
            if (w != web) return;
            busy = false;
            try {
                // The value is the script's text, written as a JSON string.
                Object text = new org.json.JSONTokener(value).nextValue();
                if (!(text instanceof String) || ((String) text).length() > 60000) return;
                JSONObject d = new JSONObject((String) text);
                if (d.optBoolean("ready")) { CookieManager.getInstance().flush(); finish("page", text); return; }
                if (d.optBoolean("login")) { if (dialog == null) finish("page", text); return; }
                if (d.optBoolean("stay")) return;
                // The page of the day without a service (day off): said after a few seconds. Signed
                // in but left on another page (the home of the Bacheca): back to the shift.
                String path = Uri.parse(w.getUrl()).getPath();
                if (String.valueOf(Uri.parse(target).getPath()).equals(path)) { if (++quiet > 9) finish("page", "{\"none\":true}"); }
                else if (returns < 3) { returns++; loading = true; w.loadUrl(target); }
            } catch (Exception ignored) {}
        });
    }

    private void finish(String key, Object value) {
        close();
        JSONObject o = new JSONObject(); try { o.put(key, value); } catch (org.json.JSONException ignored) {}
        result.on(o);
    }
    private int dp(float v) { return Math.round(v * activity.getResources().getDisplayMetrics().density); }
}
