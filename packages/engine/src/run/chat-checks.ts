// The chat's checks (DIPO-603, 0025): the book of the checks the chat started, with the limits that
// stand in for a card. A check is a read, not an action (0024): it runs freely, bounded here.
//
// - It reaches the runner only through `CheckPort` (`box/check-port.ts`), never `check-box.ts`.
// - One check runs per office and one more waits; the daemon runs `CHECK_DAEMON_RUNNING` at once; a
//   thread starts at most `CHECK_STARTS_PER_THREAD_HOUR` per hour; a repeat of a running check
//   returns its id. A check holds no run slot, no caps of a story's run and no model tokens.
// - The deadline is the runner's (it kills the box and says `timed out`).
// - The output is cleaned line by line as kept (`cleanDoorText`), cut from the front, and lives in
//   memory and in a temp file of the daemon's state folder, deleted with the record: an office's
//   last `CHECK_KEEP` ended checks for `CHECK_KEEP_MS`. Never the database, the backlog or git.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Clock } from "@dipsaus-orchestrator/contract";

import { cleanDoorText } from "../box/door";
import type { CheckOutcome, CheckPort, CheckRequest } from "../box/check-port";

/** Checks that run at once in one office; one more waits. */
export const CHECK_OFFICE_RUNNING = 1;
export const CHECK_OFFICE_QUEUED = 1;
/** Checks that run at once across the daemon. */
export const CHECK_DAEMON_RUNNING = 2;
/** The `check_start` calls a thread may make in `CHECK_THREAD_WINDOW_MS`. */
export const CHECK_STARTS_PER_THREAD_HOUR = 6;
export const CHECK_THREAD_WINDOW_MS = 60 * 60_000;
/** The ended checks an office keeps, and for how long after they ended. */
export const CHECK_KEEP = 5;
export const CHECK_KEEP_MS = 60 * 60_000;
/** The longest `wait` of `check_result`, in seconds. */
export const CHECK_WAIT_MAX_SECONDS = 20;
/** The most bytes of output kept per check, cut from the front. */
export const CHECK_OUTPUT_KEEP_BYTES = 64 * 1024;
/** The lines of output `check_result` shows. */
export const CHECK_RESULT_LINES = 60;

export type CheckState = "queued" | "running" | "green" | "red" | "timed out" | "failed";

/** What `check_result` shows of one check. */
export interface CheckView {
  readonly id: string;
  readonly check: string;
  readonly file?: string;
  readonly sha: string;
  readonly state: CheckState;
  /** Set once the check ended. */
  readonly detail?: string;
  readonly exit?: string;
  readonly durationMs?: number;
  readonly output: readonly string[];
}

/** What the office's views show of one kept check: never a run, and never more than the memory holds. */
export interface CheckSummary {
  readonly id: string;
  readonly check: string;
  readonly file?: string;
  readonly sha: string;
  readonly state: CheckState;
  /** When the check was asked for, in ms. */
  readonly queuedAt: number;
  /** When it began to run, in ms; null while it waits. */
  readonly startedAt: number | null;
  /** When it ended, in ms; null while it waits or runs. */
  readonly endedAt: number | null;
}

export type CheckStartAnswer =
  | {
      readonly ok: true;
      readonly id: string;
      readonly state: "queued" | "running";
      readonly repeat: boolean;
    }
  | { readonly ok: false; readonly reason: string };

interface Record_ {
  readonly id: string;
  readonly office: string;
  readonly thread: string;
  readonly request: CheckRequest;
  readonly port: CheckPort;
  state: CheckState;
  readonly queuedAt: number;
  startedAt: number | null;
  endedAt: number | null;
  detail?: string;
  exit?: string;
  output: string;
  settled: Promise<void>;
  settle: () => void;
}

export interface ChatChecksDeps {
  readonly clock: Clock;
  /** The daemon-owned folder of the output files; none keeps the output in memory only. */
  readonly root?: string;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
  /** Called when a check of `office` started waiting, ran, ended or left the book (the views follow). */
  readonly changed?: (office: string) => void;
}

/** Pure: `text` cleaned line by line and cut from the front to `CHECK_OUTPUT_KEEP_BYTES`. */
export function keptOutput(text: string): string {
  const cleaned = text.split("\n").map(cleanDoorText).join("\n");
  const bytes = Buffer.from(cleaned);
  if (bytes.length <= CHECK_OUTPUT_KEEP_BYTES) return cleaned;
  return bytes.subarray(bytes.length - CHECK_OUTPUT_KEEP_BYTES).toString("utf8");
}

