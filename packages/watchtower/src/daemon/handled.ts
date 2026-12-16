import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * The signals this box has acted on, by event id, kept on disk for as long as its listener remembers
 * them, so a box that restarts does not act again on one a relay hands it again (the field bench,
 * 2026-12).
 *
 * A relay keeps what it was sent for minutes and hands it to every new subscription, and the listener's
 * memory of what it has acted on ended with the process. Restarted, a box read a fast phone's sign-on
 * from before the restart as a fresh one, answered and logged it again, and put that person on the board
 * with the whole of their time ahead of them. A box now also listens from its window before it started
 * [`watchtower.ts` `startListening`], so it would read those minutes again every time.
 *
 * **Ids and times only.** An id is the hash of an event the relays already hold: no key, no content,
 * nothing the board holds, and the board stays in memory [board.ts]. Entries older than `keepSeconds`
 * are dropped when it opens and as it goes, and the file is rewritten once it is mostly old lines. A
 * file that cannot be read or written is said once and the box goes on with memory alone: a lost list
 * costs a repeat, never the watch.
 */
export class Handled {
  private readonly ids = new Map<string, number>();
  private writable: boolean;
  /** Lines in the file since it was last rewritten. */
  private lines = 0;

  constructor(
    private readonly path: string | null,
    private readonly keepSeconds: number,
    now: number,
  ) {
    this.writable = path !== null;
    if (path === null) return;
    try {
      if (existsSync(path)) {
        for (const line of readFileSync(path, "utf8").split("\n")) {
          const [at, id] = line.trim().split(" ");
          const t = Number(at);
          if (id && /^[0-9a-f]{64}$/.test(id) && Number.isFinite(t) && now - t <= keepSeconds) this.ids.set(id, t);
        }
      }
      mkdirSync(dirname(path), { recursive: true });
      this.rewrite();
    } catch (err: unknown) {
      this.fail(err);
    }
  }

  /** Acted on already, by this run or one before it within `keepSeconds`. */
  has(id: string): boolean {
    return this.ids.has(id);
  }

  get size(): number {
    return this.ids.size;
  }

  add(id: string, at: number): void {
    this.ids.set(id, at);
    for (const [old, t] of this.ids) {
      if (at - t <= this.keepSeconds) break;
      this.ids.delete(old);
    }
    if (!this.writable) return;
    try {
      if (this.lines > 2 * this.ids.size + 1000) this.rewrite();
      appendFileSync(this.path!, `${at} ${id}\n`, { mode: 0o600 });
      this.lines++;
    } catch (err: unknown) {
      this.fail(err);
    }
  }

  private rewrite(): void {
    const tmp = `${this.path!}.tmp`;
    writeFileSync(tmp, [...this.ids].map(([id, t]) => `${t} ${id}\n`).join(""), { mode: 0o600 });
    renameSync(tmp, this.path!);
    this.lines = this.ids.size;
  }

  private fail(err: unknown): void {
    if (!this.writable) return;
    this.writable = false;
    console.error(
      `[handled] could not keep the signals already acted on at ${this.path}: ${String(err)}. ` +
        "Held in memory only: after a restart, a signal a relay hands over again may be acted on again.",
    );
  }
}
