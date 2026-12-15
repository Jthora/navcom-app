package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Locale;
import java.util.TimeZone;
import org.junit.Test;

/** The notification's words: plain and true, never "OK", never "late". */
public class SharingTextTest {

    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");
    /** 2027-01-15 14:00:00 UTC. */
    private static final long AT_1400 = 1_800_021_600_000L;
    private static final long M = SharingSchedule.MINUTE_MS;

    private static SharingState sharing() {
        final SharingState s = new SharingState();
        s.on = true;
        s.minutes = 60;
        s.precision = "coarse";
        return s;
    }

    @Test
    public void theClockIsThePhonesOwn() {
        assertEquals("14:00", SharingText.clock(AT_1400, UTC));
        assertEquals("14:05", SharingText.clock(AT_1400 + 5 * M, UTC));
    }

    @Test
    public void howOftenInWords() {
        assertEquals("every hour", SharingText.every(60));
        assertEquals("every 2 hours", SharingText.every(120));
        assertEquals("every 30 minutes", SharingText.every(30));
        assertEquals("every minute", SharingText.every(1));
    }

    @Test
    public void beforeAnythingIsSentItSaysSo() {
        assertEquals("About 500 m · every hour · nothing sent yet", SharingText.body(sharing(), false, AT_1400, UTC));
    }

    @Test
    public void afterASendItSaysWhenAndTheNextCheckIn() {
        final SharingState s = sharing();
        s.outcome(SharingState.SENT, AT_1400 + 5 * M);
        s.checkInDueAt = AT_1400 + 60 * M;
        assertEquals("About 500 m · every hour · last sent 14:05 · next check-in by 15:00", SharingText.body(s, false, AT_1400 + 6 * M, UTC));
    }

    @Test
    public void aCheckInDueTimeThatHasPassedIsNotShownAndNothingSaysLate() {
        final SharingState s = sharing();
        s.outcome(SharingState.SENT, AT_1400);
        s.checkInDueAt = AT_1400 + 10 * M;
        final String text = SharingText.body(s, false, AT_1400 + 20 * M, UTC);
        assertFalse(text.contains("next check-in"));
        assertFalse(text.toLowerCase(Locale.ROOT).contains("late"));
        assertFalse(text.toLowerCase(Locale.ROOT).contains("overdue"));
    }

    @Test
    public void whatCouldNotBeSentIsSaidAsSuchWithTheLastThatWas() {
        final SharingState s = sharing();
        s.outcome(SharingState.SENT, AT_1400);
        s.outcome(SharingState.FAILED, AT_1400 + 60 * M);
        assertEquals("Couldn't send at 15:00: no signal. Trying again · last sent 14:00", SharingText.body(s, false, AT_1400 + 61 * M, UTC));
        s.outcome(SharingState.NO_FIX, AT_1400 + 60 * M);
        assertTrue(SharingText.body(s, false, AT_1400 + 61 * M, UTC).startsWith("No location at 15:00"));
        s.outcome(SharingState.LOCATION_OFF, AT_1400 + 60 * M);
        assertTrue(SharingText.body(s, false, AT_1400 + 61 * M, UTC).startsWith("Location is off"));
        s.outcome(SharingState.WAITING, AT_1400 + 60 * M);
        assertTrue(SharingText.body(s, false, AT_1400 + 61 * M, UTC).startsWith("Open NavCom to send the 15:00 location"));
    }

    @Test
    public void thePrecisionIsThePersonsOrCoarserIfAndroidAllowsOnlyThat() {
        final SharingState s = sharing();
        s.precision = "exact";
        assertTrue(SharingText.body(s, false, AT_1400, UTC).startsWith("Exact"));
        assertTrue(SharingText.body(s, true, AT_1400, UTC).startsWith("Approximate"));
    }

    @Test
    public void neverSaysThePersonIsOk() {
        final SharingState s = sharing();
        for (String o : new String[] { null, SharingState.SENT, SharingState.FAILED, SharingState.NO_FIX, SharingState.WAITING, SharingState.UNCHANGED }) {
            if (o != null) s.outcome(o, AT_1400);
            final String text = SharingText.body(s, false, AT_1400, UTC).toLowerCase(Locale.ROOT);
            assertFalse(text, text.contains(" ok") || text.contains("safe") || text.contains("checked in"));
        }
    }

    @Test
    public void whySharingEndedWithoutAStop() {
        final SharingState s = sharing();
        s.stopped(AT_1400, SharingState.BY_RESTART);
        assertEquals("Sharing stopped when the phone restarted · Open NavCom to share again", SharingText.stoppedBody(s, UTC));
        s.stopped(AT_1400, SharingState.BY_SYSTEM);
        assertEquals("NavCom was closed at 14:00 · Open NavCom to share again", SharingText.stoppedBody(s, UTC));
        s.stopped(AT_1400, SharingState.BY_PERMISSION);
        assertTrue(SharingText.stoppedBody(s, UTC).startsWith("Location isn't allowed"));
    }

    @Test
    public void theLockedScreenSaysOnlyThatNavComIsRunning() {
        assertEquals("NavCom is running", SharingText.LOCKED);
        assertFalse(SharingText.LOCKED.toLowerCase(Locale.ROOT).contains("watch"));
        assertFalse(SharingText.LOCKED.toLowerCase(Locale.ROOT).contains("shar"));
    }
}
