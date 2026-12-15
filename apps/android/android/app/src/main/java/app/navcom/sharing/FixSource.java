package app.navcom.sharing;

/**
 * Where a fix comes from: Android's location service on a phone, a fixed answer in a test.
 */
public interface FixSource {

    /** A location, or the absence of one. */
    final class Fix {
        public final double lat;
        public final double lon;
        public final float accuracy;
        /** When the phone took it, wall-clock milliseconds. */
        public final long at;

        public Fix(double lat, double lon, float accuracy, long at) {
            this.lat = lat;
            this.lon = lon;
            this.accuracy = accuracy;
            this.at = at;
        }
    }

    interface Callback {
        /** Called once, on the main thread: a fix, or null when none came in time. */
        void done(Fix fix);
    }

    /**
     * Asks for a fresh fix, falling back to the last one Android knows if it is no older than
     * {@code oldestMs}. {@code fine} asks for the satellites; otherwise the network is enough, since the
     * page rounds to about 500 metres anyway.
     */
    void request(boolean fine, long timeoutMs, long oldestMs, Callback callback);

    /** Gives up on a request in flight: its callback is not called. */
    void cancel();

    /** Whether the person allowed a precise location, or only an approximate one. */
    boolean precise();

    /** Whether any location is allowed at all. */
    boolean allowed();
}
