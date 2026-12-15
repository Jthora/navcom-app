package app.navcom.sharing;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.ServiceInfo;
import android.location.LocationManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import app.navcom.MainActivity;
import app.navcom.R;
import java.util.TimeZone;
import java.util.function.LongSupplier;

/**
 * Where you are, to your watch, once an interval, with the screen off: a foreground service of type
 * location, which is what lets Android hand NavCom a location while it is not on the screen.
 *
 * - **Started only by a person's tap** on a screen that is showing [NavcomSharingPlugin], never by itself,
 *   never on a timer and never after a restart [SharingBoot].
 * - **Visible the whole time**: an ongoing notification, *Sharing with your watch*, saying how precise,
 *   how often and when it last sent, with **Check in** and **Stop** on it. Posted again at each fix if it
 *   was swiped away. Stop there, Stop on Status, standing down, a wipe and a burn all end it.
 * - **Never a check-in by itself.** Each fix goes as a `position`, which the watch's board moves a blip
 *   with and nothing else. A phone sending a fix proves the phone, not the person: a check-in is a tap,
 *   the notification's **Check in** included, and a missed one never raises anything [invariant 3].
 * - **No keys and no sealing here.** It wakes, takes one fix and hands it to the page [SharingHub]; the
 *   page rounds it as the person chose, seals it to the watch's holders and sends it as it sends every
 *   other fix [`web/src/lib/native/`]. The page says how that went, and the notification says it too.
 * - **Nothing on disk but the state**, never a place [SharingState].
 *
 * Swiped away, there is no page left to send from: sharing ends there, and a plain notification says so,
 * rather than one that goes on saying *Sharing* while nothing can go.
 */
public class SharingService extends Service {

    public static final String ACTION_START = "app.navcom.sharing.START";
    public static final String ACTION_TICK = "app.navcom.sharing.TICK";
    public static final String ACTION_STOP = "app.navcom.sharing.STOP";
    public static final String ACTION_DONE = "app.navcom.sharing.DONE";
    public static final String ACTION_DUE = "app.navcom.sharing.DUE";

    public static final String EXTRA_MINUTES = "minutes";
    public static final String EXTRA_PRECISION = "precision";
    public static final String EXTRA_DUE_AT = "dueAt";
    public static final String EXTRA_BY = "by";
    public static final String EXTRA_OUTCOME = "outcome";
    public static final String EXTRA_FIX_AT = "fixAt";

    public static final String CHANNEL = "sharing";
    public static final int NOTIFICATION = 2091;
    /** The note left when sharing ended without the person's own Stop. */
    public static final int STOPPED_NOTIFICATION = 2092;

    /** How long a fresh fix may take before the last one known is used, with its own time. */
    static final long FIX_TIMEOUT_MS = 60_000L;
    /** The longest the phone is held awake for one fix: the timeout, and the page's send after it. */
    static final long WAKE_MS = 90_000L;

    /** Running in the foreground in this process, so a page can tell a live service from a stale state. */
    static volatile boolean running = false;

    /** For tests: a fix source and a clock of their own. */
    static FixSource sourceForTest;
    static LongSupplier clockForTest;

    private FixSource fixes;
    private PowerManager.WakeLock wake;
    private boolean foreground;

    // -- What the plugin, the notification and the boot receiver call ---------------------------------

    /** Starts sharing. Only from a person's tap, on a screen that is showing. */
    public static void start(Context context, int minutes, String precision, long checkInDueAt) {
        final Intent i = new Intent(context, SharingService.class)
            .setAction(ACTION_START)
            .putExtra(EXTRA_MINUTES, minutes)
            .putExtra(EXTRA_PRECISION, precision)
            .putExtra(EXTRA_DUE_AT, checkInDueAt);
        ContextCompat.startForegroundService(context, i);
    }

