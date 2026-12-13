// Starting the worker of a claimed run (DIPO-74; 0010, 0008,
// 0014, 0005). `work.run` (DIPO-48) claims; this file does the rest:
//
// 1. `prepare` is the claim's setup (`ClaimRequest.setup`), so it runs after the branch and the
//    claim record and before the claim commit. It renders the system file and the task message
//    (DIPO-47) into the run directory, from the claim's start commit read from git objects (a story
//    has no worktree, 0010), builds the `WorkerSpec` from the tier (model, effort, caps) with an
//    engine-made session id, makes the box, and plans the launch through the adapter's launch
//    checks (DIPO-43). A refused launch check (the adapter hold stays) or a plan that refuses a
//    path fails the setup, so the claim is rolled back as for a setup failure: a new branch deleted
//    at its start, the story still Ready, a `pickupCheckFailed` skip. A refused path also puts a
//    `run.planRefused` notice on the office that names the path and the character.
// 2. `start` runs after the claim commit and the run row: it starts the worker host with the plan,
//    starts ingestion of the host's events (DIPO-45) and records the `build` phase with
//    `work.phase build`. A host that does not start before its pending row is written ends the run
//    as `start-failed`; one that fails after it is settled at its launch deadline (DIPO-564).
// 3. `preview` builds the same spec and plan for `work.preview` (the dry run), on `_base`, with
//    placeholders for the run id and session, and writes nothing.
//
// Every developer runs in its story's box (DIPO-240, 0008): with box workers (`RunLauncherDeps.boxes`)
// `prepare` makes the run's box after the prompts and before the worker's launch checks, and
// prepares it with the office's packages (`BoxLifetime.make`, `box/lifetime.ts`): the image, the box
// and the code at the claim's start commit, the run profile's install in the box with the box's web
// route through Safe-Chain, then `/work` compared with the
// start commit on dipo's own copy. The run directory then records the box, so the worker port plans
// every developer session of the run inside it. A failed step, or a setup that fails after the box
// exists, deletes the box and rolls the claim back with the reason in its notice. Without box
// workers (a daemon with no box backend, or a test's fake worker port) nothing is made here, and the
// worker port decides whether it can plan the session at all: the Claude port refuses a developer
// session outside a box.
//
// The box gets the office's package cache when it can (DIPO-295, `BoxWorkers.create`). When it
// cannot (a fill that failed or timed out, a lockfile the cache does not support), the run goes on
// without it and a `run.packageCacheSkipped` notice on the run says why; so does one when the
// install from the cache failed and dipo ran it again without the cache. Neither stops the launch.

import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type {
  AgentId,
  FieldBlock,
  OfficeId,
  Progress,
  RoleId,
  RoleKind,
  RunId,
  WorkerLaunchPreview,
  WorkRef,
} from "@dipsaus-orchestrator/contract";

import type { NewEntry } from "../changelog/log";
import type { AsyncCommandContext } from "../commands/registry";
import type { OfficeConfig } from "../config";
import type { Workspace } from "../context/types";
import { commitWorkspace, gitWorkspace } from "../context/workspace";
import type { OfficeHandle } from "../db/office";
import type { GitLocation } from "../git/hardened";
import type { OfficeGit } from "../git/office";
import { boxOutputBlock } from "../box/verify";
import { hostSocketPath } from "../host/protocol";
import type { IngestAdapter, IngestTarget } from "../ingest/ingestor";
import { officeDirectory } from "../office/marker";
import { ensurePrivateDir } from "../platform/paths";
import { type PromptPart, type PromptText, promptParts } from "../prompts/parts";
import { type LaunchedHost, PendingHostError, runDirectory } from "../records/worker-hosts";
import type { StoryStore } from "../story-store/store";
import type { PlainTask } from "../story-store/story";
import { pauseMessage } from "./starts-paused";
import type { RunLaunchPaths, WorkerPort } from "../workers/port";
import { PlanError, type Caps, type LaunchPlan, type WorkerSpec } from "../workers/types";
import { BoxLifetime, type RunBoxes } from "../box/lifetime";
import type { RunProfile } from "../scan/detect";
import type { ClaimSetupDone, ClaimSetupFailed } from "../worktree/claim";
import type { ClaimRecord } from "../worktree/records";

