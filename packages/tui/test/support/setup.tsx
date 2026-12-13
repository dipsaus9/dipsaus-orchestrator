// Mounts the TUI `App` over the fake session and the harness, for render tests.

import { OfficeStore } from "@dipsaus-orchestrator/client";
import { systemClock } from "@dipsaus-orchestrator/client/node";
import type {
  Clock,
  OfficeId,
  OfficeSnapshot,
  RequestId,
  TimerHandle,
} from "@dipsaus-orchestrator/contract";

import type { CommandOutcome, LossesOutcome } from "../../src/actions";
import { App, type RunOutcome, type StoryOutcome, type TuiActions } from "../../src/app";
import type { DiffOutcome } from "../../src/story-card";
import type { DeskOutcome } from "../../src/desk";
import type { PromptOutcome } from "../../src/detail";
import type { ChainOutcome, GateOutcome } from "../../src/chain";
import type { MilestonesOutcome } from "../../src/milestones";
import { memoryQueueView, type QueueViewStore } from "../../src/queue-view";
import type { DigestOutcome } from "../../src/digest";
import type { RetroOutcome } from "../../src/retro";
import type { HistoryOutcome, ThreadsOutcome } from "../../src/planning";
import type { MemoryOutcome } from "../../src/memory";
import type { RolesOutcome } from "../../src/roles";
import type { Display } from "../../src/options";
import type { RangeOutcome } from "../../src/output";
import { DEFAULT_VIEWER, memoryViewerStore, type ViewerStore } from "../../src/viewer";
import { FakeSession } from "./fake-session";
import { render, type RenderSize } from "./harness";

/** A clock the test moves by hand; the App and the store only read it. */
export class TestClock implements Clock {
  #now: number;

  constructor(start = Date.parse("2026-10-14T10:04:00.000Z")) {
    this.#now = start;
  }

  now(): number {
    return this.#now;
  }

  advance(ms: number): void {
    this.#now += ms;
  }

  /** Real timers: the event batching (100 ms) runs on them while `now` stays where the test put it. */
  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    return systemClock.setTimeout(callback, delayMs);
  }

  clearTimeout(handle: TimerHandle): void {
    systemClock.clearTimeout(handle);
  }
}

export interface MountOptions extends RenderSize {
  readonly display?: Display;
  /** The office opened at start; null starts in the switcher. */
  readonly office?: OfficeId | null;
  /** Bytes an output pane keeps while following; small values make scroll-back read sooner. */
  readonly outputTailBytes?: number;
  /** The TUI's own version, for the check against the daemon's. */
  readonly version?: string;
  /** Snapshots answered instead of the golden ones, by office (DIPO-81 board scenarios). */
  readonly snapshots?: ReadonlyMap<OfficeId, OfficeSnapshot>;
  /** What `office.chain` answers (DIPO-460); nothing waits by default. */
  readonly chain?: unknown;
  /** What `office.milestones` answers; the office's snapshot as the engine would group it by default. */
  readonly milestones?: unknown;
  /** Where the Queue's view is kept; shared by two mounts, the choice survives a restart. */
  readonly queueView?: QueueViewStore;
  /** What `story.gate` answers by story id; a story not listed passes with 28 rules. */
  readonly gates?: ReadonlyMap<string, unknown>;
  /** Stored output by `<run>:<source>`, there before the office opens (a session left open). */
  readonly output?: ReadonlyMap<string, string>;
  /** Whether the chat shows at the start; the rooms' own tests leave it off, the chat's turn it on. */
  readonly chat?: boolean;
  /** The test clock's start, an ISO time or milliseconds; 10:04 on 2026-10-14 by default. */
  readonly now?: string | number;
  /** The viewer's store, to restart the TUI over the same one; else one in memory. */
  readonly viewer?: ViewerStore;
  /** Mounts as run.tsx does: the App opens the office itself, behind the loading screen. */
  readonly openByApp?: boolean;
}

