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

    /**
     * Whether the last part of a path is a link: its real path is not its parent's real path and its name.
     * By paths, not `java.nio.file`, which Android has only from 8.0 and this app runs from 7.0. Anything
     * that cannot be read is treated as a link, so it is removed and never followed.
     */
    static boolean isLink(File f) {
        try {
            final File parent = f.getAbsoluteFile().getParentFile();
            if (parent == null) return false;
            return !f.getCanonicalFile().equals(new File(parent.getCanonicalFile(), f.getName()));
        } catch (java.io.IOException | RuntimeException e) {
            return true;
        }
    }
}