import { withWorkViews } from "../views/work";

import { markPhase } from "../ingest/markers";
import { renderRunPrompts, sessionUuid, SYSTEM_FILE } from "./prompts";
import { runTempDir, SHORT_TEMP_PREFIX, shortTempDir } from "./temp-dirs";

/**
 * The reviewer's system file in the run directory: a name of its own, so a review never replaces
 * the developer's `system.md`, which a resumed developer session passes again.
 */
export const REVIEW_SYSTEM_FILE = "system-review.md";

/** `engine.notice` codes of the worker start. */
export const LAUNCH_NOTICES = {
  planRefused: "run.planRefused",
  startFailed: "run.startFailed",
  packageCacheSkipped: "run.packageCacheSkipped",
} as const;

/** The release reason of a claim whose worker host did not start: its run ends dropped (0020). */
export const START_FAILED_RELEASE = "start-failed";

// Kept here for the callers that read them from the launch; they live with the box's life now.
export {
  BOX_INSTALL_MINUTES_DEFAULT,
  boxPrepareFailedText,
  boxTreeChangedText,
} from "../box/lifetime";

/**
 * The notice of a box run without the package cache (DIPO-295): the run goes on, and the install
 * in the box downloads its packages through Safe-Chain.
 */
export function packageCacheSkippedText(
  story: string,
  reason: string,
  fallback: boolean,
  output?: string,
): string {
  // Trailing dots are cut by a loop, not a regular expression that backtracks on many dots.
  let end = reason.length;
  while (end > 0 && reason[end - 1] === ".") end -= 1;
  const why = reason.slice(0, end);
  // The failed cached install's last lines, as DIPO-630 shows a failed install.
  const block = output === undefined ? "" : boxOutputBlock(output);
  return fallback
    ? `${story}'s install from the package cache failed (${why}); dipo ran it again without the cache, through Safe-Chain.${block === "" ? "" : `\n${block}`}`
    : `${story} runs without the package cache: ${why}. The install in the box downloads its packages through Safe-Chain instead.`;
}

/** Placeholders in the dry run for what only a real run makes. */
export const PREVIEW_RUN = "<run-id>";
const PREVIEW_SESSION = "00000000-0000-4000-8000-000000000000";

/** A tier's caps as the office configuration holds them. */
export type TierCaps = OfficeConfig["tiers"]["S"];

/**
 * A reviewer session's model, effort and session caps (0002): the office's
 * `review` block, or the values the run snapshot of it at its start.
 */
export type ReviewerSettings = Pick<
  OfficeConfig["review"],
  "model" | "effort" | "maxTurns" | "maxMinutes" | "budgetTokens"
>;

/** Starts a worker host for a run and records it in `worker_hosts` (DIPO-44). */
export interface HostStarter {
  start(
    office: OfficeHandle,
    options: {
      readonly runId: string;
      readonly agentId: string;
      readonly officeDir: string;
      readonly plan: LaunchPlan;
      /**
       * Where the host's ingestion starts, recorded on its row (DIPO-57); 0 by default. A run's
       * next session starts after what earlier hosts wrote.
       */
      readonly processedOffset?: number;
      /** Writes made in the transaction that records the host (DIPO-57: the new agent's row). */
      readonly record?: () => void;
    },
  ): Promise<LaunchedHost>;
}

/** Starts ingesting a started host's events (DIPO-45). */
export interface RunIngest {
  start(office: OfficeHandle, host: LaunchedHost, target: IngestTarget): void;
}

