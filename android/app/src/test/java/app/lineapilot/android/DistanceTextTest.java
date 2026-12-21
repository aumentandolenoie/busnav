package app.lineapilot.android;
import org.junit.Test;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static org.junit.Assert.*;
// Same table as app.js and iOS (tests/fixtures/distance-text.json).
public class DistanceTextTest {
    @Test public void sharedTable() throws Exception {
        Path file=Paths.get("../tests/fixtures/distance-text.json");
        if(!Files.exists(file))file=Paths.get("../../tests/fixtures/distance-text.json");
        if(!Files.exists(file))file=Paths.get("tests/fixtures/distance-text.json");
        String json=new String(Files.readAllBytes(file),StandardCharsets.UTF_8);
        Matcher row=Pattern.compile("\\[([0-9.]+),\"([^\"]*)\",\"([^\"]*)\"\\]").matcher(json);
        int count=0;
        while(row.find()){
            double metres=Double.parseDouble(row.group(1));
            assertEquals("display "+metres,row.group(2),DistanceText.display(metres));
            assertEquals("voice "+metres,row.group(3),DistanceText.spoken(metres));
            count++;
        }
        assertEquals(19,count);
    }

    @org.junit.Test public void nightAndStopTimesMatchWebAndIos() {
        long noonDec = java.util.Date.UTC(126, 11, 18, 11, 0, 0), eveDec = java.util.Date.UTC(126, 11, 18, 19, 0, 0);
        long mornJun = java.util.Date.UTC(126, 5, 21, 6, 0, 0), nightJun = java.util.Date.UTC(126, 5, 21, 20, 30, 0);
        org.junit.Assert.assertFalse(SunClock.isNight(45.41, 11.88, noonDec));
        org.junit.Assert.assertTrue(SunClock.isNight(45.41, 11.88, eveDec));
        org.junit.Assert.assertFalse(SunClock.isNight(45.41, 11.88, mornJun));
        org.junit.Assert.assertTrue(SunClock.isNight(45.41, 11.88, nightJun));
        int t = 7 * 3600 + 48 * 60;
        org.junit.Assert.assertEquals("prevista 07:48", StopClock.text(t, null)[0]);
        org.junit.Assert.assertEquals("in orario · 07:48", StopClock.text(t, 20)[0]);
        org.junit.Assert.assertEquals("2 min in ritardo · 07:48", StopClock.text(t, 130)[0]);
        org.junit.Assert.assertEquals("1 min in anticipo · 07:48", StopClock.text(t, -70)[0]);
        org.junit.Assert.assertEquals("01:05", StopClock.clock(25 * 3600 + 5 * 60));
        org.junit.Assert.assertEquals(120, StopClock.difference(60, 86340));
    }
}