    /** Stops sharing. Safe when it is not running: the state still says who ended it, and when. */
    public static void stop(Context context, String by) {
        if (!running) {
            final SharingState s = SharingState.load(context);
            if (s.on) {
                s.stopped(now(), by);
                if (SharingState.BY_WIPE.equals(by)) SharingState.forget(context);
                else s.save(context);
            }
            cancelAlarm(context);
            SharingHub.get().stopped(by, now());
            return;
        }
        context.startService(new Intent(context, SharingService.class).setAction(ACTION_STOP).putExtra(EXTRA_BY, by));
    }

    /** A check-in moved the next due time. */
    public static void due(Context context, long dueAt) {
        if (!running) return;
        context.startService(new Intent(context, SharingService.class).setAction(ACTION_DUE).putExtra(EXTRA_DUE_AT, dueAt));
    }

    /** How the page's send of a fix went: {@code sent} or {@code failed}. */
    public static void done(Context context, String outcome, long fixAt) {
        if (!running) return;
        context.startService(
            new Intent(context, SharingService.class).setAction(ACTION_DONE).putExtra(EXTRA_OUTCOME, outcome).putExtra(EXTRA_FIX_AT, fixAt)
        );
    }

    public static boolean isRunning() {
        return running;
    }

    // -- The service ------------------------------------------------------------------------------------

    @Override
    public void onCreate() {
        super.onCreate();
        fixes = sourceForTest != null ? sourceForTest : new AndroidFixSource(this);
        channel(this);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        final String action = intent == null ? null : intent.getAction();
        if (ACTION_START.equals(action)) {
            begin(intent);
        } else if (ACTION_TICK.equals(action)) {
            onAlarm();
        } else if (ACTION_STOP.equals(action)) {
            final String by = intent.getStringExtra(EXTRA_BY);
            end(by == null ? SharingState.BY_MEMBER : by);
        } else if (ACTION_DUE.equals(action)) {
            onDue(intent.getLongExtra(EXTRA_DUE_AT, 0));
        } else if (ACTION_DONE.equals(action)) {
            onDone(intent.getStringExtra(EXTRA_OUTCOME), intent.getLongExtra(EXTRA_FIX_AT, 0));
        } else if (!foreground) {
            stopSelf();
        }
        // Never restarted by Android after it kills the process: a restart could not read the location
        // from the background, and the page says sharing stopped [NavcomSharingPlugin.status].
        return START_NOT_STICKY;
    }