export interface RunLauncherDeps {
  /** The story store: the folders a box's tree takes from the start commit (`BoxLifetime`). */
  readonly stories: Pick<StoryStore, "fileAt" | "storyFolders">;
  readonly worker: WorkerPort;
  /** The office's git, attached by its load step. */
  readonly git: (office: OfficeId) => OfficeGit | undefined;
  /** The views of `ids` on the office's base, in that order; ids it cannot read are left out. */
  readonly dependencies: (
    office: OfficeId,
    ids: readonly string[],
  ) => Promise<readonly PlainTask[]>;
  /** The daemon's runtime directory; host sockets live in it. */
  readonly runtimeDir: string;
  /** Where each run's sandbox temp directory is made. */
  readonly tmpRoot: string;
  readonly hosts: HostStarter;
  readonly ingest: RunIngest;
  /**
   * Caps, report parks and `story.park` of started runs (DIPO-50); told about each run before its
   * ingestion starts, so no event is missed.
   */
  readonly control?: {
    track(
      office: OfficeId,
      run: {
        runId: RunId;
        work: WorkRef;
        caps: Caps;
        startedAt: number;
      },
    ): void;
    /** Marks a start of the run's worker under way until the call it returns (DIPO-411). */
    starting?(run: string): () => void;
  };
  /** Ends a live claim whose worker did not start: the branch kept as released. */
  readonly release: (office: OfficeId, claim: ClaimRecord, reason: string) => Promise<void>;
  /** Logs what the launcher could not do (the daemon's logger); nothing by default. */
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
  /**
   * The code the context pack reads: the claim's start commit (`commitWorkspace`) for a run, the
   * `_base` checkout (`gitWorkspace`) for the dry run; read from the office git by default.
   */
  readonly workspace?: (git: OfficeGit, at: WorkspaceAt) => Workspace;
  /**
   * The box workers (DIPO-271, DIPO-240): with them every run's developer works in its own box,
   * made and prepared here (`BoxLifetime.make`). Without them no box is made.
   */
  readonly boxes?: RunBoxes;
  /**
   * The office's current run profile (DIPO-72), whose install a box gets (DIPO-294); without it
   * no box is made, so no run starts.
   */
  readonly profile?: (office: OfficeId) => RunProfile | null;
}

/** Where a context pack reads the code: a commit, or the `_base` checkout at `path`. */
export type WorkspaceAt = { readonly commit: string } | { readonly checkout: string };

/** A `Workspace` over a commit's git objects, or over the `_base` checkout. */
export function defaultWorkspace(git: OfficeGit, at: WorkspaceAt): Workspace {
  if ("commit" in at) return commitWorkspace({ git, commit: at.commit });
  return gitWorkspace({
    git,
    location: git.worktreeLocation(at.checkout) as Extract<GitLocation, { kind: "worktree" }>,
  });
}

/**
 * The role a story run runs as (DIPO-477, 0012 F12): the name its role label gives, and the
 * instructions, model and effort of that role file as the run started with them.
 */
export interface RunRole {
  readonly name: RoleId;
  readonly instructions: string;
  readonly model?: string;
  readonly effort?: string;
  /** The role file's kind (DIPO-503); absent: a code role. */
  readonly kind?: RoleKind;
}

/**
 * The tier's caps with the role's model and effort where its file sets them (DIPO-477): the tier
 * still gives the budget, turns, minutes and loops.
 */
export function roleCaps(tier: TierCaps, role: Pick<RunRole, "model" | "effort">): TierCaps {
  return {
    ...tier,
    model: role.model ?? tier.model,
    effort: (role.effort ?? tier.effort) as TierCaps["effort"],
  };
}

/** What one story run starts with, from `work.run`. */
export interface RunFacts {
  readonly office: OfficeId;
  readonly runId: RunId;
  readonly agent: AgentId;
  readonly view: PlainTask;
  readonly fields: FieldBlock;
  /** The role it runs as; its instructions are the system file's L2 (0014). */
  readonly role: RunRole;
  /** The tier's caps with the role's model and effort (`roleCaps`). */
  readonly caps: TierCaps;
  readonly config: OfficeConfig;
  /** Repo-relative path of the story's task file. */
  readonly taskFile: string;
}

/** A setup that passed with a launch plan the host may start. */
export interface PreparedRun extends ClaimSetupDone {
  readonly ok: true;
  readonly spec: WorkerSpec;
  readonly plan: LaunchPlan;
  readonly paths: RunLaunchPaths;
  readonly officeDir: string;
  /** The measured prompt parts of the first session: system, task and each task section. */
  readonly parts: readonly PromptPart[];
  /** The system file and task message texts, stored when `privacy.storePrompts` is on (DIPO-137). */
  readonly texts: readonly PromptText[];
}

