// The story side of the Mac app's reads (0030, docs/design/dipo-v3/cli-json.md): one story's page
// (`story.page`, printed by `dipo story <id> --json`), its one diagnosis (`story.why`, printed by
// `dipo why <id> --json`) and the log lines of its runs (`dipo daemon logs --story <id> --json`).
// The engine computes every value; the CLI prints the read's result as it is; the app draws it. A
// value dipo does not record is null, never guessed. Times are epoch milliseconds.

import { z } from "zod";

import { defineRead } from "./definition";
import { OfficeId, StoryId } from "./ids";
import { Lifecycle, StoryRefValue } from "./work";

const Count = z.int().nonnegative();
const EpochMs = z.int().nonnegative();

/** How the app colours a value; it always shows the text too. */
export const APP_TONES = ["ok", "warn", "bad", "dim", "plain"] as const;
export const AppTone = z.enum(APP_TONES);
export type AppTone = z.infer<typeof AppTone>;

/** A text with its tone. */
export const ToneText = z.object({ text: z.string(), tone: AppTone });
export type ToneText = z.infer<typeof ToneText>;

/**
 * Where an action's typed text goes: nowhere (null), after a flag, or at the end of `argv` as a
 * positional argument (`steer`). `required`: the command refuses to run without the text.
 */
export const AppActionText = z.union([
  z.null(),
  z.object({ flag: z.string().min(1), required: z.literal(true).optional() }),
  z.object({ position: z.literal("end"), required: z.literal(true).optional() }),
]);
export type AppActionText = z.infer<typeof AppActionText>;
/** The same schema under the name the office reads use. */
export const AppText = AppActionText;
export type AppText = AppActionText;

/**
 * A choice the maintainer makes before the action runs: the app appends `flag` and the chosen
 * option's `value` to `argv`. The engine builds the options, each with its effect in `detail`.
 */
export const AppActionChoice = z.object({
  flag: z.string().min(1),
  options: z
    .array(z.object({ label: z.string(), detail: z.string(), value: z.string().min(1) }))
    .min(1),
});
export type AppActionChoice = z.infer<typeof AppActionChoice>;
/** The same schema under the name the office reads use. */
export const AppChoice = AppActionChoice;
export type AppChoice = AppActionChoice;

/**
 * One action the app runs as `dipo <argv...>`, then the chosen `choice` (its flag and value), then
 * the typed text where `text` says: `argv` is whole, `--office` and `--yes` included where the
 * CLI would ask (`confirm` is true then).
 */
export const AppAction = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  primary: z.boolean(),
  argv: z.array(z.string()).min(1),
  text: AppActionText,
  choice: AppActionChoice.optional(),
  confirm: z.boolean().optional(),
});
export type AppAction = z.infer<typeof AppAction>;

/** The state a diagnosis is for. */
export const DIAGNOSIS_STATES = ["stopped", "not-starting", "running", "waiting", "done"] as const;
export const DiagnosisState = z.enum(DIAGNOSIS_STATES);
export type DiagnosisState = z.infer<typeof DiagnosisState>;

/** The shape of a run, named from its own numbers (spec 6.6). */
export const RUN_PATTERNS = [
  "stuck-alone",
  "underspecified",
  "retry-loop",
  "environment",
  "budget",
] as const;
export const RunPatternName = z.enum(RUN_PATTERNS);
export type RunPatternName = z.infer<typeof RunPatternName>;

/**
 * One diagnosis (spec 6.6): the first rule that matched in the engine's fixed table of causes, the
 * evidence it checked (every rule's check when none matched, `rule: "unknown"`), the run's pattern,
 * what was tried already, and a recommendation only where a rule makes one.
 */
export const Diagnosis = z.object({
  at: EpochMs,
  story: StoryId,
  state: DiagnosisState,
  cause: z.string(),
  rule: z.string().min(1),
  checked: z.array(z.string()),
  pattern: z.object({ name: RunPatternName, text: z.string() }).nullable(),
  tried: z.array(z.string()),
  recommended: z.object({ key: z.string().length(1), rule: z.string() }).nullable(),
  actions: z.array(AppAction),
});
export type Diagnosis = z.infer<typeof Diagnosis>;

export const TIMELINE_STEPS = ["filed", "ready", "build", "review", "ci", "merge"] as const;
export const TIMELINE_STATES = ["done", "now", "todo", "failed"] as const;

