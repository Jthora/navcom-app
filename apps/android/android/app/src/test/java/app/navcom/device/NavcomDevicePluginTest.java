package app.navcom.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.app.StatusBarManager;
import androidx.test.core.app.ApplicationProvider;
import app.navcom.sharing.SharingState;
import java.io.File;
import java.nio.file.Files;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** A panic wipe on the device's side: sharing ends and is forgotten, the Wipeable folder goes, nothing else. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class NavcomDevicePluginTest {

    @Test
    public void aWipeTakesTheWipeableFolderAndTheSharingStateAndNothingElse() throws Exception {
        final Application app = ApplicationProvider.getApplicationContext();
        final File packs = new File(Wipeable.dir(app), "packs");
        assertTrue(packs.mkdirs());
        Files.write(new File(packs, "area.bin").toPath(), new byte[] { 1, 2, 3 });
        final File accruing = new File(app.getNoBackupFilesDir(), "accruing");
        assertTrue(accruing.mkdirs());
        final File kept = new File(accruing, "kept.bin");
        Files.write(kept.toPath(), new byte[] { 4 });
        final SharingState s = new SharingState();
        s.started(1_800_000_000_000L, 60, "coarse", 0);
        s.save(app);

        assertEquals(3, NavcomDevicePlugin.wipe(app));
        assertFalse(Wipeable.dir(app).exists());
        assertTrue("nothing else [invariant 5]", kept.exists());
        assertFalse(SharingState.load(app).on);
        assertTrue(app.getSharedPreferences("navcom.sharing", 0).getAll().isEmpty());
    }

    @Test
    public void theTileQuestionsAnswersInWords() {
        assertEquals("added", NavcomDevicePlugin.tileResult(StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED));
        assertEquals("already", NavcomDevicePlugin.tileResult(StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED));
        assertEquals("declined", NavcomDevicePlugin.tileResult(StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED));
        assertEquals("unsupported", NavcomDevicePlugin.tileResult(-1));
    }
}
