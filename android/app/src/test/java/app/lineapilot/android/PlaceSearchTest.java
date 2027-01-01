package app.lineapilot.android;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class PlaceSearchTest {
    @Test public void onlyRealNamesAreNames() {
        assertEquals("Hotel Terme Milano", PlaceSearch.name("Hotel Terme Milano", "Viale delle Terme", "Abano Terme"));
        assertEquals("", PlaceSearch.name("169", "Viale delle Terme", "Abano Terme"));
        assertEquals("", PlaceSearch.name("12/a", "Via Roma", "Padova"));
        assertEquals("", PlaceSearch.name("Viale delle Terme", "Viale delle Terme", "Abano Terme"));
        assertEquals("", PlaceSearch.name("Abano Terme", null, "Abano Terme"));
        assertEquals("", PlaceSearch.name(null, null, null));
        assertEquals("Viale delle Terme 169", PlaceSearch.street("Viale delle Terme", "169"));
        assertEquals("", PlaceSearch.street(null, "3"));
    }
}
