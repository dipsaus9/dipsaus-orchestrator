// A run office on real git with a bare `origin` and the pinned Backlog CLI (DIPO-74, DIPO-50): the
// Backlog fixture with TASK-1 made to pass the Ready gate, loaded as an office with the story
// index, the gate store, the claims, the planning lane and `work.run` with the run launcher. Setup
// is stubbed and the launch checks are DIPO-43's hold gate with scripted outcomes, so no `claude`
// process ever starts. The worker host is either a stub or DIPO-44's host in this process with a
// FakeProcess replaying a committed recording. The run services are built by `composeRuns` as the
// daemon builds them (DIPO-129): ingestion always has the permission wait (the maintainer absent)
// and the nudges; with `control`, run control (DIPO-50) is wired as the ingestion hooks, with the
// real park writer on the office git. Shared by the run CI tests.

import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type {
  Clock,
  CommandReply,
  IdPrefix,
  OfficeId,
  RunId,
} from "@dipsaus-orchestrator/contract";
import {
  fakeSpawn,
  ManualClock,
  type TempRepoWithRemote,
  type Recording,
  withBareRemote,
} from "@dipsaus-orchestrator/testkit";

import { HOST_LAUNCH_DEADLINE_MS } from "../../src/run/hosts";
import { systemClock } from "../../src/platform/clock";
import { BacklogLane } from "../../src/backlog/lane";
import type { OfficeHandle } from "../../src/db/office";
import { GateStore } from "../../src/gate-decisions";
import { EngineGit } from "../../src/git";
import { WorkerHost } from "../../src/host/main";
import { EVENTS_FILE, hostSocketPath, HOSTS_DIR, LAUNCH_FILE } from "../../src/host/protocol";
import { officeStatusesReady } from "../../src/backlog/init";
import { currentPlatform, ensurePrivateDir } from "../../src/platform/paths";
import { systemProcessProbe } from "../../src/platform/process";
import {
  capsOf,
  storyRunBase,
  gitParkWriter,
  gitUnparkWriter,
  gitStoryOps,
  VerifyCommit,
  type HostStarter,
  OfficeIngest,
  StartsPaused,
  type Resumption,
  RunControl,
  type RunSteering,
  RunOutcomes,
  storyHoldsWork,
  WorkRun,
  RunTempDirs,
  runTempDir,
  readRunTempOwner,
} from "../../src/run";
import { composeRuns } from "../../src/create/compose";
import { findRun, type StoredRun } from "../../src/records";
import { readShortTempRun, shortTempDir } from "../../src/run/temp-dirs";
import { type LaunchedHost, recordWorkerHost, runDirectory } from "../../src/records/worker-hosts";
import { standInPlan } from "./stand-in-plan";
import type { RunProfile } from "../../src/scan/detect";
import { StoryIndex } from "../../src/stories/feature";
import { StoryPlanning } from "../../src/run/planning";
import {
  claudeCliAdapter,
  claudeLaunchContext,
  claudeSessionFacts,
} from "../../src/workers/claude-cli/adapter";
import { encode } from "../../src/workers/claude-cli/encode";
import {
  type ClaudeParseState,
  initialState,
  nextSessionOptions,
} from "../../src/workers/claude-cli/interpret";
import { result as claudeResult } from "../../src/workers/claude-cli/result";
import { REPORT_JSON_SCHEMAS } from "../../src/workers/claude-cli/report-schema";
import { AdapterPauses, type LaunchCheckOutcome } from "../../src/run/starts-paused";
import type { RunLaunchPaths, WorkerPort } from "../../src/workers/port";
import type { Caps, HostOp, LaunchPlan, ParseState } from "../../src/workers/types";
import { hasLiveClaim, StoryClaims } from "../../src/worktree";
import { backlog, CLI, publish, writeDeveloperRole } from "../gate/gated-office";
import { BACKLOG_FIXTURE, type OfficeSetup, officeSetup, resultOf, send } from "../office/helpers";

import { withBuiltinPlugins, withoutSkills } from "../workers/launch-fixtures";
import { loadRecording } from "../workers/replay";
import { stubReviewBoxes } from "./review-boxes";
import { backlogStoryStore } from "../../src/backlog/store";
import { backlogLayout } from "../story-store/backlog";

export const CLAUDE = "/opt/claude/bin/claude";

