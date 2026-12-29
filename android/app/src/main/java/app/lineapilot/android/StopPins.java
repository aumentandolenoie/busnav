package app.lineapilot.android;
import java.util.*;

/** Bells on the stops ("avvisami a questa fermata"): same rule as StopPins.swift and passeggeri.js.
 *  First notice when the stop is the next one, within 1 km; second one at the stop. */
final class StopPins {
    static final double FIRST = 1000, HERE = 55;
    final TreeSet<Integer> on = new TreeSet<>();
    private final Map<Integer, Integer> stages = new HashMap<>();
    /** Stop of the yellow notice on screen (-1 = none). */
    int alert = -1;
    double left;

    boolean toggle(int i) {
        if (!on.remove(i)) on.add(i);
        else if (alert == i) alert = -1;
        stages.remove(i);
        return on.contains(i);
    }

    /** Sentence to say at this position, or null. A stop that has been passed loses its bell. */
    String update(double along, int next, double[] offsets, String[] names) {
        on.removeIf(i -> i < next || i >= names.length);
        if (!on.contains(alert)) alert = -1;
        if (!on.contains(next)) return null;
        left = Math.max(0, offsets[next] - along);
        int stage = stages.getOrDefault(next, 0), now = left <= HERE ? 2 : left <= FIRST ? 1 : 0;
        if (Math.max(stage, now) > 0) alert = next;
        if (now <= stage) return null;
        stages.put(next, now);
        return now == 2 ? "Sei a " + names[next] + ". Avvisa i passeggeri." : "La prossima è " + names[next] + ". Avvisa i passeggeri.";
    }

    String notice(String[] names) {
        return alert < 0 ? "" : left <= HERE ? "Sei a " + names[alert] : "Prossima: " + names[alert] + " · " + DistanceText.display(left).replace(' ', '\u00a0');
    }
}
