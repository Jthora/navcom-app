package app.navcom.sharing;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.WebView;
import androidx.core.app.NotificationManagerCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Locale;

/**
 * The page's handle on background sharing [`web/src/lib/native/sharing.ts`].
 *
 * `start` is the only way in, and the page calls it only from a person's tap, after showing in plain
 * words what it does. It is refused unless NavCom is the screen showing. It asks Android for the location,
 * then for notifications, and starts the service [SharingService]. Everything else reports or stops.
 *
 * The page answers each fix with `tickDone`, saying whether its send went, and the notification says the
 * same. Times cross to the page in unix seconds, as the protocol's do.
 */
@CapacitorPlugin(
    name = "NavcomSharing",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class NavcomSharingPlugin extends Plugin implements SharingHub.Listener {

    /** The last fix handed to the page and not yet answered: a page that reloaded asks for it again. */
    private SharingHub.Tick unanswered;

    @Override
    public void load() {
        SharingHub.get().attach(this);
    }

    @Override
    protected void handleOnDestroy() {
        SharingHub.get().detach(this);
    }

    // -- Asked by the page ----------------------------------------------------------------------------

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(status(getContext(), this));
    }

    /** Starts sharing: from a person's tap, with what it does already on the screen. */
    @PluginMethod
    public void start(PluginCall call) {
        final String precision = call.getString("precision", "coarse");
        if (!"coarse".equals(precision) && !"exact".equals(precision)) {
            call.reject("Sharing is about 500 m or exact; the page asked for " + precision + ".", "precision");
            return;
        }
        if (!showing()) {
            call.reject("Sharing starts from a tap on NavCom's own screen.", "not-showing");
            return;
        }
        if (!new AndroidFixSource(getContext()).allowed()) {
            requestPermissionForAlias("location", call, "afterLocation");
            return;
        }
        afterLocation(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (!new AndroidFixSource(getContext()).allowed()) {
            call.reject("Location isn't allowed for NavCom, so there is nothing to share.", "location-denied");
            return;
        }
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != PermissionState.GRANTED &&
            !call.getBoolean("askedNotifications", false)
        ) {
            call.getData().put("askedNotifications", true);
            requestPermissionForAlias("notifications", call, "afterNotifications");
            return;
        }
        begin(call);
    }

    /** Notifications allowed or not, sharing starts: the page says plainly where Stop is if not. */
    @PermissionCallback
    private void afterNotifications(PluginCall call) {
        begin(call);
    }

    private void begin(PluginCall call) {
        final Context c = getContext();
        final Long asked = number(call, "cadenceMin");
        final int test = DebugHooks.minutes(c);
        // A debug build may be given a short gap over adb, for a test that cannot wait an hour [DebugHooks].
        final int minutes = SharingSchedule.clampMinutes(test > 0 ? test : asked == null ? SharingSchedule.DEFAULT_MINUTES : asked.intValue(), SharingService.debuggable(c));
        final Long dueS = number(call, "nextDueAt");
        try {
            // With a test gap, the page's hour-away check-in is not waited for: the first fix comes at once.
            SharingService.start(c, minutes, call.getString("precision", "coarse"), dueS == null || test > 0 ? 0 : dueS * 1000L);
        } catch (RuntimeException e) {
            call.reject("Android didn't let NavCom start sharing: " + e.getMessage(), "start-refused");
            return;
        }
        keepRendererAwake();
        final JSObject s = status(c, this);
        // The service is up a moment after this answers: shown as running, not as stopped.
        s.put("running", true);
        s.put("cadenceMin", minutes);
        call.resolve(s);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        final String why = call.getString("why", SharingState.BY_MEMBER);
        if (!SharingState.BY_MEMBER.equals(why) && !SharingState.BY_STAND_DOWN.equals(why)) {
            call.reject("Sharing is stopped by the member or by standing down; the page said " + why + ".", "why");
            return;
        }
        SharingService.stop(getContext(), why);
        unanswered = null;
        final JSObject s = status(getContext(), this);
        s.put("running", false);
        call.resolve(s);
    }

    /** A check-in moved the next due time: the next fix is taken the lead before it. */
    @PluginMethod
    public void setNextDue(PluginCall call) {
        final Long dueS = number(call, "nextDueAt");
        if (dueS == null || dueS <= 0) {
            call.reject("setNextDue needs nextDueAt, in unix seconds.", "due");
            return;
        }
        SharingService.due(getContext(), dueS * 1000L);
        call.resolve();
    }

    /** The page sealed and sent a fix, or could not: the notification says which, and the phone may sleep. */
    @PluginMethod
    public void tickDone(PluginCall call) {
        final String id = call.getString("tickId");
        final Boolean sent = call.getBoolean("sent");
        if (id == null || sent == null) {
            call.reject("tickDone needs tickId and sent.", "tick");
            return;
        }
        long fixAt = 0;
        final SharingHub.Tick t = unanswered;
        if (t != null && String.valueOf(t.id).equals(id)) {
            fixAt = t.fixAt;
            unanswered = null;
        }
        SharingService.done(getContext(), sent ? SharingState.SENT : SharingState.FAILED, fixAt);
        call.resolve();
    }

    /** The fix still waiting for a page, if any: asked once a page has loaded and is listening. */
    @PluginMethod
    public void takePending(PluginCall call) {
        SharingHub.Tick t = SharingHub.get().takePending();
        if (t == null) t = unanswered;
        else unanswered = t;
        final JSObject out = new JSObject();
        out.put("tick", t == null ? JSObject.NULL : tickJson(t));
        call.resolve(out);
    }

    /** Android's own one-question dialog: let NavCom run unrestricted by battery saving. */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void askUnrestrictedBattery(PluginCall call) {
        final Context c = getContext();
        try {
            c.startActivity(
                new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            );
        } catch (RuntimeException e) {
            c.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve(status(c, this));
    }

    /** This app's page in Android's settings, or the part of it that says which links it opens. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        final Context c = getContext();
        final Uri pkg = Uri.parse("package:" + c.getPackageName());
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg);
        if ("links".equals(call.getString("which")) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            i = new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, pkg);
        }
        try {
            c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            c.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }

    // -- Told by the service and the activity ---------------------------------------------------------

    @Override
    public void onTick(SharingHub.Tick tick) {
        unanswered = tick;
        // Kept until a listener takes it: a page between loads still gets it once it is listening.
        notifyListeners("tick", tickJson(tick), true);
    }

    @Override
    public void onStopped(String why, long at) {
        unanswered = null;
        final JSObject o = new JSObject();
        o.put("why", why);
        o.put("at", at / 1000L);
        notifyListeners("stopped", o, true);
    }

    /**
     * **Check in**, tapped on the notification and through the unlock [MainActivity]. Kept until the page
     * listens, which sends it as the Status button does.
     */
    public void checkInTapped(long at) {
        final JSObject o = new JSObject();
        o.put("at", at / 1000L);
        notifyListeners("checkIn", o, true);
    }

    // -- Shapes ---------------------------------------------------------------------------------------

    /** A whole number from the page, however JSON parsed it: Capacitor's own getters miss an int as a long. */
    static Long number(PluginCall call, String name) {
        final Object v = call.getData().opt(name);
        return v instanceof Number ? ((Number) v).longValue() : null;
    }

    static JSObject tickJson(SharingHub.Tick t) {
        final JSObject o = new JSObject();
        o.put("tickId", String.valueOf(t.id));
        o.put("at", t.tickAt / 1000L);
        if (!t.hasFix) {
            o.put("fix", JSObject.NULL);
            return o;
        }
        final JSObject fix = new JSObject();
        fix.put("lat", t.lat);
        fix.put("lon", t.lon);
        fix.put("accuracy_m", (double) t.accuracy);
        fix.put("at", t.fixAt / 1000L);
        fix.put("kept", t.kept);
        fix.put("approximate", t.approximate);
        o.put("fix", fix);
        return o;
    }

    /**
     * What the page shows. A state that says *on* with no service running is sharing that Android ended
     * without telling anybody (the process killed): it reads as stopped, by the system, never as on.
     */
    static JSObject status(Context c, Plugin plugin) {
        final SharingState s = SharingState.load(c);
        if (s.on && !SharingService.isRunning() && SharingService.now() - s.startedAt > 15_000L) {
            s.stopped(s.lastTickAt > 0 ? s.lastTickAt : s.startedAt, SharingState.BY_SYSTEM);
            s.save(c);
        }
        final AndroidFixSource fixes = new AndroidFixSource(c);
        final JSObject o = new JSObject();
        o.put("available", true);
        o.put("running", s.on);
        o.put("cadenceMin", s.on ? s.minutes : JSObject.NULL);
        o.put("precision", s.precision);
        o.put("nextDueAt", s.on && s.checkInDueAt > 0 ? s.checkInDueAt / 1000L : JSObject.NULL);
        o.put("nextTickAt", s.on && s.nextTickAt > 0 ? s.nextTickAt / 1000L : JSObject.NULL);
        o.put("lastOutcome", s.lastOutcome == null ? JSObject.NULL : s.lastOutcome);
        o.put("lastOutcomeAt", s.lastOutcomeAt > 0 ? s.lastOutcomeAt / 1000L : JSObject.NULL);
        o.put("lastSentAt", s.lastSentAt > 0 ? s.lastSentAt / 1000L : JSObject.NULL);
        o.put("stoppedAt", s.stoppedAt > 0 ? s.stoppedAt / 1000L : JSObject.NULL);
        o.put("stoppedBy", s.stoppedBy == null ? JSObject.NULL : s.stoppedBy);
        o.put("location", fixes.precise() ? "precise" : fixes.allowed() ? "approximate" : ask(plugin, "location", "denied"));
        o.put("notifications", NotificationManagerCompat.from(c).areNotificationsEnabled() ? "granted" : ask(plugin, "notifications", "denied"));
        final AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        o.put("exactAlarms", am != null && SharingService.exactAllowed(am));
        final PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        o.put("batteryUnrestricted", pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        o.put("maker", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase(Locale.ROOT));
        final boolean debuggable = SharingService.debuggable(c);
        o.put("minMinutes", debuggable ? SharingSchedule.MIN_MINUTES_DEBUG : SharingSchedule.MIN_MINUTES);
        o.put("testMinutes", DebugHooks.minutes(c));
        return o;
    }

    /** `ask` while Android would still show its question; otherwise what it was refused as. */
    private static String ask(Plugin plugin, String alias, String refused) {
        if (plugin == null) return refused;
        final PermissionState p = plugin.getPermissionState(alias);
        if (p == PermissionState.PROMPT || p == PermissionState.PROMPT_WITH_RATIONALE) return "ask";
        return p == PermissionState.GRANTED ? "granted" : refused;
    }

    /** NavCom is the screen showing: Android would refuse a location service started any other way. */
    private boolean showing() {
        return getActivity() != null && getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED);
    }

    /** The page's renderer stays important with the screen off, so a fix handed to it is sent then. */
    private void keepRendererAwake() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getBridge() == null) return;
        final WebView view = getBridge().getWebView();
        if (view != null) view.post(() -> view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false));
    }
}
