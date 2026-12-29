// The office-level shapes the Mac app reads through the CLI's `--json` (0030,
// `docs/design/dipo-v3/cli-json.md`): the desk's asks and its three lanes, the pulse, the board, the
// briefing, insights and the plan, each computed by the engine, and the CLI-built answers of
// `dipo offices` and `dipo doctor`. These schemas are the source of truth for that JSON; every
// time is epoch milliseconds, money is US dollars, and a value dipo does not record is null.

import { z } from "zod";

import { defineRead } from "./definition";
import { OfficeId, StoryId } from "./ids";
import { DeskAction, DeskItemFields } from "./office";

const Count = z.int().nonnegative();
const Ms = z.int().nonnegative();
const Money = z.number().nonnegative();
const OfficeArgs = z.object({ office: OfficeId });

/** How the app colours a value; it always shows the text too. */
export const AppTone = z.enum(["ok", "warn", "bad", "dim", "plain"]);
export type AppTone = z.infer<typeof AppTone>;

/**
 * Where the typed text of an action goes: after a flag, at the end, or nowhere; `required` when the
 * command refuses to run without it.
 */
export const AppText = z
  .union([
    z.object({ flag: z.enum(["--note", "--text"]), required: z.literal(true).optional() }),
    z.object({ position: z.literal("end"), required: z.literal(true).optional() }),
  ])
  .nullable();
export type AppText = z.infer<typeof AppText>;

/**
 * A value the maintainer picks before an action runs: the app appends `flag` and the chosen
 * option's `value`, such as a top-up's `--budget +50%`.
 */
export const AppChoice = z.object({
  flag: z.string().min(1),
  options: z
    .array(z.object({ label: z.string(), detail: z.string(), value: z.string().min(1) }))
    .min(1),
});
export type AppChoice = z.infer<typeof AppChoice>;

/**
 * One action the app offers: its key, label and whole argv (`--office` and, where the CLI would ask,
 * `--yes` included). `confirm` marks an action whose command asks first, so the app shows its own
 * confirm sheet. The app appends nothing but the typed text.
 */
export const AppAction = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  primary: z.boolean(),
  argv: z.array(z.string()).min(1),
  text: AppText,
  choice: AppChoice.optional(),
  confirm: z.literal(true).optional(),
});
export type AppAction = z.infer<typeof AppAction>;

export const AppRow = z.object({ label: z.string(), text: z.string(), tone: AppTone });
export type AppRow = z.infer<typeof AppRow>;

export const AppCell = z.object({ text: z.string(), tone: AppTone }).nullable();
export type AppCell = z.infer<typeof AppCell>;

/** The action a rule recommends, and the rule; absent where no rule makes one. */
export const AppRecommended = z.object({ key: z.string().min(1), rule: z.string() }).nullable();
export type AppRecommended = z.infer<typeof AppRecommended>;

// The Desk's three lanes (spec 6.2): what holds up work, what is ready to judge, and what waits for
// a moment.
export const DeskLane = z.enum(["blocks", "ready", "later"]);
export type DeskLane = z.infer<typeof DeskLane>;

/** A desk action with the app's fields; `command` and `cli` stay as `office.desk` has them. */
export const AppDeskAction = DeskAction.extend(AppAction.shape);
export type AppDeskAction = z.infer<typeof AppDeskAction>;

/**
 * A desk item as `dipo desk --json` prints it: the `office.desk` item with its stable `itemKey`
 * (`deskItemKey`), its lane, `sinceMs`, the ask and why in one line each, its rows, the options of
 * an answer, the action a rule recommends (never on a gate that waits for the maintainer to read
 * decision wording or a protected path) and the app's fields on each action.
 */
export const AppDeskItem = DeskItemFields.extend({
  fullDetail: z.string(),
  actions: z.array(AppDeskAction),
  itemKey: z.string().min(1),
  lane: DeskLane,
  laneText: z.string(),
  sinceMs: Ms,
  ask: z.string(),
  why: z.string(),
  rows: z.array(AppRow),
  options: z.array(z.object({ label: z.string(), detail: z.string() })),
  recommended: AppRecommended,
});
export type AppDeskItem = z.infer<typeof AppDeskItem>;

/** The later lane in one line for the pulse: how many items and the folded line ("" for none). */
export const PulseLater = z.object({ count: Count, text: z.string() });
export type PulseLater = z.infer<typeof PulseLater>;

/** The later lane folded: how many items, by kind of thing. */
export const DeskLater = z.object({ count: Count, kinds: z.record(z.string(), Count) });
export type DeskLater = z.infer<typeof DeskLater>;