export class ChatChecks {
  readonly #deps: ChatChecksDeps;
  readonly #records = new Map<string, Record_>();
  readonly #starts = new Map<string, number[]>();
  readonly #swept: Promise<void>;
  #counter = 0;

  constructor(deps: ChatChecksDeps) {
    this.#deps = deps;
    // A daemon restart loses a running check; the files of the last life go with it.
    this.#swept =
      deps.root === undefined
        ? Promise.resolve()
        : rm(deps.root, { recursive: true, force: true }).catch(() => undefined);
  }

  #changed(office: string): void {
    try {
      this.#deps.changed?.(office);
    } catch (error) {
      this.#deps.warn?.("showing a check failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * The checks of `office` the memory holds now: those that wait or run, and the ended ones of the
   * last `CHECK_KEEP` within `CHECK_KEEP_MS`. Nothing else is known, so nothing else is shown.
   */
  summaries(office: string): CheckSummary[] {
    const now = this.#deps.clock.now();
    const own = [...this.#records.values()].filter((r) => r.office === office);
    const open = own.filter((r) => r.endedAt === null);
    const ended = own
      .filter((r) => r.endedAt !== null && now - r.endedAt < CHECK_KEEP_MS)
      .toSorted((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
      .slice(0, CHECK_KEEP);
    return [...open, ...ended].map((r) => ({
      id: r.id,
      check: r.request.check,
      ...(r.request.file === undefined ? {} : { file: r.request.file }),
      sha: r.request.ref,
      state: r.state,
      queuedAt: r.queuedAt,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
    }));
  }

  /** The checks of the daemon that run now. */
  #running(): number {
    return [...this.#records.values()].filter((r) => r.state === "running").length;
  }

  #inOffice(office: string, state: CheckState): Record_[] {
    return [...this.#records.values()].filter((r) => r.office === office && r.state === state);
  }

  /** Starts, queues or refuses one check of `thread` (0025). */
  async start(
    office: string,
    thread: string,
    port: CheckPort,
    request: CheckRequest,
  ): Promise<CheckStartAnswer> {
    await this.#prune();
    const now = this.#deps.clock.now();
    const same = [...this.#records.values()].find(
      (r) =>
        r.office === office &&
        (r.state === "running" || r.state === "queued") &&
        r.request.check === request.check &&
        r.request.ref === request.ref &&
        r.request.file === request.file,
    );
    if (same !== undefined) {
      return { ok: true, id: same.id, state: same.state as "queued" | "running", repeat: true };
    }
    const times = (this.#starts.get(thread) ?? []).filter(
      (at) => at > now - CHECK_THREAD_WINDOW_MS,
    );
    this.#starts.set(thread, times);
    if (times.length >= CHECK_STARTS_PER_THREAD_HOUR) {
      return {
        ok: false,
        reason: `refused: ${CHECK_STARTS_PER_THREAD_HOUR} checks started in this thread in the last hour.`,
      };
    }
    const running = this.#inOffice(office, "running").length;
    const queued = this.#inOffice(office, "queued").length;
    const daemon = this.#running();
    const busy = `checks busy: ${daemon} running`;
    if (running >= CHECK_OFFICE_RUNNING) {
      if (queued >= CHECK_OFFICE_QUEUED) return { ok: false, reason: busy };
    } else if (daemon >= CHECK_DAEMON_RUNNING) {
      return { ok: false, reason: busy };
    }
    this.#counter += 1;
    const { promise: settled, resolve: settle } = Promise.withResolvers<void>();
    const record: Record_ = {
      id: `chk_${now.toString(36)}${this.#counter.toString(36)}`,
      office,
      thread,
      request,
      port,
      state: "queued",
      queuedAt: now,
      startedAt: null,
      endedAt: null,
      output: "",
      settled,
      settle,
    };
    if (running < CHECK_OFFICE_RUNNING) {
      // Refused before any box starts: nothing is kept and nothing counts.
      const refusal = await this.#launch(record, true);
      if (refusal !== null) return { ok: false, reason: refusal };
    } else {
      this.#records.set(record.id, record);
    }
    times.push(now);
    this.#changed(office);
    return { ok: true, id: record.id, state: record.state as "queued" | "running", repeat: false };
  }

  /**
   * Starts the check through its port; the refusal when the port refuses, else null. A refused
   * check that waited stays as `failed`; a fresh one is dropped.
   */
  async #launch(record: Record_, fresh: boolean): Promise<string | null> {
    this.#records.set(record.id, record);
    record.state = "running";
    record.startedAt = this.#deps.clock.now();
    let started;
    try {
      started = await record.port.start(record.request);
    } catch (error) {
      started = {
        ok: false as const,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    if (!started.ok) {
      if (fresh) this.#records.delete(record.id);
      record.state = "failed";
      record.detail = started.reason;
      record.endedAt = this.#deps.clock.now();
      record.settle();
      this.#changed(record.office);
      this.#pump();
      return started.reason;
    }
    void started.done.then(
      (outcome) => this.#end(record, outcome),
      (error: unknown) =>
        this.#end(record, {
          kind: "failed",
          reason: error instanceof Error ? error.message : String(error),
        }),
    );
    return null;
  }

  async #end(record: Record_, outcome: CheckOutcome): Promise<void> {
    // The state changes only once the output is kept, so a reader that sees it ended sees the file.
    if (outcome.kind === "red") {
      record.output = keptOutput(outcome.output);
      await this.#store(record);
    }
    record.endedAt = this.#deps.clock.now();
    switch (outcome.kind) {
      case "green":
        record.state = "green";
        record.exit = "0";
        record.detail = outcome.command;
        break;
      case "red":
        record.state = "red";
        record.exit =
          outcome.exitCode !== null ? String(outcome.exitCode) : `signal ${outcome.signal ?? "?"}`;
        record.detail = outcome.command;
        break;
      case "timed out":
        record.state = "timed out";
        record.detail = `the deadline of ${outcome.minutes} minutes passed and the check's box was killed`;
        break;
      case "failed":
        record.state = "failed";
        record.detail = outcome.reason;
        break;
    }
    record.settle();
    this.#changed(record.office);
    this.#pump();
  }

  /** Starts a waiting check when its office has none running and the daemon has room. */
  #pump(): void {
    for (const record of this.#records.values()) {
      if (record.state !== "queued") continue;
      if (this.#running() >= CHECK_DAEMON_RUNNING) return;
      if (this.#inOffice(record.office, "running").length >= CHECK_OFFICE_RUNNING) continue;
      void this.#launch(record, false);
    }
  }

  async #store(record: Record_): Promise<void> {
    const root = this.#deps.root;
    if (root === undefined || record.output === "") return;
    try {
      await this.#swept;
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(join(root, `${record.id}.log`), record.output, { mode: 0o600 });
    } catch (error) {
      this.#deps.warn?.("keeping a check's output failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Drops the ended checks past `CHECK_KEEP_MS` and beyond the last `CHECK_KEEP` of each office. */
  async #prune(): Promise<void> {
    const now = this.#deps.clock.now();
    const ended = [...this.#records.values()]
      .filter((r) => r.endedAt !== null)
      .toSorted((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
    const seen = new Map<string, number>();
    for (const record of ended) {
      const n = (seen.get(record.office) ?? 0) + 1;
      seen.set(record.office, n);
      if (n > CHECK_KEEP || now - (record.endedAt ?? 0) >= CHECK_KEEP_MS) {
        this.#records.delete(record.id);
        this.#changed(record.office);
        if (this.#deps.root !== undefined) {
          await rm(join(this.#deps.root, `${record.id}.log`), { force: true }).catch(
            () => undefined,
          );
        }
      }
    }
  }

  /** The check `id` of `office`, held up to `waitSeconds` for its end; null for an unknown id. */
  async result(office: string, id: string, waitSeconds: number): Promise<CheckView | null> {
    await this.#prune();
    const record = this.#records.get(id);
    if (record === undefined || record.office !== office) return null;
    if (waitSeconds > 0 && (record.state === "running" || record.state === "queued")) {
      await new Promise<void>((resolve) => {
        const timer = this.#deps.clock.setTimeout(resolve, waitSeconds * 1000);
        void record.settled.then(() => {
          this.#deps.clock.clearTimeout(timer);
          resolve();
        });
      });
    }
    const lines = record.output === "" ? [] : record.output.split("\n").slice(-CHECK_RESULT_LINES);
    const ended = record.endedAt !== null && record.startedAt !== null;
    return {
      id: record.id,
      check: record.request.check,
      ...(record.request.file === undefined ? {} : { file: record.request.file }),
      sha: record.request.ref,
      state: record.state,
      ...(record.detail === undefined ? {} : { detail: record.detail }),
      ...(record.exit === undefined ? {} : { exit: record.exit }),
      ...(ended ? { durationMs: (record.endedAt ?? 0) - (record.startedAt ?? 0) } : {}),
      output: lines,
    };
  }
}
