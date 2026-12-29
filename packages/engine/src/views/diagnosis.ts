// One diagnosis per story (spec 6.6, 0030): why it stopped, why it does not start, or what it
// waits on, as the first rule that matches in a fixed table of causes. The table is ordered so a
// specific cause wins over a generic one: a failed setup before the park reason it caused, a cap
// that fired before the generic budget park, a question before the ambiguity it parks for. Each
// rule names the evidence it checked; when none matches the diagnosis says `unknown` and lists
// what every rule checked. The run's pattern is named from its own numbers, what was tried is
// listed from the parks and top-ups, and a recommendation is made only where a rule makes one: a
// third stop with the same cause recommends filing a dipo bug, never resuming first.
//
// The facts are gathered from the office's rows and the why digest's sources (`why.ts`), which
// prints this diagnosis first; `story.why` and `story.page` return it. The rules are pure.

import type {
  AppAction,
  DeskAction,
  Diagnosis,
  DiagnosisState,
  RunPatternName,
  StoryId,
} from "@dipsaus-orchestrator/contract";

/** The latest run of the story, as its numbers stand. */
export interface RunFacts {
  readonly id: string;
  readonly active: boolean;
  readonly phase: string | null;
  readonly health: string | null;
  /** How the run ended (done, parked, dropped), and when; null while it is open. */
  readonly endKind: string | null;
  readonly endedAt: number | null;
  readonly loops: number;
  readonly loopCap: number;
  readonly reviewRounds: number;
  readonly reviewRoundsFailed: number;
  readonly reviewRoundCap: number | null;
  readonly ciAttempts: number;
  readonly ciCap: number | null;
  readonly tokens: number;
  readonly tokenLimit: number;
  readonly turns: number;
  readonly turnCap: number | null;
  readonly minutes: number;
  readonly minuteCap: number | null;
  /** The questions the story's workers asked in this run. */
  readonly questions: number;
  readonly criteriaMet: number;
  readonly criteriaTotal: number;
  /** The first line of a setup failure in the session that stopped (or the open one). */
  readonly setupFailed: string | null;
  /** A worker host started in that session that no daemon claimed. */
  readonly hostPending: boolean;
  /** The watchdog saw the run's host lost in that session (uncleared, for an open run). */
  readonly hostLost: boolean;
  /** Feedback items of the run that repeat an earlier failure on a new head. */
  readonly repeatFailures: number;
}

/** One park of the story, oldest first; the open one has no `resolvedAt`. */
export interface ParkFact {
  readonly reason: string;
  readonly detail: string;
  readonly at: number;
  readonly resolvedAt: number | null;
}

/**
 * Everything the rules and the why digest's lines read (`diagnosis-facts.ts` gathers it once). A
 * list or value a source could not give is empty or null, and the source is named in `failed`.
 */
export interface DiagnosisFacts {
  readonly office: string;
  readonly story: StoryId;
  readonly lifecycle: string;
  readonly tier: string | null;
  readonly column: string;
  readonly now: number;
  /** The open park, if the story is parked. */
  readonly park: ParkFact | null;
  /** Every park of the story, oldest first, the open one included. */
  readonly parks: readonly ParkFact[];
  /** The run the stop belongs to (the open park's run), else the latest run. */
  readonly run: RunFacts | null;
  readonly openQuestion: { readonly id: string; readonly text: string } | null;
  /** The run's open questions, oldest first. */
  readonly questionsOpen: readonly { readonly text: string; readonly at: number }[];
  /** The run's worker hosts that no daemon claimed. */
  readonly pendingHosts: readonly { readonly agent_id: string; readonly started_at: number }[];
  /** The Desk's items for the story or that block it; null when the desk failed. */
  readonly desk:
    | readonly { readonly kind: string; readonly story: string | null; readonly detail: string }[]
    | null;
  /** The latest Ready gate decision; null without one. */
  readonly gate: {
    readonly kind: string;
    readonly passed: boolean;
    readonly failures: readonly string[];
    readonly hash: string | null;
    readonly stale: boolean;
    readonly at: number;
  } | null;
  /** Dependencies not Done, with their state. */
  readonly waitingOn: readonly { readonly story: string; readonly lifecycle: string }[];
  readonly prBlock: string | null;
  /** Open backlog PRs that touch the story and whose check failed. */
  readonly openPrFailures: readonly {
    readonly number: number;
    readonly text: string;
    readonly at: number;
  }[];
  /** The lane journal's entries of the story that wait or failed. */
  readonly laneWaits: readonly { readonly text: string; readonly at: number }[];
  readonly collisions: readonly { readonly story: string; readonly paths: readonly string[] }[];
  /** The office's starts paused, with the desk item's own actions (none for the box token's pause). */
  readonly startsPaused: {
    readonly detail: string;
    readonly actions: readonly DeskAction[];
  } | null;
  readonly nextUp: string | null;
  readonly slots: { readonly used: number; readonly total: number | null } | null;
  /** An earlier `work.run` decided to start the story; its claim and box are under way. */
  readonly starting: boolean;
  readonly fixStart: string | null;
  /** The open gate that waits for the maintainer: its kind (merge, test) and summary. */
  readonly mergeGate: { readonly kind: string; readonly summary: string } | null;
  readonly pr: { readonly number: number; readonly checks: string | null } | null;
  /** The open story PR's stored checks as one line; `at` null when they are not stored. */
  readonly storyPr: {
    readonly number: number;
    readonly line: string;
    readonly at: number | null;
  } | null;
  /** What was tried already: resumes with their notes. */
  readonly tried: readonly string[];
  /** The sources that failed or were absent. */
  readonly failed: readonly string[];
}

