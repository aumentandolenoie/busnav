package app.lineapilot.android;
import org.junit.Test;
import static org.junit.Assert.*;
// Same cases as tests/main.swift and tests/route-arrows.test.cjs.
public class RouteArrowsTest {
    private static final double[][] ROWS = {
        {45, 11, 90, 320, 300, 0}, {45, 11.001, 90, 400, 300, 1}, {45, 11.002, 90, 1400, 1300, 1}, {Double.NaN, 11, 0, 1, 1, 1}};
    @Test public void previewAndNextForkOnly() {
        assertEquals(1, RouteArrows.visible(ROWS, Double.NaN).length);
        double[][] ahead = RouteArrows.visible(ROWS, 200);
        assertEquals(1, ahead.length); assertEquals(400, ahead[0][3], 0);
        assertEquals("never behind the vehicle", 0, RouteArrows.visible(ROWS, 395).length);
        assertEquals("no fork ahead", 0, RouteArrows.visible(ROWS, 700).length);
        assertEquals(1400, RouteArrows.visible(ROWS, 1200)[0][3], 0);
        assertEquals(0, RouteArrows.visible(null, 0).length);
    }
}
