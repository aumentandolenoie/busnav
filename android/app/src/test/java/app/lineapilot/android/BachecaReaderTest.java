package app.lineapilot.android;
import org.junit.Test;
import static org.junit.Assert.*;

public class BachecaReaderTest {
    @Test public void onlyTheCompanyDomainOverHttps() {
        assertTrue(BachecaReader.allowed("https", "bachecabiv.fsbusitalia.com"));
        assertTrue(BachecaReader.allowed("https", "fsbusitalia.com"));
        assertFalse(BachecaReader.allowed("http", "bachecabiv.fsbusitalia.com"));
        assertFalse(BachecaReader.allowed("https", "fsbusitalia.com.example.org"));
        assertFalse(BachecaReader.allowed("https", "finta-fsbusitalia.com"));
        assertFalse(BachecaReader.allowed("https", null));
    }
}
