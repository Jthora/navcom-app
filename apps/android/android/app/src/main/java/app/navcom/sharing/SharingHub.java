package app.navcom.sharing;

/**
 * Where the service hands a fix to the page, inside this one process. The service has a fix and no
 * keys; the page has the keys and seals what it sends [NavcomSharingPlugin]. No cryptography lives in
 * Java: a second implementation of sealing is a second place for it to go wrong.
 *
 * **Memory only, and the latest only.** A fix the page has not taken yet waits here, never on disk, and a
 * newer one replaces it. If the process dies it dies with it, which is the point: nothing keeps a history.
 */
public final class SharingHub {

    /** A location, as Android gave it, for the page to round and seal. */
    public static final class Tick {
        public final long id;
        /** When the service woke for it, wall-clock milliseconds. */
        public final long tickAt;
        /** Whether there is a location at all: false is an hour with none, said as such. */
        public final boolean hasFix;
        public final double lat;
        public final double lon;
        /** Android's own estimate, metres, or 0 when it gave none. */
        public final float accuracy;
        /** When the phone took the fix: older than {@link #tickAt} when it is the last one known. */
        public final long fixAt;
        /** True when the person allowed only an approximate location: the page must not round it finer. */
        public final boolean approximate;
        /** True when no fresh fix came in time and this is the last one the phone had, with its own time. */
        public final boolean kept;

        public Tick(long id, long tickAt, boolean hasFix, double lat, double lon, float accuracy, long fixAt, boolean approximate, boolean kept) {
            this.id = id;
            this.tickAt = tickAt;
            this.hasFix = hasFix;
            this.lat = lat;
            this.lon = lon;
            this.accuracy = accuracy;
            this.fixAt = fixAt;
            this.approximate = approximate;
            this.kept = kept;
        }

        public static Tick none(long id, long tickAt) {
            return new Tick(id, tickAt, false, 0, 0, 0, 0, false, false);
        }
    }

    /** The page's side: told of each fix, of a Check in tapped on the notification, and of sharing ending. */
    public interface Listener {
        void onTick(Tick tick);

        void onStopped(String by, long at);
    }

    private static final SharingHub INSTANCE = new SharingHub();

    public static SharingHub get() {
        return INSTANCE;
    }

    private Listener listener;
    private Tick pending;
    private long nextId = 1;

    /** For tests: a hub of their own. */
    static SharingHub fresh() {
        return new SharingHub();
    }

    public synchronized long nextId() {
        return nextId++;
    }

    /** The page is here. A fix that waited for it is handed over at once. */
    public void attach(Listener l) {
        final Tick waiting;
        synchronized (this) {
            listener = l;
            waiting = pending;
            pending = null;
        }
        if (waiting != null) l.onTick(waiting);
    }

    /** The page is gone: only the listener it attached is removed, never a newer page's. */
    public synchronized void detach(Listener l) {
        if (listener == l) listener = null;
    }

    public synchronized boolean attached() {
        return listener != null;
    }

    /**
     * A fix for the page. True when a page took it; false when none was there, and it waits for one,
     * in place of any older one still waiting.
     */
    public boolean deliver(Tick tick) {
        final Listener l;
        synchronized (this) {
            l = listener;
            if (l == null) {
                pending = tick;
                return false;
            }
        }
        l.onTick(tick);
        return true;
    }

    /** The fix still waiting for a page, taken: a page asks once it has loaded. */
    public synchronized Tick takePending() {
        final Tick t = pending;
        pending = null;
        return t;
    }

    /** Sharing ended: anything waiting is dropped, and the page is told. */
    public void stopped(String by, long at) {
        final Listener l;
        synchronized (this) {
            pending = null;
            l = listener;
        }
        if (l != null) l.onStopped(by, at);
    }
}
