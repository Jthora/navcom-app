package app.navcom;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** A join link tapped anywhere opens the device's own join page, with the link's fragment and nothing else. */
public class JoinLinksTest {

    private static final String FRAGMENT = "join=1&w=00ff&r=wss%3A%2F%2Frelay.example&o=abc&s=def";

    @Test
    public void theFragmentGoesToTheDevicesJoinPage() {
        assertEquals("/terminal/join/#" + FRAGMENT, JoinLinks.localPath("https://navcom.app/terminal/join/#" + FRAGMENT));
    }

    @Test
    public void theJoinPageWithOrWithoutItsSlashAndHostInAnyCase() {
        assertEquals("/terminal/join/#x", JoinLinks.localPath("https://navcom.app/terminal/join#x"));
        assertEquals("/terminal/join/#x", JoinLinks.localPath("HTTPS://NavCom.App/terminal/join/#x"));
        assertEquals("/terminal/join/", JoinLinks.localPath("https://navcom.app/terminal/join/"));
    }

    @Test
    public void aQueryIsDroppedNeverCarried() {
        assertEquals("/terminal/join/#x", JoinLinks.localPath("https://navcom.app/terminal/join/?utm=1#x"));
        assertEquals("/terminal/join/", JoinLinks.localPath("https://navcom.app/terminal/join?utm=1"));
    }

    @Test
    public void aFragmentIsCarriedExactlyEvenWithAHashInIt() {
        assertEquals("/terminal/join/#a#b", JoinLinks.localPath("https://navcom.app/terminal/join/#a#b"));
    }

    @Test
    public void onlyTheJoinPage() {
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/"));
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/joinx/#x"));
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/join/deeper#x"));
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/join/../wipe/#x"));
        assertNull(JoinLinks.localPath("https://navcom.app/directory/#x"));
    }

    @Test
    public void onlyNavcomAppOverHttpsWithNoUserOrPort() {
        assertNull(JoinLinks.localPath("http://navcom.app/terminal/join/#x"));
        assertNull(JoinLinks.localPath("https://other.example/terminal/join/#x"));
        assertNull(JoinLinks.localPath("https://navcom.app.other.example/terminal/join/#x"));
        assertNull(JoinLinks.localPath("https://user@navcom.app/terminal/join/#x"));
        assertNull(JoinLinks.localPath("https://navcom.app:8443/terminal/join/#x"));
        assertNull(JoinLinks.localPath("javascript:alert(1)//navcom.app/terminal/join/#x"));
        assertNull(JoinLinks.localPath("navcom.app/terminal/join/#x"));
    }

    @Test
    public void nothingWithAControlCharacterAndNothingForNoLink() {
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/join/#a\nb"));
        assertNull(JoinLinks.localPath("https://navcom.app/terminal/join/#a\u0000b"));
        assertNull(JoinLinks.localPath(null));
        assertNull(JoinLinks.localPath(""));
    }
}
