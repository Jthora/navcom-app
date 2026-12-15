package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Application;
import androidx.test.core.app.ApplicationProvider;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** What the plugin hands the page: unix seconds, a fix or null, and a stale "on" read as stopped. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class NavcomSharingPluginTest {

    private static final long T0 = 1_800_000_000_000L;
    private Application app;
    private long now = T0;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        shadowOf(app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION);
        SharingState.forget(app);
        SharingService.clockForTest = () -> now;
        SharingService.running = false;
    }

    @After
    public void tearDown() {
        SharingService.clockForTest = null;
        SharingService.running = false;
    }

    @Test
    public void aFixCrossesInUnixSecondsWithItsAgeAndHowItWasGiven() throws Exception {
        final JSObject o = NavcomSharingPlugin.tickJson(new SharingHub.Tick(5, T0 + 1500, true, 1.5, 2.5, 20f, T0 - 61_000, true, true));
        assertEquals("5", o.getString("tickId"));
        assertEquals(T0 / 1000 + 1, o.getLong("at"));
        final JSONObject fix = o.getJSONObject("fix");
        assertEquals(1.5, fix.getDouble("lat"), 0);
        assertEquals(2.5, fix.getDouble("lon"), 0);
        assertEquals(20.0, fix.getDouble("accuracy_m"), 0);
        assertEquals((T0 - 61_000) / 1000, fix.getLong("at"));
        assertTrue(fix.getBoolean("kept"));
        assertTrue(fix.getBoolean("approximate"));
    }

    @Test
    public void anIntervalWithNoLocationCrossesAsNoFix() throws Exception {
        final JSObject o = NavcomSharingPlugin.tickJson(SharingHub.Tick.none(6, T0));
        assertTrue(o.isNull("fix"));
    }

    @Test
    public void onWithNoServiceRunningIsReadAsStoppedByTheSystem() throws Exception {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", 0);
        s.save(app);
        now = T0 + 60_000;
        final JSObject o = NavcomSharingPlugin.status(app, null);
        assertFalse(o.getBoolean("running"));
        assertEquals(SharingState.BY_SYSTEM, o.getString("stoppedBy"));
        assertEquals(T0 / 1000, o.getLong("stoppedAt"));
    }

    @Test
    public void justStartedIsNotMistakenForStopped() throws Exception {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", T0 + 3_600_000);
        s.save(app);
        now = T0 + 2_000;
        final JSObject o = NavcomSharingPlugin.status(app, null);
        assertTrue(o.getBoolean("running"));
        assertEquals(60, o.getInt("cadenceMin"));
        assertEquals(T0 / 1000 + 3600, o.getLong("nextDueAt"));
        assertEquals(T0 / 1000 + 3300, o.getLong("nextTickAt"));
    }

    @Test
    public void saysWhatAndroidAllows() throws Exception {
        final JSObject o = NavcomSharingPlugin.status(app, null);
        assertEquals("precise", o.getString("location"));
        assertTrue(o.has("notifications"));
        assertTrue(o.has("exactAlarms"));
        assertTrue(o.has("batteryUnrestricted"));
        assertTrue(o.has("maker"));
        assertTrue(o.isNull("cadenceMin"));
    }
}
