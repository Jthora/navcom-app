/**
 * Official weather warnings for a mission area, from MeteoAlarm: the European national weather
 * services' warnings in one format (EUMETNET MeteoAlarm members; CC BY 4.0).
 *
 * **The phone cannot ask MeteoAlarm itself.** Its feeds send no `Access-Control-Allow-Origin`, so a
 * browser may not read them (measured 15 Dec 2026: the JSON API and the Atom feeds of three countries,
 * with and without a preflight). They are read for the team by our own machine and passed
 * on through the mission's private channel (the operator, 15 Dec 2026, decision 23), and this reads that
 * copy: a feed as MeteoAlarm serves it, with the moment it was read. Until the channel hands one over
 * (`setWarningsSource`), the area screen offers MeteoAlarm's own page, tapped, never automatic.
 *
 * Read for the area's regions only: the warning codes its admin features carry (`warn`, NUTS3 codes
 * such as the made-up `XA001` in the tests). Informs, never gates anything; each warning keeps its
 * issuer's words, its times and the copy's age [invariant 7].
 */
import { featuresOf, isHttpsLink, type MissionArea } from '@navcom/core/areas';

export const METEOALARM_CREDIT = 'EUMETNET MeteoAlarm members, CC BY 4.0';
/** MeteoAlarm's own page for a country, by its two-letter code: opened by a tap, with no referrer. */
export const meteoalarmPage = (country: string): string => `https://meteoalarm.org/en/live/region/${country.toUpperCase()}`;

export type WarningLevel = 'green' | 'yellow' | 'orange' | 'red';

export interface AreaWarning {
  id: string;
  level: WarningLevel | null;
  /** The issuer's words, in English where the issuer gave English. */
  event: string;
  headline: string | null;
  description: string | null;
  issuer: string | null;
  onset: string | null;
  expires: string | null;
  sent: string | null;
  /** The area's own regions it covers, by the names the issuer gives them. */
  regions: string[];
  link: string | null;
}

/** A copy of one or more feeds, and when it was read from MeteoAlarm. */
export interface WarningsCopy {
  read_at: number;
  feeds: unknown[];
}

/** The NUTS3 codes the area's regions carry for official warnings. */
export function warnCodes(area: MissionArea): string[] {
  return [...new Set(featuresOf(area, 'admin').flatMap((f) => f.properties.warn ?? []))];
}

/** The countries the codes are in: the first two letters of each, which is what NUTS codes are. */
export const warnCountries = (codes: readonly string[]): string[] => [...new Set(codes.map((c) => c.slice(0, 2).toUpperCase()))];

const str = (x: unknown, max = 2_000): string | null => (typeof x === 'string' && x.trim() !== '' && x !== 'N/A' ? x.slice(0, max) : null);
const LEVELS: WarningLevel[] = ['green', 'yellow', 'orange', 'red'];

function level(params: unknown): WarningLevel | null {
  if (!Array.isArray(params)) return null;
  const p = params.find((x) => (x as { valueName?: unknown })?.valueName === 'awareness_level') as { value?: unknown } | undefined;
  const word = typeof p?.value === 'string' ? p.value.split(';')[1]?.trim().toLowerCase() : undefined;
  return (LEVELS as string[]).includes(word ?? '') ? (word as WarningLevel) : null;
}

/**
 * The warnings in a copy that touch the area's regions and have not expired, worst first. Anything
 * not in the shape MeteoAlarm serves is skipped, never guessed at.
 */
export function areaWarnings(copy: WarningsCopy, codes: readonly string[], now = Date.now()): AreaWarning[] {
  const wanted = new Set(codes);
  const out: AreaWarning[] = [];
  const seen = new Set<string>();
  for (const feed of copy.feeds) {
    const warnings = (feed as { warnings?: unknown })?.warnings;
    if (!Array.isArray(warnings)) continue;
    for (const w of warnings) {
      const alert = (w as { alert?: Record<string, unknown> })?.alert;
      const infos = alert?.['info'];
      if (!alert || !Array.isArray(infos) || infos.length === 0) continue;
      const id = str(alert['identifier'], 200);
      if (!id || seen.has(id)) continue;
      const info = (infos.find((i) => /^en/i.test(String((i as { language?: unknown })?.language))) ?? infos[0]) as Record<string, unknown>;
      const areas = Array.isArray(info['area']) ? (info['area'] as Record<string, unknown>[]) : [];
      const regions = areas
        .filter((a) => Array.isArray(a['geocode']) && (a['geocode'] as { value?: unknown }[]).some((g) => typeof g?.value === 'string' && wanted.has(g.value)))
        .map((a) => str(a['areaDesc'], 120) ?? '');
      if (regions.length === 0) continue;
      const expires = str(info['expires'], 40);
      if (expires && Date.parse(expires) < now) continue;
      seen.add(id);
      const web = str(info['web'], 512);
      out.push({
        id,
        level: level(info['parameter']),
        event: str(info['event'], 200) ?? 'Warning',
        headline: str(info['headline'], 300),
        description: str(info['description']),
        issuer: str(info['senderName'], 200),
        onset: str(info['onset'], 40),
        expires,
        sent: str(alert['sent'], 40),
        regions,
        link: web && isHttpsLink(web) ? web : null
      });
    }
  }
  const rank = (w: AreaWarning) => (w.level ? LEVELS.indexOf(w.level) : -1);
  return out.sort((a, b) => rank(b) - rank(a));
}

/** Hands over the mission channel's latest copy, or null when there is none. Registered by the channel's reader. */
export type WarningsSource = () => Promise<WarningsCopy | null>;
let source: WarningsSource | null = null;
export function setWarningsSource(s: WarningsSource | null): void {
  source = s;
}
export const warningsCopy = (): Promise<WarningsCopy | null> => (source ? source().catch(() => null) : Promise.resolve(null));
