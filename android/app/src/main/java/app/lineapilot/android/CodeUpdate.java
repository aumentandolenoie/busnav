package app.lineapilot.android;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.json.*;

/** Updates of the shared part of the app (pages, code, style) without a new installation. Same
 *  rules as CodeUpdate.swift, tried on the same cases (tests/fixtures/code-update-cases.json):
 *  signed list of files (ECDSA P-256, key inside the installed app), every file checked (SHA-256),
 *  used all together from the next loading of the page; a version whose page does not say it has
 *  started is discarded and the one before comes back. Never during a trip. */
final class CodeUpdate {
    /** Messages between page and app known by this build (BRIDGE in scripts/app_files.py). */
    static final int BRIDGE = 1;
    static final String SOURCE = "https://raw.githubusercontent.com/aumentandolenoie/busnav/aggiornamenti/";

    interface Assets { InputStream open(String path) throws IOException; }
    interface Fetch { byte[] get(String url) throws IOException; }
    static final class Item { final String sha256; final int size; Item(String s, int n) { sha256 = s; size = n; } }
    static final class Manifest { long version; int bridge; final Map<String, Item> files = new LinkedHashMap<>(); }

    // In use (0 = the files of the installed app), last one that started well, ready for the next loading.
    long current, good, next;
    /** Loadings of `current` without an answer; versions never to be used again. */
    int starts;
    final List<Long> bad = new ArrayList<>();

    private final File folder;
    private final Fetch fetch;
    private PublicKey key;
    private String channel;
    private long own;
    private final Map<String, String> ownFiles = new HashMap<>();
    private volatile Map<String, File> files = Collections.emptyMap();
    private boolean checking;
    /** Version being downloaded: its folder is not to be cleaned. */
    private long preparing;

