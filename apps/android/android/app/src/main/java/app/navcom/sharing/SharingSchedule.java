package app.navcom.sharing;

/**
 * When the next fix is taken, which fix is worth sending, and when to ask Android to wake the phone.
 * No Android types, so every rule here is tested on its own [SharingScheduleTest].
 *
 * **On the hour means sixty minutes from the last check-in** (the operator's decision). The page says
 * when the next check-in falls due, at the start and after each check-in [`setNextDue`], and the fix is
 * taken {@link #LEAD_MS} before it, so the watch has a fresh one in hand by the time the check-in is due.
 * With nothing from the page since, the next fix is one interval after the last.
 *
 * **Exact where Android allows it**, which on a sideloaded build is without asking: `USE_EXACT_ALARM` on
 * Android 13 and later, `SCHEDULE_EXACT_ALARM` granted at install on 12. Where a person has taken exact
 * alarms away, an inexact alarm that may run in Doze stands in. Android may deliver that one late, by up
 * to three quarters of the delay asked for, so it is asked for early ({@link #askAt}) and an alarm that
 * comes early finds the fix not yet due and asks again for the rest.
 */
public final class SharingSchedule {

    private SharingSchedule() {}

    public static final long MINUTE_MS = 60_000L;

    /** The shortest gap in an ordinary build: shorter is a battery drain, not a watch. */
    public static final int MIN_MINUTES = 15;
    /** A debug build may go down to this, for a test that cannot wait an hour [DebugInterval]. */
    public static final int MIN_MINUTES_DEBUG = 1;
    /** The longest: past this the watch reads every fix as old anyway. */
    public static final int MAX_MINUTES = 240;
    /** Sixty minutes from the last check-in: the operator's decision for *on the hour*. */
    public static final int DEFAULT_MINUTES = 60;

    /** How long before a check-in falls due the fix is taken. */
    public static final long LEAD_MS = 5 * MINUTE_MS;
    /** A fix taken this close to the tick is fresh; an older one is *kept*, the last the phone had. */
    public static final long FRESH_MS = 2 * MINUTE_MS;
    /** After an hour with no location: tried again this soon, or at the next interval if that is sooner. */
    public static final long NO_FIX_RETRY_MS = 10 * MINUTE_MS;

    /** Android may deliver an inexact alarm as late as its delay times this [AlarmManagerService]. */
    static final double LATE_FACTOR = 1.75;
    /** Close enough to the tick to take the fix now rather than wake again for the rest. */
    static final long EARLY_OK_MS = 60_000L;
    /** Under this much left, an inexact alarm is asked for at the tick itself: at most a few minutes late. */
    static final long ASK_AT_TICK_UNDER_MS = 4 * MINUTE_MS;

    /** The gap the person's sign-on chose, held inside what this build allows. */
    public static int clampMinutes(int minutes, boolean debuggable) {
        final int min = debuggable ? MIN_MINUTES_DEBUG : MIN_MINUTES;
        if (minutes <= 0) return DEFAULT_MINUTES;
        return Math.max(min, Math.min(MAX_MINUTES, minutes));
    }

    /**
     * When to take the fix for a check-in due at {@code dueAt}: the lead before it, never in the past. A
     * due time already gone (a check-in not yet made) gives a fix now; the board shows its age.
     */
    public static long tickFor(long now, long dueAt) {
        return Math.max(now, dueAt - LEAD_MS);
    }

    /**
     * The next tick after one at {@code tickAt}: one interval on, or sooner when that one found no
     * location, since an hour with no fix is an hour the watch has nothing.
     */
    public static long nextTick(long tickAt, int minutes, boolean gotFix) {
        final long interval = minutes * MINUTE_MS;
        return tickAt + (gotFix ? interval : Math.min(NO_FIX_RETRY_MS, interval));
    }

    /** Whether a wake at {@code now} should take the fix, rather than ask for another wake. */
    public static boolean isDue(long now, long tickAt) {
        return now >= tickAt - EARLY_OK_MS;
    }

    /** When to ask for an inexact alarm, so that even its latest delivery is no later than the tick. */
    public static long askAt(long now, long tickAt) {
        final long left = tickAt - now;
        if (left <= ASK_AT_TICK_UNDER_MS) return Math.max(now, tickAt);
        return now + (long) Math.floor(left / LATE_FACTOR);
    }

    /** The latest Android may deliver an inexact alarm asked for at {@code askAt}, from {@code now}. */
    static long latestDelivery(long now, long askAt) {
        return askAt + (long) (0.75 * (askAt - now));
    }

    /** A fix taken within {@link #FRESH_MS} of the tick is fresh; older, it is the last one the phone had. */
    public static boolean kept(long fixAt, long tickAt) {
        return fixAt < tickAt - FRESH_MS;
    }

    /**
     * Whether a fix is worth handing to the page: never one no newer than the last one sent, which would
     * move the watch's last-known back in time or say again what it already has.
     */
    public static boolean worthSending(long fixAt, long lastSentFixAt) {
        return fixAt > lastSentFixAt;
    }
}
