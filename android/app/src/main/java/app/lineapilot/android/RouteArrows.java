package app.lineapilot.android;
import org.json.JSONArray;
import java.util.ArrayList;
import java.util.List;

/** White direction arrows computed by route-arrows.js where the GPX runs twice over the same
 *  road and then splits. Each arrow: lat, lng, bearing°, metres along, metres of its fork, kind
 *  (0 preview, 1 driving). Same selection rule as RouteArrows.visible in JS and iOS. */
final class RouteArrows {
    static final double AFTER = 80;
    private RouteArrows() {}
    static boolean valid(double[] a) {
        if (a == null || a.length != 6) return false;
        for (double v : a) if (!Double.isFinite(v)) return false;
        return Math.abs(a[0]) <= 90 && Math.abs(a[1]) <= 180;
    }
    static double[][] parse(JSONArray raw) {
        if (raw == null) return new double[0][];
        List<double[]> out = new ArrayList<>();
        for (int i = 0; i < raw.length(); i++) {
            JSONArray row = raw.optJSONArray(i);
            if (row == null || row.length() != 6) continue;
            double[] a = new double[6];
            for (int k = 0; k < 6; k++) a[k] = row.optDouble(k, Double.NaN);
            if (valid(a)) out.add(a);
        }
        return out.toArray(new double[0][]);
    }
    /** Preview arrows (along NaN) or, while driving, those of the fork just ahead and only in
     *  front of the vehicle: the driven part stays faint and bare. */
    static double[][] visible(double[][] list, double along) {
        List<double[]> out = new ArrayList<>();
        if (list != null) for (double[] a : list) {
            if (!valid(a)) continue;
            boolean show = Double.isNaN(along) ? a[5] == 0
                    : a[5] == 1 && a[3] > along + 8 && along > a[4] - 250 && along < a[4] + AFTER;
            if (show) out.add(a);
        }
        return out.toArray(new double[0][]);
    }
}
