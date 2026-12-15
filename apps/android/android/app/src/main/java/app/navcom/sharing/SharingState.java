package app.navcom.sharing;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Whether this phone is sharing in the background, and how the last attempt went. **Never a place**: no
 * latitude, longitude or accuracy is written here or anywhere else on disk. A fix lives in memory from the
 * moment Android hands it over to the moment the page has sent it [SharingHub].
 *
 * Tonight's, so a panic wipe takes it [invariant 5], and kept out of every backup like everything else
 * the app holds [`res/xml/data_extraction_rules.xml`].
 */
public final class SharingState {

    /** Why sharing ended, in the words the page and the notification use. */
    public static final String BY_MEMBER = "member";
    public static final String BY_STAND_DOWN = "stood-down";
    public static final String BY_WIPE = "wipe";
    /** Location was not allowed, or was taken back. */
    public static final String BY_PERMISSION = "permission";
    /** The phone restarted: sharing never starts again by itself. */
    public static final String BY_RESTART = "restart";
    /** Android closed NavCom: swiped away, or killed to save memory or battery. */
    public static final String BY_SYSTEM = "system";

    /** How the last attempt went. */
    public static final String SENT = "sent";
    public static final String FAILED = "failed";
    public static final String NO_FIX = "no-fix";
    /** Location is turned off on the phone: nothing to send until it is on again. */
    public static final String LOCATION_OFF = "location-off";
    /** The page was not there to send it: closed, or still loading. */
    public static final String WAITING = "waiting";
    /** The fix was no newer than the last one sent, so nothing went. */
    public static final String UNCHANGED = "unchanged";

    static final String PREFS = "navcom.sharing";

    public boolean on;
    /** Wall-clock milliseconds throughout, or 0 for none. */
    public long startedAt;
    public int minutes = SharingSchedule.DEFAULT_MINUTES;
    /** {@code coarse} or {@code exact}: what the person chose at sign-on. */
    public String precision = "coarse";
    /** When the next fix is taken. */
    public long nextTickAt;
    /** When the page last said the next check-in falls due, or 0 when it has not or that has passed. */
    public long checkInDueAt;
    public long lastTickAt;
    public String lastOutcome;
    public long lastOutcomeAt;
    public long lastSentAt;
    /** When the phone took the last fix that was sent: an older one is never sent after it. */
    public long lastSentFixAt;
    public long stoppedAt;
    public String stoppedBy;

    public static SharingState load(Context context) {
        final SharedPreferences p = prefs(context);
        final SharingState s = new SharingState();
        s.on = p.getBoolean("on", false);
        s.startedAt = p.getLong("startedAt", 0);
        s.minutes = p.getInt("minutes", SharingSchedule.DEFAULT_MINUTES);
        s.precision = p.getString("precision", "coarse");
        s.nextTickAt = p.getLong("nextTickAt", 0);
        s.checkInDueAt = p.getLong("checkInDueAt", 0);
        s.lastTickAt = p.getLong("lastTickAt", 0);
        s.lastOutcome = p.getString("lastOutcome", null);
        s.lastOutcomeAt = p.getLong("lastOutcomeAt", 0);
        s.lastSentAt = p.getLong("lastSentAt", 0);
        s.lastSentFixAt = p.getLong("lastSentFixAt", 0);
        s.stoppedAt = p.getLong("stoppedAt", 0);
        s.stoppedBy = p.getString("stoppedBy", null);
        return s;
    }

    public void save(Context context) {
        prefs(context)
            .edit()
            .putBoolean("on", on)
            .putLong("startedAt", startedAt)
            .putInt("minutes", minutes)
            .putString("precision", precision)
            .putLong("nextTickAt", nextTickAt)
            .putLong("checkInDueAt", checkInDueAt)
            .putLong("lastTickAt", lastTickAt)
            .putString("lastOutcome", lastOutcome)
            .putLong("lastOutcomeAt", lastOutcomeAt)
            .putLong("lastSentAt", lastSentAt)
            .putLong("lastSentFixAt", lastSentFixAt)
            .putLong("stoppedAt", stoppedAt)
            .putString("stoppedBy", stoppedBy)
            // Committed, not applied: the service may stop a moment later, and a state that still said
            // "on" after a Stop would tell the page it was sharing.
            .commit();
    }

    /** A panic wipe: nothing of tonight's left, not even that sharing ever ran. */
    public static void forget(Context context) {
        prefs(context).edit().clear().commit();
    }

    /** Sharing starts: the first fix the lead before the next check-in, or one interval on if none is due. */
    public void started(long now, int minutes, String precision, long checkInDueAt) {
        on = true;
        startedAt = now;
        this.minutes = minutes;
        this.precision = precision;
        lastTickAt = 0;
        lastOutcome = null;
        lastOutcomeAt = 0;
        lastSentAt = 0;
        lastSentFixAt = 0;
        stoppedAt = 0;
        stoppedBy = null;
        if (checkInDueAt > 0) {
            checkInDue(now, checkInDueAt);
        } else {
            // No check-in time from the page: fixes keep their own interval, and the notification names
            // no check-in time it was never told.
            this.checkInDueAt = 0;
            nextTickAt = SharingSchedule.tickFor(now, now + minutes * SharingSchedule.MINUTE_MS);
        }
    }

    /** A check-in moved the next due time: the next fix follows it, the lead before. */
    public void checkInDue(long now, long dueAt) {
        checkInDueAt = dueAt > now ? dueAt : 0;
        nextTickAt = SharingSchedule.tickFor(now, dueAt);
    }

    public void stopped(long now, String by) {
        on = false;
        stoppedAt = now;
        stoppedBy = by;
    }

    public void outcome(String what, long at) {
        lastOutcome = what;
        lastOutcomeAt = at;
        if (SENT.equals(what)) lastSentAt = at;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
