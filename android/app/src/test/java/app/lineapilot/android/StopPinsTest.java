package app.lineapilot.android;
import org.junit.Test;
import static org.junit.Assert.*;
// Same cases as tests/main.swift: two notices, "Fatto" cancels the second, passed stops lose the bell.
public class StopPinsTest {
    private static final double[] AT = {0, 500, 2500, 2900};
    private static final String[] NAMES = {"A", "B", "C", "D"};
    @Test public void twoNoticesThenGone() {
        StopPins p = new StopPins(); assertTrue(p.toggle(2));
        assertNull("not the next stop yet", p.update(450, 1, AT, NAMES)); assertEquals(-1, p.alert);
        assertNull("next, but more than 1 km away", p.update(600, 2, AT, NAMES)); assertEquals(-1, p.alert);
        assertEquals("La prossima è C. Avvisa i passeggeri.", p.update(1510, 2, AT, NAMES)); assertEquals(2, p.alert);
        assertNull("only once", p.update(1700, 2, AT, NAMES));
        assertEquals("Prossima: C · 800\u00a0m", p.notice(NAMES));
        assertEquals("Sei a C. Avvisa i passeggeri.", p.update(2450, 2, AT, NAMES)); assertEquals("Sei a C", p.notice(NAMES));
        assertNull(p.update(2540, 3, AT, NAMES)); assertEquals(-1, p.alert); assertTrue(p.on.isEmpty());
    }
    @Test public void doneCancelsTheSecond() {
        StopPins p = new StopPins(); p.toggle(3); assertNotNull(p.update(2600, 3, AT, NAMES));
        assertFalse(p.toggle(3)); assertEquals(-1, p.alert); assertNull(p.update(2880, 3, AT, NAMES));
    }
    @Test public void pinnedAtTheStopSpeaksOnce() {
        StopPins p = new StopPins(); p.toggle(1); assertEquals("Sei a B. Avvisa i passeggeri.", p.update(470, 1, AT, NAMES)); assertNull(p.update(480, 1, AT, NAMES));
    }
}
