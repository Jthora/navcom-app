package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import android.location.LocationManager;
import androidx.test.core.app.ApplicationProvider;
import app.navcom.MainActivity;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowService;

/**
 * The sharing service, on the JVM with Android's own classes: it goes to the foreground with its
 * notification, Check in and Stop on it; it wakes on its schedule, hands one fix to the page and keeps no
 * place; Stop, standing down and a wipe end it with nothing left behind; anything else that ends it says
 * so. A stand-in fix source and clock; synthetic coordinates.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class SharingServiceTest {

    private static final long T0 = 1_800_021_600_000L; // 14:00 UTC
    private static final long M = SharingSchedule.MINUTE_MS;

    static final class FakeFixes implements FixSource {
        Fix next;
        boolean precise = true;
        boolean allowed = true;
        int requests;
        boolean lastFine;

        @Override
        public void request(boolean fine, long timeoutMs, long oldestMs, Callback callback) {
            requests++;
            lastFine = fine;
            callback.done(next);
        }

        @Override
        public void cancel() {}

        @Override
        public boolean precise() {
            return precise;
        }

        @Override
        public boolean allowed() {
            return allowed;
        }
    }

    static final class Page implements SharingHub.Listener {
        final List<SharingHub.Tick> ticks = new ArrayList<>();
        final List<String> stops = new ArrayList<>();

        @Override
        public void onTick(SharingHub.Tick tick) {
            ticks.add(tick);
        }

        @Override
        public void onStopped(String by, long at) {
            stops.add(by);
        }
    }

    private long now = T0;
    private final FakeFixes fixes = new FakeFixes();
    private final Page page = new Page();
    private Application app;
    private TimeZone zone;

    @Before
    public void setUp() {
        zone = TimeZone.getDefault();
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
        app = ApplicationProvider.getApplicationContext();
        shadowOf(app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS);
        SharingService.sourceForTest = fixes;
        SharingService.clockForTest = () -> now;
        ShadowAlarmManager.setCanScheduleExactAlarms(true);
        shadowOf(app.getSystemService(LocationManager.class)).setLocationEnabled(true);
        SharingState.forget(app);
        SharingHub.get().takePending();
        SharingHub.get().attach(page);
    }

    @After
    public void tearDown() {
        SharingHub.get().detach(page);
        SharingHub.get().takePending();
        SharingService.sourceForTest = null;
        SharingService.clockForTest = null;
        SharingService.running = false;
        TimeZone.setDefault(zone);
    }

    private ServiceController<SharingService> started(int minutes, String precision, long dueAt) {
        final Intent i = new Intent(app, SharingService.class)
            .setAction(SharingService.ACTION_START)
            .putExtra(SharingService.EXTRA_MINUTES, minutes)
            .putExtra(SharingService.EXTRA_PRECISION, precision)
            .putExtra(SharingService.EXTRA_DUE_AT, dueAt);
        return Robolectric.buildService(SharingService.class, i).create().startCommand(0, 1);
    }

    private Intent action(String a) {
        return new Intent(app, SharingService.class).setAction(a);
    }

    private ShadowAlarmManager.ScheduledAlarm alarm() {
        return shadowOf(app.getSystemService(AlarmManager.class)).getNextScheduledAlarm();
    }

    private Notification shown() {
        return shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.NOTIFICATION);
    }

    private static String text(Notification n) {
        return String.valueOf(n.extras.getCharSequence(Notification.EXTRA_TEXT));
    }

    private void tickAt(ServiceController<SharingService> c, long at) {
        now = at;
        c.withIntent(action(SharingService.ACTION_TICK)).startCommand(0, 2);
    }

    @Test
    public void goesToTheForegroundWithItsNotificationCheckInAndStop() {
        final ServiceController<SharingService> c = started(60, "coarse", T0 + 60 * M);
        final ShadowService s = shadowOf(c.get());
        final Notification n = s.getLastForegroundNotification();
        assertNotNull(n);
        assertEquals(SharingService.NOTIFICATION, s.getLastForegroundNotificationId());
        assertEquals(SharingText.TITLE, n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("About 500 m · every hour · nothing sent yet · next check-in by 15:00", text(n));
        assertTrue("ongoing", (n.flags & Notification.FLAG_ONGOING_EVENT) != 0);
        assertEquals(2, n.actions.length);
        assertEquals(SharingText.CHECK_IN, n.actions[0].title.toString());
        assertEquals(SharingText.STOP, n.actions[1].title.toString());
        assertTrue("Check in asks for the unlock", n.actions[0].isAuthenticationRequired());
        final Intent checkIn = shadowOf(n.actions[0].actionIntent).getSavedIntent();
        assertEquals(MainActivity.ACTION_CHECK_IN, checkIn.getAction());
        assertTrue(shadowOf(n.actions[0].actionIntent).isActivityIntent());
        final Intent stop = shadowOf(n.actions[1].actionIntent).getSavedIntent();
        assertEquals(SharingService.ACTION_STOP, stop.getAction());
        assertTrue(shadowOf(n.actions[1].actionIntent).isServiceIntent());
        assertTrue(SharingService.isRunning());
        assertTrue(SharingState.load(app).on);
    }

    @Test
    public void quietAndPrivateOnTheLockScreen() {
        final Notification n = shadowOf(started(60, "coarse", 0).get()).getLastForegroundNotification();
        assertEquals(NotificationManager.IMPORTANCE_LOW, app.getSystemService(NotificationManager.class).getNotificationChannel(SharingService.CHANNEL).getImportance());
        assertEquals(Notification.VISIBILITY_PRIVATE, n.visibility);
        assertEquals(SharingText.LOCKED, n.publicVersion.extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void theFirstFixIsTakenTheLeadBeforeTheNextCheckIn() {
        started(60, "coarse", T0 + 60 * M);
        // Read once: Robolectric's getNextScheduledAlarm() takes the alarm it returns off the list.
        final ShadowAlarmManager.ScheduledAlarm next = alarm();
        assertEquals(T0 + 55 * M, next.getTriggerAtMs());
        assertEquals(AlarmManager.RTC_WAKEUP, next.getType());
        assertEquals(0, fixes.requests);
    }

    @Test
    public void withNoCheckInSaidTheFirstFixIsOneIntervalOn() {
        started(60, "coarse", 0);
        assertEquals(T0 + 55 * M, alarm().getTriggerAtMs());
    }

    @Test
    public void aTickHandsOneFixToThePageAndSetsTheNextOneIntervalOn() {
        final ServiceController<SharingService> c = started(60, "coarse", T0 + 60 * M);
        fixes.next = new FixSource.Fix(1.5, 2.5, 20f, T0 + 55 * M - 10_000L);
        tickAt(c, T0 + 55 * M);
        assertEquals(1, page.ticks.size());
        final SharingHub.Tick t = page.ticks.get(0);
        assertEquals(1.5, t.lat, 0);
        assertEquals(2.5, t.lon, 0);
        assertEquals(T0 + 55 * M - 10_000L, t.fixAt);
        assertFalse(t.kept);
        assertFalse(t.approximate);
        assertFalse("coarse asks the network, not the satellites", fixes.lastFine);
        assertEquals(T0 + 115 * M, alarm().getTriggerAtMs());
    }

    @Test
    public void exactAsksForTheSatellites() {
        final ServiceController<SharingService> c = started(60, "exact", 0);
        fixes.next = new FixSource.Fix(1.5, 2.5, 5f, T0 + 55 * M);
        tickAt(c, T0 + 55 * M);
        assertTrue(fixes.lastFine);
    }

    @Test
    public void anOldFixIsMarkedKeptAndAnApproximateOneSaysSo() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        fixes.precise = false;
        fixes.next = new FixSource.Fix(1.5, 2.5, 2000f, T0 + 30 * M);
        tickAt(c, T0 + 55 * M);
        assertTrue(page.ticks.get(0).kept);
        assertTrue(page.ticks.get(0).approximate);
    }

    @Test
    public void anEarlyAlarmTakesNoFixAndAsksAgain() {
        final ServiceController<SharingService> c = started(60, "coarse", T0 + 60 * M);
        tickAt(c, T0 + 30 * M);
        assertEquals(0, fixes.requests);
        assertEquals(T0 + 55 * M, alarm().getTriggerAtMs());
    }

    @Test
    public void withoutExactAlarmsAnInexactOneIsAskedForEarlyEnough() {
        ShadowAlarmManager.setCanScheduleExactAlarms(false);
        started(60, "coarse", T0 + 60 * M);
        final long ask = alarm().getTriggerAtMs();
        assertTrue(ask < T0 + 55 * M);
        assertTrue(ask > T0);
    }

    @Test
    public void noLocationIsSaidAsSuchAndTriedAgainSooner() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        fixes.next = null;
        tickAt(c, T0 + 55 * M);
        assertEquals(0, page.ticks.size());
        assertEquals(SharingState.NO_FIX, SharingState.load(app).lastOutcome);
        assertEquals(T0 + 65 * M, alarm().getTriggerAtMs());
        assertTrue(text(shown()).startsWith("No location at 14:55"));
    }

    @Test
    public void locationTurnedOffIsSaidAsSuch() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        shadowOf(app.getSystemService(LocationManager.class)).setLocationEnabled(false);
        fixes.next = null;
        tickAt(c, T0 + 55 * M);
        assertEquals(SharingState.LOCATION_OFF, SharingState.load(app).lastOutcome);
        assertTrue(text(shown()).startsWith("Location is off on this phone"));
    }

    @Test
    public void thePagesSendIsSaidOnTheNotification() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        fixes.next = new FixSource.Fix(1.5, 2.5, 20f, T0 + 55 * M);
        tickAt(c, T0 + 55 * M);
        now = T0 + 56 * M;
        c.withIntent(action(SharingService.ACTION_DONE).putExtra(SharingService.EXTRA_OUTCOME, SharingState.SENT).putExtra(SharingService.EXTRA_FIX_AT, T0 + 55 * M)).startCommand(0, 3);
        assertEquals("About 500 m · every hour · last sent 14:56", text(shown()));
        c.withIntent(action(SharingService.ACTION_DONE).putExtra(SharingService.EXTRA_OUTCOME, SharingState.FAILED)).startCommand(0, 4);
        assertTrue(text(shown()).startsWith("Couldn't send at 14:56: no signal"));
    }

    @Test
    public void aFixNoNewerThanTheLastSentIsNotHandedOver() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        fixes.next = new FixSource.Fix(1.5, 2.5, 20f, T0 + 55 * M);
        tickAt(c, T0 + 55 * M);
        c.withIntent(action(SharingService.ACTION_DONE).putExtra(SharingService.EXTRA_OUTCOME, SharingState.SENT).putExtra(SharingService.EXTRA_FIX_AT, T0 + 55 * M)).startCommand(0, 3);
        tickAt(c, T0 + 115 * M);
        assertEquals(1, page.ticks.size());
        assertEquals(SharingState.UNCHANGED, SharingState.load(app).lastOutcome);
    }

    @Test
    public void withNoPageTheFixWaitsAndTheNotificationSaysToOpenNavCom() {
        SharingHub.get().detach(page);
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        fixes.next = new FixSource.Fix(1.5, 2.5, 20f, T0 + 55 * M);
        tickAt(c, T0 + 55 * M);
        assertNotNull(SharingHub.get().takePending());
        assertEquals(SharingState.WAITING, SharingState.load(app).lastOutcome);
        assertTrue(text(shown()).startsWith("Open NavCom to send the 14:55 location"));
    }

    @Test
    public void aCheckInMovesTheNextFix() {
        final ServiceController<SharingService> c = started(60, "coarse", T0 + 60 * M);
        now = T0 + 20 * M;
        c.withIntent(action(SharingService.ACTION_DUE).putExtra(SharingService.EXTRA_DUE_AT, T0 + 80 * M)).startCommand(0, 2);
        assertEquals(T0 + 75 * M, alarm().getTriggerAtMs());
        assertTrue(text(shown()).endsWith("next check-in by 15:20"));
    }

    @Test
    public void stopEndsItAllAndLeavesNothingBehind() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        c.withIntent(action(SharingService.ACTION_STOP).putExtra(SharingService.EXTRA_BY, SharingState.BY_MEMBER)).startCommand(0, 2);
        assertNull("no alarm left", alarm());
        assertTrue(shadowOf(c.get()).isStoppedBySelf());
        assertTrue(shadowOf(c.get()).isForegroundStopped());
        assertFalse(SharingService.isRunning());
        final SharingState s = SharingState.load(app);
        assertFalse(s.on);
        assertEquals(SharingState.BY_MEMBER, s.stoppedBy);
        assertNull("no note", shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION));
        assertEquals(SharingState.BY_MEMBER, page.stops.get(0));
    }

    @Test
    public void standingDownEndsItWithNoNote() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        c.withIntent(action(SharingService.ACTION_STOP).putExtra(SharingService.EXTRA_BY, SharingState.BY_STAND_DOWN)).startCommand(0, 2);
        assertNull(shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION));
        assertEquals(SharingState.BY_STAND_DOWN, SharingState.load(app).stoppedBy);
    }

    @Test
    public void aWipeLeavesNothingNotEvenThatItRan() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        c.withIntent(action(SharingService.ACTION_STOP).putExtra(SharingService.EXTRA_BY, SharingState.BY_WIPE)).startCommand(0, 2);
        assertTrue(app.getSharedPreferences(SharingState.PREFS, 0).getAll().isEmpty());
        assertNull(shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION));
    }

    @Test
    public void swipedAwayItEndsAndSaysSo() {
        final ServiceController<SharingService> c = started(60, "coarse", 0);
        now = T0 + 7 * M;
        c.get().onTaskRemoved(new Intent());
        final SharingState s = SharingState.load(app);
        assertFalse(s.on);
        assertEquals(SharingState.BY_SYSTEM, s.stoppedBy);
        final Notification note = shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION);
        assertNotNull(note);
        assertEquals("NavCom was closed at 14:07 · Open NavCom to share again", text(note));
    }

    @Test
    public void anAlarmThatOutlivedTheAppEndsSharingAndSaysSoWithoutReadingTheLocation() {
        final SharingState s = new SharingState();
        s.started(T0, 60, "coarse", 0);
        s.save(app);
        now = T0 + 55 * M;
        Robolectric.buildService(SharingService.class, action(SharingService.ACTION_TICK)).create().startCommand(0, 1);
        assertEquals(0, fixes.requests);
        assertEquals(SharingState.BY_SYSTEM, SharingState.load(app).stoppedBy);
        assertNotNull(shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION));
    }

    @Test
    public void neverKeepsAPlace() {
        final ServiceController<SharingService> c = started(60, "exact", 0);
        fixes.next = new FixSource.Fix(12.345678, 23.456789, 5f, T0 + 55 * M);
        tickAt(c, T0 + 55 * M);
        for (Map.Entry<String, ?> e : app.getSharedPreferences(SharingState.PREFS, 0).getAll().entrySet()) {
            final String k = e.getKey().toLowerCase(java.util.Locale.ROOT);
            assertFalse(k, k.contains("lat") || k.contains("lon") || k.contains("accura"));
            final String v = String.valueOf(e.getValue());
            assertFalse(v, v.contains("12.34") || v.contains("23.45"));
        }
    }
}
