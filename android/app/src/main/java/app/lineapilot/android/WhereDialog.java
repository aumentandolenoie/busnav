package app.lineapilot.android;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** "Dove va?": draws the view computed by the web layer (dovesiva.js, passeggeri.js), the same
 *  for iOS, Android and web. Only a window over the driving screen: GPS and voice go on. */
final class WhereDialog {
    interface Host {
        /** Request to the web layer; the answer comes back in show(view). */
        void ask(int seq, String act, String query);
        boolean pinned(int stop);
        void togglePin(int stop);
        void showOnMap(double lat, double lng);
        void pickOnMap();
        void dictate();
    }

    private final Context c;
    private final Host host;
    private final boolean night;
    private final Dialog dialog;
    private final TextView title, sub, foot, back;
    private final LinearLayout form, body, buttons;
    private final ScrollView scroll;
    final EditText input;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private JSONObject view;
    private int seq;
    private boolean setting;
    private final Runnable search = () -> ask("search");
    private final Runnable late;

    WhereDialog(Context c, Host host, boolean night) {
        this.c = c; this.host = host; this.night = night;
        LinearLayout box = column();
        box.setPadding(dp(16), dp(14), dp(16), dp(12));
        box.setBackground(round(night ? 0xff161b26 : Color.WHITE, 22));
        LinearLayout head = row();
        head.setGravity(Gravity.TOP);
        back = pill("‹", ScreenSpec.current.text("where.back","Torna alla ricerca"), "where-back"); back.setTextSize(24);
        back.setOnClickListener(v -> ask("back"));
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(dp(48), dp(48)); bl.setMargins(0, 0, dp(10), 0);
        head.addView(back, bl);
        LinearLayout names = column();
        title = text(ScreenSpec.current.text("where.title","Dove va il passeggero?"), 20, ink(), true); title.setTag("where-title");
        sub = text("", 14, muted(), false);
        names.addView(title); names.addView(sub);
        head.addView(names, new LinearLayout.LayoutParams(0, -2, 1));
        TextView close = pill(ScreenSpec.current.text("close","Chiudi"), ScreenSpec.current.text("close","Chiudi"), "where-close");
        close.setOnClickListener(v -> dismiss());
        head.addView(close, new LinearLayout.LayoutParams(-2, dp(48)));
        box.addView(head);
        form = row();
        input = new EditText(c);
        input.setTag("where-input"); input.setHint(ScreenSpec.current.text("where.search","Hotel, via, fermata…")); input.setSingleLine(true);
        input.setTextSize(18); input.setTextColor(ink()); input.setHintTextColor(muted());
        input.setImeOptions(EditorInfo.IME_ACTION_SEARCH | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        GradientDrawable frame = round(night ? 0xff0f141d : Color.WHITE, 15); frame.setStroke(dp(2), blue());
        input.setBackground(frame); input.setPadding(dp(14), 0, dp(14), 0);
        input.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int n) {}
            public void onTextChanged(CharSequence s, int a, int b, int n) {}
            public void afterTextChanged(Editable e) {
                if (setting) return;
                handler.removeCallbacks(search); handler.postDelayed(search, 220);
            }
        });
        input.setOnEditorActionListener((v, id, e) -> { handler.removeCallbacks(search); ask("search"); hideKeyboard(); return true; });
        form.addView(input, new LinearLayout.LayoutParams(0, dp(54), 1));
        ImageButton mic = new ImageButton(c);
        mic.setImageDrawable(new NavigationIcon("mic", Color.WHITE)); mic.setBackground(round(blue(), 15));
        mic.setScaleType(ImageView.ScaleType.FIT_CENTER); mic.setPadding(dp(14), dp(14), dp(14), dp(14));
        mic.setContentDescription("Detta la destinazione"); mic.setTag("where-mic");
        mic.setOnClickListener(v -> host.dictate());
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(dp(54), dp(54)); ml.setMargins(dp(8), 0, 0, 0);
        form.addView(mic, ml);
        LinearLayout.LayoutParams fl = new LinearLayout.LayoutParams(-1, -2); fl.setMargins(0, dp(10), 0, dp(4));
        box.addView(form, fl);
        body = column();
        scroll = new ScrollView(c); scroll.addView(body);
        box.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        buttons = row();
        LinearLayout.LayoutParams ul = new LinearLayout.LayoutParams(-1, -2); ul.setMargins(0, dp(10), 0, 0);
        box.addView(buttons, ul);
        foot = text("", 12.5f, muted(), false); foot.setPadding(0, dp(8), 0, 0);
        box.addView(foot);
        dialog = new Dialog(c);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(box);
        dialog.setCanceledOnTouchOutside(true);
        Window w = dialog.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT)); w.setDimAmount(.12f);
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            boolean land = c.getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
            android.util.DisplayMetrics m = c.getResources().getDisplayMetrics();
            w.setGravity(Gravity.BOTTOM | (land ? Gravity.RIGHT : Gravity.CENTER_HORIZONTAL));
            w.setLayout(land ? Math.min(dp(480), m.widthPixels * 6 / 10) : m.widthPixels - dp(16), land ? -1 : m.heightPixels * 68 / 100);
        }
        late = () -> {
            try {
                show(seq, new JSONObject().put("search", true).put("title", ScreenSpec.current.text("where.title","Dove va il passeggero?")).put("blocks", new JSONArray()
                    .put(new JSONObject().put("k", "warn").put("t", ScreenSpec.current.text("where.error","La ricerca non risponde")).put("s", ScreenSpec.current.text("where.retry","Riprova tra qualche secondo")))));
            } catch (org.json.JSONException ignored) {}
        };
    }

    void open() { if (!dialog.isShowing()) dialog.show(); if (view == null) ask("search"); }
    void hide() { hideKeyboard(); dialog.hide(); }
    void dismiss() { handler.removeCallbacksAndMessages(null); dialog.dismiss(); }
    boolean isShowing() { return dialog.isShowing(); }
    /** Point tapped on the map, or null when cancelled. */
    void picked(double[] p) { dialog.show(); if (p != null) ask("point:" + p[0] + "," + p[1]); }
    void spoken(String text) { setting = true; input.setText(text); input.setSelection(text.length()); setting = false; ask("search"); }

    private void ask(String act) {
        if (act.startsWith("q:")) { setting = true; input.setText(act.substring(2)); input.setSelection(input.length()); setting = false; }
        handler.removeCallbacks(late); handler.postDelayed(late, 12000);
        host.ask(++seq, act, input.getText().toString());
    }

    void show(int answered, JSONObject v) {
        if (answered != seq) return;
        handler.removeCallbacks(late);
        view = v;
        // "more": results added below the ones already shown, the list stays where it is.
        if (!v.optBoolean("more")) scroll.scrollTo(0, 0);
        render();
    }

    void render() {
        if (view == null) return;
        boolean searching = view.optBoolean("search");
        title.setText(view.optString("title")); String s = view.optString("sub"); sub.setText(s); sub.setVisibility(s.isEmpty() ? View.GONE : View.VISIBLE);
        back.setVisibility(searching ? View.GONE : View.VISIBLE); form.setVisibility(searching ? View.VISIBLE : View.GONE);
        if (!searching) hideKeyboard();
        body.removeAllViews(); buttons.removeAllViews();
        JSONArray blocks = view.optJSONArray("blocks");
        for (int i = 0; blocks != null && i < blocks.length(); i++) { JSONObject b = blocks.optJSONObject(i); if (b != null) block(b, i); }
        JSONArray list = view.optJSONArray("buttons");
        for (int i = 0; list != null && i < list.length(); i++) { JSONObject b = list.optJSONObject(i); if (b != null) button(b, i); }
        buttons.setVisibility(buttons.getChildCount() > 0 ? View.VISIBLE : View.GONE);
        String f = view.optString("foot"); foot.setText(f); foot.setVisibility(f.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private void act(String a) {
        if (a.equals("map")) host.pickOnMap();
        else if (a.startsWith("pin:")) { host.togglePin(Integer.parseInt(a.substring(4))); render(); }
        else if (a.startsWith("show:")) { String[] p = a.substring(5).split(","); dismiss(); host.showOnMap(Double.parseDouble(p[0]), Double.parseDouble(p[1])); }
        else ask(a);
    }

    private void block(JSONObject b, int index) {
        String k = b.optString("k");
        if (k.equals("sec")) { TextView t = text(b.optString("t"), 13, muted(), true); t.setPadding(0, dp(12), 0, dp(2)); body.addView(t); return; }
        LinearLayout r = row(); r.setTag("where-" + index);
        LinearLayout texts = column();
        boolean note = !k.equals("row") && !k.equals("step") && !k.equals("stop");
        int fg = ink(), small = muted();
        if (note) {
            int bg;
            switch (k) {
                case "yes": case "ok": bg = night ? 0xff12351f : 0xffe7f6ec; fg = night ? 0xffa7e8bf : 0xff14602f; break;
                case "no": bg = night ? 0xff421a1c : 0xfffdeaea; fg = night ? 0xfffcb3b3 : 0xff9b1c1c; break;
                default: bg = night ? 0xff3a2c0c : 0xfffff3cd; fg = night ? 0xffffd479 : 0xff6b3a05;
            }
            small = fg; r.setBackground(round(bg, 12)); r.setPadding(dp(12), dp(8), dp(12), dp(8));
        } else r.setPadding(0, dp(8), 0, dp(8));
        texts.addView(text(b.optString("t"), note ? (k.equals("yes") || k.equals("no") ? 20 : 16) : 17.5f, fg, true));
        if (!b.optString("s").isEmpty()) texts.addView(text(b.optString("s"), 14, small, false));
        if (k.equals("row")) {
            ImageView icon = new ImageView(c); icon.setImageDrawable(new NavigationIcon(b.optString("icon"), blue()));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(24), dp(24)); p.setMargins(0, 0, dp(12), 0); r.addView(icon, p);
            r.setMinimumHeight(dp(56)); r.setClickable(true); r.setFocusable(true); String a = b.optString("a"); r.setOnClickListener(v -> act(a));
        } else if (k.equals("step")) {
            r.setGravity(Gravity.TOP);
            String badge = b.optString("badge"); View n;
            if (badge.isEmpty()) { ImageView icon = new ImageView(c); icon.setImageDrawable(new NavigationIcon(b.optString("icon"), badgeInk())); icon.setPadding(dp(10), dp(10), dp(10), dp(10)); n = icon; }
            else { TextView t = text(badge, badge.length() > 2 ? 14 : 20, badgeInk(), true); t.setGravity(Gravity.CENTER); t.setPadding(dp(6), 0, dp(6), 0); t.setMinWidth(dp(44)); n = t; }
            n.setBackground(round(night ? 0xff1d2f52 : 0xffe6effe, 12));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(badge.isEmpty() ? dp(44) : -2, dp(44)); p.setMargins(0, 0, dp(12), 0); r.addView(n, p);
        }
        r.addView(texts, new LinearLayout.LayoutParams(0, -2, 1));
        if (!b.optString("time").isEmpty()) { TextView t = text(b.optString("time"), 18, fg, true); t.setPadding(dp(8), 0, 0, 0); r.addView(t); }
        if (k.equals("stop")) {
            int stop = b.optInt("i", -1); boolean on = host.pinned(stop);
            ImageButton bell = bell(c, on, night, b.optString("t")); bell.setOnClickListener(v -> { host.togglePin(stop); render(); });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(50), dp(48)); p.setMargins(dp(8), 0, 0, 0); r.addView(bell, p);
        }
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); if (note) p.setMargins(0, dp(6), 0, dp(6));
        body.addView(r, p);
        if (!note) { View line = new View(c); line.setBackgroundColor(night ? 0xff262d3b : 0xffeef1f5); body.addView(line, new LinearLayout.LayoutParams(-1, Math.max(1, dp(1)))); }
    }

    private void button(JSONObject b, int index) {
        String a = b.optString("a"); boolean main = b.optBoolean("main");
        int stop = a.startsWith("pin:") ? Integer.parseInt(a.substring(4)) : -1; boolean on = stop >= 0 && host.pinned(stop);
        Button v = new Button(c);
        v.setText(on ? ScreenSpec.current.text("where.pinned","Avviso acceso") : b.optString("t")); v.setAllCaps(false); v.setTypeface(Typeface.DEFAULT_BOLD); v.setTextSize(16);
        v.setSingleLine(true); v.setStateListAnimator(null); v.setTag("where-button-" + index); v.setPadding(dp(14), 0, dp(14), 0);
        v.setTextColor(on ? 0xff6b3a05 : main ? Color.WHITE : ink());
        v.setBackground(round(on ? 0xffffe3a3 : main ? blue() : night ? 0xff262f40 : 0xffeef2f7, 15));
        if (stop >= 0) { NavigationIcon d = new NavigationIcon(on ? "bell-on" : "bell", on ? 0xff6b3a05 : Color.WHITE); d.setBounds(0, 0, dp(22), dp(22)); v.setCompoundDrawables(d, null, null, null); v.setCompoundDrawablePadding(dp(6)); }
        v.setOnClickListener(x -> act(a));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(main ? 0 : -2, dp(54), main ? 1 : 0); if (index > 0) p.setMargins(dp(8), 0, 0, 0);
        buttons.addView(v, p);
    }

    /** Bell of a stop, also used by the "Fermate" list. */
    static ImageButton bell(Context c, boolean on, boolean night, String stop) {
        ImageButton v = new ImageButton(c); float d = c.getResources().getDisplayMetrics().density;
        v.setImageDrawable(new NavigationIcon(on ? "bell-on" : "bell", on ? (night ? 0xffffd479 : 0xffb45309) : (night ? 0xffa6b0c0 : 0xff64748b)));
        GradientDrawable g = new GradientDrawable(); g.setColor(on ? (night ? 0xff5a4210 : 0xffffe3a3) : Color.TRANSPARENT); g.setCornerRadius(12 * d);
        int p = Math.round(12 * d); v.setBackground(g); v.setPadding(p, p, p, p); v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setContentDescription((on ? "Togli l’avviso a " : "Avvisami a ") + stop);
        return v;
    }

    private void hideKeyboard() {
        InputMethodManager m = (InputMethodManager) c.getSystemService(Context.INPUT_METHOD_SERVICE);
        if (m != null) m.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }
    private int ink() { return night ? 0xffeef2f8 : 0xff0f172a; }
    private int muted() { return night ? 0xffa6b0c0 : 0xff475569; }
    private int blue() { return night ? 0xff2563eb : 0xff0b63f6; }
    private int badgeInk() { return night ? 0xff93c5fd : 0xff0b57d0; }
    private int dp(float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }
    private GradientDrawable round(int color, int radius) { GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(radius)); return d; }
    private LinearLayout column() { LinearLayout v = new LinearLayout(c); v.setOrientation(LinearLayout.VERTICAL); return v; }
    private LinearLayout row() { LinearLayout v = new LinearLayout(c); v.setOrientation(LinearLayout.HORIZONTAL); v.setGravity(Gravity.CENTER_VERTICAL); return v; }
    private TextView text(String s, float sp, int color, boolean bold) { TextView v = new TextView(c); v.setText(s); v.setTextSize(sp); v.setTextColor(color); if (bold) v.setTypeface(Typeface.DEFAULT_BOLD); return v; }
    private TextView pill(String s, String description, String tag) {
        TextView v = text(s, 15, ink(), true); v.setGravity(Gravity.CENTER); v.setPadding(dp(14), 0, dp(14), 0); v.setSingleLine(true);
        v.setBackground(round(night ? 0xff262f40 : 0xffeef2f7, 24)); v.setContentDescription(description); v.setTag(tag); v.setClickable(true); v.setFocusable(true); return v;
    }
}