// The desk with its lanes (spec 7, the attention view): `forYou` is the one count of what waits on
// the maintainer, the items of the blocks and ready lanes; `items` are in the engine's desk order.
// Changes nothing [`desk --json`].
export const officeAttention = defineRead({
  name: "office.attention",
  args: OfficeArgs,
  result: z.object({ at: Ms, forYou: Count, later: DeskLater, items: z.array(AppDeskItem) }),
});

/** The office's starts paused: its reason and when it lifts by itself (null: only a check or you). */
export const AppPaused = z.object({ reason: z.string(), until: Ms.nullable() }).nullable();
export type AppPaused = z.infer<typeof AppPaused>;

// The pulse (spec 6.1): the office's one line. `held` stays null until held-for-you is built;
// `spendToday` is the office's estimated cost of the UTC day, null when no run reported a cost.
// Changes nothing [`pulse`].
export const officePulse = defineRead({
  name: "office.pulse",
  args: OfficeArgs,
  result: z.object({
    at: Ms,
    office: z.string(),
    forYou: Count,
    running: Count,
    held: z.null(),
    paused: AppPaused,
    spendToday: Money.nullable(),
    calm: z.string(),
    later: PulseLater,
  }),
});

/** The daemon as `dipo pulse` reports it: 0005's states, or stopped and unresponsive. */
export const PulseDaemon = z.enum([
  "starting",
  "recovering",
  "running",
  "draining",
  "stopped",
  "unresponsive",
]);
export type PulseDaemon = z.infer<typeof PulseDaemon>;

/**
 * What `dipo pulse --json` prints: the read with the daemon's state. While the daemon is stopped or
 * unresponsive nothing is counted: the counts and spend are null and `office` is the id asked for.
 */
export const PulseOutput = z.object({
  at: Ms,
  office: z.string(),
  daemon: PulseDaemon,
  forYou: Count.nullable(),
  running: Count.nullable(),
  held: z.null(),
  paused: AppPaused,
  spendToday: Money.nullable(),
  calm: z.string(),
  later: PulseLater.nullable(),
});
export type PulseOutput = z.infer<typeof PulseOutput>;

// Today's spend (DIPO-311's usage meter, the same numbers as each office summary's `dayUsage`): each
// listed office's estimated cost of the UTC day and the total over all offices, null where no run
// reported a cost. Changes nothing [`offices`].
export const usageToday = defineRead({
  name: "usage.today",
  args: z.object({}),
  result: z.object({
    at: Ms,
    spendToday: Money.nullable(),
    offices: z.array(z.object({ office: OfficeId, spendToday: Money.nullable() })),
  }),
});

/**
 * What `dipo offices --json` prints: each office's counts from its pulse (null when its pulse cannot
 * be read, such as an office that is not loaded) and the total spend from `usage.today`.
 */
export const OfficesOutput = z.object({
  at: Ms,
  spendTodayAll: Money.nullable(),
  offices: z.array(
    z.object({
      id: OfficeId,
      name: z.string(),
      path: z.string(),
      forYou: Count.nullable(),
      running: Count.nullable(),
      spendToday: Money.nullable(),
    }),
  ),
});
export type OfficesOutput = z.infer<typeof OfficesOutput>;

// Who or what a row on the board waits on (spec 6.4).
export const BoardWho = z.enum([
  "you",
  "ci",
  "reviewer",
  "slot",
  "main",
  "budget",
  "backlog-pr",
  "dependency",
  "nothing",
]);
export type BoardWho = z.infer<typeof BoardWho>;

export const BoardInFlight = z.object({
  story: StoryId,
  title: z.string(),
  cells: z.object({ build: AppCell, review: AppCell, ci: AppCell, merge: AppCell }),
  waitingOn: z.object({ who: BoardWho, text: z.string(), tone: AppTone }),
});
export type BoardInFlight = z.infer<typeof BoardInFlight>;

export const BoardReady = z.object({
  story: StoryId,
  title: z.string(),
  state: z.enum(["next", "ready", "waits"]),
  reason: z.string(),
  // The stories it waits on, for a story in state `waits`.
  after: z.array(StoryId).nullable(),
  actions: z.array(AppAction),
});
export type BoardReady = z.infer<typeof BoardReady>;

export const BoardNotReady = z.object({
  story: StoryId,
  title: z.string(),
  state: z.enum(["gate", "refined"]),
  reason: z.string(),
  actions: z.array(AppAction),
});
export type BoardNotReady = z.infer<typeof BoardNotReady>;

