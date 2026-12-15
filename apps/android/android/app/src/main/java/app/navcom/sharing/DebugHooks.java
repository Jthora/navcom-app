package app.navcom.sharing;

import android.content.Context;
import android.content.Intent;

/**
 * Two handles for a test on a device, **in a debug build only**: a short gap between fixes, since an hour
 * is too long to watch one happen, and a page to open, so a test can load a synthetic watch code without
 * typing four hundred characters into a tablet.
 *
 *   adb shell am start -n app.navcom/.MainActivity --ei app.navcom.debug.SHARING_MINUTES 2
 *   adb shell am start -n app.navcom/.MainActivity --es app.navcom.debug.OPEN '/terminal/setup/#watch=…'
 *
 * `SHARING_MINUTES 0` clears the gap. A build that is not debuggable never reads either: there the gap is
 * the person's, never under fifteen minutes [SharingSchedule], and nothing outside the app picks a page.
 */
public final class DebugHooks {

    private DebugHooks() {}

    public static final String EXTRA_MINUTES = "app.navcom.debug.SHARING_MINUTES";
    public static final String EXTRA_OPEN = "app.navcom.debug.OPEN";
    private static final String PREFS = "navcom.debug";

    /** Read from the intent that opened the app, in a debug build only. */
    public static void fromIntent(Context context, Intent intent) {
        if (intent == null || !intent.hasExtra(EXTRA_MINUTES) || !SharingService.debuggable(context)) return;
        final int minutes = Math.max(0, intent.getIntExtra(EXTRA_MINUTES, 0));
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("minutes", minutes).commit();
    }

    /** Minutes, or 0 for none: always 0 outside a debug build. */
    public static int minutes(Context context) {
        if (!SharingService.debuggable(context)) return 0;
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("minutes", 0);
    }

    /** The terminal page a test asked for, or null: never outside a debug build, never outside the terminal. */
    public static String pageToOpen(Context context, Intent intent) {
        if (intent == null || !SharingService.debuggable(context)) return null;
        final String path = intent.getStringExtra(EXTRA_OPEN);
        if (path == null || !path.startsWith("/terminal/") || path.contains("..")) return null;
        for (int i = 0; i < path.length(); i++) if (path.charAt(i) < 0x20) return null;
        return path;
    }
}
