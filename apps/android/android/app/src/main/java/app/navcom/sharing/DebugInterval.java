package app.navcom.sharing;

import android.content.Context;
import android.content.Intent;

/**
 * A short gap for a test on a device, in a debug build only: an hour is too long to watch a tick happen.
 *
 *   adb shell am start -n app.navcom/.MainActivity --ei app.navcom.debug.SHARING_MINUTES 2
 *
 * sets it, and `0` clears it. A build that is not debuggable never reads or writes it, so the gap there is
 * the person's, never under fifteen minutes [SharingSchedule].
 */
public final class DebugInterval {

    private DebugInterval() {}

    public static final String EXTRA = "app.navcom.debug.SHARING_MINUTES";
    private static final String PREFS = "navcom.debug";

    /** Read from the intent that opened the app, in a debug build only. */
    public static void fromIntent(Context context, Intent intent) {
        if (intent == null || !intent.hasExtra(EXTRA) || !SharingService.debuggable(context)) return;
        final int minutes = Math.max(0, intent.getIntExtra(EXTRA, 0));
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("minutes", minutes).commit();
    }

    /** Minutes, or 0 for none: always 0 outside a debug build. */
    public static int get(Context context) {
        if (!SharingService.debuggable(context)) return 0;
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("minutes", 0);
    }
}
