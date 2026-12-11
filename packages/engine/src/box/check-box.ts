// The check box (DIPO-590, 0025, 0008): one test file or the office's verify at a resolved ref, run
// in a box of its own for the chat, behind `CheckPort` (`check-port.ts`).
//
// - Made like a developer's box and a test box (`BoxWorkers.create`): the office image, the code of
//   the ref from `git archive` of its sha (`stageBoxCode`: git's objects, no worktree) with the
//   box's own local git repository made by `git init` and no remote, only the files the office
//   config lists in `box.files`, the package cache the developer's box has, the developer box's
//   firewall, box user and proxies. Then the office's install through Safe-Chain
//   (`BoxWorkers.install`) and dipo's fixed command through `BoxWorkers.verify` (`runBoxVerify`).
//   No door for parts, no credential, nothing of the Mac mounted, and no way in: the box answers no
//   connection (`BoxWorkers.inbound` refuses it).
// - The command is dipo's. `verify` is the run profile's verify commands. `test` is the profile's
//   `test` capability with the file as one more argv slot of its last command list, never a shell
//   string; an office whose `test` is unresolved refuses it. Refusals come before any box starts.
// - The runner holds the deadline (`CHECK_TEST_MINUTES`; the office's verify deadline): past it the
//   box is deleted and the check ends `timed out`. The box is deleted when the check ends, at
//   daemon stop (`close`) and, when a daemon died first, at the next start (`sweep`).

import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type { Clock, OfficeId, TimerHandle } from "@dipsaus-orchestrator/contract";

import type { OfficeConfig } from "../config";
import type { OfficeGit } from "../git/office";
import type { RunProfile } from "../scan/detect";
import {
  CHECK_TEST_MINUTES,
  type CheckOutcome,
  type CheckPort,
  type CheckRequest,
  type CheckStarted,
  checkRefusal,
} from "./check-port";
import { boxInstallInput, boxVerifyInput } from "./lifetime";
import { type BoxPort, CHECK_BOX_RUN_PREFIX, madeHere } from "./port";
import type { BoxWorkers } from "./workers";

/** One command list step's input, as the office's run profile gives it. */
interface Script {
  readonly commands: readonly (readonly string[])[];
  readonly cwd: string;
}

/** What a check of an office may run, from its run profile and config. */
export interface CheckScripts {
  /** The office's install; null when the run profile has none. */
  readonly install: {
    readonly commands: readonly (readonly string[])[];
    readonly timeoutMs: number;
  } | null;
  /** The `test` capability; null when it is unresolved. */
  readonly test: Script | null;
  /** The verify commands with the office's verify deadline; null when the office names none. */
  readonly verify: (Script & { readonly timeoutMs: number }) | null;
}

/** Pure: the scripts a check runs, or why the profile refuses every check. */
export function checkScripts(input: {
  readonly profile: RunProfile;
  readonly config: OfficeConfig;
}):
  | { readonly ok: true; readonly scripts: CheckScripts }
  | { readonly ok: false; readonly reason: string } {
  const install = boxInstallInput(input);
  if (install !== null && "refused" in install) return { ok: false, reason: install.refused };
  const verify = boxVerifyInput(input);
  if (verify !== null && "refused" in verify) return { ok: false, reason: verify.refused };
  const test = input.profile.capabilities.test;
  return {
    ok: true,
    scripts: {
      install,
      test:
        test.status === "resolved" && test.value.commands.length > 0
          ? { commands: test.value.commands, cwd: test.value.cwd }
          : null,
      verify,
    },
  };
}

/** Pure: the commands of a `test` check: the last command list gets `file` as one more argv slot. */
export function testCommands(
  commands: readonly (readonly string[])[],
  file: string,
): (readonly string[])[] {
  return commands.map((command, index) =>
    index === commands.length - 1 ? [...command, file] : command,
  );
}

export type CheckOffice =
  | { readonly ok: true; readonly git: OfficeGit; readonly scripts: CheckScripts }
  | { readonly ok: false; readonly reason: string };

