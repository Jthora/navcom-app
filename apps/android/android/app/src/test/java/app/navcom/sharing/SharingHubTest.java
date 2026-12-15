package app.navcom.sharing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

/** The hand-over from the service to the page: in memory only, the newest only. */
public class SharingHubTest {

    private static final class Page implements SharingHub.Listener {
        final List<SharingHub.Tick> ticks = new ArrayList<>();
        final List<String> stops = new ArrayList<>();

        @Override
        public void onTick(SharingHub.Tick tick) {
            ticks.add(tick);
        }

        @Override
        public void onStopped(String by, long at) {
            stops.add(by);
        }
    }

    private static SharingHub.Tick tick(long id) {
        return new SharingHub.Tick(id, 1000L * id, true, 1.5, 2.5, 20f, 900L * id, false, false);
    }

    @Test
    public void aPageListeningIsHandedEachFixAtOnce() {
        final SharingHub hub = SharingHub.fresh();
        final Page page = new Page();
        hub.attach(page);
        assertTrue(hub.deliver(tick(1)));
        assertEquals(1, page.ticks.size());
        assertNull(hub.takePending());
    }

    @Test
    public void withNoPageTheNewestWaitsAndOnlyTheNewest() {
        final SharingHub hub = SharingHub.fresh();
        assertFalse(hub.deliver(tick(1)));
        assertFalse(hub.deliver(tick(2)));
        assertEquals(2, hub.takePending().id);
        assertNull("taken once", hub.takePending());
    }

    @Test
    public void aPageThatArrivesIsHandedWhatWaited() {
        final SharingHub hub = SharingHub.fresh();
        hub.deliver(tick(3));
        final Page page = new Page();
        hub.attach(page);
        assertEquals(1, page.ticks.size());
        assertEquals(3, page.ticks.get(0).id);
        assertNull(hub.takePending());
    }

    @Test
    public void anOldPageLeavingNeverDetachesTheNewOne() {
        final SharingHub hub = SharingHub.fresh();
        final Page old = new Page();
        final Page now = new Page();
        hub.attach(old);
        hub.attach(now);
        hub.detach(old);
        assertTrue(hub.attached());
        hub.deliver(tick(4));
        assertEquals(0, old.ticks.size());
        assertEquals(1, now.ticks.size());
    }

    @Test
    public void stoppingDropsWhatWaitedAndTellsThePage() {
        final SharingHub hub = SharingHub.fresh();
        hub.deliver(tick(5));
        hub.stopped(SharingState.BY_MEMBER, 1L);
        assertNull(hub.takePending());
        final Page page = new Page();
        hub.attach(page);
        hub.stopped(SharingState.BY_WIPE, 2L);
        assertEquals(0, page.ticks.size());
        assertEquals(SharingState.BY_WIPE, page.stops.get(0));
    }

    @Test
    public void anIntervalWithNoLocationIsSaidAsNone() {
        final SharingHub.Tick none = SharingHub.Tick.none(6, 6000L);
        assertFalse(none.hasFix);
        assertEquals(0, none.fixAt);
    }

    @Test
    public void eachFixHasItsOwnId() {
        final SharingHub hub = SharingHub.fresh();
        final long a = hub.nextId();
        final long b = hub.nextId();
        assertTrue(b > a);
    }
}
