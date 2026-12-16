package app.navcom.pack;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * A team's map pack kept in the app's own storage, the `PackStore` the page registers inside the app
 * [`web/src/lib/native/pack-store.ts`, `web/src/lib/areas/pack-store.ts`]. Chunks cross as base64, sealed;
 * each call's file work runs off the main thread.
 */
@CapacitorPlugin(name = "NavcomPack")
public class NavcomPackPlugin extends Plugin {

    private PackFiles files() {
        return new PackFiles(PackFiles.rootIn(getContext().getNoBackupFilesDir()));
    }

    private static Integer index(PluginCall call) {
        final Object v = call.getData().opt("i");
        return v instanceof Number ? ((Number) v).intValue() : null;
    }

    private static boolean valid(PluginCall call) {
        final Integer i = index(call);
        if (!PackFiles.validName(call.getString("pack")) || i == null || !PackFiles.validIndex(i)) {
            call.reject("Not a pack chunk.", "chunk");
            return false;
        }
        return true;
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (!valid(call)) return;
        final String data = call.getString("data");
        if (data == null) {
            call.reject("No chunk to keep.", "chunk");
            return;
        }
        execute(() -> {
            try {
                files().save(call.getString("pack"), index(call), Base64.decode(data, Base64.NO_WRAP));
                call.resolve();
            } catch (Exception e) {
                call.reject("The chunk could not be kept: " + e.getMessage(), "io");
            }
        });
    }

    @PluginMethod
    public void load(PluginCall call) {
        if (!valid(call)) return;
        execute(() -> {
            try {
                final byte[] b = files().load(call.getString("pack"), index(call));
                final JSObject out = new JSObject();
                out.put("data", b == null ? JSObject.NULL : Base64.encodeToString(b, Base64.NO_WRAP));
                call.resolve(out);
            } catch (Exception e) {
                call.reject("The chunk could not be read: " + e.getMessage(), "io");
            }
        });
    }

    @PluginMethod
    public void has(PluginCall call) {
        if (!valid(call)) return;
        final JSObject out = new JSObject();
        out.put("has", files().has(call.getString("pack"), index(call)));
        call.resolve(out);
    }

    /** One pack, or every pack when none is named. */
    @PluginMethod
    public void delete(PluginCall call) {
        final String pack = call.getString("pack");
        if (pack != null && !PackFiles.validName(pack)) {
            call.reject("Not a pack name.", "chunk");
            return;
        }
        execute(() -> {
            files().delete(pack);
            call.resolve();
        });
    }

    @PluginMethod
    public void any(PluginCall call) {
        final JSObject out = new JSObject();
        out.put("any", files().any());
        call.resolve(out);
    }
}
