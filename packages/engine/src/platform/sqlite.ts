// The platform SQLite module (0007), the engine's `bun:sqlite` code for
// `dipo.db` (the daemon lock in `lock.ts` holds a file of its own). It opens the one connection to
// `<state>/dipo.db` with the 0007 pragmas and file modes, refuses a `<state>` on a network
// filesystem, and runs `VACUUM INTO` in a Bun Worker so a snapshot never blocks the daemon's one JS
// thread.

import { constants, Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** The logger the module writes to; the daemon's log setup (DIPO-23) passes its own. */
export interface DbLogger {
  info(message: string, fields?: Readonly<Record<string, unknown>>): void;
  warn(message: string, fields?: Readonly<Record<string, unknown>>): void;
}

export type SqlValue = string | number | bigint | boolean | null | Uint8Array;
/** Named parameters; a key `name` binds `$name` in the SQL (`strict: true`). */
export type SqlParams = Readonly<Record<string, SqlValue>>;
export type SqlRow = Record<string, SqlValue>;

export interface RunResult {
  readonly changes: number;
  readonly lastInsertRowid: number | bigint;
}

/** The statement surface shared by the connection, office handles and migration steps. */
export interface SqlRunner {
  run(sql: string, params?: SqlParams): RunResult;
  get<T = SqlRow>(sql: string, params?: SqlParams): T | null;
  all<T = SqlRow>(sql: string, params?: SqlParams): T[];
}

/** The daemon's one connection (0007). */
export interface SqliteConnection extends SqlRunner {
  /** Absolute path of `dipo.db`. */
  readonly path: string;
  /** Result of `select sqlite_version()` at open. */
  readonly sqliteVersion: string;
  /** True when this open created the file. */
  readonly created: boolean;
  /**
   * Runs one or more statements without parameters (migration steps), each as its own prepared
   * statement (`splitStatements`), so a failure in any of them throws and the later ones never run.
   */
  exec(sql: string): void;
  /** Runs `fn` in a `BEGIN IMMEDIATE` transaction; every write goes through here. */
  immediate<T>(fn: () => T): T;
  /** Runs `fn` in a deferred transaction, for reads that must match one point in time. */
  deferred<T>(fn: () => T): T;
  /** Closes the connection and throws if a statement is still open (`close(true)`). */
  close(): void;
  /**
   * The daemon's exit close (DIPO-87), run on every exit path that reaches the daemon's final
   * cleanup, a clean stop or not: `wal_checkpoint(TRUNCATE)`, persistent WAL off, then
   * `close(true)`, so no `-wal` or `-shm` file stays next to the database. Never throws: a busy
   * or failed checkpoint and a failed close are logged at warn with the reason.
   */
  shutdown(logger: DbLogger): void;
}

/** One line of the mount table: where a filesystem is mounted and its type. */
export interface MountEntry {
  readonly mountPoint: string;
  readonly fsType: string;
}

/** Reads the mount table, or returns null where the platform has no supported source. */
export type MountReader = () => Promise<readonly MountEntry[] | null>;

export interface OpenSqliteOptions {
  /** The software state directory `<state>` (0005); created with mode 0700 when missing. */
  readonly stateDir: string;
  readonly logger: DbLogger;
  /** Replaces the system mount table, for tests. */
  readonly readMounts?: MountReader;
}

export const DATABASE_FILE = "dipo.db";
export const BACKUPS_DIR = "backups";
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** Thrown when `<state>` sits on a network filesystem (0007). */
export class NetworkFileSystemError extends Error {
  constructor(
    readonly path: string,
    readonly fsType: string,
  ) {
    super(
      `The state directory ${path} is on a network filesystem (${fsType}). SQLite WAL needs a local disk; set DIPO_HOME to a local directory.`,
    );
    this.name = "NetworkFileSystemError";
  }
}

/** Thrown when a transaction callback returns a promise or other thenable. */
export class AsyncTransactionError extends TypeError {
  constructor() {
    super(
      "A transaction callback returned a promise and was rolled back. Callbacks must be synchronous: an await inside one would let other offices' writes interleave (0007).",
    );
    this.name = "AsyncTransactionError";
  }
}

// Filesystem types that are remote from this machine's point of view.
const NETWORK_FS_TYPES = new Set([
  "nfs",
  "nfs4",
  "smbfs",
  "smb3",
  "cifs",
  "afpfs",
  "webdav",
  "davfs",
  "ncpfs",
  "9p",
  "ceph",
  "glusterfs",
  "lustre",
  "afs",
  "gpfs",
  "sshfs",
  "fuse.sshfs",
  "fuse.rclone",
  "fuse.glusterfs",
  "fuse.cephfs",
]);

/** True for a filesystem type that lives on another machine. */
export function isNetworkFsType(fsType: string): boolean {
  return NETWORK_FS_TYPES.has(fsType.toLowerCase());
}

/**
 * Parses macOS `mount` output, one line per mount:
 * `//user@host/share on /Volumes/share (smbfs, nodev, nosuid, mounted by user)`.
 */
export function parseMountOutput(text: string): MountEntry[] {
  const entries: MountEntry[] = [];
  for (const line of text.split("\n")) {
    const match = /^.*? on (.+) \(([^,()]+)(?:,[^()]*)?\)\s*$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      entries.push({ mountPoint: match[1], fsType: match[2].trim() });
    }
  }
  return entries;
}

