package app.navcom.pack;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.File;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** A team's sealed map pack, a chunk a file, under the Wipeable folder: kept whole or not at all, and named only by hex. */
public class PackFilesTest {

    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    private static final String A = "0123456789abcdef01234567";
    private static final String B = "fedcba9876543210fedcba98";
    private File noBackup;
    private PackFiles files;

    @Before
    public void setUp() throws Exception {
        noBackup = tmp.newFolder("nobackup");
        files = new PackFiles(PackFiles.rootIn(noBackup));
    }

    @Test
    public void keptUnderTheWipeableFolder() {
        assertTrue(PackFiles.rootIn(noBackup).getPath().endsWith("wipeable" + File.separator + "packs"));
    }

    @Test
    public void aChunkKeptIsReadBackAsItWas() throws Exception {
        final byte[] sealed = { 1, 2, 3, 4, 5 };
        assertFalse(files.any());
        files.save(A, 0, sealed);
        assertTrue(files.has(A, 0));
        assertFalse(files.has(A, 1));
        assertArrayEquals(sealed, files.load(A, 0));
        assertNull(files.load(A, 1));
        assertTrue(files.any());
        assertFalse("nothing left half-written", new File(new File(PackFiles.rootIn(noBackup), A), "0.part").exists());
    }

    @Test
    public void onePackDeletedLeavesTheOtherAndAllDeletedLeavesNone() throws Exception {
        files.save(A, 0, new byte[] { 1 });
        files.save(B, 0, new byte[] { 2 });
        files.delete(A);
        assertFalse(files.has(A, 0));
        assertTrue(files.has(B, 0));
        files.delete(null);
        assertFalse(files.any());
    }

    @Test
    public void onlyHexNamesAndChunkNumbersInRange() throws Exception {
        for (String bad : new String[] { null, "", "../../etc", "ABCDEF0123456789", "0123", "0123456789abcdef/x", "0123456789abcdeg" }) {
            assertFalse(String.valueOf(bad), PackFiles.validName(bad));
        }
        assertFalse(PackFiles.validIndex(-1));
        assertFalse(PackFiles.validIndex(PackFiles.MAX_CHUNK));
        try {
            files.save("../escape", 0, new byte[] { 1 });
            fail("a name that is not hex was taken");
        } catch (IllegalArgumentException expected) {
            // refused
        }
        try {
            files.delete("../..");
            fail("a delete outside the packs was taken");
        } catch (IllegalArgumentException expected) {
            // refused
        }
    }
}