/** What proves a criterion: a review result, CI on the story PR, only the worker's report, or nothing. */
export const PROOF_KINDS = ["review", "ci", "worker", "none"] as const;

/** A steer's delivery as dipo records it; null for one whose delivery failed. */
export const STEER_STATES = ["pending", "sent", "read"] as const;

/** A count used against its cap; a cap the run has none of is null. */
const Used = z.object({ used: Count, cap: Count.nullable() });

export const StoryRounds = z.object({
  loops: Used,
  /** `note`: how the rounds went, in the engine's words ("1 blocked, then approved"); null before one. */
  reviewRounds: Used.extend({ failed: Count, note: z.string().nullable() }),
  /** Fix rounds: the messages dipo sent the worker, by the source of their first finding. */
  fixRounds: z.object({ count: Count, sources: z.record(z.string(), Count) }),
  /** `note`: where CI stands ("runs after review", "passed after 1 failed attempt"), or null. */
  ciAttempts: Used.extend({ note: z.string().nullable() }),
  budget: z.object({
    share: z.number().nonnegative(),
    tokens: Count,
    tokenLimit: Count,
    minutes: Count,
    minuteCap: Count.nullable(),
    turns: Count,
    turnCap: Count.nullable(),
  }),
});
export type StoryRounds = z.infer<typeof StoryRounds>;

/** One story's page (spec 6.5): everything dipo records about it, from filing to merge. */
export const StoryPage = z.object({
  at: EpochMs,
  story: StoryId,
  title: z.string(),
  tier: z.string().nullable(),
  milestone: z.string().nullable(),
  role: z.string().nullable(),
  lifecycle: Lifecycle,
  /** The text after `Story:`; null when the story's text could not be read or has none. */
  storyLine: z.string().nullable(),
  /** The description without the Story line and dipo's field block; null when it could not be read. */
  description: z.string().nullable(),
  now: ToneText,
  timeline: z.array(
    z.object({
      step: z.enum(TIMELINE_STEPS),
      state: z.enum(TIMELINE_STATES),
      at: EpochMs.nullable(),
      ref: z.string().nullable(),
    }),
  ),
  criteria: z.array(
    z.object({
      n: z.int().positive(),
      text: z.string().nullable(),
      proof: z.object({ kind: z.enum(PROOF_KINDS), text: z.string(), tone: AppTone }),
    }),
  ),
  /** The latest run's rounds against its caps; null before the story's first run. */
  rounds: StoryRounds.nullable(),
  steers: z.array(
    z.object({ at: EpochMs, text: z.string(), state: z.enum(STEER_STATES).nullable() }),
  ),
  history: z.array(z.object({ at: EpochMs, text: z.string(), actor: z.string() })),
  cost: z.array(
    z.object({ role: z.string(), usd: z.number().nonnegative().nullable(), tokens: Count }),
  ),
  /** The last lines of the active run's worker output; empty when no run is active. */
  live: z.array(z.object({ at: EpochMs, text: z.string() })),
  pr: z.object({ number: z.int().positive(), url: z.string(), state: z.string() }).nullable(),
  /** The diagnosis while the story is stopped or not starting; null otherwise. */
  diagnosis: Diagnosis.nullable(),
  actions: z.array(AppAction),
});
export type StoryPage = z.infer<typeof StoryPage>;

export const storyPage = defineRead({
  name: "story.page",
  args: z.object({ office: OfficeId, story: StoryRefValue }),
  result: StoryPage,
});

export const storyWhy = defineRead({
  name: "story.why",
  args: z.object({ office: OfficeId, story: StoryRefValue }),
  result: Diagnosis,
});

/**
 * What `dipo daemon logs --story <id> --json` prints. `runs` are the story's run ids the lines were
 * picked by, or null when the daemon could not name them (it was not running): the lines are then
 * the ones that name the story itself.
 */
export const StoryLogLines = z.object({
  at: EpochMs,
  story: z.string(),
  runs: z.array(z.string()).nullable(),
  lines: z.array(z.object({ at: EpochMs, level: z.string(), text: z.string() })),
});
export type StoryLogLines = z.infer<typeof StoryLogLines>;

export const appStoryReads = [storyPage, storyWhy] as const;
