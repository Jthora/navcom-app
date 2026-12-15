/**
 * Mission areas, read and sealed by NavCom’s own code [docs/spec/mission-area.spec.md].
 *
 * One GeoJSON object, `ein-area/0.1`, that Starcom's globe reads as well; internal unless an explicit
 * act makes it public; carried only as ciphertext off the members' phones.
 */
export * from './format.js';
export * from './seal.js';