export async function mount(options: MountOptions = {}) {
  const session = new FakeSession();
  for (const [office, snapshot] of options.snapshots ?? [])
    session.nextSnapshots.set(office, snapshot);
  for (const [key, text] of options.output ?? []) session.output.set(key, text);
  if (options.chain !== undefined) session.chain = options.chain;
  if (options.milestones !== undefined) session.milestones = options.milestones;
  for (const [story, gate] of options.gates ?? []) session.gates.set(story, gate);
  const clock = new TestClock(
    typeof options.now === "string" ? Date.parse(options.now) : options.now,
  );
  const store = new OfficeStore({
    client: session,
    clock,
    clientInfo: { name: "test", version: "0" },
  });
  store.start();
  const office =
    options.office === undefined ? (store.state.offices[0]?.office ?? null) : options.office;
  if (office !== null && options.openByApp !== true) await store.open(office);
  let quits = 0;
  let requests = 0;
  const copied: string[] = [];
  const daemonRequests: string[] = [];
  const actions: TuiActions = {
    viewer: options.viewer ?? memoryViewerStore({ ...DEFAULT_VIEWER, chat: options.chat === true }),
    openPath: async (path) => {
      const outcome = await session.command({ name: "office.open" } as never, { path } as never);
      return outcome.ok
        ? { ok: true, value: (outcome.result as { office: OfficeId }).office }
        : { ok: false, message: `${outcome.error.code}: ${outcome.error.message}` };
    },
    setPrivacy: async (request) => {
      const outcome = await session.command(
        { name: "office.setPrivacy" } as never,
        { office: request.office, key: request.key, value: request.value } as never,
        { requestId: request.requestId, confirmed: true },
      );
      return outcome.ok
        ? { ok: true, value: null }
        : { ok: false, message: `${outcome.error.code}: ${outcome.error.message}` };
    },
    runStories: async (request) =>
      (await session.command(
        { name: "work.run" } as never,
        (request.stories === undefined ? {} : { stories: [...request.stories] }) as never,
        { office: request.office, requestId: request.requestId },
      )) as RunOutcome,
    readOutput: async (request) =>
      (await session.read(
        { name: "work.outputRange" } as never,
        {
          office: request.office,
          run: request.run,
          source: request.source,
          from: request.from,
          ...(request.to === undefined ? {} : { to: request.to }),
        } as never,
      )) as RangeOutcome,
    readPrompt: async (request) =>
      (await session.read(
        { name: "work.prompt" } as never,
        { office: request.office, run: request.run, agent: request.agent } as never,
      )) as PromptOutcome,
    readStory: async (request) =>
      (await session.read(
        { name: "story.detail" } as never,
        { office: request.office, story: request.story } as never,
      )) as StoryOutcome,
    readDiff: async (request) =>
      (await session.read(
        { name: "story.diff" } as never,
        { office: request.office, story: request.story } as never,
      )) as DiffOutcome,
    sendCommand: async (request) =>
      (await session.command({ name: request.command } as never, request.args as never, {
        office: request.office,
        requestId: request.requestId,
        confirmed: request.confirmed,
        ...(request.origin === undefined ? {} : { origin: request.origin }),
      })) as CommandOutcome,
    readLosses: async (request) =>
      (await session.read(
        { name: "story.losses" } as never,
        { office: request.office, story: request.story, command: request.command } as never,
      )) as LossesOutcome,
    readDesk: async (opened) =>
      (await session.read(
        { name: "office.desk" } as never,
        { office: opened } as never,
      )) as DeskOutcome,
    readChain: async (opened) =>
      (await session.read(
        { name: "office.chain" } as never,
        { office: opened } as never,
      )) as ChainOutcome,
    readMilestones: async (opened) =>
      (await session.read(
        { name: "office.milestones" } as never,
        { office: opened } as never,
      )) as MilestonesOutcome,
    queueView: options.queueView ?? memoryQueueView(),
    readGate: async (opened, story) =>
      (await session.read(
        { name: "story.gate" } as never,
        { office: opened, story } as never,
      )) as GateOutcome,
    readDigest: async (opened, since) =>
      (await session.read(
        { name: "office.digest" } as never,
        { office: opened, since } as never,
      )) as DigestOutcome,
    readRetro: async (opened, period) =>
      (await session.read(
        { name: "office.retro" } as never,
        { office: opened, period } as never,
      )) as RetroOutcome,
    readHistory: async (opened) =>
      (await session.read(
        { name: "chat.history" } as never,
        { office: opened } as never,
      )) as HistoryOutcome,
    readThreads: async (opened) =>
      (await session.read(
        { name: "chat.threads" } as never,
        { office: opened } as never,
      )) as ThreadsOutcome,
    readMemory: async (opened) =>
      (await session.read(
        { name: "office.memory" } as never,
        { office: opened } as never,
      )) as MemoryOutcome,
    readRoles: async (opened) =>
      (await session.read(
        { name: "office.roles" } as never,
        { office: opened } as never,
      )) as RolesOutcome,
    newRequestId: () => {
      requests += 1;
      return `01J9ZK5Q8W3V4X6Y7Z8A9B0R${String(requests).padStart(2, "0")}` as RequestId;
    },
    copy: async (text) => {
      copied.push(text);
      return "copied";
    },
    restartDaemon: async () => {
      daemonRequests.push("restart");
      return null;
    },
    openLog: async () => {
      daemonRequests.push("log");
      return null;
    },
    openUrl: async (url) => {
      daemonRequests.push(`open ${url}`);
      return null;
    },
  };
  const ui = render(
    <App
      store={store}
      clock={clock}
      display={options.display ?? { color: true, ascii: false }}
      actions={actions}
      onQuit={() => {
        quits += 1;
      }}
      startInSwitcher={office === null}
      {...(options.openByApp === true ? { open: { office } } : {})}
      {...(options.version === undefined ? {} : { version: options.version })}
      {...(options.outputTailBytes === undefined
        ? {}
        : { outputTailBytes: options.outputTailBytes })}
    />,
    options,
  );
  return {
    session,
    store,
    clock,
    ui,
    quits: () => quits,
    /** What `c` put on the clipboard, in order. */
    copied,
    /** The daemon screen keys sent: `restart`, `log`. */
    daemonRequests,
  };
}
