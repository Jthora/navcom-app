package app.navcom;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import androidx.test.core.app.ApplicationProvider;
import app.navcom.sharing.SharingBoot;
import app.navcom.sharing.SharingService;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/**
 * The merged manifest, as the app ships it: what it may ask for, that nothing goes into a backup, that the
 * sharing service is a location service nothing outside the app can reach, and that only the join page of
 * navcom.app opens in the app. The Android twin of `what-leaves.test.ts`.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class ManifestTest {

    /** Everything the app may ask for. A new one is a decision, made here in the open. */
    private static final Set<String> ALLOWED = new HashSet<>(
        Arrays.asList(
            "android.permission.INTERNET",
            "android.permission.CAMERA",
            "android.permission.ACCESS_COARSE_LOCATION",
            "android.permission.ACCESS_FINE_LOCATION",
            "android.permission.FOREGROUND_SERVICE",
            "android.permission.FOREGROUND_SERVICE_LOCATION",
            "android.permission.POST_NOTIFICATIONS",
            "android.permission.WAKE_LOCK",
            "android.permission.USE_EXACT_ALARM",
            "android.permission.SCHEDULE_EXACT_ALARM",
            "android.permission.RECEIVE_BOOT_COMPLETED",
            "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
            // Added by androidx.core to every app that uses it, for its own unexported receivers.
            "app.navcom.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"
        )
    );

    private Application app;
    private PackageManager pm;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        pm = app.getPackageManager();
    }

    @Test
    public void asksForNothingOutsideTheList() throws Exception {
        final PackageInfo info = pm.getPackageInfo(app.getPackageName(), PackageManager.GET_PERMISSIONS);
        for (String p : info.requestedPermissions) assertTrue(p, ALLOWED.contains(p));
        final Set<String> asked = new HashSet<>(Arrays.asList(info.requestedPermissions));
        assertFalse("no background location", asked.contains("android.permission.ACCESS_BACKGROUND_LOCATION"));
        assertTrue(asked.contains("android.permission.FOREGROUND_SERVICE_LOCATION"));
    }

    @Test
    public void nothingGoesIntoABackup() {
        final ApplicationInfo ai = app.getApplicationInfo();
        assertEquals(0, ai.flags & ApplicationInfo.FLAG_ALLOW_BACKUP);
    }

    @Test
    public void theSharingServiceIsALocationServiceNothingOutsideCanReach() throws Exception {
        final ServiceInfo si = pm.getServiceInfo(new ComponentName(app, SharingService.class), 0);
        assertFalse(si.exported);
        assertEquals(ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION, si.getForegroundServiceType());
        final ActivityInfo boot = pm.getReceiverInfo(new ComponentName(app, SharingBoot.class), 0);
        assertFalse(boot.exported);
    }

    private boolean opensHere(String link) {
        final Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(link)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(app.getPackageName());
        final List<ResolveInfo> found = pm.queryIntentActivities(i, 0);
        for (ResolveInfo r : found) if (MainActivity.class.getName().equals(r.activityInfo.name)) return true;
        return false;
    }

    @Test
    public void aJoinLinkOpensHere() {
        assertTrue(opensHere("https://navcom.app/terminal/join/#join=1&w=00ff"));
    }

    @Test
    public void noOtherNavcomPageOpensHere() {
        assertFalse(opensHere("https://navcom.app/"));
        assertFalse(opensHere("https://navcom.app/terminal/"));
        assertFalse(opensHere("https://navcom.app/directory/"));
        assertFalse(opensHere("http://navcom.app/terminal/join/#x"));
        assertFalse(opensHere("https://other.example/terminal/join/#x"));
    }
}
