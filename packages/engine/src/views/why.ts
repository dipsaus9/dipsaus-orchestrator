// The digest behind the chat's `why` tool (0025, DIPO-587) and `dipo why` (0030): why a story does
// not run, in one call. It starts with the story's one diagnosis (`diagnosis.ts`): the first rule
// of a fixed table of causes that matches, with its evidence, the run's pattern, what was tried
// and a recommendation where a rule makes one; `story.why` returns that diagnosis as data. Then
// one line per cause with its source and as of when, in the Desk's order. Both are built from one
// gathering of the story's facts (`diagnosis-facts.ts`), so the diagnosis and the lines under it
// can never disagree. The verdict's reason is the Desk's own (its items, from `sources.desk`), so
// the chat and the room cannot disagree either. A cause that does not apply is not printed; a read
// that fails prints `unknown: <read> failed` and is never guessed; the digest holds at most
// `WHY_LINES_MAX` lines. Text in it comes from stories, runs and the maintainer: a reader quotes it
// as data.

import type {
  BackgroundItem,
  DeskItem,
  Diagnosis,
  OfficeSummary,
  StoryKey,
  StoryView,
} from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import type { LiveJournalEntry } from "../records/backlog-pr-reads";
import { resolveStoryRef } from "../records/story-keys";
import { type DiagnosisFacts, diagnose, diagnosisLines } from "./diagnosis";
import { diagnosisFactsOf } from "./diagnosis-facts";
import { activeStoryViews } from "./story";

/** The most lines a digest has (0025). */
export const WHY_LINES_MAX = 40;

/** What the digest reads besides the office's rows; a read that is absent or throws shows as unknown. */
export interface WhySources {
  readonly now: number;
  readonly desk?: () => readonly DeskItem[];
  readonly summary?: () => OfficeSummary | undefined;
  readonly background?: () => readonly BackgroundItem[] | undefined;
  /** The lane's journal entries that wait or failed, of a story's key; read only inside `backlog/` (0010). */
  readonly journal?: (key: StoryKey) => readonly LiveJournalEntry[];
  /** What a confirmed fix of the chat waits for or why it did not start, of a story's key (0026). */
  readonly fixStart?: (key: StoryKey) => string | undefined;
}