// The board (spec 6.4): the stories in flight with a cell per stage and what each waits on, the
// Ready stories in next-up order with why the first is next, and the Refined stories with the gate
// rule they fail. `slots.total` is null without a valid configuration. Changes nothing [`board`].
export const officeBoard = defineRead({
  name: "office.board",
  args: OfficeArgs,
  result: z.object({
    at: Ms,
    // `free`: the slots no story holds; null without a valid configuration.
    slots: z.object({ used: Count, total: Count.nullable(), free: Count.nullable() }),
    held: z.null(),
    paused: AppPaused,
    inFlight: z.array(BoardInFlight),
    ready: z.array(BoardReady),
    notReady: z.array(BoardNotReady),
  }),
});

// The briefing (spec 6.11): what happened since a time the client passes, from the stored facts,
// and the asks that wait, grouped, with the order a rule suggests (`order` indexes `groups`).
// Changes nothing [`briefing`].
export const officeBriefing = defineRead({
  name: "office.briefing",
  args: z.object({ office: OfficeId, since: Ms }),
  result: z.object({
    at: Ms,
    since: Ms,
    merged: z.array(z.object({ story: StoryId, title: z.string(), by: z.enum(["rule", "you"]) })),
    stopped: z.array(
      z.object({ story: StoryId, cause: z.string(), resolved: z.string().nullable() }),
    ),
    byRule: z.array(z.string()),
    spent: Money.nullable(),
    groups: z.array(
      z.object({ title: z.string(), detail: z.string(), count: Count, kind: z.string() }),
    ),
    order: z.array(Count),
    orderReason: z.string(),
  }),
});

/** The time a story spent in each stage; null where dipo recorded no start or end for it. */
export const StageMs = z.object({
  ready: Ms.nullable(),
  build: Ms.nullable(),
  review: Ms.nullable(),
  ci: Ms.nullable(),
  merge: Ms.nullable(),
});
export type StageMs = z.infer<typeof StageMs>;

// Insights (spec 6.10): over the last `days` days, the stage times of each merged story, how many
// review rounds the stories took, the park reasons of the stopped runs and findings built by code.
// Changes nothing [`insights`].
export const officeInsights = defineRead({
  name: "office.insights",
  args: z.object({ office: OfficeId, days: z.int().positive().optional() }),
  result: z.object({
    at: Ms,
    days: z.int().positive(),
    stages: z.array(z.object({ story: StoryId, ms: StageMs })),
    rounds: z.array(z.object({ label: z.string(), count: Count })),
    patterns: z.array(z.object({ name: z.string(), count: Count })),
    findings: z.array(z.object({ text: z.string() })),
  }),
});

// The plan (spec 6.9 and 6.22): each milestone with what is done, in flight and left and the stories
// that wait with what they wait on; each role with its recent outcomes; the lines of the office's
// `.dipo/memory.md`. Changes nothing [`plan`].
export const officePlan = defineRead({
  name: "office.plan",
  args: OfficeArgs,
  result: z.object({
    at: Ms,
    milestones: z.array(
      z.object({
        id: z.string().nullable(),
        title: z.string(),
        done: Count,
        inFlight: Count,
        left: Count,
        blockedBy: z.array(z.string()),
      }),
    ),
    roles: z.array(z.object({ name: z.string(), purpose: z.string(), done: Count, parked: Count })),
    rules: z.array(z.object({ text: z.string() })),
  }),
});

export const DoctorState = z.enum(["ok", "warn", "down"]);
export type DoctorState = z.infer<typeof DoctorState>;

export const DoctorPart = z.object({
  name: z.enum(["daemon", "offices", "boxes", "machine", "outside"]),
  state: DoctorState,
  word: z.string(),
  text: z.string(),
  fix: AppAction.nullable(),
});
export type DoctorPart = z.infer<typeof DoctorPart>;

/** What `dipo doctor --json` prints: five parts and the worst state among them. */
export const DoctorOutput = z.object({
  at: Ms,
  worst: DoctorState,
  parts: z.array(DoctorPart),
});
export type DoctorOutput = z.infer<typeof DoctorOutput>;

/** The error object a new `--json` command prints on stdout when it fails. */
export const AppError = z.object({
  error: z.object({ code: z.string().min(1), message: z.string() }),
});
export type AppError = z.infer<typeof AppError>;

export const appOfficeReads = [
  officeAttention,
  officePulse,
  officeBoard,
  officeBriefing,
  officeInsights,
  officePlan,
  usageToday,
] as const;

export type AttentionResult = z.output<typeof officeAttention.result>;
export type PulseResult = z.output<typeof officePulse.result>;
export type BoardResult = z.output<typeof officeBoard.result>;
export type BriefingResult = z.output<typeof officeBriefing.result>;
export type InsightsResult = z.output<typeof officeInsights.result>;
export type PlanResult = z.output<typeof officePlan.result>;
