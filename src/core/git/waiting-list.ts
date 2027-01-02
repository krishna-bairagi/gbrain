/**
 * The page files gbrain wrote in a checkout but could not commit yet, listed beside the checkout's Git directory. A line
 * is the time, what the file held then (its hash, `gone`, `unknown`, or `-` on a line that an older gbrain wrote) and
 * `tracked` when Git followed the file (`unsure` when Git couldn't say), with spaces between, a tab, and the path as JSON. An older gbrain writes only the
 * time and the path, and reads these lines too.
 */
import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PENDING_NAME = 'brain-writethrough-pending.log';

/** `since`: listed first, `last`: listed last. `left`: what gbrain left in the file each time; none when an older gbrain listed it. `tracked`: whether Git followed the file then. */
export interface PendingWriteThrough { path: string; since: string; last: string; left: string[]; tracked?: boolean }

export const pendingLine = (path: string, since: string, left: string | null, tracked: boolean | null): string => `${since} ${left ?? 'unknown'}${tracked === null ? ' unsure' : tracked ? ' tracked' : ''}\t${JSON.stringify(path)}\n`;

export function readPendingFile(file: string, into: Map<string, PendingWriteThrough>): void {
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch { return; } // silent-read-ok: nothing waits
  for (const line of text.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab === -1) continue;
    let path: unknown;
    try { path = JSON.parse(line.slice(tab + 1)); } catch { continue; } // silent-read-ok: a line cut short
    if (typeof path !== 'string' || !path) continue;
    const [since, left, tracked] = line.slice(0, tab).split(' ') as [string, string | undefined, string | undefined];
    const entry = into.get(path) ?? { path, since, last: since, left: [] };
    if (since < entry.since) entry.since = since;
    if (since > entry.last) entry.last = since;
    if (left && left !== '-' && !entry.left.includes(left)) entry.left.push(left);
    if (tracked !== 'unsure') entry.tracked = tracked === 'tracked';
    into.set(path, entry);
  }
}

/** The list in `file`, oldest line first: what the last commit left of it, then what came since. */
export function readPending(file: string): Map<string, PendingWriteThrough> {
  const entries = new Map<string, PendingWriteThrough>();
  readPendingFile(`${file}.settle`, entries);
  readPendingFile(file, entries);
  return entries;
}

/** A file that an older gbrain listed is as it was left while it isn't newer than its last line. */
export const notNewer = (entry: PendingWriteThrough, mtimeMs: number): boolean => mtimeMs <= Date.parse(entry.last) + 2_000;

/**
 * Called before gbrain puts other text of its own in a file, or removes it, whichever command does it: a listed file that is
 * still as gbrain left it stays gbrain's. `before`: the hash of what the file holds, null for no file; `next`: what it will hold.
 */
export function keepWaiting(gitDir: string, top: string, path: string, before: string | null, next: () => string | null): void {
  const file = join(gitDir, PENDING_NAME), entry = readPending(file).get(path);
  if (!entry) return;
  const stat = lstatSync(join(top, path), { throwIfNoEntry: false });
  if (entry.left.length ? entry.left.includes(before ?? 'gone') : !stat || notNewer(entry, stat.mtimeMs)) appendFileSync(file, pendingLine(path, new Date().toISOString(), next() ?? 'gone', entry.tracked ?? null));
}