/** What a rule found. */
interface Match {
  readonly state: DiagnosisState;
  readonly cause: string;
  readonly checked: readonly string[];
  readonly recommended?: { readonly key: string; readonly rule: string };
  readonly actions?: readonly AppAction[];
}

/** One rule of the table: its id, what it checks in plain words, and its match. */
export interface DiagnosisRule {
  readonly id: string;
  readonly checks: string;
  readonly match: (facts: DiagnosisFacts) => Match | null;
}

/** The parks with the open park's reason, the open one included, from which the third-stop rule counts. */
export const SAME_CAUSE_STOPS = 3;

const pct = (share: number): string => `${Math.round(share * 100)}%`;
const share = (used: number, limit: number): number => (limit > 0 ? used / limit : 0);

/** An action with its whole argv: the office goes last, as `--office <id>`. */
function act(
  facts: DiagnosisFacts,
  key: string,
  label: string,
  argv: readonly string[],
  options: {
    primary?: boolean;
    text?: AppAction["text"];
    confirm?: boolean;
    office?: boolean;
  } = {},
): AppAction {
  return {
    key,
    label,
    primary: options.primary ?? false,
    argv: options.office === false ? [...argv] : [...argv, "--office", facts.office],
    text: options.text ?? null,
    ...(options.confirm === true ? { confirm: true } : {}),
  };
}

const resumeNote = (f: DiagnosisFacts, primary = true): AppAction =>
  act(f, "R", "Resume", ["resume", f.story], { primary, text: { flag: "--note" } });

/** The top-ups a budget park offers, as shares of the run's token budget. */
export const TOP_UPS = [25, 50] as const;

const count = (n: number): string => n.toLocaleString("en-US");

/**
 * Top up and resume a budget park (0020): the resume policy needs both `--budget` and `--note`,
 * so the budget is a choice the engine builds with each option's effect, the note is required,
 * and the CLI's question is answered by `--yes`.
 */
function topUp(f: DiagnosisFacts): AppAction {
  const limit = f.run?.tokenLimit ?? 0;
  return {
    ...act(f, "T", "Top up and resume", ["resume", f.story, "--yes"], {
      primary: true,
      text: { flag: "--note", required: true },
      confirm: true,
    }),
    choice: {
      flag: "--budget",
      options: TOP_UPS.map((percent) => {
        const more = Math.round((limit * percent) / 100);
        return {
          label: `+${percent}%`,
          detail:
            limit > 0
              ? `${count(more)} more tokens, ${count(limit + more)} in all`
              : `${percent}% more budget`,
          value: `+${percent}%`,
        };
      }),
    },
  };
}

/** Typing an answer is lowercase `t` (spec 6.15); the app offers any options with the arrows. */
const answer = (f: DiagnosisFacts, question: string): AppAction =>
  act(f, "t", "Type an answer", ["answer", question], { primary: true, text: { flag: "--text" } });