// mountinfo escapes space, tab, newline and backslash as three octal digits.
const unescapeMountinfo = (field: string) =>
  field.replace(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(Number.parseInt(octal, 8)),
  );

/**
 * Parses Linux `/proc/self/mountinfo`, one line per mount:
 * `36 35 98:0 /mnt1 /mnt2 rw,noatime master:1 - ext3 /dev/root rw,errors=continue`.
 * Field 5 is the mount point; the first field after the ` - ` separator is the type.
 */
export function parseMountInfo(text: string): MountEntry[] {
  const entries: MountEntry[] = [];
  for (const line of text.split("\n")) {
    const separator = line.indexOf(" - ");
    if (separator < 0) continue;
    const before = line.slice(0, separator).split(" ");
    const after = line.slice(separator + 3).split(" ");
    const mountPoint = before[4];
    const fsType = after[0];
    if (mountPoint !== undefined && fsType !== undefined && fsType !== "") {
      entries.push({ mountPoint: unescapeMountinfo(mountPoint), fsType });
    }
  }
  return entries;
}

/** The mount that holds `path`: the entry with the longest mount point that prefixes it. */
export function mountFor(path: string, mounts: readonly MountEntry[]): MountEntry | undefined {
  let best: MountEntry | undefined;
  for (const entry of mounts) {
    const point = entry.mountPoint;
    const holds =
      point === "/" || path === point || path.startsWith(point.endsWith("/") ? point : `${point}/`);
    if (holds && (best === undefined || point.length >= best.mountPoint.length)) best = entry;
  }
  return best;
}

/** Reads the system mount table: `mount` on macOS, `/proc/self/mountinfo` on Linux. */
export const readSystemMounts: MountReader = async () => {
  if (process.platform === "linux") {
    return parseMountInfo(await readFile("/proc/self/mountinfo", "utf8"));
  }
  if (process.platform === "darwin") {
    const child = Bun.spawn({ cmd: ["/sbin/mount"], stdout: "pipe", stderr: "ignore" });
    const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (code !== 0) throw new Error(`/sbin/mount exited with code ${code}`);
    return parseMountOutput(text);
  }
  return null;
};

// Sync clients may copy `dipo.db` without its `-wal` file (0007).
const SYNC_FOLDER =
  /\/(Library\/Mobile Documents|Library\/CloudStorage|Dropbox|OneDrive|Google Drive)(\/|$)/;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/** Wraps a transaction callback so a returned thenable throws inside the transaction. */
function synchronousOnly<T>(fn: () => T): () => T {
  return () => {
    const result = fn();
    if (isThenable(result)) {
      // The rollback is what matters; keep a later rejection from going unhandled.
      result.then(undefined, () => undefined);
      throw new AsyncTransactionError();
    }
    return result;
  };
}

function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: DIR_MODE });
  chmodSync(path, DIR_MODE);
}

/**
 * Opens `<state>/dipo.db` (0007). Creates `<state>` with mode 0700 and the file with
 * mode 0600 (SQLite gives the `-wal` and `-shm` files the database file's mode), refuses a
 * network filesystem, sets the pragmas and logs `sqlite_version()`.
 */
