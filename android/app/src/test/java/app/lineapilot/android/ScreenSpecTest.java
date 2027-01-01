package app.lineapilot.android;
import static org.junit.Assert.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.*;
import org.junit.Test;

/** config.js as read by the native drive screen (tests/fixtures/screen.json, same file as iOS). */
public class ScreenSpecTest {
    @Test public void describedScreen() throws Exception {
        File f = new File("../../tests/fixtures/screen.json"); if (!f.exists()) f = new File("../tests/fixtures/screen.json");
        JSONObject raw = new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
        ScreenSpec s = new ScreenSpec(raw);
        assertEquals(4, s.buttons.size());
        for (int i = 0; i < 4; i++) assertEquals(ScreenSpec.KNOWN.get(i), s.buttons.get(i).id);
        assertEquals("list", s.buttons.get(0).icon); assertTrue(s.buttons.get(1).main);
        assertEquals("Termina corsa", s.text("drive.end", "x")); assertEquals(40f, s.size("distance", 1), 0);
        assertEquals(0xffc76d00, s.color("event", true, 0)); assertEquals(0xffff8c00, s.color("event", false, 0)); assertTrue(s.shows("status"));
    }
    @Test public void whatIsNotValidKeepsTheAppsOwn() throws Exception {
        ScreenSpec s = new ScreenSpec(new JSONObject("{\"texts\":{\"a\":\"\",\"b\":3},\"colors\":{\"top\":[\"#12\",\"red\"]},\"sizes\":{\"distance\":900},\"buttons\":[{\"id\":\"stops\",\"text\":\"x\"}],\"hidden\":[\"status\"]}"));
        assertEquals("mio", s.text("a", "mio")); assertEquals("mio", s.text("b", "mio")); assertEquals(7, s.color("top", false, 7)); assertEquals(40f, s.size("distance", 40), 0);
        assertNull(s.buttons); assertFalse(s.shows("status")); assertNull(new ScreenSpec(null).buttons);
    }
}
