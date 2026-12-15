package app.navcom.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** A panic wipe deletes the Wipeable folder and nothing beside it, and never follows a link out of it. */
public class WipeableTest {

    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    @Test
    public void theWipeableFolderGoesWithEverythingUnderIt() throws IOException {
        final File root = tmp.newFolder("nobackup");
        final File wipeable = new File(root, Wipeable.FOLDER);
        final File packs = new File(wipeable, "packs");
        assertTrue(packs.mkdirs());
        Files.write(new File(packs, "one.bin").toPath(), new byte[] { 1, 2, 3 });
        Files.write(new File(wipeable, "two.part").toPath(), new byte[] { 4 });
        final File accruing = new File(root, "accruing");
        assertTrue(accruing.mkdirs());
        final File kept = new File(accruing, "kept.bin");
        Files.write(kept.toPath(), new byte[] { 5 });

        assertEquals(4, Wipeable.deleteTree(wipeable));
        assertFalse(wipeable.exists());
        assertTrue("nothing else [invariant 5]", kept.exists());
    }

    @Test
    public void aLinkInsideIsRemovedNeverWhatItPointsAt() throws IOException {
        final File root = tmp.newFolder("nobackup2");
        final File outside = tmp.newFolder("outside");
        final File precious = new File(outside, "precious.bin");
        Files.write(precious.toPath(), new byte[] { 9 });
        final File wipeable = new File(root, Wipeable.FOLDER);
        assertTrue(wipeable.mkdirs());
        Files.createSymbolicLink(new File(wipeable, "link").toPath(), outside.toPath());

        Wipeable.deleteTree(wipeable);
        assertFalse(wipeable.exists());
        assertTrue(precious.exists());
    }

    @Test
    public void nothingThereIsNothingToDo() {
        assertEquals(0, Wipeable.deleteTree(new File(tmp.getRoot(), "absent")));
        assertEquals(0, Wipeable.deleteTree(null));
    }
}