    CodeUpdate(Assets assets, File folder, Fetch fetch) {
        this.folder = folder; this.fetch = fetch;
        try (InputStream a = assets.open("code-bundle.json"); InputStream b = assets.open("update-key.txt")) {
            JSONObject o = new JSONObject(new String(all(a), StandardCharsets.UTF_8));
            JSONObject f = o.getJSONObject("files");
            for (Iterator<String> i = f.keys(); i.hasNext(); ) { String k = i.next(); ownFiles.put(k, f.getString(k)); }
            own = o.getLong("version"); channel = o.getString("channel");
            String text = new String(all(b), StandardCharsets.UTF_8).trim();
            if (!text.isEmpty()) key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(text)));
        } catch (Exception e) { key = null; }
        try {
            JSONObject s = new JSONObject(new String(Files.readAllBytes(new File(folder, "state.json").toPath()), StandardCharsets.UTF_8));
            current = s.getLong("current"); good = s.getLong("good"); next = s.getLong("next"); starts = s.getInt("starts");
            JSONArray b = s.getJSONArray("bad"); for (int i = 0; i < b.length(); i++) bad.add(b.getLong(i));
        } catch (Exception ignored) { current = good = next = 0; starts = 0; bad.clear(); }
    }

    /** Without the key of this project, or its list of files, the app uses only its own files. */
    long installed() { return own; }
    boolean enabled() { return key != null && channel != null; }
    /** A version not confirmed yet: the page must say that it has started. */
    synchronized boolean waiting() { return current != 0 && current != good; }

    // ---- Which version to use

    /** Before every loading of the page that may change version (opening of the app, "codeApply"). */
    synchronized void begin() {
        files = Collections.emptyMap();
        if (!enabled()) { current = 0; return; }
        if (next > own && !bad.contains(next)) { current = next; starts = 0; }
        next = 0;
        if (current != 0 && current != good && starts >= 2) discard(current);
        // The chosen one, else the last that worked, else the installed app.
        for (long version : new long[]{current, good, 0}) {
            if (version == 0) { current = 0; good = 0; starts = 0; break; }
            if (version <= own || bad.contains(version)) continue;
            Map<String, File> found = open(version);
            if (found == null) continue;
            if (version != current) starts = 0;
            files = found; current = version;
            if (version != good) starts++;
            break;
        }
        save(); clean();
    }

    /** The page of the version in use works. True the first time it is said. */
    synchronized boolean started() {
        if (!waiting()) return false;
        good = current; starts = 0; save(); clean(); return true;
    }

    /** The page did not start: never again that version, back to the one before. */
    synchronized void failed() { if (current == 0) return; discard(current); begin(); }

    /** "Torna alla versione installata": until something newer is published. */
    synchronized void reset() {
        for (long v : new long[]{current, good, next}) if (v != 0) discard(v);
        current = 0; good = 0; next = 0; begin();
    }

    /** The updated copy of a file of the page, null = the one of the installed app. */
    File file(String path) { return files.get(path); }

    private void discard(long version) {
        if (!bad.contains(version)) bad.add(version);
        while (bad.size() > 40) bad.remove(0);
        if (good == version) good = 0;
    }
    private File place(long version) { return new File(folder, Long.toString(version)); }
    private void save() {
        try {
            folder.mkdirs();
            write(new File(folder, "state.json"), new JSONObject().put("current", current).put("good", good).put("next", next)
                .put("starts", starts).put("bad", new JSONArray(bad)).toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) { }
    }
    /** Only the versions in use, good and ready stay on the phone. */
    private void clean() {
        Set<String> keep = new HashSet<>(Arrays.asList(Long.toString(current), Long.toString(good), Long.toString(next), Long.toString(preparing), "state.json"));
        File[] all = folder.listFiles();
        if (all != null) for (File f : all) if (!keep.contains(f.getName())) delete(f);
    }
    /** The files of a version kept on the phone, null when anything is missing or changed. */
    private Map<String, File> open(long version) {
        try {
            File dir = place(version);
            Manifest m = read(Files.readAllBytes(new File(dir, "update.json").toPath()));
            if (m.version != version) return null;
            Map<String, File> found = new HashMap<>();
            for (Map.Entry<String, Item> e : m.files.entrySet()) {
                String sha = e.getValue().sha256;
                if (sha.equals(ownFiles.get(e.getKey()))) continue;
                File f = new File(dir, sha);
                if (!sha256(Files.readAllBytes(f.toPath())).equals(sha)) return null;
                found.put(e.getKey(), f);
            }
            return found;
        } catch (Exception e) { return null; }
    }

    // ---- New versions

    static String sha256(byte[] data) {
        try {
            StringBuilder s = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(data)) s.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
            return s.toString();
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    static boolean safe(String path) {
        return path.length() < 120 && !Arrays.asList("build.js", "code-bundle.json", "update-key.txt", "sw.js").contains(path)
            && path.matches("[a-z0-9][a-zA-Z0-9_-]*(/[a-zA-Z0-9][a-zA-Z0-9_-]*)*(\\.[a-z0-9-]+)+");
    }

    /** The list inside update.json, when its signature is the one of this project and it is for this app. */
    Manifest read(byte[] data) throws Exception {
        if (!enabled()) throw new IOException("chiave assente");
        JSONObject envelope = new JSONObject(new String(data, StandardCharsets.UTF_8));
        byte[] content = Base64.getDecoder().decode(envelope.getString("manifest"));
        Signature s = Signature.getInstance("SHA256withECDSA"); s.initVerify(key); s.update(content);
        if (!s.verify(Base64.getDecoder().decode(envelope.getString("signature")))) throw new IOException("firma non valida");
        JSONObject o = new JSONObject(new String(content, StandardCharsets.UTF_8));
        if (!"lineapilot".equals(o.getString("app")) || o.getInt("format") != 1 || !channel.equals(o.getString("channel"))) throw new IOException("di un'altra app");
        Manifest m = new Manifest(); m.version = o.getLong("version"); m.bridge = o.getInt("bridge");
        JSONObject f = o.getJSONObject("files");
        for (Iterator<String> i = f.keys(); i.hasNext(); ) {
            String path = i.next(); JSONObject x = f.getJSONObject(path); Item item = new Item(x.getString("sha256"), x.getInt("size"));
            if (!safe(path) || item.size < 0 || item.size > 8_000_000 || !item.sha256.matches("[0-9a-f]{64}")) throw new IOException("elenco non valido");
            m.files.put(path, item);
        }
        if (m.files.size() > 200) throw new IOException("elenco non valido");
        return m;
    }

    /** Worth downloading: newer than everything seen, not discarded, made for this installed app. */
    synchronized boolean wanted(Manifest m) {
        return m.version > Math.max(own, Math.max(current, next)) && m.bridge <= BRIDGE && !bad.contains(m.version);
    }

    /** Looks for a newer version and prepares it (not on the main thread); true when it is ready. */
    boolean check(BooleanSupplier busy) {
        synchronized (this) { if (!enabled() || checking || busy.getAsBoolean()) return false; checking = true; }
        try {
            String base = SOURCE + channel + "/";
            byte[] envelope = fetch.get(base + "update.json?t=" + System.currentTimeMillis() / 1000);
            Manifest m = read(envelope);
            if (!wanted(m)) return false;
            synchronized (this) { preparing = m.version; }
            File dir = place(m.version); delete(dir);
            if (!dir.mkdirs()) throw new IOException("memoria non disponibile");
            for (Map.Entry<String, Item> e : m.files.entrySet()) {
                Item item = e.getValue();
                if (item.sha256.equals(ownFiles.get(e.getKey()))) continue;
                // A trip starts: the rest at the next check.
                if (busy.getAsBoolean()) { delete(dir); return false; }
                File target = new File(dir, item.sha256), kept = files.get(e.getKey());
                if (target.exists()) continue;
                byte[] content = kept != null && kept.getName().equals(item.sha256) && kept.exists() ? Files.readAllBytes(kept.toPath()) : fetch.get(base + "files/" + item.sha256);
                if (content.length != item.size || !sha256(content).equals(item.sha256)) throw new IOException("file diverso: " + e.getKey());
                write(target, content);
            }
            write(new File(dir, "update.json"), envelope);
            synchronized (this) {
                if (!wanted(m)) return false;
                next = m.version; save(); clean();
            }
            return true;
        } catch (Exception e) {
            System.err.println("LineaPilot code update: " + e.getMessage());
            return false;
        } finally { synchronized (this) { checking = false; preparing = 0; } }
    }

    static byte[] download(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(20000); c.setUseCaches(false); c.setRequestProperty("User-Agent", "LineaPilot");
        try (InputStream in = c.getInputStream()) {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            return all(in);
        } finally { c.disconnect(); }
    }
    static String mime(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1);
        switch (ext) {
            case "html": return "text/html";
            case "js": return "application/javascript";
            case "css": return "text/css";
            case "json": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            default: return "application/octet-stream";
        }
    }
    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) != -1) { out.write(b, 0, n); if (out.size() > 9_000_000) throw new IOException("troppo grande"); }
        return out.toByteArray();
    }
    private static void write(File target, byte[] data) throws IOException {
        File part = new File(target.getPath() + ".part");
        Files.write(part.toPath(), data);
        Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }
    private static void delete(File f) { File[] all = f.listFiles(); if (all != null) for (File x : all) delete(x); f.delete(); }
}
