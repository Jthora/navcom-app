package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.app.Application;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import androidx.test.core.app.ApplicationProvider;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** The test handles answer in a debug build, and are never read in one that is not. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class DebugHooksTest {

    private Application app;
    private int flags;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        flags = app.getApplicationInfo().flags;
        app.getSharedPreferences("navcom.debug", 0).edit().clear().commit();
    }

    @After
    public void tearDown() {
        app.getApplicationInfo().flags = flags;
    }

    private void debuggable(boolean on) {
        final ApplicationInfo ai = app.getApplicationInfo();
        ai.flags = on ? ai.flags | ApplicationInfo.FLAG_DEBUGGABLE : ai.flags & ~ApplicationInfo.FLAG_DEBUGGABLE;
    }

    @Test
    public void aDebugBuildTakesAShortGapAndClearsIt() {
        debuggable(true);
        DebugHooks.fromIntent(app, new Intent().putExtra(DebugHooks.EXTRA_MINUTES, 2));
        assertEquals(2, DebugHooks.minutes(app));
        assertEquals(2, SharingSchedule.clampMinutes(DebugHooks.minutes(app), true));
        DebugHooks.fromIntent(app, new Intent().putExtra(DebugHooks.EXTRA_MINUTES, 0));
        assertEquals(0, DebugHooks.minutes(app));
    }

    @Test
    public void aReleaseBuildNeverReadsEither() {
        debuggable(false);
        DebugHooks.fromIntent(app, new Intent().putExtra(DebugHooks.EXTRA_MINUTES, 2));
        assertEquals(0, DebugHooks.minutes(app));
        assertNull(DebugHooks.pageToOpen(app, new Intent().putExtra(DebugHooks.EXTRA_OPEN, "/terminal/setup/#watch=1")));
    }

    @Test
    public void onlyATerminalPageOpens() {
        debuggable(true);
        assertEquals("/terminal/setup/#watch=1", DebugHooks.pageToOpen(app, new Intent().putExtra(DebugHooks.EXTRA_OPEN, "/terminal/setup/#watch=1")));
        assertNull(DebugHooks.pageToOpen(app, new Intent().putExtra(DebugHooks.EXTRA_OPEN, "https://other.example/")));
        assertNull(DebugHooks.pageToOpen(app, new Intent().putExtra(DebugHooks.EXTRA_OPEN, "/terminal/../x")));
        assertNull(DebugHooks.pageToOpen(app, new Intent()));
    }
}
