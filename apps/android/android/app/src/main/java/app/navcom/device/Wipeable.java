package app.navcom.device;

import android.content.Context;
import java.io.File;

/**
 * Tonight's files on the device's side of the app: map packs and anything like them, under the no-backup
 * folder, which Android never evicts and never copies into a backup. A panic wipe deletes this folder and
 * nothing else [invariant 5]; a burn deletes everything.
 */
public final class Wipeable {

    private Wipeable() {}

    public static final String FOLDER = "wipeable";

    public static File dir(Context context) {
        return new File(context.getNoBackupFilesDir(), FOLDER);
    }

    /**
     * Deletes a folder and everything under it, without following a link out of it: a link is removed,
     * never what it points at. Returns how many files and folders went.
     */
    public static int deleteTree(File root) {
        if (root == null || !root.exists()) return 0;
        int gone = 0;
        if (root.isDirectory() && !isLink(root)) {
            final File[] children = root.listFiles();
            if (children != null) for (File f : children) gone += deleteTree(f);
        }
        if (root.delete()) gone++;
        return gone;
    }

    static boolean isLink(File f) {
        try {
            return java.nio.file.Files.isSymbolicLink(f.toPath());
        } catch (RuntimeException e) {
            return true;
        }
    }
}
