package app.navcom;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import app.navcom.sharing.SharingService;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The installed app, as the device's own package manager reads it: what ships, on the platform it runs on.
 * The Robolectric tests read the same manifest on the JVM; this is the check on a real phone. It replaces
 * Capacitor's template test, which asked for another app's package name.
 *
 * Run on a device with
 * `./gradlew connectedDebugAndroidTest -Pandroid.injected.androidTest.leaveApksInstalledAfterRun=true`.
 * **Without that flag the Android Gradle plugin uninstalls the app after the run, which erases its storage
 * and the profile in it.** Back the profile up first, or use a spare device.
 */
@RunWith(AndroidJUnit4.class)
public class InstalledAppTest {

    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final PackageManager pm = app.getPackageManager();

    @Test
    public void isNavCom() {
        assertEquals("app.navcom", app.getPackageName());
    }

    @Test
    public void nothingGoesIntoABackupAndNoBackgroundLocationIsAskedFor() throws Exception {
        assertEquals(0, app.getApplicationInfo().flags & ApplicationInfo.FLAG_ALLOW_BACKUP);
        final PackageInfo info = pm.getPackageInfo(app.getPackageName(), PackageManager.GET_PERMISSIONS);
        final List<String> asked = Arrays.asList(info.requestedPermissions);
        assertFalse(asked.contains("android.permission.ACCESS_BACKGROUND_LOCATION"));
        assertFalse(asked.contains("android.permission.SEND_SMS"));
    }

    @Test
    public void theSharingServiceIsALocationServiceNothingOutsideCanReach() throws Exception {
        final ServiceInfo si = pm.getServiceInfo(new ComponentName(app, SharingService.class), 0);
        assertFalse(si.exported);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            assertEquals(ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION, si.getForegroundServiceType());
        }
    }

    @Test
    public void aJoinLinkOpensHereAndNoOtherNavComPageDoes() {
        assertTrue(opensHere("https://navcom.app/terminal/join/#join=1&test=1"));
        assertFalse(opensHere("https://navcom.app/terminal/"));
        assertFalse(opensHere("https://navcom.app/directory/"));
    }

    private boolean opensHere(String link) {
        final Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(link)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(app.getPackageName());
        for (ResolveInfo r : pm.queryIntentActivities(i, 0)) if (MainActivity.class.getName().equals(r.activityInfo.name)) return true;
        return false;
    }
}
