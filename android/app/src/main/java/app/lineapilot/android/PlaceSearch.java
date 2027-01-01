package app.lineapilot.android;

import android.content.Context;
import android.location.Address;
import android.location.Geocoder;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** "Dove va?": places by name from the maps of the phone, for what the list of the app does not
 *  have. Mostly addresses, fewer shops and hotels than Apple Maps. Used at once, never stored. */
final class PlaceSearch {
    private final ExecutorService work = Executors.newSingleThreadExecutor();

    void search(Context c, JSONObject body, Consumer<JSONObject> done) {
        final int id = body.optInt("id"); final JSONArray asks = body.optJSONArray("asks");
        if (asks == null || asks.length() == 0 || !Geocoder.isPresent()) { done.accept(failed(id)); return; }
        final Geocoder geocoder = new Geocoder(c.getApplicationContext(), Locale.ITALY);
        work.execute(() -> {
            // The same words for the whole route and for the next towns on it (passeggeri.js).
            JSONArray list = new JSONArray(); int answered = 0;
            for (int n = 0; n < Math.min(5, asks.length()); n++) try {
                JSONObject one = asks.getJSONObject(n); String text = one.getString("q"); JSONArray box = one.getJSONArray("box");
                List<Address> found = geocoder.getFromLocationName(text.length() > 120 ? text.substring(0, 120) : text, 10,
                    box.getDouble(0), box.getDouble(1), box.getDouble(2), box.getDouble(3));
                answered++;
                if (found != null) for (Address a : found) {
                    if (!a.hasLatitude() || !a.hasLongitude()) continue;
                    String name = name(a.getFeatureName(), a.getThoroughfare(), a.getLocality());
                    String street = street(a.getThoroughfare(), a.getSubThoroughfare());
                    if (name.isEmpty() && street.isEmpty()) continue;   // only the town: not an answer
                    list.put(new JSONObject().put("name", name.isEmpty() ? street : name).put("street", street)
                        .put("town", a.getLocality() == null ? "" : a.getLocality()).put("lat", a.getLatitude()).put("lon", a.getLongitude()));
                }
            } catch (java.io.IOException | JSONException | IllegalArgumentException ignored) {}
            JSONObject out = failed(id);
            if (answered > 0) try { out = new JSONObject().put("id", id).put("source", "android").put("results", list); } catch (JSONException ignored) {}
            done.accept(out);
        });
    }

    void close() { work.shutdownNow(); }

    /** The geocoder puts in the same field the name of a place, the house number, the street or the town. */
    static String name(String feature, String street, String town) {
        if (feature == null) return "";
        String f = feature.trim();
        return f.isEmpty() || f.matches("\\d+\\s*[/\\-]?\\s*\\p{L}?") || f.equalsIgnoreCase(street) || f.equalsIgnoreCase(town) ? "" : f;
    }

    static String street(String street, String number) {
        return street == null ? "" : number == null ? street : street + " " + number;
    }

    private static JSONObject failed(int id) {
        JSONObject o = new JSONObject(); try { o.put("id", id).put("error", true); } catch (JSONException ignored) {} return o;
    }
}