/** The digest of `story`: its lines, or null when the office has no such story. */
export interface Why {
  readonly story: string;
  readonly lines: readonly string[];
  /** The story's one diagnosis; null when its state could not be read. */
  readonly diagnosis: Diagnosis | null;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** Pure: one cause as a line with its source and as of when. */
const cause = (name: string, text: string, source: string, at: number): string =>
  `${name}: ${text} (source: ${source}; as of ${iso(at)})`;

type Cause = (f: DiagnosisFacts) => string[];

const unknown = (f: DiagnosisFacts, source: string): string[] =>
  f.failed.includes(source) ? [`unknown: ${source} failed`] : [];

/** 1. The verdict: state and column, with the Desk's reason for the story. */
const verdict: Cause = (f) => {
  const head = `${f.lifecycle}${f.tier === null ? "" : `, tier ${f.tier}`}, column ${f.column}`;
  if (f.desk === null) return [`verdict: ${head}`, "unknown: the desk failed"];
  if (f.desk.length === 0) {
    const park = f.park === null ? "" : `; parked: ${f.park.reason}: ${f.park.detail}`;
    return [
      cause(
        "verdict",
        `${head}${park}; the Desk shows nothing for it`,
        "the story and the desk",
        f.now,
      ),
    ];
  }
  return f.desk.map((item) =>
    cause(
      "verdict",
      `${head}; Desk reason (${item.kind}${item.story === f.story ? "" : `, on ${item.story ?? "the office"}, blocks this story`}): ${item.detail}`,
      "the story and the desk",
      f.now,
    ),
  );
};

/** 2. The Ready gate's last result with its messages and the hash it was for. */
const readyGate: Cause = (f) => {
  if (f.lifecycle !== "Draft" && f.lifecycle !== "Refined") return [];
  if (f.gate === null)
    return [cause("Ready gate", "no decision yet", "the gate's decisions", f.now)];
  const changed = f.gate.stale ? "; the story changed since" : "";
  return [
    cause(
      "Ready gate",
      `${f.gate.passed ? "passed" : `failed: ${f.gate.failures.join("; ")}`} for hash ${(f.gate.hash ?? "none").slice(0, 12)}${changed}`,
      `the gate decision (${f.gate.kind})`,
      f.gate.at,
    ),
  ];
};

/** 3. The chain: each dependency and its state, and the first one not Done. */
const chain: Cause = (f) => {
  if (f.waitingOn.length === 0) return [];
  const first = f.waitingOn.find((d) => d.lifecycle !== "Done");
  return [
    cause(
      "chain",
      `waits on ${f.waitingOn.map((d) => `${d.story} (${d.lifecycle})`).join(", ")}${first === undefined ? "" : `; the first not Done is ${first.story}`}`,
      "the backlog mirror",
      f.now,
    ),
  ];
};

/** 4a. The blocks a failed structural check left: a merged PR's, and an open PR's that touches the story. */
const prBlocks: Cause = (f) => [
  ...(f.prBlock === null
    ? []
    : [
        cause(
          "backlog PR block",
          `blocked by ${f.prBlock}`,
          "the structural check's record",
          f.now,
        ),
      ]),
  ...f.openPrFailures.map((pr) =>
    cause(
      "backlog PR check",
      `open PR #${pr.number} fails its check: ${pr.text}`,
      "the structural check's record",
      pr.at,
    ),
  ),
];

/** 4b. The lane journal entries that name the story and wait or failed. */
const laneJournal: Cause = (f) => [
  ...unknown(f, "the lane journal"),
  ...f.laneWaits.map((entry) => cause("lane journal", entry.text, "the backlog journal", entry.at)),
];

/** 5. The claims: a running story that holds a path this one needs. */
const claims: Cause = (f) =>
  f.collisions.map((c) => {
    const more = c.paths.length > 5 ? ` and ${c.paths.length - 5} more` : "";
    return cause(
      "claims",
      `${c.story} runs and holds ${c.paths.slice(0, 5).join(", ")}${more}`,
      "the files the runs recorded",
      f.now,
    );
  });

/** 6. The run slots, and whether next up waits for the maintainer's confirm. */
const slots: Cause = (f) => {
  if (f.lifecycle !== "Ready" && f.nextUp === null) return [];
  return [
    ...(f.slots === null
      ? unknown(f, "the run slots")
      : [
          cause(
            "run slots",
            `${f.slots.used} used${f.slots.total === null ? "" : ` of ${f.slots.total}`}`,
            "the office's summary",
            f.now,
          ),
        ]),
    ...(f.desk === null
      ? ["unknown: next up failed"]
      : f.nextUp === null
        ? []
        : [
            cause(
              "next up",
              `offered and waits for the maintainer's confirm: ${f.nextUp}`,
              "the desk",
              f.now,
            ),
          ]),
  ];
};

/** 6b. A chat fix that waits for a slot, was refused or was cancelled (0026). */
const fixStart: Cause = (f) =>
  f.fixStart === null ? [] : [cause("fix start", f.fixStart, "the fix's start record", f.now)];

/** 7. The run: phase, health, budget, loops, review rounds, the open questions, an unclaimed host. */
const runCause: Cause = (f) => {
  const run = f.run;
  if (run === null) return [];
  const out: string[] = [];
  if (!run.active) {
    if (run.endedAt === null) return [];
    out.push(
      cause(
        "run",
        `${run.id} ended: ${run.endKind ?? "no end kind"}`,
        "the run's rows",
        run.endedAt,
      ),
    );
  } else {
    out.push(
      cause(
        "run",
        `${run.id} phase ${run.phase ?? "unknown"}, health ${run.health ?? "unknown"}; budget ${run.tokens} of ${run.tokenLimit} tokens; loop ${run.loops} of ${run.loopCap}; review round ${run.reviewRounds}, ${run.reviewRoundsFailed} failed`,
        "the run's rows",
        f.now,
      ),
    );
  }
  for (const question of f.questionsOpen) {
    out.push(cause("open question", question.text, "the run's questions", question.at));
  }
  for (const host of f.pendingHosts) {
    out.push(
      cause("host", `agent ${host.agent_id} was never claimed`, "the run's hosts", host.started_at),
    );
  }
  return out;
};

/** 8. The story PR's checks as stored on the background board. */
const storyPr: Cause = (f) => [
  ...unknown(f, "the story PR's checks"),
  ...(f.storyPr === null
    ? []
    : [cause("story PR", f.storyPr.line, "the background board", f.storyPr.at ?? f.now)]),
];

/** The causes in the Desk's order. */
const CAUSES: readonly Cause[] = [
  verdict,
  readyGate,
  chain,
  prBlocks,
  laneJournal,
  claims,
  slots,
  fixStart,
  runCause,
  storyPr,
];

/** Pure: the digest's lines of `facts`: the diagnosis first, then each cause, cut at `WHY_LINES_MAX`. */
export function whyLines(facts: DiagnosisFacts, diagnosis: Diagnosis): string[] {
  const lines = [...diagnosisLines(diagnosis), ...CAUSES.flatMap((build) => build(facts))];
  return lines.length > WHY_LINES_MAX
    ? [
        ...lines.slice(0, WHY_LINES_MAX - 1),
        `[cut: ${lines.length - (WHY_LINES_MAX - 1)} more lines]`,
      ]
    : lines;
}

/** The digest of `story`, or null when the office has no such story. */
export function whyOf(office: OfficeHandle, story: string, sources: WhySources): Why | null {
  const resolved = resolveStoryRef(office, story);
  if (!resolved.ok) return null;
  const { key } = resolved;
  let view: StoryView | undefined;
  try {
    view = activeStoryViews(office).find((candidate) => candidate.key === key);
  } catch {
    view = undefined;
  }
  if (view === undefined) {
    return { story: resolved.story, lines: ["unknown: the story's state failed"], diagnosis: null };
  }
  let facts: DiagnosisFacts;
  try {
    facts = diagnosisFactsOf(office, key, view, sources);
  } catch {
    return { story: resolved.story, lines: ["unknown: the story's facts failed"], diagnosis: null };
  }
  const diagnosis = diagnose(facts, sources.now);
  return { story: resolved.story, lines: whyLines(facts, diagnosis), diagnosis };
}
