package app.navcom.device;

import android.app.ActivityManager;
import android.app.StatusBarManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import app.navcom.DistressTile;
import app.navcom.R;
import app.navcom.sharing.SharingHub;
import app.navcom.sharing.SharingService;
import app.navcom.sharing.SharingState;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The device's side of a panic wipe and a burn, and the Distress tile's one-tap add.
 *
 * The page's own wipe and burn run first and are complete on their own; these reach what the page cannot:
 * the sharing service and its state, and files the app keeps outside the page.
 *
 * - **`wipe`** ends sharing, forgets that it ran, and deletes the Wipeable folder. **Nothing else**
 *   [invariant 5]: identity, the accruing tier and the app itself stay.
 * - **`burn`** does that, then has Android clear all of this app's data, the WebView's storage and any
 *   key the app holds with it, which ends the app. Called last, after the page's own burn.
 */
@CapacitorPlugin(name = "NavcomDevice")
public class NavcomDevicePlugin extends Plugin {

    @PluginMethod
    public void wipe(PluginCall call) {
        final JSObject out = new JSObject();
        out.put("removed", wipe(getContext()));
        call.resolve(out);
    }

    /** Ends sharing and deletes the Wipeable folder: the count of files and folders removed. */
    public static int wipe(Context c) {
        SharingService.stop(c, SharingState.BY_WIPE);
        SharingState.forget(c);
        SharingHub.get().takePending();
        NotificationManagerCompat.from(c).cancel(SharingService.NOTIFICATION);
        NotificationManagerCompat.from(c).cancel(SharingService.STOPPED_NOTIFICATION);
        return Wipeable.deleteTree(Wipeable.dir(c));
    }

    @PluginMethod
    public void burn(PluginCall call) {
        final Context c = getContext();
        wipe(c);
        call.resolve();
        // A moment after answering, so the page hears it went; then Android clears everything and ends the app.
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            final ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) am.clearApplicationUserData();
        }, 300);
    }

    /** Android 13 and later: one system question puts the Distress tile in Quick Settings. */
    @PluginMethod
    public void addDistressTile(PluginCall call) {
        final JSObject out = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            out.put("result", "unsupported");
            call.resolve(out);
            return;
        }
        final Context c = getContext();
        final StatusBarManager sbm = c.getSystemService(StatusBarManager.class);
        if (sbm == null) {
            out.put("result", "unsupported");
            call.resolve(out);
            return;
        }
        sbm.requestAddTileService(
            new ComponentName(c, DistressTile.class),
            c.getString(R.string.distress_tile),
            Icon.createWithResource(c, R.drawable.ic_distress),
            c.getMainExecutor(),
            (code) -> {
                out.put("result", tileResult(code));
                call.resolve(out);
            }
        );
    }

    static String tileResult(int code) {
        switch (code) {
            case StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED:
                return "added";
            case StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED:
                return "already";
            case StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED:
                return "declined";
            default:
                return "unsupported";
        }
    }
}