export type StartOutcome = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * The paths of a run; the run directory sits in `<git-common-dir>/dipo/runs`. A story run's session
 * folder on the Mac is its run directory: its code is in the box (0008). A scan session passes its
 * own `workdir`.
 */
export function runLaunchPaths(
  git: OfficeGit,
  dirs: { readonly runtimeDir: string; readonly tmpRoot: string },
  runId: string,
  workdir?: string,
): RunLaunchPaths & { officeDir: string } {
  const officeDir = officeDirectory(git.commonDir);
  const runDir = runDirectory(officeDir, runId);
  return {
    workdir: workdir ?? runDir,
    mainCheckout: git.mainWorktree,
    runDir,
    hostSocket: hostSocketPath(dirs.runtimeDir, runId),
    tmpDir: runTempDir(dirs.tmpRoot, runId),
    shortTmpDir: shortTempDir(dirs.tmpRoot, runId),
    officeDir,
  };
}

/**
 * The `WorkerSpec` of one session of a run (DIPO-74; DIPO-51 for the later sessions). The report
 * schema comes from the worker port, never from an adapter module (DIPO-113), for the session's
 * kind. With `facts.reviewer` the session is a reviewer's (0002): kind `review`, model
 * and effort from the review settings, the reviewer's tools, its own turn and minute caps, the
 * `ReviewReport` schema, and always a fresh session. Otherwise it is the story role's `implement`
 * session with the model, effort and caps of `facts.caps`: the tier's, with the role's model and
 * effort when its file sets them (`roleCaps`, DIPO-477).
 */
export function runWorkerSpec(
  worker: Pick<WorkerPort, "reportSchema">,
  facts: {
    readonly runId: string;
    readonly agent: string;
    readonly caps: TierCaps;
    readonly reviewer?: ReviewerSettings;
  },
  paths: RunLaunchPaths,
  taskMessage: string,
  session: { readonly id: string },
  caps: Caps = capsOf(facts.caps),
): WorkerSpec {
  const reviewer = facts.reviewer;
  const common = {
    run: facts.runId,
    agent: facts.agent,
    workdir: paths.workdir,
    systemFile: join(paths.runDir, reviewer === undefined ? SYSTEM_FILE : REVIEW_SYSTEM_FILE),
    taskMessage,
  };
  if (reviewer !== undefined) {
    return {
      ...common,
      kind: "review",
      model: reviewer.model,
      effort: reviewer.effort,
      // The reviewer's turns and minutes count only toward its own caps (0002); the
      // tokens are the story's budget.
      caps: { ...caps, maxTurns: reviewer.maxTurns, maxMinutes: reviewer.maxMinutes },
      // The reviewer's tools, web search and fetch among them, come with its kind (0002).
      web: false,
      session: { id: session.id },
      reportSchema: worker.reportSchema.review,
    };
  }
  return {
    ...common,
    kind: "implement",
    model: facts.caps.model,
    effort: facts.caps.effort,
    caps,
    // A developer in its box always has the web (0008).
    web: true,
    session,
    reportSchema: worker.reportSchema.implement,
  };
}

