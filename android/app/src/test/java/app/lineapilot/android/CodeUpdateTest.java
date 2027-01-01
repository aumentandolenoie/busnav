package app.lineapilot.android;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import org.json.*;
import org.junit.Test;

/** The same story as CodeUpdateTests.swift: tests/fixtures/code-update-cases.json. */
public class CodeUpdateTest {
    private JSONObject cases, served;
    private File folder;

    private CodeUpdate open() {
        return new CodeUpdate(path -> {
            if (path.equals("code-bundle.json")) return new ByteArrayInputStream(cases.optJSONObject("bundle").toString().getBytes(StandardCharsets.UTF_8));
            if (path.equals("update-key.txt")) return new ByteArrayInputStream(cases.optString("key").getBytes(StandardCharsets.UTF_8));
            throw new IOException(path);
        }, folder, url -> {
            assertTrue(url, url.startsWith(CodeUpdate.SOURCE + "beta/"));
            if (served == null) throw new IOException("404");
            String name = url.substring(url.lastIndexOf('/') + 1).replaceAll("\\?.*", "");
            String text = name.equals("update.json") ? served.optString("update") : served.optJSONObject("files").optString(name);
            return text.getBytes(StandardCharsets.UTF_8);
        });
    }
    private static void delete(File f) { File[] all = f.listFiles(); if (all != null) for (File x : all) delete(x); f.delete(); }

    @Test public void story() throws Exception {
        File file = new File("../../tests/fixtures/code-update-cases.json");
        if (!file.exists()) file = new File("../tests/fixtures/code-update-cases.json");
        cases = new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
        folder = Files.createTempDirectory("codice").toFile();
        CodeUpdate u = open();
        JSONArray steps = cases.getJSONArray("steps");
        for (int i = 0; i < steps.length(); i++) {
            JSONObject s = steps.getJSONObject(i); String at = "passo " + i + " " + s;
            if (s.has("serve")) served = cases.getJSONObject("served").optJSONObject(s.getString("serve"));
            switch (s.getString("do")) {
                case "begin": u.begin(); break;
                case "started": assertTrue(at, u.started()); assertFalse(at, u.started()); break;
                case "failed": u.failed(); break;
                case "reset": u.reset(); break;
                case "reopen": u = open(); u.begin(); break;
                case "check": { boolean busy = s.optBoolean("busy"); assertEquals(at, s.getBoolean("ready"), u.check(() -> busy)); break; }
                case "damage": Files.write(u.file("app.js").toPath(), "rovinato".getBytes(StandardCharsets.UTF_8)); u = open(); u.begin(); break;
                default: fail(at);
            }
            JSONObject t = s.getJSONObject("then");
            assertEquals(at, t.getLong("current"), u.current); assertEquals(at, t.getLong("good"), u.good); assertEquals(at, t.getLong("next"), u.next);
            JSONObject files = t.optJSONObject("files");
            if (files != null) for (String name : new String[]{"app.js", "style.css", "nuovo/pezzo.js"}) {
                String wanted = files.optString(name, ""); if (files.isNull(name)) wanted = "";
                File f = u.file(name);
                assertEquals(at + " " + name, wanted, f == null ? "" : new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
            }
        }
        delete(folder);
    }

    @Test public void withoutKeyNothingIsDownloaded() throws Exception {
        folder = Files.createTempDirectory("codice").toFile();
        CodeUpdate u = new CodeUpdate(p -> new ByteArrayInputStream((p.endsWith("json") ? "{\"channel\":\"beta\",\"version\":1,\"files\":{}}" : "\n").getBytes(StandardCharsets.UTF_8)),
            folder, url -> { throw new AssertionError("nessuna richiesta"); });
        assertFalse(u.enabled()); u.begin(); assertFalse(u.check(() -> false)); assertNull(u.file("app.js"));
        delete(folder);
    }
}
