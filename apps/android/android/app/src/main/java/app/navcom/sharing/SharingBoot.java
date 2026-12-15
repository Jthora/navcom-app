package app.navcom.sharing;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * The phone restarted while sharing was on. **Sharing never starts again by itself**: starting it is a
 * person's tap on a screen that is showing, every time. This only says what happened, in a notification,
 * so somebody who believes their watch can see them learns that it cannot, and one tap opens NavCom,
 * where *Share again* is theirs to press.
 */
public class SharingBoot extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        // After the first unlock, when the app's own storage can be read: not the locked boot before it.
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        final SharingState s = SharingState.load(context);
        if (!s.on) return;
        s.stopped(SharingService.now(), SharingState.BY_RESTART);
        s.save(context);
        SharingService.note(context, s);
    }
}
