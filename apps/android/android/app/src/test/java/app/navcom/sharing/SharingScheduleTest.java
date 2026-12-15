package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** When the next fix is taken, which fix is worth sending, and when to ask Android to wake the phone. */
public class SharingScheduleTest {

    private static final long M = SharingSchedule.MINUTE_MS;
    private static final long T0 = 1_800_000_000_000L;

    @Test
    public void theFixIsTakenTheLeadBeforeTheCheckInFallsDue() {
        assertEquals(T0 + 55 * M, SharingSchedule.tickFor(T0, T0 + 60 * M));
    }

    @Test
    public void theTickIsNeverInThePastAndNeverLaterThanDueMinusTheLead() {
        for (long due = T0 - 120 * M; due <= T0 + 240 * M; due += 7 * M) {
            final long tick = SharingSchedule.tickFor(T0, due);
            assertTrue("never in the past", tick >= T0);
            assertTrue("never later than due minus the lead", tick <= Math.max(T0, due - SharingSchedule.LEAD_MS));
        }
    }

    @Test
    public void aCheckInAlreadyDueGivesAFixNow() {
        assertEquals(T0, SharingSchedule.tickFor(T0, T0 - 30 * M));
    }

    @Test
    public void everyIntervalFromTheLastAndSoonerAfterAnHourWithNoLocation() {
        assertEquals(T0 + 60 * M, SharingSchedule.nextTick(T0, 60, true));
        assertEquals(T0 + 10 * M, SharingSchedule.nextTick(T0, 60, false));
        // Never later than the interval itself, for a short one.
        assertEquals(T0 + 5 * M, SharingSchedule.nextTick(T0, 5, false));
    }

    @Test
    public void theGapIsThePersonsHeldInsideWhatTheBuildAllows() {
        assertEquals(60, SharingSchedule.clampMinutes(60, false));
        assertEquals(15, SharingSchedule.clampMinutes(2, false));
        assertEquals(2, SharingSchedule.clampMinutes(2, true));
        assertEquals(240, SharingSchedule.clampMinutes(1000, false));
        assertEquals(60, SharingSchedule.clampMinutes(0, false));
        assertEquals(60, SharingSchedule.clampMinutes(-5, true));
    }

    @Test
    public void aWakeAMinuteEarlyTakesTheFixAndOneEarlierWaitsAgain() {
        assertTrue(SharingSchedule.isDue(T0 - 59_000L, T0));
        assertTrue(SharingSchedule.isDue(T0 + 5 * M, T0));
        assertFalse(SharingSchedule.isDue(T0 - 2 * M, T0));
    }

    @Test
    public void anInexactAlarmIsAskedForEarlyEnoughThatItsLatestDeliveryIsTheTick() {
        for (long left = 5 * M; left <= 240 * M; left += 3 * M) {
            final long ask = SharingSchedule.askAt(T0, T0 + left);
            assertTrue("asked for no later than the tick", ask <= T0 + left);
            assertTrue("asked for after now", ask > T0);
            assertTrue("delivered no later than the tick", SharingSchedule.latestDelivery(T0, ask) <= T0 + left);
        }
    }

    @Test
    public void anInexactAlarmCloseToTheTickIsAskedForAtTheTickAtMostAFewMinutesLate() {
        assertEquals(T0 + 3 * M, SharingSchedule.askAt(T0, T0 + 3 * M));
        assertTrue(SharingSchedule.latestDelivery(T0, T0 + 4 * M) - (T0 + 4 * M) <= 3 * M);
        assertEquals(T0, SharingSchedule.askAt(T0, T0 - M));
    }

    @Test
    public void earlyInexactWakesShrinkTheWaitUntilTheFixIsDue() {
        // The worst case: every inexact alarm delivered at the earliest moment Android allows.
        long now = T0;
        final long tick = T0 + 60 * M;
        int wakes = 0;
        while (!SharingSchedule.isDue(now, tick)) {
            now = SharingSchedule.askAt(now, tick);
            wakes++;
            assertTrue("bounded", wakes < 12);
        }
        assertTrue(now <= tick);
    }

    @Test
    public void aFixIsFreshWithinTwoMinutesOfTheTickAndKeptIfOlder() {
        assertFalse(SharingSchedule.kept(T0 - M, T0));
        assertFalse(SharingSchedule.kept(T0 - 2 * M, T0));
        assertTrue(SharingSchedule.kept(T0 - 2 * M - 1, T0));
    }

    @Test
    public void aFixNoNewerThanTheLastOneSentIsNeverSent() {
        assertTrue(SharingSchedule.worthSending(T0, 0));
        assertTrue(SharingSchedule.worthSending(T0, T0 - 1));
        assertFalse(SharingSchedule.worthSending(T0, T0));
        assertFalse(SharingSchedule.worthSending(T0 - M, T0));
    }
}