const parked = (f: DiagnosisFacts, reason: string): boolean => f.park?.reason === reason;

const atCap = (used: number, cap: number | null): boolean => cap !== null && cap > 0 && used >= cap;

/** The table, in order: done, stopped, not starting, waiting and running. Specific before generic. */
export const DIAGNOSIS_RULES: readonly DiagnosisRule[] = [
  {
    id: "done",
    checks: "The story is Done",
    match: (f) =>
      f.lifecycle === "Done"
        ? { state: "done", cause: "It is Done.", checked: ["The story's state is Done"] }
        : null,
  },
  // ---- stopped: the cause behind the park, then the park reason itself ----
  {
    id: "setup-failed",
    checks: "The run's box setup failed",
    match: (f) =>
      f.park !== null && f.run?.setupFailed != null
        ? {
            state: "stopped",
            cause: `The box's setup failed: ${f.run.setupFailed}`,
            checked: [`Run ${f.run.id} recorded a setup failure`, `Parked ${f.park.reason}`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "host-never-claimed",
    checks: "A worker host of the run was never claimed",
    match: (f) =>
      f.park !== null && f.run?.hostPending === true
        ? {
            state: "stopped",
            cause: "A worker host started for the run, but the daemon never claimed it.",
            checked: [`Run ${f.run.id} has a pending worker host`, `Parked ${f.park.reason}`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "host-lost",
    checks: "The watchdog saw the run's host lost",
    match: (f) =>
      f.park !== null && f.run?.hostLost === true
        ? {
            state: "stopped",
            cause: "The worker's host was lost while the run worked.",
            checked: [`The watchdog marked run ${f.run.id} host-lost`, `Parked ${f.park.reason}`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "question-open",
    checks: "The parked run waits on an open question",
    match: (f) =>
      f.park !== null && f.openQuestion !== null
        ? {
            state: "stopped",
            cause: `The worker asked a question and waits for your answer: ${f.openQuestion.text}`,
            checked: [`Question ${f.openQuestion.id} is open`, `Parked ${f.park.reason}`],
            recommended: { key: "t", rule: "a question parks the story until it is answered" },
            actions: [answer(f, f.openQuestion.id)],
          }
        : null,
  },
  {
    id: "cap-budget",
    checks: "The run used its token budget",
    match: (f) =>
      parked(f, "budget-exceeded") && f.run !== null && atCap(f.run.tokens, f.run.tokenLimit)
        ? {
            state: "stopped",
            cause: `It used its token budget: ${f.run.tokens.toLocaleString("en-US")} of ${f.run.tokenLimit.toLocaleString("en-US")} tokens.`,
            checked: [
              `Run ${f.run.id} used ${pct(share(f.run.tokens, f.run.tokenLimit))} of its tokens`,
            ],
            actions: [topUp(f)],
          }
        : null,
  },
  {
    id: "cap-turns",
    checks: "The run used its turn cap",
    match: (f) =>
      parked(f, "budget-exceeded") && f.run !== null && atCap(f.run.turns, f.run.turnCap)
        ? {
            state: "stopped",
            cause: `It used its turns: ${f.run.turns} of ${f.run.turnCap}.`,
            checked: [`Run ${f.run.id} took ${f.run.turns} turns`],
            actions: [topUp(f)],
          }
        : null,
  },
  {
    id: "cap-minutes",
    checks: "The run used its minute cap",
    match: (f) =>
      parked(f, "budget-exceeded") && f.run !== null && atCap(f.run.minutes, f.run.minuteCap)
        ? {
            state: "stopped",
            cause: `It used its time: ${f.run.minutes} of ${f.run.minuteCap} minutes.`,
            checked: [`Run ${f.run.id} worked ${f.run.minutes} minutes`],
            actions: [topUp(f)],
          }
        : null,
  },
  {
    id: "budget-exceeded",
    checks: "The park reason is budget-exceeded",
    match: (f) =>
      parked(f, "budget-exceeded")
        ? {
            state: "stopped",
            cause: `It ran out of budget: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked budget-exceeded", "No cap of the latest run is at its limit"],
            actions: [topUp(f)],
          }
        : null,
  },
  {
    id: "ci-cap",
    checks: "The run used its CI attempts",
    match: (f) =>
      parked(f, "verify-failing") && f.run !== null && atCap(f.run.ciAttempts, f.run.ciCap)
        ? {
            state: "stopped",
            cause: `CI failed on the story PR in ${f.run.ciAttempts} of ${f.run.ciCap} attempts.`,
            checked: [
              `Run ${f.run.id} has ${f.run.ciAttempts} CI attempts`,
              "Parked verify-failing",
            ],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "review-cap",
    checks: "The run used its failed review rounds",
    match: (f) =>
      parked(f, "review-blocked") &&
      f.run !== null &&
      atCap(f.run.reviewRoundsFailed, f.run.reviewRoundCap)
        ? {
            state: "stopped",
            cause: `The review blocked ${f.run.reviewRoundsFailed} of ${f.run.reviewRoundCap} rounds.`,
            checked: [`Run ${f.run.id} failed ${f.run.reviewRoundsFailed} review rounds`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "review-blocked",
    checks: "The park reason is review-blocked",
    match: (f) =>
      parked(f, "review-blocked")
        ? {
            state: "stopped",
            cause: `The review blocked the merge: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked review-blocked"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "verify-loop-cap",
    checks: "Verify failed in every loop the run had",
    match: (f) =>
      parked(f, "verify-failing") && f.run !== null && atCap(f.run.loops, f.run.loopCap)
        ? {
            state: "stopped",
            cause: `Verify kept failing: ${f.run.loops} of ${f.run.loopCap} loops used.`,
            checked: ["Parked verify-failing", `Run ${f.run.id} used ${f.run.loops} loops`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "verify-failing",
    checks: "The park reason is verify-failing",
    match: (f) =>
      parked(f, "verify-failing")
        ? {
            state: "stopped",
            cause: `Verify fails: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked verify-failing"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "conflict",
    checks: "The park reason is conflict",
    match: (f) =>
      parked(f, "conflict")
        ? {
            state: "stopped",
            cause: `The branch conflicts with the base: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked conflict"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "scope-violation",
    checks: "The park reason is scope-violation",
    match: (f) =>
      parked(f, "scope-violation")
        ? {
            state: "stopped",
            cause: `The work went outside the story's scope: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked scope-violation, which is not resumable"],
          }
        : null,
  },
  {
    id: "ambiguous-spec",
    checks: "The park reason is ambiguous-spec",
    match: (f) =>
      parked(f, "ambiguous-spec")
        ? {
            state: "stopped",
            cause: `The worker found the story unclear: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked ambiguous-spec", "No question of the run is open"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "worker-failed",
    checks: "The park reason is worker-failed",
    match: (f) =>
      parked(f, "worker-failed")
        ? {
            state: "stopped",
            cause: `The worker failed: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked worker-failed", "No setup failure or lost host is recorded"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "by-maintainer",
    checks: "You parked the story",
    match: (f) =>
      parked(f, "by-maintainer")
        ? {
            state: "stopped",
            cause: `You parked it: ${f.park?.detail ?? ""}`.trim(),
            checked: ["Parked by-maintainer"],
            actions: [resumeNote(f)],
          }
        : null,
  },
  {
    id: "parked",
    checks: "The story is parked",
    match: (f) =>
      f.park !== null
        ? {
            state: "stopped",
            cause: `Parked (${f.park.reason}): ${f.park.detail}`,
            checked: [`Parked ${f.park.reason}`],
            actions: [resumeNote(f)],
          }
        : null,
  },
  // ---- not starting: a start under way, office-wide holds, the backlog, the gate, the chain ----
  {
    id: "starting",
    checks: "An earlier start of the story is under way",
    match: (f) =>
      f.starting && f.park === null && f.run?.active !== true
        ? {
            state: "running",
            cause: "Its start is under way: dipo claims the story and makes its box.",
            checked: ["A decided start of the story has no run yet"],
          }
        : null,
  },
  {
    id: "starts-paused",
    checks: "The office's starts are paused",
    match: (f) =>
      notStarting(f) && f.startsPaused !== null
        ? {
            state: "not-starting",
            cause: `The office's starts are paused: ${f.startsPaused.detail}`,
            checked: [
              "The desk shows the starts paused",
              ...(f.startsPaused.actions.length === 0 ? ["No command lifts this pause"] : []),
            ],
            actions: pausedActions(f, f.startsPaused.actions),
          }
        : null,
  },
  {
    id: "backlog-pr-blocked",
    checks: "A failed backlog PR check blocks the story",
    match: (f) =>
      notStarting(f) && f.prBlock !== null
        ? {
            state: "not-starting",
            cause: `A backlog PR check blocks it: ${f.prBlock}`,
            checked: ["The structural check's record blocks the story"],
          }
        : null,
  },
  {
    id: "lane-pending",
    checks: "A change to the story waits in a backlog PR",
    match: (f) =>
      notStarting(f) && f.laneWaits.length > 0
        ? {
            state: "not-starting",
            cause: `A change to it waits in the backlog lane: ${f.laneWaits[0]}`,
            checked: f.laneWaits.map((line) => `The lane journal: ${line}`),
          }
        : null,
  },
  {
    id: "draft",
    checks: "The story is a draft",
    match: (f) =>
      f.lifecycle === "Draft"
        ? {
            state: "not-starting",
            cause: "It is a draft: refine it into a story before it can be Ready.",
            checked: ["The story's state is Draft"],
          }
        : null,
  },
  {
    id: "gate-failing",
    checks: "The story's latest Ready gate decision failed",
    match: (f) =>
      notStarting(f) &&
      (f.lifecycle === "Refined" || f.lifecycle === "Ready") &&
      f.gate !== null &&
      !f.gate.passed
        ? {
            state: "not-starting",
            cause: `The Ready gate fails: ${f.gate.failures[0] ?? "no rule message recorded"}`,
            checked: [
              ...f.gate.failures.map((failure) => `Ready gate: ${failure}`),
              ...(f.gate.stale ? ["The story changed since that decision"] : []),
            ],
            actions: [
              act(f, "Y", "Check and set Ready", ["ready", f.story], { primary: f.gate.stale }),
            ],
          }
        : null,
  },
  {
    id: "refined",
    checks: "The story is Refined, not Ready",
    match: (f) =>
      f.lifecycle === "Refined"
        ? {
            state: "not-starting",
            cause:
              f.gate?.passed === true
                ? "It passes the Ready gate but is still Refined."
                : "It is Refined and has no Ready gate decision yet.",
            checked: [
              f.gate === null
                ? "No Ready gate decision is recorded"
                : "The latest Ready gate decision passed",
            ],
            ...(f.gate?.passed === true
              ? { recommended: { key: "Y", rule: "the Ready gate passes" } }
              : {}),
            actions: [act(f, "Y", "Set Ready", ["ready", f.story], { primary: true })],
          }
        : null,
  },
  {
    id: "dependency",
    checks: "A dependency is not Done",
    match: (f) =>
      notStarting(f) && f.waitingOn.length > 0
        ? {
            state: "not-starting",
            cause: `It waits on ${f.waitingOn.map((d) => `${d.story} (${d.lifecycle})`).join(", ")}.`,
            checked: f.waitingOn.map((d) => `${d.story} is ${d.lifecycle}`),
          }
        : null,
  },
  {
    id: "fix-start",
    checks: "A chat fix waits or was refused",
    match: (f) =>
      notStarting(f) && f.fixStart !== null
        ? { state: "not-starting", cause: f.fixStart, checked: ["The fix's start record"] }
        : null,
  },
  {
    id: "collision",
    checks: "A running story holds a file this story needs",
    match: (f) =>
      notStarting(f) && f.collisions.length > 0
        ? {
            state: "not-starting",
            cause: `${f.collisions[0]?.story} runs and holds ${f.collisions[0]?.paths.slice(0, 3).join(", ")}.`,
            checked: f.collisions.map((c) => `${c.story} holds ${c.paths.length} shared paths`),
          }
        : null,
  },
  {
    id: "next-up-confirm",
    checks: "The story is offered as next up",
    match: (f) =>
      notStarting(f) && f.nextUp !== null
        ? {
            state: "not-starting",
            cause: `It is offered for a free run slot and waits for your confirm: ${f.nextUp}`,
            checked: ["The desk offers it as next up"],
            actions: [
              act(f, "S", "Start", ["next", "confirm", f.story], { primary: true }),
              act(f, "N", "Decline", ["next", "decline", f.story]),
            ],
          }
        : null,
  },
  {
    id: "capacity",
    checks: "Every run slot is in use",
    match: (f) =>
      notStarting(f) &&
      f.slots !== null &&
      f.slots.total !== null &&
      f.slots.total > 0 &&
      f.slots.used >= f.slots.total
        ? {
            state: "not-starting",
            cause: `All ${f.slots.total} run slots are in use.`,
            checked: [`${f.slots.used} of ${f.slots.total} slots used`],
          }
        : null,
  },
  {
    id: "ready-idle",
    checks: "The story is Ready and nothing started it",
    match: (f) =>
      notStarting(f) && f.lifecycle === "Ready"
        ? {
            state: "not-starting",
            cause: "It is Ready; nothing has started it yet.",
            checked: [
              f.slots === null
                ? "The run slots are unknown"
                : `${f.slots.used} slots used${f.slots.total === null ? "" : ` of ${f.slots.total}`}`,
              "The desk does not offer it as next up",
            ],
            actions: [act(f, "S", "Start", ["run", f.story], { primary: true })],
          }
        : null,
  },
  // ---- waiting and running ----
  {
    id: "question-waiting",
    checks: "The running worker waits on your answer",
    match: (f) =>
      f.openQuestion !== null
        ? {
            state: "waiting",
            cause: `The worker waits for your answer: ${f.openQuestion.text}`,
            checked: [`Question ${f.openQuestion.id} is open`],
            recommended: { key: "t", rule: "the worker waits on this answer" },
            actions: [answer(f, f.openQuestion.id)],
          }
        : null,
  },
  {
    id: "merge-gate",
    checks: "A gate waits for you",
    match: (f) =>
      f.mergeGate !== null
        ? {
            state: "waiting",
            cause: `It waits for you: ${f.mergeGate.summary}`,
            checked: [`An open ${f.mergeGate.kind} gate waits on the maintainer`],
            actions: gateActions(f, f.mergeGate.kind),
          }
        : null,
  },
  {
    id: "looping",
    checks: "The watchdog sees the same failure repeat",
    match: (f) =>
      f.run?.active === true && f.run.health === "looping"
        ? {
            state: "running",
            cause: "It runs, but the same failure repeats.",
            checked: [`Run ${f.run.id} health is looping`],
            actions: [steer(f)],
          }
        : null,
  },
  {
    id: "stuck",
    checks: "The watchdog sees no output",
    match: (f) =>
      f.run?.active === true && (f.run.health === "stuck" || f.run.health === "quiet")
        ? {
            state: "running",
            cause: `It runs, but the worker has been ${f.run.health} for a while.`,
            checked: [`Run ${f.run.id} health is ${f.run.health}`],
            actions: [steer(f)],
          }
        : null,
  },
  {
    id: "running",
    checks: "A run is active",
    match: (f) =>
      f.run?.active === true
        ? {
            state: "running",
            cause: `It runs: phase ${f.run.phase ?? "unknown"}, loop ${f.run.loops} of ${f.run.loopCap}, ${pct(share(f.run.tokens, f.run.tokenLimit))} of its budget.`,
            checked: [`Run ${f.run.id} is active, health ${f.run.health ?? "unknown"}`],
            actions: [steer(f)],
          }
        : null,
  },
  {
    id: "ci-failed",
    checks: "CI fails on the story PR",
    match: (f) =>
      f.pr !== null && f.pr.checks === "failed"
        ? {
            state: "waiting",
            cause: `CI fails on PR #${f.pr.number}.`,
            checked: [`PR #${f.pr.number}'s required checks failed`],
          }
        : null,
  },
  {
    id: "ci-pending",
    checks: "CI runs on the story PR",
    match: (f) =>
      f.pr !== null && f.pr.checks === "pending"
        ? {
            state: "waiting",
            cause: `CI runs on PR #${f.pr.number}.`,
            checked: [`PR #${f.pr.number}'s required checks are pending`],
          }
        : null,
  },
  {
    id: "in-review",
    checks: "The story is In Review",
    match: (f) =>
      f.lifecycle === "In Review"
        ? {
            state: "waiting",
            cause: `It is In Review${f.pr === null ? "" : ` on PR #${f.pr.number}`}.`,
            checked: ["The story's state is In Review", "No gate waits on you"],
          }
        : null,
  },
];

function steer(f: DiagnosisFacts): AppAction {
  return act(f, "M", "Steer", ["steer", f.story], { text: { position: "end" } });
}

/** The desk item's own lift of the starts paused; none when it has none (the box token's pause). */
function pausedActions(f: DiagnosisFacts, actions: readonly DeskAction[]): AppAction[] {
  return actions.some((action) => action.command === "daemon.resumeStarts")
    ? [act(f, "R", "Resume starts", ["daemon", "resume-starts"], { primary: true, office: false })]
    : [];
}

/** The actions of the gate that waits for the maintainer, by its kind. */
function gateActions(f: DiagnosisFacts, kind: string): AppAction[] {
  if (kind === "merge") {
    return [
      act(f, "A", "Approve", ["approve", f.story], { primary: true }),
      act(f, "B", "Send back", ["reject", f.story, "--yes"], {
        text: { flag: "--note", required: true },
        confirm: true,
      }),
    ];
  }
  if (kind === "test") {
    return [
      act(f, "S", "Start the test box", ["test", f.story], { primary: true }),
      act(f, "A", "Pass the test", ["test", "pass", f.story], { text: { flag: "--note" } }),
      act(f, "B", "Fail the test", ["test", "fail", f.story], {
        text: { flag: "--note", required: true },
      }),
    ];
  }
  return [];
}

/** A story that could start: not running, not parked, not Done or In Review. */
function notStarting(f: DiagnosisFacts): boolean {
  return (
    f.park === null &&
    !f.starting &&
    f.run?.active !== true &&
    (f.lifecycle === "Draft" || f.lifecycle === "Refined" || f.lifecycle === "Ready")
  );
}

/** The parks with the open park's reason, the open one included. */
export function sameCauseStops(facts: DiagnosisFacts): number {
  const reason = facts.park?.reason;
  return reason === undefined ? 0 : facts.parks.filter((park) => park.reason === reason).length;
}

type Pattern = { name: RunPatternName; text: string };

/** A box or host that failed around the work. */
function environmentPattern(run: RunFacts): Pattern | null {
  if (run.setupFailed !== null)
    return { name: "environment", text: "the box's setup failed before the work" };
  if (run.hostPending) return { name: "environment", text: "a worker host was never claimed" };
  if (run.hostLost) return { name: "environment", text: "the worker's host was lost" };
  return null;
}

/** The same failure again: repeated stops, repeated findings, or the watchdog's loop. */
function retryPattern(facts: DiagnosisFacts, run: RunFacts): Pattern | null {
  const same = sameCauseStops(facts);
  if (same >= 2) {
    return {
      name: "retry-loop",
      text: `stopped ${same} times with ${facts.park?.reason ?? "the same reason"}`,
    };
  }
  if (run.repeatFailures > 0) {
    const times = `${run.repeatFailures} time${run.repeatFailures === 1 ? "" : "s"}`;
    return { name: "retry-loop", text: `the same failure came back ${times} on a new head` };
  }
  if (run.health === "looping") {
    return { name: "retry-loop", text: "the watchdog sees the same failure repeat" };
  }
  return null;
}

/** A cap that fired, or a budget park, while the run made progress. */
function budgetPattern(facts: DiagnosisFacts, run: RunFacts): Pattern | null {
  const capped =
    parked(facts, "budget-exceeded") ||
    atCap(run.tokens, run.tokenLimit) ||
    atCap(run.turns, run.turnCap) ||
    atCap(run.minutes, run.minuteCap);
  if (!capped || run.criteriaMet === 0) return null;
  return {
    name: "budget",
    text: `it ran out while making progress: ${run.criteriaMet} of ${run.criteriaTotal} criteria met, ${run.loops} loops`,
  };
}

/** Pure: the run's pattern from its own numbers (spec 6.6), or null. */
export function runPattern(facts: DiagnosisFacts): Pattern | null {
  const run = facts.run;
  if (run === null) return null;
  const found = environmentPattern(run) ?? retryPattern(facts, run) ?? budgetPattern(facts, run);
  if (found !== null) return found;
  const spent = share(run.tokens, run.tokenLimit);
  if (run.questions >= 2 && spent < 0.3) {
    return {
      name: "underspecified",
      text: `${run.questions} questions at ${pct(spent)} of the budget`,
    };
  }
  if (spent >= 0.6 && run.questions === 0 && facts.lifecycle !== "Done") {
    return { name: "stuck-alone", text: `${pct(spent)} of the budget spent, no questions asked` };
  }
  return null;
}

/** File a dipo bug with the evidence, as a quick idea dipo audits (`dipo idea`). */
function fileBug(facts: DiagnosisFacts, cause: string): AppAction {
  return act(
    facts,
    "F",
    "File a dipo bug",
    [
      "idea",
      `${facts.story} stopped ${sameCauseStops(facts)} times with ${facts.park?.reason ?? "the same cause"}: ${cause}`,
      "--story",
      facts.story,
    ],
    { primary: true },
  );
}

/** The resume actions a third stop demotes: resume and top up. */
const RESUME_KEYS: ReadonlySet<string> = new Set(["R", "T"]);

/** Park reasons a third stop does not count: the maintainer's own park, and one no resume lifts. */
const NOT_A_RETRY: ReadonlySet<string> = new Set(["by-maintainer", "scope-violation"]);

function thirdStop(facts: DiagnosisFacts, match: Match): boolean {
  return (
    match.state === "stopped" &&
    !NOT_A_RETRY.has(facts.park?.reason ?? "") &&
    sameCauseStops(facts) >= SAME_CAUSE_STOPS
  );
}

/** Pure: the diagnosis of `facts` at `at`: the first rule that matches, or `unknown`. */
export function diagnose(facts: DiagnosisFacts, at: number = facts.now): Diagnosis {
  const pattern = runPattern(facts);
  for (const rule of DIAGNOSIS_RULES) {
    const match = rule.match(facts);
    if (match === null) continue;
    let actions = [...(match.actions ?? [])];
    let recommended = match.recommended ?? null;
    if (thirdStop(facts, match)) {
      // A third stop with the same cause recommends filing, and resume is no longer first (spec
      // 6.6). A rule's own recommendation (an open question) stays; filing is then offered beside it.
      const own = recommended !== null;
      actions = [
        { ...fileBug(facts, match.cause), primary: !own },
        ...actions.map((a) => (RESUME_KEYS.has(a.key) ? { ...a, primary: false } : a)),
      ];
      if (!own) recommended = { key: "F", rule: "third stop with the same cause" };
    }
    return {
      at,
      story: facts.story,
      state: match.state,
      cause: match.cause,
      rule: rule.id,
      checked: [...match.checked],
      pattern,
      tried: [...facts.tried],
      recommended,
      actions,
    };
  }
  return {
    at,
    story: facts.story,
    state: stateOf(facts),
    cause: "Cause unknown: no rule of the table matched.",
    rule: "unknown",
    checked: DIAGNOSIS_RULES.map((rule) => rule.checks),
    pattern,
    tried: [...facts.tried],
    recommended: null,
    actions: [],
  };
}

/** The state when no rule matched, from the lifecycle alone. */
function stateOf(f: DiagnosisFacts): DiagnosisState {
  if (f.lifecycle === "Done") return "done";
  if (f.park !== null || f.lifecycle === "Parked") return "stopped";
  if (f.run?.active === true) return "running";
  if (f.lifecycle === "In Review" || f.lifecycle === "In Progress") return "waiting";
  return "not-starting";
}

/** Pure: the diagnosis as the digest's first lines (`why.ts`). */
export function diagnosisLines(diagnosis: Diagnosis): string[] {
  return [
    `diagnosis: ${diagnosis.state}; ${diagnosis.cause} (rule ${diagnosis.rule})`,
    ...(diagnosis.rule === "unknown" ? [] : diagnosis.checked.map((line) => `  checked: ${line}`)),
    ...(diagnosis.pattern === null
      ? []
      : [`  pattern: ${diagnosis.pattern.name}: ${diagnosis.pattern.text}`]),
    ...diagnosis.tried.map((line) => `  tried: ${line}`),
    ...(diagnosis.recommended === null
      ? []
      : [`  recommended: ${diagnosis.recommended.key} (rule: ${diagnosis.recommended.rule})`]),
  ];
}
