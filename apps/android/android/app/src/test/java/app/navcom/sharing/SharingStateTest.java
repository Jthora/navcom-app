package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import androidx.test.core.app.ApplicationProvider;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** What the app keeps about sharing: never a place, tonight's only, and gone with a wipe. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class SharingStateTest {

    private static final long T0 = 1_800_000_000_000L;
    private static final long M = SharingSchedule.MINUTE_MS;
    private Application app;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        SharingState.forget(app);
    }

    @Test
    public void keptAndReadBack() {
        final SharingState s = new SharingState();
        s.started(T0, 30, "exact", T0 + 30 * M);
        s.outcome(SharingState.SENT, T0 + 25 * M);
        s.lastSentFixAt = T0 + 24 * M;
        s.save(app);
        final SharingState r = SharingState.load(app);
        assertTrue(r.on);
        assertEquals(30, r.minutes);
        assertEquals("exact", r.precision);
        assertEquals(T0 + 25 * M, r.nextTickAt);
        assertEquals(T0 + 30 * M, r.checkInDueAt);
        assertEquals(T0 + 25 * M, r.lastSentAt);
        assertEquals(T0 + 24 * M, r.lastSentFixAt);
    }

    @Test
    public void startingAgainForgetsTheLastRun() {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", 0);
        s.outcome(SharingState.FAILED, T0 + M);
        s.stopped(T0 + 2 * M, SharingState.BY_SYSTEM);
        s.started(T0 + 3 * M, 60, "coarse", 0);
        assertTrue(s.on);
        assertNull(s.lastOutcome);
        assertNull(s.stoppedBy);
        assertEquals(0, s.checkInDueAt);
        assertEquals(T0 + 58 * M, s.nextTickAt);
    }

    @Test
    public void aCheckInDueTimeAlreadyPastIsNotKeptAndTheFixIsNow() {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", 0);
        s.checkInDue(T0 + 70 * M, T0 + 60 * M);
        assertEquals(0, s.checkInDueAt);
        assertEquals(T0 + 70 * M, s.nextTickAt);
    }

    @Test
    public void aWipeLeavesNothing() {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", 0);
        s.save(app);
        SharingState.forget(app);
        final SharingState r = SharingState.load(app);
        assertFalse(r.on);
        assertEquals(0, r.startedAt);
        assertTrue(app.getSharedPreferences(SharingState.PREFS, 0).getAll().isEmpty());
    }
}