/**
 * Sends `work.run` through `execute` on the base as read, and waits for the starts it decided: it
 * answers at its decision, and the claim and the launch run after (DIPO-456).
 */
export async function runWork(
  r: Pick<Running, "workRun" | "officeId">,
  execute: () => Promise<CommandReply>,
): Promise<CommandReply> {
  await r.workRun.refreshBase(r.officeId);
  const reply = await execute();
  await r.workRun.settled();
  return reply;
}
export const BRANCH = "TASK-1/add-the-csv-export-command";

/** The body dipo gives a part commit, so the run's parts are counted (`box/parts.ts`). */
const PART_BODY = "Part 1 of TASK-1, delivered from its box by dipo.";

export type HostMode = "stub" | "replay";

function neverSpawn(): never {
  throw new Error("no claude process may start in this test");
}

const ctxOf = (paths: RunLaunchPaths) =>
  claudeLaunchContext(
    {
      claudePath: CLAUDE,
      home: "/home/maintainer",
      env: { PATH: "/usr/bin:/bin" },
      pluginFiles: { read: () => undefined, dirs: () => [] },
    },
    paths,
  );

export interface Running {
  readonly repo: TempRepoWithRemote;
  /** `work.run`, for its base pass and the starts after its answer (DIPO-456). */
  readonly workRun: WorkRun;
  readonly s: OfficeSetup;
  readonly officeId: OfficeId;
  readonly office: OfficeHandle;
  readonly holds: AdapterPauses;
  /** Every host start, with the run's event file size before it (DIPO-51). */
  readonly hosts: { runId: string; agentId: string; plan: LaunchPlan; sizeBefore: number }[];
  readonly ingest: OfficeIngest;
  readonly engineGit: EngineGit;
  /** Run control, when the office was set up with it. */
  readonly control: RunControl | null;
  /** The host ops run control sent, per call. */
  readonly sent: HostOp[][];
  /** Worker outcomes, when the office was set up with them (DIPO-51). */
  readonly outcomes: RunOutcomes | null;
  /** Park resume and `work.resume`, built with the outcomes (DIPO-138). */
  readonly resumption: Resumption | null;
  /** Each ingestion start with the host row's `processed_offset` at that moment. */
  readonly starts: { agent: string; processedOffset: number }[];
  /** The office's starts paused, when the office was set up with it (0020). */
  readonly startsPaused: StartsPaused | null;
  /** The run temp directories' root (`<root>/tmp`). */
  readonly tmpRoot: string;
  /**
   * The run temp directory sweeps, when the office was set up with them (DIPO-102): `settled`
   * waits for every sweep started so far; `atHostStart` says, per host start, whether the run's
   * temp directory existed then.
   */
  readonly tempDirs: {
    settled(): Promise<void>;
    readonly atHostStart: boolean[];
    /** Per host start, the owner file in the run temp directory then (null when none). */
    readonly ownerAtHostStart: (string | null)[];
    /** Per host start, the run the short temp root's run file named then (DIPO-118). */
    readonly shortRunAtHostStart: (string | null)[];
    /** The owner this office writes. */
    owner(): string | undefined;
  } | null;
}

export interface RunOfficeOptions {
  readonly host: HostMode;
  /** Runs on the fixture after TASK-1 passes the gate and before the office opens. */
  readonly prepare?: (repo: TempRepoWithRemote) => Promise<void>;
  /**
   * Wires the run temp directory sweeps (DIPO-102) as the daemon does: after each worker exit is
   * ingested and after each exit decision of worker outcomes (which `outcomes` must ask for).
   */
  readonly tempDirs?: boolean;
  readonly checks: LaunchCheckOutcome;
  /** The recording a replay host plays; `success-single` by default. */
  readonly recording?: string;
  /** The recordings of the first, second, ... host start, before `recording` (DIPO-51). */
  readonly recordings?: readonly (string | Recording)[];
  /**
   * Wires worker outcomes and the run's next session (DIPO-51) into run control (which `control`
   * must also ask for): the real resumer on the office git and the base, its hosts the same
   * replay hosts.
   */
  readonly outcomes?: boolean;
  /**
   * Wires the office's starts paused (0020) into worker outcomes (which `outcomes` must also ask
   * for), with the tier caps a lifted park is resumed with.
   */
  readonly startsPaused?: boolean;

