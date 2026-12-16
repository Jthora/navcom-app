/**
 * The signals a box has acted on, kept across a restart [`daemon/handled.ts`]: ids and times only, the old
 * ones dropped, and a file that cannot be written costing a repeat, never the watch.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Handled } from "../src/daemon/handled.js";

const A = "a".repeat(64);
const B = "b".repeat(64);
const T = 1_800_000_000;

const dirs: string[] = [];
function file(): string {
  const dir = mkdtempSync(join(tmpdir(), "navcom-handled-"));
  dirs.push(dir);
  return join(dir, "handled-signals");
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("the signals a box has acted on", () => {
  it("are known again after a restart, within the time kept", () => {
    const path = file();
    const first = new Handled(path, 660, T);
    first.add(A, T);
    const again = new Handled(path, 660, T + 600);
    expect(again.has(A)).toBe(true);
    expect(again.has(B)).toBe(false);
  });

  it("forget the ones older than that, on opening and as they go", () => {
    const path = file();
    const first = new Handled(path, 660, T);
    first.add(A, T);
    first.add(B, T + 700);
    expect(first.has(A)).toBe(false);
    const later = new Handled(path, 660, T + 1000);
    expect(later.has(A)).toBe(false);
    expect(later.has(B)).toBe(true);
    expect(readFileSync(path, "utf8")).not.toContain(A);
  });

  it("keep ids and times only, readable by this account alone", () => {
    const path = file();
    new Handled(path, 660, T).add(A, T);
    expect(readFileSync(path, "utf8")).toBe(`${T} ${A}\n`);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("skip a line that is not one of theirs", () => {
    const path = file();
    writeFileSync(path, `${T} ${A}\nnot a line\n${T} short\n`);
    const h = new Handled(path, 660, T);
    expect(h.has(A)).toBe(true);
    expect(h.size).toBe(1);
  });

  it("go on in memory, said once, where the file cannot be written", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = new Handled("/dev/null/handled-signals", 660, T);
    h.add(A, T);
    h.add(B, T);
    expect(h.has(A)).toBe(true);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it("keep nothing on disk with no path", () => {
    const h = new Handled(null, 660, T);
    h.add(A, T);
    expect(h.has(A)).toBe(true);
  });
});
