package app.navcom;

import java.util.Locale;

/**
 * A join link tapped anywhere on the phone, opened in the app rather than the browser: the page it opens
 * on this device, or null when the link is not one.
 *
 * A join link carries everything in its fragment, which a browser never sends to a server
 * [`packages/core/src/events/join-link.ts`]. Here it never leaves the phone at all: the app is the site
 * served from the device, so the fragment goes from the tapped link to the on-device page and nowhere
 * else. A query string is dropped rather than carried, since the format has none, and so is any path
 * under the join page, so a link can open the join page and nothing else.
 *
 * Plain string work, no Android types, so the rules are tested on their own [JoinLinksTest].
 */
public final class JoinLinks {

    private JoinLinks() {}

    static final String HOST = "navcom.app";
    static final String PATH = "/terminal/join";
    /** The page the link opens, on the device. */
    public static final String LOCAL_PATH = "/terminal/join/";

    public static String localPath(String link) {
        if (link == null) return null;
        for (int i = 0; i < link.length(); i++) {
            if (link.charAt(i) < 0x20 || link.charAt(i) == 0x7f) return null;
        }
        final int sep = link.indexOf("://");
        if (sep < 0 || !"https".equals(link.substring(0, sep).toLowerCase(Locale.ROOT))) return null;
        final String afterScheme = link.substring(sep + 3);
        int hostEnd = afterScheme.length();
        for (char c : new char[] { '/', '?', '#' }) {
            final int at = afterScheme.indexOf(c);
            if (at >= 0 && at < hostEnd) hostEnd = at;
        }
        // No user, no port: the host exactly, in any case.
        if (!HOST.equals(afterScheme.substring(0, hostEnd).toLowerCase(Locale.ROOT))) return null;
        final String rest = afterScheme.substring(hostEnd);
        if (!rest.startsWith(PATH)) return null;
        final String after = rest.substring(PATH.length());
        final int hash = after.indexOf('#');
        final String beforeHash = hash < 0 ? after : after.substring(0, hash);
        final String query = beforeHash.startsWith("/") ? beforeHash.substring(1) : beforeHash;
        // `/terminal/join`, `/terminal/join/`, either with a query: the join page. Anything deeper is not.
        if (!query.isEmpty() && !query.startsWith("?")) return null;
        final String fragment = hash < 0 ? "" : after.substring(hash + 1);
        return fragment.isEmpty() ? LOCAL_PATH : LOCAL_PATH + "#" + fragment;
    }
}
