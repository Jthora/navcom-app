package app.navcom.sharing;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;

/**
 * A fix from Android's own location service: no Google Play services, so it works on a phone without
 * them. One fresh fix per request, never a stream: the service asks once an interval and lets go.
 */
public final class AndroidFixSource implements FixSource {

    private final Context context;
    private final LocationManager lm;
    private final Handler main = new Handler(Looper.getMainLooper());
    private CancellationSignal signal;
    private LocationListener listener;
    private Runnable timeout;
    private Callback waiting;

    public AndroidFixSource(Context context) {
        this.context = context.getApplicationContext();
        this.lm = (LocationManager) this.context.getSystemService(Context.LOCATION_SERVICE);
    }

    @Override
    public boolean precise() {
        return granted(Manifest.permission.ACCESS_FINE_LOCATION);
    }

    @Override
    public boolean allowed() {
        return precise() || granted(Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED;
    }

    /** The providers to ask, best first: the fused one where the phone has it, then by what was asked. */
    List<String> providers(boolean fine) {
        final List<String> out = new ArrayList<>();
        if (lm == null) return out;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.hasProvider(LocationManager.FUSED_PROVIDER)) {
            out.add(LocationManager.FUSED_PROVIDER);
        }
        final String first = fine && precise() ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
        final String second = first.equals(LocationManager.GPS_PROVIDER) ? LocationManager.NETWORK_PROVIDER : LocationManager.GPS_PROVIDER;
        for (String p : new String[] { first, second }) {
            try {
                if (lm.isProviderEnabled(p)) out.add(p);
            } catch (IllegalArgumentException ignored) {
                // A phone without that provider.
            }
        }
        return out;
    }

    @Override
    public void request(boolean fine, long timeoutMs, long oldestMs, Callback callback) {
        cancel();
        waiting = callback;
        final List<String> ps = providers(fine);
        if (!allowed() || ps.isEmpty()) {
            finish(lastKnown(oldestMs));
            return;
        }
        final String provider = ps.get(0);
        timeout = () -> finish(lastKnown(oldestMs));
        main.postDelayed(timeout, timeoutMs);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                signal = new CancellationSignal();
                lm.getCurrentLocation(provider, signal, context.getMainExecutor(), (location) -> {
                    if (location != null) finish(fixOf(location));
                    // null: Android gave up before our own timeout, which falls back to the last known.
                });
            } else {
                listener = new LocationListener() {
                    @Override
                    public void onLocationChanged(Location location) {
                        finish(fixOf(location));
                    }

                    @Override
                    public void onStatusChanged(String p, int status, Bundle extras) {}

                    @Override
                    public void onProviderEnabled(String p) {}

                    @Override
                    public void onProviderDisabled(String p) {}
                };
                requestSingle(provider, listener);
            }
        } catch (SecurityException | IllegalArgumentException e) {
            finish(lastKnown(oldestMs));
        }
    }

    @SuppressWarnings({ "deprecation", "MissingPermission" })
    private void requestSingle(String provider, LocationListener l) {
        lm.requestSingleUpdate(provider, l, Looper.getMainLooper());
    }

    /** The newest fix Android already holds, if it is recent enough to be worth sending with its age. */
    @SuppressWarnings("MissingPermission")
    private Fix lastKnown(long oldestMs) {
        if (lm == null || !allowed()) return null;
        Location best = null;
        for (String p : lm.getProviders(true)) {
            try {
                final Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            } catch (SecurityException | IllegalArgumentException ignored) {
                // Not allowed for this one.
            }
        }
        if (best == null || System.currentTimeMillis() - best.getTime() > oldestMs) return null;
        return fixOf(best);
    }

    private static Fix fixOf(Location l) {
        return new Fix(l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 0f, l.getTime());
    }

    private void finish(Fix fix) {
        final Callback c = waiting;
        clear();
        if (c != null) c.done(fix);
    }

    @Override
    public void cancel() {
        waiting = null;
        clear();
    }

    @SuppressWarnings("MissingPermission")
    private void clear() {
        if (timeout != null) main.removeCallbacks(timeout);
        timeout = null;
        if (signal != null) signal.cancel();
        signal = null;
        if (listener != null && lm != null) lm.removeUpdates(listener);
        listener = null;
    }
}