    private void begin(Intent intent) {
        final int minutes = SharingSchedule.clampMinutes(intent.getIntExtra(EXTRA_MINUTES, SharingSchedule.DEFAULT_MINUTES), debuggable(this));
        final String precision = "exact".equals(intent.getStringExtra(EXTRA_PRECISION)) ? "exact" : "coarse";
        final SharingState s = SharingState.load(this);
        s.started(now(), minutes, precision, intent.getLongExtra(EXTRA_DUE_AT, 0));
        NotificationManagerCompat.from(this).cancel(STOPPED_NOTIFICATION);
        try {
            // Promoted before anything else: Android ends an app whose service was started this way and
            // is not in the foreground within seconds.
            ServiceCompat.startForeground(this, NOTIFICATION, notification(s), Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        } catch (RuntimeException e) {
            // Android 14 and later refuse a location service with no location allowed. The page asks
            // first; this is the backstop, and it says why.
            s.stopped(now(), SharingState.BY_PERMISSION);
            s.save(this);
            stopSelf();
            return;
        }
        foreground = true;
        running = true;
        s.save(this);
        schedule(this, s);
    }

    /** An alarm: the fix, if it is time; another alarm for the rest of the wait, if an inexact one came early. */
    private void onAlarm() {
        final SharingState s = SharingState.load(this);
        if (!s.on) {
            if (!foreground) stopSelf();
            return;
        }
        if (!foreground) {
            // Android closed NavCom and the alarm outlived it. A service started now may not read the
            // location from the background, so sharing has ended, and the phone says so.
            s.stopped(s.lastTickAt > 0 ? s.lastTickAt : s.startedAt, SharingState.BY_SYSTEM);
            s.save(this);
            note(s);
            stopSelf();
            return;
        }
        if (SharingSchedule.isDue(now(), s.nextTickAt)) tick(s);
        else schedule(this, s);
    }

    private void tick(SharingState before) {
        final long tickAt = now();
        before.lastTickAt = tickAt;
        // The next one is set before this one's fix comes, so an alarm is always there to come back to.
        before.nextTickAt = SharingSchedule.nextTick(tickAt, before.minutes, true);
        before.save(this);
        schedule(this, before);
        holdAwake(WAKE_MS);
        final boolean fine = "exact".equals(before.precision);
        fixes.request(fine, FIX_TIMEOUT_MS, before.minutes * SharingSchedule.MINUTE_MS, (fix) -> {
            final SharingState s = SharingState.load(this);
            if (!s.on) {
                letSleep();
                return;
            }
            if (fix == null) {
                s.nextTickAt = SharingSchedule.nextTick(tickAt, s.minutes, false);
                s.outcome(locationOff() ? SharingState.LOCATION_OFF : SharingState.NO_FIX, tickAt);
                letSleep();
            } else if (!SharingSchedule.worthSending(fix.at, s.lastSentFixAt)) {
                s.outcome(SharingState.UNCHANGED, tickAt);
                letSleep();
            } else {
                final SharingHub.Tick t = new SharingHub.Tick(
                    SharingHub.get().nextId(),
                    tickAt,
                    true,
                    fix.lat,
                    fix.lon,
                    fix.accuracy,
                    fix.at,
                    !fixes.precise(),
                    SharingSchedule.kept(fix.at, tickAt)
                );
                // Taken by the page, which says how its send went [ACTION_DONE], and the phone sleeps
                // then; or held for a page, and the phone sleeps now.
                if (!SharingHub.get().deliver(t)) {
                    s.outcome(SharingState.WAITING, tickAt);
                    letSleep();
                }
            }
            s.save(this);
            show(s);
            schedule(this, s);
        });
    }

    private void onDue(long dueAt) {
        final SharingState s = SharingState.load(this);
        if (!s.on || dueAt <= 0) return;
        s.checkInDue(now(), dueAt);
        s.save(this);
        show(s);
        schedule(this, s);
    }

    private void onDone(String outcome, long fixAt) {
        letSleep();
        final SharingState s = SharingState.load(this);
        if (!s.on || outcome == null) return;
        s.outcome(outcome, now());
        if (SharingState.SENT.equals(outcome) && fixAt > s.lastSentFixAt) s.lastSentFixAt = fixAt;
        s.save(this);
        show(s);
    }

    /** Ends sharing. A note stays behind only when the person did not end it themselves. */
    private void end(String by) {
        cancelAlarm(this);
        fixes.cancel();
        letSleep();
        final SharingState s = SharingState.load(this);
        final long at = now();
        s.stopped(at, by);
        if (SharingState.BY_WIPE.equals(by)) SharingState.forget(this);
        else s.save(this);
        running = false;
        foreground = false;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        SharingHub.get().stopped(by, at);
        if (leavesNote(by)) note(s);
        stopSelf();
    }

    /** Ended by the person (Stop, standing down, a wipe), nothing is left behind; otherwise a note says why. */
    static boolean leavesNote(String by) {
        return !SharingState.BY_MEMBER.equals(by) && !SharingState.BY_STAND_DOWN.equals(by) && !SharingState.BY_WIPE.equals(by);
    }

    /** Swiped away: no page is left to send from, so sharing ends, and says so. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (foreground) end(SharingState.BY_SYSTEM);
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (fixes != null) fixes.cancel();
        letSleep();
        running = false;
        foreground = false;
        super.onDestroy();
    }

    // -- Alarms ---------------------------------------------------------------------------------------

    /** The next wake: exact where allowed, inexact and early where not [SharingSchedule]. */
    static void schedule(Context context, SharingState s) {
        final AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null || !s.on) return;
        final PendingIntent pi = tickIntent(context);
        if (exactAllowed(am)) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, s.nextTickAt, pi);
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, SharingSchedule.askAt(now(), s.nextTickAt), pi);
        }
    }

    static boolean exactAllowed(AlarmManager am) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
    }

    static void cancelAlarm(Context context) {
        final AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(tickIntent(context));
    }

    static PendingIntent tickIntent(Context context) {
        return PendingIntent.getService(
            context,
            1,
            new Intent(context, SharingService.class).setAction(ACTION_TICK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    // -- The notification -----------------------------------------------------------------------------

    static void channel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        // Low: in the shade and the status bar, with no sound and no buzz. Nothing here asks for
        // attention; it is there to be seen and stopped.
        final NotificationChannel c = new NotificationChannel(CHANNEL, SharingText.CHANNEL, NotificationManager.IMPORTANCE_LOW);
        c.setDescription(SharingText.CHANNEL_DESCRIPTION);
        c.setShowBadge(false);
        final NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm != null) nm.createNotificationChannel(c);
    }

    Notification notification(SharingState s) {
        final PendingIntent stop = PendingIntent.getService(
            this,
            2,
            new Intent(this, SharingService.class).setAction(ACTION_STOP).putExtra(EXTRA_BY, SharingState.BY_MEMBER),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        // Opens NavCom, so it asks for the unlock first, and the page sends the check-in as the Status
        // button does: a person pressed it.
        final PendingIntent checkIn = PendingIntent.getActivity(
            this,
            4,
            new Intent(this, MainActivity.class).setAction(MainActivity.ACTION_CHECK_IN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        final String text = SharingText.body(s, !fixes.precise(), now(), TimeZone.getDefault());
        return base(SharingText.TITLE, text)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(new NotificationCompat.Action.Builder(0, SharingText.CHECK_IN, checkIn).setAuthenticationRequired(true).build())
            .addAction(new NotificationCompat.Action.Builder(0, SharingText.STOP, stop).build())
            .build();
    }

    private NotificationCompat.Builder base(String title, String text) {
        final PendingIntent open = PendingIntent.getActivity(
            this,
            3,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        // Over the lock screen it says only that NavCom is running: that you share, and with whom, is for
        // the person holding the unlocked phone.
        final Notification shown = new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_sharing).setContentTitle(SharingText.LOCKED).build();
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_sharing)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(shown)
            .setContentIntent(open);
    }

    /** Posted again at each change, which also brings it back if it was swiped away (Android 14 allows that). */
    private void show(SharingState s) {
        if (!foreground) return;
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION, notification(s));
        } catch (SecurityException ignored) {
            // Notifications not allowed: the service runs on, and Status says where Stop is.
        }
    }

    /** The note left when sharing ended without a Stop: dismissable, silent, and true. */
    private void note(SharingState s) {
        note(this, s);
    }

    static void note(Context context, SharingState s) {
        channel(context);
        final PendingIntent open = PendingIntent.getActivity(
            context,
            3,
            new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        final Notification shown = new NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_sharing).setContentTitle(SharingText.LOCKED).build();
        final String text = SharingText.stoppedBody(s, TimeZone.getDefault());
        final Notification n = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_sharing)
            .setContentTitle(SharingText.STOPPED_TITLE)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setSilent(true)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(shown)
            .setContentIntent(open)
            .build();
        try {
            NotificationManagerCompat.from(context).notify(STOPPED_NOTIFICATION, n);
        } catch (SecurityException ignored) {
            // Not allowed: Status says it when NavCom is next opened.
        }
    }

    // -- Small things ---------------------------------------------------------------------------------

    private boolean locationOff() {
        final LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        return lm != null && !LocationManagerCompat.isLocationEnabled(lm);
    }

    private void holdAwake(long ms) {
        final PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        letSleep();
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "navcom:sharing");
        wake.setReferenceCounted(false);
        wake.acquire(ms);
    }

    private void letSleep() {
        if (wake != null && wake.isHeld()) wake.release();
        wake = null;
    }

    static long now() {
        return clockForTest != null ? clockForTest.getAsLong() : System.currentTimeMillis();
    }

    /** A debug build: the only kind where the gap may be under fifteen minutes. */
    public static boolean debuggable(Context context) {
        return (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
}
