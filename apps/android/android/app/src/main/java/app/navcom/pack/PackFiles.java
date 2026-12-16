package app.navcom.pack;

import app.navcom.device.Wipeable;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.regex.Pattern;

/**
 * A team's sealed map pack on the device, a chunk a file, under the Wipeable folder in the app's
 * no-backup storage: Android never evicts it and never copies it into a backup, and a panic wipe deletes
 * it with everything else of tonight's [Wipeable]. The chunks arrive sealed and stay sealed: no key ever
 * reaches Java, and nothing here can open one.
 *
 * Plain files, no Android types and no `java.nio.file` (Android 8.0 and later only), so the rules are
 * tested on their own [PackFilesTest] and run on every Android the app supports.
 */
public final class PackFiles {

    /** A pack's name is hex from a digest of its address [`web/src/lib/areas/pack.ts` `packName`]: nothing else is a name. */
    private static final Pattern NAME = Pattern.compile("^[0-9a-f]{16,64}$");
    /** More chunks than any pack has: a 1 MiB chunk each, so 4 GiB. */
    static final int MAX_CHUNK = 4096;

    private final File root;

    public PackFiles(File root) {
        this.root = root;
    }

    /** The packs folder inside the Wipeable one. */
    public static File rootIn(File noBackupFilesDir) {
        return new File(new File(noBackupFilesDir, Wipeable.FOLDER), "packs");
    }

    public static boolean validName(String pack) {
        return pack != null && NAME.matcher(pack).matches();
    }

    public static boolean validIndex(int i) {
        return i >= 0 && i < MAX_CHUNK;
    }

    private File chunk(String pack, int i) {
        if (!validName(pack) || !validIndex(i)) throw new IllegalArgumentException("not a pack chunk");
        return new File(new File(root, pack), i + ".bin");
    }

    /** Keeps a chunk whole or not at all: written beside, then renamed into place. */
    public void save(String pack, int i, byte[] sealed) throws IOException {
        final File to = chunk(pack, i);
        final File dir = to.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("could not make the pack's folder");
        final File part = new File(dir, i + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(sealed);
            out.getFD().sync();
        }
        if (!part.renameTo(to)) {
            part.delete();
            throw new IOException("could not keep the chunk");
        }
    }

    /** A chunk, or null when it is not kept. */
    public byte[] load(String pack, int i) throws IOException {
        final File f = chunk(pack, i);
        if (!f.isFile()) return null;
        // By streams, not java.nio.file, which Android has only from 8.0.
        final byte[] b = new byte[(int) f.length()];
        try (DataInputStream in = new DataInputStream(new FileInputStream(f))) {
            in.readFully(b);
        }
        return b;
    }

    public boolean has(String pack, int i) {
        return chunk(pack, i).isFile();
    }

    /** One pack, or every pack when {@code pack} is null. Returns how many files and folders went. */
    public int delete(String pack) {
        if (pack == null) return Wipeable.deleteTree(root);
        if (!validName(pack)) throw new IllegalArgumentException("not a pack name");
        return Wipeable.deleteTree(new File(root, pack));
    }

    /** Whether any chunk of any pack is kept. */
    public boolean any() {
        final File[] packs = root.listFiles();
        if (packs == null) return false;
        for (File p : packs) {
            final String[] chunks = p.list((d, n) -> n.endsWith(".bin"));
            if (chunks != null && chunks.length > 0) return true;
        }
        return false;
    }
}