export function capsOf(caps: TierCaps): Caps {
  return { budgetTokens: caps.budgetTokens, maxTurns: caps.maxTurns, maxMinutes: caps.maxMinutes };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The notice text of a path the plan refused (AC #7). */
export function planRefusedText(story: string, error: PlanError): string {
  const refused = error.refused;
  if (refused === undefined)
    return `${story} was not started: the launch plan refused it: ${error.message}.`;
  const why =
    refused.character === undefined
      ? `${error.message}`
      : `it holds the character ${JSON.stringify(refused.character)}, which has a meaning in Claude Code permission rules`;
  return `${story} was not started: the launch plan refused the path ${refused.path}: ${why}. Move the checkout to a path without it, outside the home directory itself and not at /.`;
}

export class RunLauncher {
  readonly #deps: RunLauncherDeps;

  constructor(deps: RunLauncherDeps) {
    this.#deps = deps;
  }

  #workspace(git: OfficeGit, at: WorkspaceAt): Workspace {
    return (this.#deps.workspace ?? defaultWorkspace)(git, at);
  }

  #git(office: OfficeId): OfficeGit {
    const git = this.#deps.git(office);
    if (git === undefined) throw new Error(`Office ${office} has no git attached.`);
    return git;
  }

  /** The run's paths; the run directory sits in `<git-common-dir>/dipo/runs`. */
  #paths(git: OfficeGit, runId: string): RunLaunchPaths & { officeDir: string } {
    return runLaunchPaths(git, this.#deps, runId);
  }

  #spec(
    facts: Pick<RunFacts, "runId" | "agent" | "caps">,
    paths: RunLaunchPaths,
    taskMessage: string,
    session: string,
  ): WorkerSpec {
    return runWorkerSpec(this.#deps.worker, facts, paths, taskMessage, { id: session });
  }

  /** The session id of a run's first session (AC #3). */
  static sessionOf(agent: string): string {
    return sessionUuid(agent);
  }

  /**
   * The claim's setup: the prompts, the box and the launch checks. Never throws for a setup or
   * launch failure; it returns `ClaimSetupFailed`, and `claimStory` rolls back.
   */
  async prepare(
    facts: RunFacts,
    claim: ClaimRecord,
    notify: (entry: NewEntry) => void,
  ): Promise<PreparedRun | ClaimSetupFailed> {
    const git = this.#git(facts.office);
    const paths = this.#paths(git, facts.runId);
    const cleanup = (): void => {
      rmSync(paths.runDir, { recursive: true, force: true });
    };
    const boxes = this.#deps.boxes;
    const lifetime =
      boxes === undefined
        ? null
        : new BoxLifetime({
            boxes,
            stories: this.#deps.stories,
            ...(this.#deps.profile === undefined ? {} : { profile: this.#deps.profile }),
            tmpRoot: this.#deps.tmpRoot,
          });
    let boxMade = false;
    // The box goes before the run directory that records it.
    const discardBox = async (): Promise<void> => {
      if (boxMade) await boxes?.discard(facts.runId, "its launch failed");
    };
    const fail = async (reason: string, detail?: string): Promise<ClaimSetupFailed> => {
      // The reason is in the claim's notice; the log carries it too, with the run and the story.
      this.#deps.warn?.("a launch stopped before its worker started", {
        office: facts.office,
        run: facts.runId,
        story: claim.story,
        reason,
      });
      await discardBox();
      cleanup();
      return {
        ok: false,
        reason,
        log: `launch: ${reason}`,
        ...(detail === undefined || detail === "" ? {} : { detail }),
      };
    };
    let spec: WorkerSpec;
    let parts: PromptPart[];
    let texts: PromptText[];
    try {
      const dependencies = await this.#deps.dependencies(
        facts.office,
        facts.view.dependencies.map((dependency) => dependency.id),
      );
      const prompts = await renderRunPrompts({
        view: facts.view,
        fields: facts.fields,
        dependencies,
        taskFile: facts.taskFile,
        workspace: this.#workspace(git, { commit: claim.startSha }),
        baseSha: claim.baseSha,
        config: facts.config,
        role: facts.role,
        // A box worker reads the box contract (DIPO-272).
        ...(boxes === undefined ? {} : { box: true }),
      });
      // No run temp directory in the shared temp folder: the developer's temp files live in its box
      // (DIPO-240, 0008); a reviewer's are made with its own session (`review-launch.ts`).
      ensurePrivateDir(paths.runDir);
      spec = this.#spec(facts, paths, prompts.taskMessage, RunLauncher.sessionOf(facts.agent));
      writeFileSync(spec.systemFile, prompts.systemFile, { mode: 0o600 });
      parts = promptParts(prompts.systemFile, prompts.taskMessage, prompts.sections);
      texts = [
        { part: "system", text: prompts.systemFile },
        { part: "message", text: prompts.taskMessage },
      ];
    } catch (error) {
      return fail(`the prompts could not be rendered: ${messageOf(error)}`);
    }
    if (lifetime !== null) {
      const cacheSkipped = (reason: string, fallback: boolean, output?: string): void =>
        notify({
          type: "engine.notice",
          key: claim.key,
          run: facts.runId as RunId,
          delta: {
            level: "warn",
            code: LAUNCH_NOTICES.packageCacheSkipped,
            text: packageCacheSkippedText(claim.story, reason, fallback, output),
          },
        });
      const made = await lifetime.make(
        {
          office: facts.office,
          runId: facts.runId,
          runDir: paths.runDir,
          story: claim.story,
          branch: claim.branch,
          startSha: claim.startSha,
          git,
          config: facts.config,
        },
        cacheSkipped,
      );
      // A box that could not be prepared is deleted by `make` already.
      if (!made.ok) {
        return fail(
          made.reason,
          made.output === undefined ? undefined : boxOutputBlock(made.output),
        );
      }
      boxMade = true;
    }
    let prepared;
    try {
      prepared = await this.#deps.worker.prepare(
        spec,
        paths,
        facts.config,
        sessionUuid(`${facts.agent}:launch-check`),
      );
    } catch (error) {
      if (!(error instanceof PlanError))
        return fail(`the launch could not be planned: ${messageOf(error)}`);
      notify({
        type: "engine.notice",
        key: claim.key,
        delta: {
          level: "error",
          code: LAUNCH_NOTICES.planRefused,
          text: planRefusedText(claim.story, error),
        },
      });
      return fail(`the launch plan refused it: ${error.message}`);
    }
    if (!prepared.ok) return fail(`the launch checks refused it: ${pauseMessage(prepared.pause)}`);
    return {
      ok: true,
      spec,
      plan: prepared.plan,
      paths,
      officeDir: paths.officeDir,
      parts,
      texts,
      release: () => {
        void discardBox().finally(cleanup);
      },
    };
  }

  /**
   * Marks the start of a new run's worker under way (DIPO-411), from its run row until the call it
   * returns: a `story.park` in that window waits for the worker to be followed, then stops it.
   */
  starting(run: string): () => void {
    return this.#deps.control?.starting?.(run) ?? (() => undefined);
  }

  /**
   * Starts the worker host of a claimed run, starts ingesting its events and records the `build`
   * phase. A host that does not start before its pending row is written releases the claim (the
   * branch is kept as released, so the next claim reuses it) and ends the run as `start-failed`.
   * One that fails after it keeps its row, the claim and the box: the settlement at its launch
   * deadline follows it or decides its session as a crash (DIPO-564).
   */
  async start(
    ctx: AsyncCommandContext,
    run: {
      readonly facts: RunFacts;
      readonly prepared: PreparedRun;
      readonly claim: ClaimRecord;
      readonly work: WorkRef;
      readonly progress: Progress;
    },
  ): Promise<StartOutcome> {
    const { facts, prepared, claim, work } = run;
    const handle = ctx.office;
    let host: LaunchedHost | null;
    try {
      host = await this.#deps.hosts.start(handle, {
        runId: facts.runId,
        agentId: facts.agent,
        officeDir: prepared.officeDir,
        plan: prepared.plan,
      });
    } catch (error) {
      if (!(error instanceof PendingHostError)) return this.#startFailed(ctx, run, error);
      // Its pending row stays with its agent: the settlement at its launch deadline decides it
      // (DIPO-564), and the claim and the box stay for it.
      this.#deps.warn?.("the worker host did not start; it is settled at its launch deadline", {
        run: facts.runId,
        story: claim.story,
        reason: error.message,
      });
      host = null;
    }
    if (host !== null) {
      this.#deps.control?.track(facts.office, {
        runId: facts.runId,
        work,
        caps: capsOf(facts.caps),
        startedAt: ctx.clock.now(),
      });
      const adapter = this.#deps.worker.adapter(prepared.paths, facts.config);
      this.#deps.ingest.start(handle, host, {
        run: facts.runId,
        agent: facts.agent,
        role: work.role,
        tier: work.tier,
        budgetLimit: facts.caps.budgetTokens,
        model: facts.caps.model,
        work,
        adapter: adapter as IngestAdapter,
        initialState: this.#deps.worker.initialState(prepared.spec),
      });
    }
    const at = ctx.clock.now();
    ctx.commit((): NewEntry[] => {
      const marker = markPhase(handle, facts.runId, "build", at);
      return withWorkViews(handle, [
        ...marker,
        {
          type: "work.phase",
          key: work.key,
          run: facts.runId,
          delta: { work, phase: "build", progress: run.progress },
        },
      ]);
    });
    return { ok: true };
  }

  /**
   * A host that did not start before its pending row was written: the claim is released (the
   * branch kept as released, so the next claim reuses it), the box goes and the run ends as
   * `start-failed`.
   */
  async #startFailed(
    ctx: AsyncCommandContext,
    run: { readonly facts: RunFacts; readonly prepared: PreparedRun; readonly claim: ClaimRecord },
    error: unknown,
  ): Promise<StartOutcome> {
    const { facts, prepared, claim } = run;
    const reason = `the worker host did not start: ${messageOf(error)}`;
    let released = `dipo kept the branch ${claim.branch} for the next run`;
    try {
      await this.#deps.release(facts.office, claim, START_FAILED_RELEASE);
    } catch (releaseError) {
      const why = messageOf(releaseError);
      this.#deps.warn?.("releasing the claim after a failed host start failed", {
        run: facts.runId,
        story: claim.story,
        reason: why,
      });
      released = `releasing its claim also failed (${why}), so the claim may still be there; check it`;
    }
    prepared.release();
    ctx.commit((): NewEntry[] => [
      {
        type: "engine.notice",
        key: claim.key,
        delta: {
          level: "error",
          code: LAUNCH_NOTICES.startFailed,
          text: `${claim.story} was claimed but not started: ${reason}. ${released}; the story stays Ready.`,
        },
      },
    ]);
    return { ok: false, reason };
  }

  /**
   * The dry run's launch for a story on `_base`: branch, the plan with placeholders for the run,
   * and the prompts. Writes nothing; throws `PlanError` when the plan refuses.
   */
  async preview(input: {
    readonly office: OfficeId;
    readonly story: string;
    readonly branch: string;
    readonly view: PlainTask;
    readonly fields: FieldBlock;
    readonly role: RunRole;
    readonly caps: TierCaps;
    readonly config: OfficeConfig;
    readonly taskFile: string;
    readonly base: { readonly path: string };
  }): Promise<WorkerLaunchPreview> {
    const git = this.#git(input.office);
    // The short temp root's name is a hash of the run id, so the dry run shows a placeholder.
    const runPaths = this.#paths(git, PREVIEW_RUN);
    const paths = {
      ...runPaths,
      shortTmpDir: join(dirname(runPaths.shortTmpDir), `${SHORT_TEMP_PREFIX}<hash>`),
    };
    const box = this.#deps.boxes !== undefined;
    const dependencies = await this.#deps.dependencies(
      input.office,
      input.view.dependencies.map((dependency) => dependency.id),
    );
    const workspace = this.#workspace(git, { checkout: input.base.path });
    const prompts = await renderRunPrompts({
      view: input.view,
      fields: input.fields,
      dependencies,
      taskFile: input.taskFile,
      workspace,
      baseSha: await workspace.headSha(),
      config: input.config,
      role: input.role,
      ...(box ? { box: true } : {}),
    });
    const spec = this.#spec(
      {
        runId: PREVIEW_RUN as RunId,
        agent: "<agent-id>" as AgentId,
        caps: input.caps,
      },
      paths,
      prompts.taskMessage,
      PREVIEW_SESSION,
    );
    // Every developer runs in its box (DIPO-240): the dry run shows the command it runs there.
    const previewBox = this.#deps.worker.previewBox;
    const plan =
      box && previewBox !== undefined
        ? previewBox(spec, paths)
        : this.#deps.worker.adapter(paths, input.config).plan(spec);
    return {
      adapter: this.#deps.worker.id,
      branch: input.branch,
      runDir: paths.runDir,
      cwd: plan.cwd,
      argv: [...plan.argv],
      // The role the story would run as, and the model it gives (DIPO-477).
      role: input.role.name,
      model: spec.model,
      effort: spec.effort,
      caps: { ...spec.caps, loops: input.caps.loops },
      envNames: Object.keys(plan.env).toSorted(),
      files: plan.files.map((file) => ({ name: file.name, content: file.content })),
      systemFile: { path: spec.systemFile, text: prompts.systemFile },
      taskMessage: prompts.taskMessage,
    };
  }
}
