package app.lineapilot.android;

/** Night colours from sunset to sunrise at the place driven (same rule as web and iOS):
 *  NOAA approximation of the solar elevation, night below -0.833 degrees. */
final class SunClock {
    private SunClock() {}
    static boolean isNight(double latitude, double longitude, long millis) {
        java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
        c.setTimeInMillis(millis);
        double day = c.get(java.util.Calendar.DAY_OF_YEAR);
        double hour = c.get(java.util.Calendar.HOUR_OF_DAY) + c.get(java.util.Calendar.MINUTE) / 60.0 + c.get(java.util.Calendar.SECOND) / 3600.0;
        double g = 2 * Math.PI / 365 * (day - 1 + (hour - 12) / 24);
        double eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
        double decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
        double solarMinutes = hour * 60 + eq + 4 * longitude;
        double ha = Math.toRadians(solarMinutes / 4 - 180), la = Math.toRadians(latitude);
        double elevation = Math.toDegrees(Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha)));
        return elevation < -0.833;
    }
}

/** Time of the next stop from the GTFS trip and the deviation measured at the previous stop:
 *  same texts as the web app and iOS. */
final class StopClock {
    private StopClock() {}
    static String clock(int seconds) {
        int d = ((seconds % 86400) + 86400) % 86400;
        return String.format(java.util.Locale.ROOT, "%02d:%02d", d / 3600, d % 3600 / 60);
    }
    static int secondsOfDay() {
        java.util.Calendar c = java.util.Calendar.getInstance();
        return c.get(java.util.Calendar.HOUR_OF_DAY) * 3600 + c.get(java.util.Calendar.MINUTE) * 60 + c.get(java.util.Calendar.SECOND);
    }
    /** Difference between two times of day in (-12 h, 12 h]: GTFS times can pass 24:00. */
    static int difference(int a, int b) {
        int d = (a - b) % 86400;
        if (d > 43200) d -= 86400;
        if (d <= -43200) d += 86400;
        return d;
    }
    /** {text, state}: "prevista 07:48" (not measured yet), "in orario · 07:48", "2 min in ritardo · 07:48", "1 min in anticipo · 07:48". */
    static String[] text(int scheduled, Integer delay) {
        String time = clock(scheduled);
        if (delay == null || Math.abs(delay) > 3600) return new String[]{"prevista " + time, ""};
        int minutes = (int) Math.round(delay / 60.0);
        if (minutes == 0) return new String[]{"in orario · " + time, "ok"};
        return minutes > 0 ? new String[]{minutes + " min in ritardo · " + time, "late"} : new String[]{(-minutes) + " min in anticipo · " + time, "early"};
    }
}