export async function openSqlite(options: OpenSqliteOptions): Promise<SqliteConnection> {
  const { logger } = options;
  ensureDir(options.stateDir);
  const stateDir = realpathSync(options.stateDir);

  const mounts = await (options.readMounts ?? readSystemMounts)();
  const mount = mounts === null ? undefined : mountFor(stateDir, mounts);
  if (mount !== undefined && isNetworkFsType(mount.fsType)) {
    throw new NetworkFileSystemError(stateDir, mount.fsType);
  }
  if (SYNC_FOLDER.test(stateDir)) {
    logger.warn("state directory is inside a sync folder; a synced copy can break dipo.db", {
      path: stateDir,
    });
  }

  const path = join(stateDir, DATABASE_FILE);
  const created = !existsSync(path);
  if (created) writeFileSync(path, "", { mode: FILE_MODE, flag: "wx" });
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    if (existsSync(file) && (statSync(file).mode & 0o777) !== FILE_MODE) chmodSync(file, FILE_MODE);
  }

  const db = new Database(path, { create: true, readwrite: true, strict: true });
  try {
    const one = <T>(sql: string) => db.query(sql).get() as T | null;
    // auto_vacuum only takes effect before the first table exists.
    const tables = one<{ n: number }>("select count(*) as n from sqlite_schema")?.n ?? 0;
    if (tables === 0) db.run("pragma auto_vacuum = INCREMENTAL");
    const mode = one<{ journal_mode: string }>("pragma journal_mode = WAL")?.journal_mode;
    if (mode !== "wal") throw new Error(`${path} could not switch to WAL (journal_mode ${mode})`);
    db.run("pragma synchronous = FULL");
    db.run("pragma foreign_keys = ON");
    db.run("pragma busy_timeout = 5000");
    db.run("pragma journal_size_limit = 67108864");

    const sqliteVersion = one<{ v: string }>("select sqlite_version() as v")?.v ?? "unknown";
    logger.info("opened state database", { path, sqliteVersion, created });

    return createConnection(db, path, sqliteVersion, created);
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Opens the database file at `path` read-only and immutable, for a look before `openSqlite`: SQLite
 * takes no lock and creates nothing next to the file, no `-wal` and no `-shm` (macOS's SQLite keeps
 * both after a close). It reads the main file only, which holds everything a clean close
 * checkpointed.
 */
export function openImmutableSqlite(path: string): SqliteConnection {
  const uri = `file:${path.split("/").map(encodeURIComponent).join("/")}?immutable=1`;
  const db = new Database(uri, { readonly: true, strict: true });
  try {
    const version =
      (db.query("select sqlite_version() as v").get() as { v: string } | null)?.v ?? "unknown";
    return createConnection(db, path, version, false);
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * How long the read-only second connection waits for the daemon's write lock (0007, 0025): a long
 * write by the daemon never holds the chat's tools.
 */
export const READ_ONLY_BUSY_TIMEOUT_MS = 1000;

/**
 * Opens the state database at `path` a second time, read-only (0007, 0025): the connection the
 * chat's tool handlers read through. SQLite opens the file without write access and `query_only`
 * refuses every write on top, so a handler that tried one fails in SQLite with its "readonly"
 * error. The file is the daemon's, already in WAL, which a reader shares; it waits
 * `READ_ONLY_BUSY_TIMEOUT_MS` for a lock. Its close only closes: the checkpoint is the writer's.
 */
export function openReadOnlySqlite(path: string): SqliteConnection {
  const db = new Database(path, { readonly: true, strict: true });
  try {
    const one = <T>(sql: string) => db.query(sql).get() as T | null;
    db.run(`pragma busy_timeout = ${READ_ONLY_BUSY_TIMEOUT_MS}`);
    db.run("pragma query_only = ON");
    const mode = one<{ journal_mode: string }>("pragma journal_mode")?.journal_mode;
    if (mode !== "wal") throw new Error(`${path} is not in WAL (journal_mode ${mode})`);
    const version = one<{ v: string }>("select sqlite_version() as v")?.v ?? "unknown";
    return {
      ...createConnection(db, path, version, false),
      shutdown: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * An in-memory connection with the file connection's foreign keys and statement surface: where the
 * migrations build the schema a state database must have (DIPO-426).
 */
export function openMemorySqlite(): SqliteConnection {
  const db = new Database(":memory:", { strict: true });
  db.run("pragma foreign_keys = ON");
  const sqliteVersion =
    (db.query("select sqlite_version() as v").get() as { v: string } | null)?.v ?? "unknown";
  return createConnection(db, ":memory:", sqliteVersion, true);
}

// The tokens and states of SQLite's own `sqlite3_complete`, which knows where a statement ends: at
// a semicolon outside quotes and comments, and in a `create [temp] trigger` only at `; end ;`, so
// the semicolons of a trigger body stay inside it.
type Token = "semi" | "space" | "other" | "create" | "temp" | "trigger" | "end";
type State = "start" | "normal" | "create" | "trigger" | "semi" | "end";

const KEYWORDS: Readonly<Record<string, Token>> = {
  create: "create",
  temp: "temp",
  temporary: "temp",
  trigger: "trigger",
  end: "end",
};

function nextState(state: State, token: Token): State {
  if (token === "space") return state;
  switch (state) {
    case "start":
    case "normal":
      if (token === "semi") return "start";
      return state === "start" && token === "create" ? "create" : "normal";
    case "create":
      if (token === "semi") return "start";
      if (token === "temp") return "create";
      return token === "trigger" ? "trigger" : "normal";
    case "trigger":
      return token === "semi" ? "semi" : "trigger";
    case "semi":
      if (token === "semi") return "semi";
      return token === "end" ? "end" : "trigger";
    case "end":
      return token === "semi" ? "start" : "trigger";
  }
}

const isIdChar = (code: number) =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x24 ||
  code >= 0x80;

/** The end of the quoted run that opens at `start` and closes with `close`. */
function quotedEnd(sql: string, start: number, close: string): number {
  let at = start + 1;
  for (;;) {
    const found = sql.indexOf(close, at);
    if (found === -1) return sql.length;
    // A doubled closing quote is an escaped one, except for `[...]`.
    if (close !== "]" && sql[found + 1] === close) {
      at = found + 2;
      continue;
    }
    return found + 1;
  }
}

const SPACES = new Set([" ", "\t", "\n", "\r", "\f"]);
const QUOTES: Readonly<Record<string, string>> = { "'": "'", '"': '"', "`": "`", "[": "]" };

/** The token that starts at `at`, and where it ends. Comments are spaces; quoted runs are other. */
function readToken(sql: string, at: number): { readonly token: Token; readonly end: number } {
  const char = sql[at] ?? "";
  if (char === ";") return { token: "semi", end: at + 1 };
  if (SPACES.has(char)) return { token: "space", end: at + 1 };
  if (char === "-" && sql[at + 1] === "-") {
    const newline = sql.indexOf("\n", at);
    return { token: "space", end: newline === -1 ? sql.length : newline + 1 };
  }
  if (char === "/" && sql[at + 1] === "*") {
    const close = sql.indexOf("*/", at + 2);
    return { token: "space", end: close === -1 ? sql.length : close + 2 };
  }
  const close = QUOTES[char];
  if (close !== undefined) return { token: "other", end: quotedEnd(sql, at, close) };
  if (!isIdChar(sql.charCodeAt(at))) return { token: "other", end: at + 1 };
  let end = at + 1;
  while (end < sql.length && isIdChar(sql.charCodeAt(end))) end++;
  return { token: KEYWORDS[sql.slice(at, end).toLowerCase()] ?? "other", end };
}

/**
 * Splits SQL into its statements, each with its closing semicolon, with the rules of SQLite's
 * `sqlite3_complete`: quoted text (`'...'`), quoted identifiers (`"..."`, `` `...` ``, `[...]`)
 * and comments (`-- ...`, `/* ... *\/`) are kept whole, and so is a trigger body. A piece holding
 * only spaces, comments or semicolons is dropped.
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let state: State = "start";
  let from = 0;
  let content = false;
  let at = 0;
  while (at < sql.length) {
    const { token, end } = readToken(sql, at);
    if (token !== "space" && token !== "semi") content = true;
    const next = nextState(state, token);
    if (token === "semi" && next === "start") {
      if (content) statements.push(sql.slice(from, end).trim());
      from = end;
      content = false;
    }
    state = next;
    at = end;
  }
  if (content) statements.push(sql.slice(from).trim());
  return statements;
}

function createConnection(
  db: Database,
  path: string,
  sqliteVersion: string,
  created: boolean,
): SqliteConnection {
  return {
    path,
    sqliteVersion,
    created,
    run: (sql, params = {}) => {
      const result = db.query(sql).run(params);
      return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
    },
    get: <T>(sql: string, params: SqlParams = {}) => db.query(sql).get(params) as T | null,
    all: <T>(sql: string, params: SqlParams = {}) => db.query(sql).all(params) as T[],
    exec: (sql) => {
      // One `db.run` holding several statements skips a failure in any but the last on some Bun
      // versions (DIPO-426), so each statement is prepared and run on its own.
      for (const statement of splitStatements(sql)) {
        const prepared = db.prepare(statement);
        try {
          prepared.run();
        } finally {
          prepared.finalize();
        }
      }
    },
    immediate: (fn) => db.transaction(synchronousOnly(fn)).immediate(),
    deferred: (fn) => db.transaction(synchronousOnly(fn)).deferred(),
    close: () => db.close(true),
    shutdown: (logger) => closeCleanly(db, path, logger),
  };
}

/** The part of `Database` a clean close uses; tests pass a stand-in whose calls fail. */
export type ClosableDatabase = Pick<Database, "query" | "fileControl" | "close">;

interface CheckpointRow {
  readonly busy: number;
  readonly log: number;
  readonly checkpointed: number;
}

/** SQLite result code for success. */
const SQLITE_OK = 0;

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checkpoints and closes `db` (DIPO-87). The TRUNCATE checkpoint moves every WAL frame into the
 * database file; persistent WAL off makes the last close delete `-wal` and `-shm`, which the
 * macOS system SQLite otherwise keeps. Each step that fails is logged at warn and the next one
 * still runs; a failed `close(true)` falls back to `close(false)`, which releases the handle once
 * the open statements finish. Never throws, so a clean stop stays a clean exit.
 */
export function closeCleanly(db: ClosableDatabase, path: string, logger: DbLogger): void {
  let checkpoint: CheckpointRow | null = null;
  try {
    checkpoint = db.query("pragma wal_checkpoint(TRUNCATE)").get() as CheckpointRow | null;
    if (checkpoint !== null && checkpoint.busy !== 0) {
      logger.warn("the closing checkpoint was busy; the WAL file stays until the next open", {
        path,
        reason: "another connection holds a lock on the database",
        ...checkpoint,
      });
    }
  } catch (error) {
    logger.warn("the closing checkpoint failed", { path, reason: reasonOf(error) });
  }
  try {
    const code = db.fileControl(constants.SQLITE_FCNTL_PERSIST_WAL, 0);
    if (code !== SQLITE_OK) {
      logger.warn("could not turn persistent WAL off before closing", {
        path,
        reason: `sqlite file control returned ${code}`,
      });
    }
  } catch (error) {
    logger.warn("could not turn persistent WAL off before closing", {
      path,
      reason: reasonOf(error),
    });
  }
  try {
    db.close(true);
  } catch (error) {
    logger.warn("could not close the state database cleanly", { path, reason: reasonOf(error) });
    try {
      db.close(false);
    } catch {
      // Nothing more to release; the process exit closes the file.
    }
    return;
  }
  logger.info("closed state database", { path, checkpoint });
}

/**
 * Path of `sqlite-worker.ts` inside a compiled binary. `scripts/build.ts` passes it to
 * `bun build --compile` as an extra entrypoint with `--root=packages` (DIPO-17).
 */
export const COMPILED_SQLITE_WORKER_PATH = "/$bunfs/root/engine/src/platform/sqlite-worker.ts";

export function sqliteWorkerUrl(moduleUrl: string = import.meta.url): string {
  // In the binary every module is bundled into the entry, so a URL relative to this module would
  // point next to the entry instead of at the worker.
  if (new URL(moduleUrl).pathname.startsWith("/$bunfs/")) return COMPILED_SQLITE_WORKER_PATH;
  return new URL("./sqlite-worker.ts", moduleUrl).href;
}

/** Message to and from `sqlite-worker.ts`. */
export interface VacuumRequest {
  readonly source: string;
  readonly target: string;
}
export type VacuumReply = { readonly ok: true } | { readonly ok: false; readonly error: string };

/**
 * Writes a consistent snapshot of `source` to `target` with `VACUUM INTO`, on a read-only
 * connection in a Bun Worker so the daemon thread is not blocked (0007): the pre-migration
 * backup. The target's directory is created with mode 0700 and the copy gets mode 0600.
 */
export async function vacuumInto(source: string, target: string): Promise<void> {
  ensureDir(dirname(target));
  const request: VacuumRequest = { source, target };
  const worker = new Worker(sqliteWorkerUrl());
  try {
    const reply = await new Promise<VacuumReply>((resolve, reject) => {
      worker.addEventListener("message", (event: MessageEvent<VacuumReply>) => resolve(event.data));
      worker.addEventListener("error", (event) =>
        reject(new Error(`backup worker failed: ${event.message}`)),
      );
      // A Worker has no origin; the empty transfer list is the second argument.
      worker.postMessage(request, []);
    });
    if (!reply.ok) throw new Error(`VACUUM INTO ${target} failed: ${reply.error}`);
  } finally {
    worker.terminate();
  }
  chmodSync(target, FILE_MODE);
}