export interface CheckBoxesDeps {
  readonly workers: Pick<BoxWorkers, "create" | "install" | "verify" | "discard">;
  readonly boxes: Pick<BoxPort, "list" | "stateLabel">;
  readonly clock: Clock;
  /** The office's git and scripts now; null for an office this daemon does not hold. */
  readonly office: (office: OfficeId) => CheckOffice | null;
  /** True when `file` is a file tracked in the tree of commit `sha`. */
  readonly tracked: (office: OfficeId, sha: string, file: string) => Promise<boolean>;
  /** A new check id: `chk_<ulid>`. */
  readonly newId: () => string;
  /** The daemon-owned folder the checks' run folders live in. */
  readonly root: string;
  /** The deadline of a `test` check; `CHECK_TEST_MINUTES` unless a test names a short one. */
  readonly testDeadlineMs?: number;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
  readonly info?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

/** What a running check keeps. */
interface Held {
  /** Set once daemon stop ended the check. */
  stopped: boolean;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export class CheckBoxes {
  readonly #deps: CheckBoxesDeps;
  readonly #held = new Map<string, Held>();

  constructor(deps: CheckBoxesDeps) {
    this.#deps = deps;
  }

  /** The port of `office`'s checks. */
  port(office: OfficeId): CheckPort {
    return { start: (request) => this.start(office, request) };
  }

  /** Refuses what the list and the repository do not allow, else starts the check in its box. */
  async start(office: OfficeId, request: CheckRequest): Promise<CheckStarted> {
    const refusal = checkRefusal(request);
    if (refusal !== null) return { ok: false, reason: refusal };
    const made = this.#deps.office(office);
    if (made === null) return { ok: false, reason: "the office has no repository here." };
    if (!made.ok) return { ok: false, reason: `the office's run profile refuses: ${made.reason}.` };
    const { scripts } = made;
    let command: Script & { readonly timeoutMs: number };
    if (request.check === "verify") {
      if (scripts.verify === null) {
        return {
          ok: false,
          reason: "the office names no verify command, so there is nothing to run.",
        };
      }
      command = scripts.verify;
    } else {
      const file = request.file ?? "";
      if (scripts.test === null) {
        return {
          ok: false,
          reason: "the office's test capability is unresolved, so no test can run.",
        };
      }
      if (!(await this.#deps.tracked(office, request.ref, file).catch(() => false))) {
        return { ok: false, reason: "the file is not a tracked file at the ref." };
      }
      command = {
        ...scripts.test,
        commands: testCommands(scripts.test.commands, file),
        timeoutMs: this.#deps.testDeadlineMs ?? CHECK_TEST_MINUTES * 60_000,
      };
    }
    const id = this.#deps.newId();
    const held: Held = { stopped: false };
    this.#held.set(id, held);
    const done = this.#run({ office, id, held, git: made.git, ref: request.ref, scripts, command });
    return { ok: true, id, done };
  }

  /** The check in its box, to its end; deletes the box and its folder in every case. Never rejects. */
  async #run(input: {
    readonly office: OfficeId;
    readonly id: string;
    readonly held: Held;
    readonly git: OfficeGit;
    readonly ref: string;
    readonly scripts: CheckScripts;
    readonly command: Script & { readonly timeoutMs: number };
  }): Promise<CheckOutcome> {
    const { workers, clock } = this.#deps;
    const { id, held, command } = input;
    const runDir = join(this.#deps.root, id);
    let timer: TimerHandle | undefined;
    try {
      await mkdir(runDir, { recursive: true, mode: 0o700 });
      try {
        await workers.create({
          office: input.office,
          runId: id,
          runDir,
          git: input.git,
          startCommit: input.ref,
        });
      } catch (error) {
        return { kind: "failed", reason: `the check box could not be made: ${messageOf(error)}` };
      }
      if (input.scripts.install !== null) {
        const installed = await workers.install({ runId: id, ...input.scripts.install });
        if (!installed.ok) {
          return {
            kind: "failed",
            reason: `the install failed in the check box: ${installed.reason}`,
          };
        }
      }
      if (held.stopped)
        return { kind: "failed", reason: "the daemon stopped before the check ended." };
      const ran = workers.verify({
        runId: id,
        commands: command.commands,
        cwd: command.cwd,
        timeoutMs: command.timeoutMs,
      });
      const deadline = new Promise<"deadline">((resolve) => {
        timer = clock.setTimeout(() => resolve("deadline"), command.timeoutMs);
      });
      const first = await Promise.race([ran, deadline]);
      const minutes = Math.max(1, Math.round(command.timeoutMs / 60_000));
      if (first === "deadline") {
        // The runner's own deadline: the box goes now, which ends the command inside it.
        await workers.discard(id, "its check passed its deadline");
        ran.catch(() => undefined);
        return { kind: "timed out", minutes };
      }
      if (held.stopped)
        return { kind: "failed", reason: "the daemon stopped before the check ended." };
      if (first.kind === "none")
        return { kind: "failed", reason: "the office names no command to run." };
      if (first.kind === "failed") return { kind: "failed", reason: first.reason };
      if (first.kind === "green") return { kind: "green", command: first.command };
      if (first.timedOutMinutes !== null)
        return { kind: "timed out", minutes: first.timedOutMinutes };
      return {
        kind: "red",
        command: first.command,
        exitCode: first.exitCode,
        signal: first.signal,
        output: first.output,
      };
    } catch (error) {
      this.#deps.warn?.("a check failed", { check: id, reason: messageOf(error) });
      return { kind: "failed", reason: `the check could not run: ${messageOf(error)}` };
    } finally {
      if (timer !== undefined) clock.clearTimeout(timer);
      this.#held.delete(id);
      await workers.discard(id, "its check ended").catch(() => undefined);
      await rm(runDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** True while the check `id` runs. */
  holds(id: string): boolean {
    return this.#held.has(id);
  }

  /** Daemon stop: every running check ends and its box is deleted. Never rejects. */
  async close(): Promise<void> {
    const ids = [...this.#held.keys()];
    for (const id of ids) {
      const held = this.#held.get(id);
      if (held !== undefined) held.stopped = true;
      this.#held.delete(id);
      await this.#deps.workers.discard(id, "the daemon stopped");
      await rm(join(this.#deps.root, id), { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Daemon start: deletes every check box this state folder made that no running check holds, and
   * the run folders of such checks. Never rejects.
   */
  async sweep(): Promise<string[]> {
    const deleted: string[] = [];
    try {
      const own = this.#deps.boxes.stateLabel;
      for (const box of await this.#deps.boxes.list()) {
        if (!box.runId.startsWith(CHECK_BOX_RUN_PREFIX) || this.#held.has(box.runId)) continue;
        if (!madeHere(box, own)) continue;
        await this.#deps.workers.discard(box.runId, "no running check names it at daemon start");
        deleted.push(box.runId);
      }
    } catch (error) {
      this.#deps.warn?.("listing the boxes for the check sweep failed", {
        reason: messageOf(error),
      });
    }
    const left = await readdir(this.#deps.root).catch(() => [] as string[]);
    for (const name of left) {
      if (this.#held.has(name)) continue;
      await rm(join(this.#deps.root, name), { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
    return deleted;
  }
}
