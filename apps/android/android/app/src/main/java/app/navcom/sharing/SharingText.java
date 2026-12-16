package app.navcom.sharing;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * The notification's words, from the state and the clock. Plain, and true: it says how precise, how
 * often, what was last sent and when, and says so when nothing could be sent, because somebody who
 * believes their watch can see them and is wrong has been misled about the one thing that matters
 * [`web/src/lib/terminal/position.svelte.ts`].
 *
 * It never says the person is OK, and never that they are late. A phone sending a fix proves the phone,
 * not the person; the check-in stays their own tap, and nothing marks anybody late [CLAUDE.md].
 */
public final class SharingText {

    private SharingText() {}

    public static final String TITLE = "Sharing with your watch";
    public static final String STOP = "Stop";
    public static final String CHECK_IN = "Check in";
    public static final String STOPPED_TITLE = "Stopped sharing with your watch";
    /** All a locked screen shows: that NavCom is running, and not who it shares with or that it does. */
    public static final String LOCKED = "NavCom is running";
    public static final String CHANNEL = "Sharing with your watch";
    public static final String CHANNEL_DESCRIPTION = "Shown the whole time NavCom sends where you are to your watch, with Stop on it.";

    /** "every hour", "every 2 hours", "every 30 minutes". */
    public static String every(int minutes) {
        if (minutes % 60 == 0) {
            final int hours = minutes / 60;
            return hours == 1 ? "every hour" : "every " + hours + " hours";
        }
        return minutes == 1 ? "every minute" : "every " + minutes + " minutes";
    }

    /** How precise what the watch sees is: the person's choice, or coarser if Android allows only that. */
    public static String precision(String precision, boolean approximateOnly) {
        if (approximateOnly) return "approximate";
        return "exact".equals(precision) ? "exact" : "about 500 m";
    }

    /** The line under the title, while sharing. */
    public static String body(SharingState s, boolean approximateOnly, long now, TimeZone zone) {
        final List<String> parts = new ArrayList<>();
        final String at = s.lastOutcome == null ? null : clock(s.lastOutcomeAt, zone);
        if (s.lastOutcome == null) {
            parts.add(cap(precision(s.precision, approximateOnly)));
            parts.add(every(s.minutes));
            parts.add("nothing sent yet");
        } else {
            switch (s.lastOutcome) {
                case SharingState.SENT:
                case SharingState.UNCHANGED:
                    parts.add(cap(precision(s.precision, approximateOnly)));
                    parts.add(every(s.minutes));
                    break;
                case SharingState.FAILED:
                    parts.add("Couldn't send at " + at + ": no signal. Trying again");
                    break;
                case SharingState.NO_FIX:
                    parts.add("No location at " + at + ". Trying again");
                    break;
                case SharingState.LOCATION_OFF:
                    parts.add("Location is off on this phone. Turn it on to share");
                    break;
                case SharingState.WAITING:
                    parts.add("Open NavCom to send the " + at + " location");
                    break;
                default:
                    parts.add(cap(every(s.minutes)));
            }
            if (s.lastSentAt > 0) parts.add("last sent " + clock(s.lastSentAt, zone));
        }
        if (s.checkInDueAt > now) parts.add("next check-in by " + clock(s.checkInDueAt, zone));
        // Joined by hand: String.join is Android 8.0 and later, and the app runs from 7.0.
        final StringBuilder out = new StringBuilder();
        for (String p : parts) out.append(out.length() == 0 ? "" : " · ").append(p);
        return out.toString();
    }

    /** The note left behind when sharing ended without the person's own Stop. */
    public static String stoppedBody(SharingState s, TimeZone zone) {
        final String at = clock(s.stoppedAt, zone);
        if (SharingState.BY_RESTART.equals(s.stoppedBy)) return "Sharing stopped when the phone restarted · Open NavCom to share again";
        if (SharingState.BY_PERMISSION.equals(s.stoppedBy)) return "Location isn't allowed for NavCom · Open NavCom to share again";
        if (SharingState.BY_SYSTEM.equals(s.stoppedBy)) return "NavCom was closed at " + at + " · Open NavCom to share again";
        return "Stopped at " + at;
    }

    /** 24-hour local time, "14:05": the phone's own clock, not an age that goes stale in the shade. */
    public static String clock(long at, TimeZone zone) {
        final Calendar c = Calendar.getInstance(zone, Locale.ROOT);
        c.setTimeInMillis(at);
        return String.format(Locale.ROOT, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
    }

    private static String cap(String s) {
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }
}
