// The owner file of a temp folder dipo makes (DIPO-437). A folder in a place other daemons share
// (the temp root, the worktree root) holds `.dipo-owner` with the hash of the state folder of the
// daemon that made it, and a sweep removes only folders whose owner file names its own state
// folder. The file is read through `O_NOFOLLOW` and never blocks on a FIFO; anything unreadable, a
// link or a file that is not one short line reads as no owner, so the folder stays.

import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** The file in a temp folder that names the state folder of the daemon that made it. */
export const OWNER_FILE = ".dipo-owner";

/** An owner file is one short line; anything longer is not ours. */
export const OWNER_MAX_BYTES = 128;

/** A one-line file in `dir`, trimmed, or null. Never follows a link and never blocks on a FIFO. */
export function readOneLine(dir: string, name: string): string | null {
  let fd: number;
  try {
    fd = openSync(
      join(dir, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    return null;
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > OWNER_MAX_BYTES) return null;
    const buffer = Buffer.alloc(OWNER_MAX_BYTES);
    const read = readSync(fd, buffer, 0, OWNER_MAX_BYTES, 0);
    return buffer.subarray(0, read).toString("utf8").trim();
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Writes `line` into a new file; a link left in its place is removed, never written through. */
export function writeFreshLine(file: string, line: string): void {
  rmSync(file, { force: true });
  writeFileSync(file, `${line}\n`, { flag: "wx", mode: 0o600 });
}

/** Marks `dir` as made by the state folder `owner`. */
export function writeOwnerFile(dir: string, owner: string): void {
  writeFreshLine(join(dir, OWNER_FILE), owner);
}

/** True when `dir`'s owner file names `owner`; false for none, a link or anything unreadable. */
export function ownedBy(dir: string, owner: string): boolean {
  return readOneLine(dir, OWNER_FILE) === owner;
}