  /**
   * Lets worker outcomes resume a parked run (DIPO-75): the real unpark writer on the office git
   * and the tier caps.
   */
  readonly resumeParks?: boolean;
  /** Wires run control; `caps` replaces the tier's caps it tracks the run with. */
  readonly control?: { readonly caps?: Partial<Caps> };
  /**
   * Wires In Review at done (DIPO-49, DIPO-273) into run control, on the office git and the
   * Backlog CLI, with a checkout of the story branch the test makes by hand standing in for its
   * box (dipo makes no worktree, DIPO-349): `beforeWorker` runs in it when the host starts, like
   * the worker's own edits in its box, and the last part at done commits them on the story branch
   * outside `backlog/`. `profile` is the run profile.
   */
  readonly finisher?: {
    readonly beforeWorker?: (worktree: string) => Promise<void> | void;
    readonly profile: RunProfile;
  };
}

/** The fixture on a bare `origin` with TASK-1 made to pass the Ready gate. */
export async function withRunOffice(
  options: RunOfficeOptions,
  fn: (r: Running) => Promise<void>,
): Promise<void> {
  await withBareRemote(
    async (repo) => {
      mkdirSync(join(repo.dir, "backlog", "archive", "tasks"), { recursive: true });
      await repo.commitAll("fixture");
      await repo.git("push", "--quiet", "-u", "origin", "main");
      await repo.git("remote", "set-head", "origin", "main");
      await backlog(repo, ["milestone", "add", "M0 Walking skeleton"]);
      await backlog(repo, [
        "task",
        "edit",
        "TASK-1",
        "--type",
        "feature",
        "-m",
        "m-0",
        "--ref",
        "packages/export/",
        "--add-label",
        "role:developer",
      ]);
      // The role TASK-1's label names (R17, DIPO-477).
      writeDeveloperRole(repo.dir);
      await publish(repo, "make TASK-1 pass the gate");
      await options.prepare?.(repo);

      let setup: OfficeSetup | undefined;
      const loaded = (): OfficeSetup => {
        if (setup === undefined) throw new Error("the office setup is not built yet");
        return setup;
      };
      const offices = {
        get: (office: OfficeId) => setup?.manager.get(office),
        config: (office: OfficeId) => setup?.manager.config(office),
        roster: (office: OfficeId) => setup?.manager.roster(office) ?? [],
      };
      const engineGit = new EngineGit({ spawn: CLI(repo).spawn, env: repo.env });
      const index = new StoryIndex({
        git: engineGit,
        stories: backlogStoryStore(CLI(repo)),
        offices,
      });
      const gates = new GateStore({
        git: engineGit,
        stories: backlogStoryStore(CLI(repo)),
        offices,
        index,
        get clock() {
          return loaded().clock;
        },
        get ids() {
          return loaded().ids;
        },
      });
      const claims = new StoryClaims({
        stories: backlogStoryStore(CLI(repo)),
        git: (office) => engineGit.forOffice(office),
      });
      const lane = new BacklogLane({
        cli: CLI(repo),
        git: (office) => engineGit.forOffice(office),
        liveClaim: hasLiveClaim,
      });
      const base = storyRunBase({
        git: (office) => engineGit.forOffice(office),
        stories: backlogStoryStore(CLI(repo)),
      });
      const holds = new AdapterPauses({ clock: new ManualClock(), notify: () => undefined });
      const clock = new ManualClock();
      const worker: WorkerPort = {
        id: "claude-cli",
        reportSchema: REPORT_JSON_SCHEMAS,
        adapter: (paths) => ({
          ...claudeCliAdapter(ctxOf(paths), { spawn: neverSpawn, clock }),
          plan: (spec) => standInPlan(spec, paths, CLAUDE),
        }),
        prepare: async (spec, paths) => {
          // The Claude CLI plans no developer on the Mac (DIPO-240): a stand-in plan.
          const plan = standInPlan(spec, paths, CLAUDE);
          const gate = await holds.gateLaunch("claude-cli", async () => options.checks);
          return gate.ok ? { ok: true, plan } : gate;
        },
        initialState: (spec, previous) =>
          initialState(
            previous === undefined
              ? { plannedModel: spec.model }
              : nextSessionOptions(previous as unknown as ClaudeParseState, spec.model),
          ) as unknown as ParseState,
        encode,
        result: (state, exit) => claudeResult(state as unknown as ClaudeParseState, exit),
        sessionFacts: (state) => claudeSessionFacts(state as unknown as ClaudeParseState),
      };
      const runtimeDir = join(repo.root, "rt");
      const tmpRoot = join(repo.root, "tmp");
      // The run temp directory sweeps (DIPO-102), as the daemon wires them.
      const atHostStart: boolean[] = [];
      const ownerAtHostStart: (string | null)[] = [];
      const shortRunAtHostStart: (string | null)[] = [];
      const sweeps: Promise<unknown>[] = [];
      const tempDirs =
        options.tempDirs === true
          ? new RunTempDirs({ tmpRoot, database: () => loaded().state, probe: async () => null })
          : null;
      const sweep = (): void => {
        if (tempDirs !== null) sweeps.push(tempDirs.sweep("ended"));
      };
      const hosts: Running["hosts"] = [];
      // Each run's stand-in box: a checkout of its branch the test makes (DIPO-240, DIPO-349).
      const worktrees = new Map<string, string>();
      const standInBox = async (branch: string): Promise<string> => {
        const dir = join(repo.root, "boxes", branch.replaceAll("/", "_"));
        if (!existsSync(dir)) {
          mkdirSync(join(repo.root, "boxes"), { recursive: true });
          const added = await repo.run(["git", "worktree", "add", "--quiet", dir, branch]);
          if (added.exitCode !== 0) throw new Error(`the stand-in box failed: ${added.stderr}`);
        }
        return dir;
      };
      const hostStarter: HostStarter = {
        start: async (office, run) => {
          const runDir = runDirectory(run.officeDir, run.runId);
          const recording =
            options.recordings?.[hosts.length] ?? options.recording ?? "success-single";
          const eventFile = join(runDir, EVENTS_FILE);
          atHostStart.push(existsSync(runTempDir(tmpRoot, run.runId)));
          ownerAtHostStart.push(readRunTempOwner(runTempDir(tmpRoot, run.runId)));
          shortRunAtHostStart.push(readShortTempRun(shortTempDir(tmpRoot, run.runId)));
          hosts.push({
            runId: run.runId,
            agentId: run.agentId,
            plan: run.plan,
            sizeBefore: existsSync(eventFile) ? statSync(eventFile).size : 0,
          });
          const branch = findRun(office, run.runId as RunId)?.branch ?? null;
          if (branch !== null && options.finisher !== undefined) {
            const box = await standInBox(branch);
            worktrees.set(run.runId, box);
            await options.finisher.beforeWorker?.(box);
          }
          const socketPath = hostSocketPath(runtimeDir, run.runId);
          const host: LaunchedHost = {
            pid: 4242,
            startTimeMs: 0,
            runId: run.runId,
            agentId: run.agentId,
            socketPath,
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, EVENTS_FILE),
            launchDeadline: loaded().clock.now() + HOST_LAUNCH_DEADLINE_MS,
          };
          if (options.host === "replay") {
            // The DIPO-44 host in this process, its worker a FakeProcess replaying the recording.
            ensurePrivateDir(runDir);
            ensurePrivateDir(join(runtimeDir, HOSTS_DIR));
            writeFileSync(
              join(runDir, LAUNCH_FILE),
              JSON.stringify({
                version: 1,
                run: run.runId,
                agent: run.agentId,
                socket: socketPath,
                deadline: systemClock.now() + 3_600_000,
                plan: run.plan,
              }),
              { mode: 0o600 },
            );
            const replayClock = new ManualClock();
            const started = WorkerHost.start({
              runId: run.runId,
              runDir,
              clock: replayClock,
              // The plugin check (DIPO-108) reads plugin names, which recordings redact; the skills
              // check (DIPO-130) refuses the bundled skills that recordings made before the plan
              // passed --disable-slash-commands list.
              spawn: fakeSpawn(
                withBuiltinPlugins(
                  withoutSkills(
                    typeof recording === "string" ? loadRecording(recording) : recording,
                  ),
                ),
                replayClock,
              ).spawn,
              killGroup: () => undefined,
              pid: 4242,
            });
            await started.done;
          }
          recordWorkerHost(office, host, loaded().clock, {
            ...(run.processedOffset === undefined ? {} : { processedOffset: run.processedOffset }),
            ...(run.record === undefined ? {} : { record: run.record }),
          });
          return host;
        },
      };
      const sent: HostOp[][] = [];
      // The replayed worker has exited by the time ingestion starts, so the steering records the
      // ops and reports the host gone, as a real one that exited would.
      const steering: RunSteering = {
        send: async (_office, _run, ops) => {
          sent.push([...ops]);
          return { ok: false, reason: "the worker host has exited" };
        },
      };
      const finisherOptions = options.finisher;
      const finisher =
        finisherOptions === undefined
          ? undefined
          : new VerifyCommit({
              get clock() {
                return loaded().clock;
              },
              story: gitStoryOps({
                git: (office) => engineGit.forOffice(office),
                stories: backlogStoryStore(CLI(repo)),
              }),
              profile: () => finisherOptions.profile,
              // Every run is a box run (DIPO-240); here the box is the stand-in checkout: its last
              // part is what the worker wrote there outside `backlog/`, committed on top of the
              // branch's tip as dipo commits a part.
              parts: {
                isBoxRun: () => true,
                finishLast: async (runId, message, finish) => {
                  const worktree = worktrees.get(runId);
                  if (worktree === undefined) throw new Error(`no stand-in box for ${runId}`);
                  await repo.run(["git", "read-tree", "HEAD"], worktree);
                  await repo.run(["git", "add", "--all", "--", ".", ":(exclude)backlog"], worktree);
                  const staged = await repo.run(["git", "diff", "--cached", "--quiet"], worktree);
                  if (staged.exitCode !== 0) {
                    await repo.run(
                      ["git", "commit", "--quiet", "-m", message, "-m", PART_BODY],
                      worktree,
                    );
                  }
                  const tipOf = async () =>
                    (await repo.run(["git", "rev-parse", "HEAD"], worktree)).stdout.trim();
                  const tip = await tipOf();
                  const result = await finish({ tip, branchTip: tipOf });
                  return { outcome: { kind: "empty" }, finished: { result } };
                },
              },
            });
      // The clock and ids of the office setup, which is built after this wiring.
      const officeClock: Clock = {
        now: () => loaded().clock.now(),
        setTimeout: (callback, delayMs) => loaded().clock.setTimeout(callback, delayMs),
        clearTimeout: (handle) => loaded().clock.clearTimeout(handle),
      };
      const capsOverride = options.control?.caps ?? {};
      // Worker outcomes and the run's next session (DIPO-51), on the same replay hosts.
      const starts: Running["starts"] = [];
      const composed = composeRuns({
        stories: backlogLayout,
        clock: officeClock,
        ids: { next: (prefix: IdPrefix) => loaded().ids.next(prefix) },
        offices,
        worker,
        steering,
        hosts: hostStarter,
        git: (office) => engineGit.forOffice(office),
        base,
        runtimeDir,
        tmpRoot,
        ...(tempDirs === null ? {} : { tempOwner: () => tempDirs.owner() }),
        release: (office, claim, reason) => claims.releaseUnstarted(office, claim, reason),
        // Each review session's box is a stand-in: the replayed reviewer needs none (0002).
        reviewBoxes: stubReviewBoxes(),
        ...(tempDirs === null ? {} : { afterExit: sweep }),
        ingest: tempDirs === null ? {} : { onEnded: () => sweep() },
        ...(options.control === undefined
          ? {}
          : {
              control: {
                writer: gitParkWriter({
                  git: (office) => engineGit.forOffice(office),
                  stories: backlogStoryStore(CLI(repo)),
                }),
                ...(finisher === undefined ? {} : { finisher }),
              },
            }),
        tracker: (control) => ({
          track: (office, run) => {
            const caps = { ...run.caps, ...capsOverride };
            // Run control counts the run's start snapshot (DIPO-143), so the override goes there.
            if (Object.keys(capsOverride).length > 0) {
              loaded()
                .manager.get(office)
                ?.run(
                  `update runs set budget_limit = $budget, max_turns = $turns,
                     max_minutes = $minutes where office_id = $office_id and run_id = $run`,
                  {
                    budget: caps.budgetTokens,
                    turns: caps.maxTurns,
                    minutes: caps.maxMinutes,
                    run: run.runId,
                  },
                );
            }
            control.track(office, { ...run, caps });
          },
        }),
        resumeIngest: (officeIngest) => ({
          start: (office, host, target) => {
            const row = office.get<{ processed_offset: number }>(
              `select processed_offset from worker_hosts
                where office_id = $office_id and run_id = $run and agent_id = $agent`,
              { run: host.runId, agent: host.agentId },
            );
            starts.push({ agent: host.agentId, processedOffset: row?.processed_offset ?? -1 });
            officeIngest.start(office, host, target);
          },
        }),
        ...(options.outcomes === true
          ? {
              outcomes: {
                holds,
                holdsWork: storyHoldsWork(
                  gitStoryOps({
                    git: (office) => engineGit.forOffice(office),
                    stories: backlogStoryStore(CLI(repo)),
                  }),
                ),
                caps: (office: OfficeId, run: StoredRun) => {
                  if (
                    (options.startsPaused !== true && options.resumeParks !== true) ||
                    run.tier === null
                  ) {
                    return null;
                  }
                  const tier = loaded().manager.config(office)?.tiers[run.tier as "S" | "M" | "L"];
                  return tier === undefined ? null : capsOf(tier);
                },
                ...(options.resumeParks === true
                  ? {
                      unpark: gitUnparkWriter({
                        git: (office) => engineGit.forOffice(office),
                        stories: backlogStoryStore(CLI(repo)),
                      }),
                    }
                  : {}),
              },
            }
          : {}),
        ...(options.startsPaused === true
          ? { startsPaused: { holds, adapter: "claude-cli" } }
          : {}),
      });
      const { ingest, control, outcomes, resumption, startsPaused, launcher } = composed;
      // `work.run` refuses while the office's starts are paused: a plan limit, or the adapter holds.
      const paused =
        startsPaused ??
        new StartsPaused({
          clock: new ManualClock(),
          offices: {
            get: (office) => loaded().manager.get(office),
            config: (office) => loaded().manager.config(office),
          },
          holds,
          adapter: "claude-cli",
        });
      const workRun = new WorkRun({
        offices: {
          get: (office) => loaded().manager.get(office),
          config: (office) => {
            // The recordings were captured on haiku. A replayed session must start the model its
            // run planned (0008), so these replays keep tier S on haiku.
            const config = loaded().manager.config(office);
            if (config === undefined) return config;
            return {
              ...config,
              tiers: { ...config.tiers, S: { ...config.tiers.S, model: "haiku" } },
            };
          },
          configHash: (office) => loaded().manager.configHash(office),
          configBlocksRuns: (office) => loaded().manager.configBlocksRuns(office),
        },
        base,
        stories: index,
        profiles: { ensureFreshProfile: async () => undefined, verifyResolved: () => null },
        statuses: async (office) => {
          const git = engineGit.forOffice(office);
          if (git === undefined) throw new Error("no git");
          return officeStatusesReady(git);
        },
        startsPaused: (office) => paused.state(office),
        claims,
        gates,
        lane: (office) => lane.planning(office),
        launcher,
      });
      const s = await officeSetup(repo.root, {
        features: [
          engineGit.feature,
          claims.feature,
          lane.feature,
          index.feature,
          gates.feature,
          workRun.feature,
          ...(control === null
            ? []
            : [
                control.feature,
                // `story.park` (0020): the planning lane parks a story with no run, run control one
                // with a run.
                new StoryPlanning({
                  stories: backlogLayout,
                  lane: (office) => lane.planning(office),
                  git: (office) => engineGit.forOffice(office),
                  host: { closePr: async () => undefined },
                  implemented: () => true,
                  probe: systemProcessProbe(currentPlatform()),
                  signal: () => false,
                  parkRun: (ctx, args) => control.parkByMaintainer(ctx, args),
                }).feature,
              ]),
        ],
      });
      setup = s;
      try {
        const { office: officeId } = resultOf<{ office: OfficeId }>(
          await send(s, "office.open", { path: repo.dir }),
        );
        const access = await s.manager.load(officeId);
        if (!access.ok) throw new Error(`${access.error.code}: ${access.error.message}`);
        await fn({
          repo,
          workRun,
          s,
          officeId,
          office: access.office,
          holds,
          hosts,
          ingest,
          engineGit,
          control,
          sent,
          outcomes,
          resumption,
          starts,
          startsPaused,
          tmpRoot,
          tempDirs:
            tempDirs === null
              ? null
              : {
                  settled: async () => {
                    while (sweeps.length > 0) await Promise.all(sweeps.splice(0));
                  },
                  atHostStart,
                  ownerAtHostStart,
                  shortRunAtHostStart,
                  owner: () => tempDirs.owner(),
                },
        });
      } finally {
        startsPaused?.close();
        control?.close();
        ingest.close();
        index.stop();
        s.state.close();
      }
    },
    { fixture: BACKLOG_FIXTURE },
  );
}
