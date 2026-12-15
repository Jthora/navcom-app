package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import androidx.test.core.app.ApplicationProvider;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** After a restart, sharing never starts again by itself: a note says it stopped, and that is all. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class SharingBootTest {

    private Application app;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        SharingState.forget(app);
        SharingService.clockForTest = () -> 1_800_021_600_000L;
    }

    @After
    public void tearDown() {
        SharingService.clockForTest = null;
    }

    private Notification note() {
        return shadowOf(app.getSystemService(NotificationManager.class)).getNotification(SharingService.STOPPED_NOTIFICATION);
    }

    @Test
    public void sharingThatWasOnIsSaidToHaveStoppedAndIsNotStarted() {
        final SharingState s = new SharingState();
        s.started(1_800_000_000_000L, 60, "coarse", 0);
        s.save(app);
        new SharingBoot().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        final SharingState after = SharingState.load(app);
        assertFalse(after.on);
        assertEquals(SharingState.BY_RESTART, after.stoppedBy);
        assertNotNull(note());
        assertEquals("Sharing stopped when the phone restarted · Open NavCom to share again", String.valueOf(note().extras.getCharSequence(Notification.EXTRA_TEXT)));
        assertNull("never started by itself", shadowOf(app).getNextStartedService());
    }

    @Test
    public void nothingWasOnNothingIsSaid() {
        new SharingBoot().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertNull(note());
        assertNull(shadowOf(app).getNextStartedService());
    }

    @Test
    public void anyOtherBroadcastIsIgnored() {
        final SharingState s = new SharingState();
        s.started(1_800_000_000_000L, 60, "coarse", 0);
        s.save(app);
        new SharingBoot().onReceive(app, new Intent("app.navcom.SOMETHING_ELSE"));
        assertNull(note());
        assertEquals(true, SharingState.load(app).on);
    }
}
