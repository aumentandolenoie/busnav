package app.lineapilot.android;
import java.util.*;
import org.json.*;

/** The drive screen as described by the shared part of the app (config.js, "screen"): texts,
 *  colours, sizes, hidden parts and big buttons. Same rules as ScreenSpec.swift. Whatever is
 *  missing or not valid keeps the value written in the native screens, passed as fallback. */
final class ScreenSpec {
    static final class Button { final String id, text, label, icon; final boolean main; Button(String i, String t, String l, String c, boolean m) { id = i; text = t; label = l; icon = c; main = m; } }
    static volatile ScreenSpec current = new ScreenSpec(null);
    static final List<String> KNOWN = Arrays.asList("stops", "repeat", "tickets", "where");

    private final Map<String, String> texts = new HashMap<>();
    private final Map<String, int[]> colors = new HashMap<>();
    private final Map<String, Double> sizes = new HashMap<>();
    private final Set<String> hidden = new HashSet<>();
    /** null = the buttons of the app. */
    final List<Button> buttons;

    ScreenSpec(JSONObject raw) {
        JSONObject o = raw == null ? new JSONObject() : raw;
        each(o.optJSONObject("texts"), (k, v) -> { if (v instanceof String && !((String) v).isEmpty() && ((String) v).length() <= 300) texts.put(k, (String) v); });
        each(o.optJSONObject("colors"), (k, v) -> {
            if (!(v instanceof JSONArray) || ((JSONArray) v).length() != 2) return;
            Integer day = color(((JSONArray) v).optString(0)), night = color(((JSONArray) v).optString(1));
            if (day != null && night != null) colors.put(k, new int[]{day, night});
        });
        each(o.optJSONObject("sizes"), (k, v) -> { if (v instanceof Number) { double n = ((Number) v).doubleValue(); if (n >= 9 && n <= 60) sizes.put(k, n); } });
        JSONArray h = o.optJSONArray("hidden"); for (int i = 0; h != null && i < h.length(); i++) hidden.add(h.optString(i));
        List<Button> list = new ArrayList<>(); Set<String> ids = new HashSet<>();
        JSONArray b = o.optJSONArray("buttons");
        for (int i = 0; b != null && i < b.length(); i++) {
            JSONObject x = b.optJSONObject(i); if (x == null || x.optString("id").isEmpty() || x.optString("text").isEmpty()) continue;
            JSONObject icon = x.optJSONObject("icon"); ids.add(x.optString("id"));
            list.add(new Button(x.optString("id"), x.optString("text"), x.optString("label", x.optString("text")), icon == null ? "stop" : icon.optString("android", "stop"), x.optBoolean("main")));
        }
        buttons = list.size() >= 2 && list.size() <= 5 && ids.size() == list.size() ? Collections.unmodifiableList(list) : null;
    }
    private interface Each { void on(String key, Object value); }
    private static void each(JSONObject o, Each f) { if (o != null) for (Iterator<String> i = o.keys(); i.hasNext(); ) { String k = i.next(); f.on(k, o.opt(k)); } }

    static Integer color(String hex) {
        if (hex == null || !hex.matches("#[0-9a-fA-F]{6}")) return null;
        return 0xff000000 | Integer.parseInt(hex.substring(1), 16);
    }
    String text(String key, String fallback) { String t = texts.get(key); return t != null ? t : fallback; }
    float size(String key, double fallback) { Double n = sizes.get(key); return (float) (n != null ? n : fallback); }
    int color(String key, boolean night, int fallback) { int[] c = colors.get(key); return c != null ? c[night ? 1 : 0] : fallback; }
    boolean shows(String part) { return !hidden.contains(part); }
}
