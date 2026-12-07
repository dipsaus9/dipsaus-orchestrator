// The structural check of a backlog-only PR (0010, lane b): the reviewer contract of a PR
// that changes only `backlog/`, decided by code alone. Pure: it reads the PR diff as the collector
// (`diff.ts`) gathered it and the stored facts the caller read, and the same input always gives the
// same result. Five rules, each failure naming its rule and, where there is one, its task:
//
// - `backlog-only`: every changed path is a Backlog file, a `.md` file under `backlog/` or
//   `backlog/config.yml`, except a new `.dipo/.gitignore`, the one file office init adds outside
//   it (0007, 0010; DIPO-36), and the role files `.dipo/roles/<name>.md` a planning session's
//   confirmed role proposals add, change or remove (0022, DIPO-474). Changing or removing an existing one fails the
//   rule. Every changed entry is a regular file on both sides: a symlink, a submodule or an
//   executable fails it, under `backlog/` too (DIPO-341).
// - `parses` (R02): every changed task or draft that still exists parses: its view, and its `dipo`
//   field block.
// - `transition`: each status change is a 0012 transition that lane b may write (below). A new task
//   at Ready, and a draft promoted to Ready, is one (DIPO-495): `ready-decision` still wants its
//   passing decision, and CI refuses it in a PR that also changes code (`check-ready-gate.ts`).
//   Parked to Done is one only for a story whose own PR merged while it was parked: the one Done check
//   (`decideDone`) answers merged for the claim {branch: the task's field-block `branch` on the
//   base side, base: the PR's base} and the story PR whose merge commit last touched the task file
//   on the base (`merged.ts`, DIPO-468). Every other Parked to Done is refused.
//   In CI only (`PrFacts.storyPr`, DIPO-570), a story PR's own task-only lifecycle change passes
//   too: see `notOwnStoryPr`.
// - `ready-decision`: each task that becomes `Ready` has a passing Ready gate decision stored for
//   its content hash (DIPO-71): under its key, or, for a task dipo knows no key of yet (one the
//   planning lane filed Ready before the base held it, DIPO-495), one the lane stored with no key
//   for that very content.
// - `no-claim`: no changed task has a live claim (DIPO-38); such a story belongs to lane a.

import type { StoryKey } from "@dipsaus-orchestrator/contract";

import { gateStoryFromView } from "../../gate/input";
import { gateContentHash } from "../../gate/hash";
import { FieldBlockError, locateBlock, parseFieldBlock } from "../../story-store/fields/block";
import type { PlainTask } from "../../story-store/story";
import { decideDone } from "../../worktree/done-check";

import { MEMORY_FILE, parseMemoryFile } from "../../roles/memory";

import type { MergedFact } from "./merged";

export const CHECK_RULES = [
  "backlog-only",
  "parses",
  "transition",
  "ready-decision",
  "no-claim",
] as const;
export type CheckRule = (typeof CHECK_RULES)[number];

/** Where a task is on one side of the diff, and its view when the CLI can show it. */
export type TaskSide =
  | { readonly where: "absent" }
  | { readonly where: "task" | "draft"; readonly view: ParsedView }
  /** `backlog/archive/`: the story was dropped (Removed). */
  | { readonly where: "archived" }
  /** `backlog/completed/`. */
  | { readonly where: "completed" };

export type ParsedView =
  | { readonly ok: true; readonly task: PlainTask }
  | { readonly ok: false; readonly error: string };

/** One task or draft whose file the PR changed, by its Backlog.md id. */
export interface TaskChange {
  readonly id: string;
  readonly before: TaskSide;
  readonly after: TaskSide;
}

/**
 * Paths outside `backlog/` a backlog PR may add, never change or remove: the `.dipo/.gitignore`
 * office init adds only if absent (0007, DIPO-36).
 */
export const ADDED_OUTSIDE_BACKLOG: readonly string[] = [
  ".dipo/.gitignore",
  ".dipo/roles/developer.md",
];

/**
 * The file modes of a regular file on one side of `git diff --raw`: `100644`, or `000000` on the
 * side where the file is absent (an add or a delete).
 */
export const REGULAR_MODES: readonly string[] = ["100644", "000000"];

/**
 * A role file (`.dipo/roles/<name>.md`, 0017) a backlog PR may add, change or remove: the files a
 * planning session's confirmed role proposals write (0022, DIPO-474).
 */
export function isRoleFile(path: string): boolean {
  return /^\.dipo\/roles\/[a-z0-9][a-z0-9-]*\.md$/.test(path);
}

/** The memory file (`.dipo/memory.md`, 0028) a backlog PR may add, change or remove (DIPO-599). */
export function isMemoryFile(path: string): boolean {
  return path === MEMORY_FILE;
}

/** A Backlog file a backlog PR may change: a `.md` file under `backlog/`, or `backlog/config.yml`. */
export function isBacklogFile(path: string): boolean {
  return path === "backlog/config.yml" || (path.startsWith("backlog/") && path.endsWith(".md"));
}

/** The PR diff: every changed path, and the tasks among them on both sides. */
export interface PrDiff {
  /** Paths changed between the merge base and the head, repository-relative. */
  readonly paths: readonly string[];
  /** The paths among `paths` the PR adds (absent at the merge base); absent means none. */
  readonly added?: readonly string[];
  /**
   * The paths among `paths` that are not a regular file on one side (a mode outside
   * `REGULAR_MODES`); absent means none.
   */
  readonly irregular?: readonly string[];
  /**
   * The text of `.dipo/memory.md` at the head when the PR changes it and it is a regular file there;
   * absent otherwise. The check reads it with the memory parser (DIPO-599).
   */
  readonly memory?: string;
  readonly tasks: readonly TaskChange[];
}

/** What the engine has stored, read by the caller for the tasks of the diff. */
export interface PrFacts {
  /** The StoryKey of each task id the engine knows. */
  readonly keys: Readonly<Record<string, StoryKey>>;
  /** Keys with a live claim. */
  readonly claimed: readonly StoryKey[];
  /** Content hashes with a passing Ready gate decision, per key. */
  readonly passing: Readonly<Record<string, readonly string[]>>;
  /**
   * Content hashes with a passing Ready gate decision the planning lane stored with no key, for a
   * story the base did not hold yet (DIPO-495); absent means none. The hash covers the task's id
   * and every field the gate reads, so it matches only that very task.
   */
  readonly unkeyed?: readonly string[];
  /**
   * The story PR fact of each task the PR moves from Parked to Done, by task id
   * (`mergedWhileParkedFacts`, DIPO-468); absent means none, so each such change is refused.
   */
  readonly merged?: Readonly<Record<string, MergedFact>>;
  /** The PR's base branch, the claim's base of that Done check; absent refuses each such change. */
  readonly prBase?: string | null;
  /**
   * What the CI run knows of the PR itself (DIPO-570): its head ref, its head repository and the
   * base repository. Present only in CI's run, where it lets a story PR carry its own task-only
   * lifecycle changes; absent (dipo's own check of planning-lane PRs) every status change is judged
   * by the planning-lane rules. A null or empty fact refuses the story PR's changes.
   */
  readonly storyPr?: StoryPrFacts;
}

/** The facts CI reads from the environment and the event file of a pull request run. */
export interface StoryPrFacts {
  /** `GITHUB_HEAD_REF`, compared byte for byte with the story's frozen branch. */
  readonly headRef: string | null;
  /** `pull_request.head.repo.full_name` of the event file. */
  readonly headRepo: string | null;
  /** `GITHUB_REPOSITORY`. */
  readonly baseRepo: string | null;
}

export interface CheckFailure {
  readonly rule: CheckRule;
  /** The task the failure is about; absent for a PR-wide failure. */
  readonly task?: string;
  readonly key?: StoryKey;
  readonly message: string;
}

export interface CheckResult {
  readonly passed: boolean;
  readonly failures: readonly CheckFailure[];
  /** The keys of every changed task the engine knows. */
  readonly touched: readonly StoryKey[];
}

/** The lifecycle state a side shows: a status, `Draft`, `Removed`, `Done` or null when absent. */
export function stateOf(side: TaskSide): string | null {
  switch (side.where) {
    case "absent":
      return null;
    case "draft":
      return "Draft";
    case "archived":
      return "Removed";
    case "completed":
      return "Done";
    case "task":
      return side.view.ok ? side.view.task.status : null;
  }
}

/**
 * The status changes a backlog-only PR may make (0012, 0010): the
 * transitions written in lane b. `null` is "no file": a new draft, a new task, a promotion (the
 * draft goes and a task appears), and the office-init migration from `To Do`. A new task or a
 * promoted draft is Refined, or Ready when the gate passed it at the maintainer's planning confirm
 * (DIPO-495). Everything from In Progress onward belongs to the story PR (lane a).
 */
export const LANE_B_TRANSITIONS: readonly (readonly [string | null, string | null])[] = [
  [null, "Draft"],
  [null, "Refined"],
  [null, "Ready"],
  ["Draft", null],
  ["Draft", "Refined"],
  ["Draft", "Ready"],
  ["Draft", "Removed"],
  ["To Do", "Refined"],
  ["Refined", "Ready"],
  ["Ready", "Refined"],
  ["Refined", "Parked"],
  ["Ready", "Parked"],
  ["Parked", "Refined"],
  ["Parked", "Ready"],
  ["Refined", "Removed"],
  ["Ready", "Removed"],
  ["Parked", "Removed"],
];

function allowed(from: string | null, to: string | null): boolean {
  if (from === to) return true;
  return LANE_B_TRANSITIONS.some(([a, b]) => a === from && b === to);
}

/**
 * Why a task the PR moves from Parked to Done is not a story whose own PR merged while it was
 * parked, or null when it is: the one Done check answers `merged` for the claim made of the
 * before side's field-block branch and the PR's base, with the story PR the gatherer found.
 */
function notMergedWhileParked(change: TaskChange, facts: PrFacts): string | null {
  if (change.before.where !== "task" || !change.before.view.ok) {
    return "its task cannot be read on the base";
  }
  const fact = facts.merged?.[change.id];
  if (fact === undefined) return "dipo did not ask which PR merged it";
  if (fact.pr === null) return fact.why ?? "no story PR of it merged";
  let branch: string | undefined;
  try {
    branch = parseFieldBlock(change.before.view.task.description).fields.branch;
  } catch (error) {
    if (!(error instanceof FieldBlockError)) throw error;
    return `its field block on the base does not parse: ${error.message}`;
  }
  const base = facts.prBase ?? null;
  if (branch === undefined || base === null) {
    return branch === undefined
      ? "its field block on the base names no branch"
      : "dipo does not know the PR's base";
  }
  // The branch is the story's own (0012 F15, `<ID>/<slug>`): another story's PR that rewrote this
  // field block cannot make its own merge count for this story.
  if (!branch.startsWith(`${change.id}/`)) {
    return `its field block on the base names the branch ${branch}, which is not one of ${change.id}`;
  }
  const answer = decideDone({ claim: { branch, base }, pr: fact.pr, baseStatus: "Parked" });
  return answer === "merged"
    ? null
    : `the PR #${fact.pr.number} that last touched its task file on the base is ${fact.pr.branch} into ${fact.pr.base}, not its branch ${branch} into ${base}`;
}

/** The statuses a story PR's own task file may go from and to (0012). */
const STORY_FROM: readonly string[] = ["Ready", "In Progress", "In Review", "Parked"];
const STORY_TO: readonly string[] = ["In Progress", "In Review", "Parked", "Done"];

/** The field block of a description without its `park` entry, as a comparable string. */
function withoutPark(description: string): string {
  const { park: _park, ...rest } = parseFieldBlock(description).fields;
  return JSON.stringify(rest);
}

/** The description with the field block's content cut out. */
function aroundBlock(description: string): string {
  const block = locateBlock(description);
  return block === undefined
    ? description
    : `${description.slice(0, block.contentStart)}\0${description.slice(block.contentEnd)}`;
}

/** The task as a string, with everything a story PR may change left out. */
function frozenPart(task: PlainTask): string {
  const {
    status: _status,
    updated: _updated,
    implementationNotes: _notes,
    finalSummary: _summary,
    acceptanceCriteria,
    description,
    ...rest
  } = task;
  return JSON.stringify({
    ...rest,
    criteria: acceptanceCriteria.map((item) => [item.index, item.text]),
    around: aroundBlock(description),
    fields: withoutPark(description),
  });
}

/**
 * Why a status change is not the story PR's own task-only lifecycle change (DIPO-570), or null
 * when it is: the PR comes from the story's frozen branch of this very repository, changes that
 * one task file under `backlog/tasks/` and nothing else, the transition is a story-lane one, and
 * in the file only the status, the park entry, the Implementation Notes, the Final Summary and the
 * criteria's check marks changed.
 */
function notOwnStoryPr(change: TaskChange, diff: PrDiff, facts: PrFacts): string | null {
  const own = facts.storyPr;
  if (own === undefined) return "no story PR facts were read";
  if (own.headRef === null || own.headRef === "") return "the PR's head ref is not known";
  if (own.headRepo === null || own.headRepo === "") return "the PR's head repository is not known";
  if (own.baseRepo === null || own.baseRepo === "") return "the base repository is not known";
  if (own.headRepo !== own.baseRepo) {
    return `the PR comes from ${own.headRepo}, not from ${own.baseRepo}`;
  }
  const { before, after } = change;
  if (before.where !== "task" || !before.view.ok || after.where !== "task" || !after.view.ok) {
    return "its task file is not a readable task on both sides";
  }
  const file = diff.paths[0];
  if (
    diff.paths.length !== 1 ||
    diff.tasks.length !== 1 ||
    (diff.added ?? []).length > 0 ||
    file === undefined ||
    !/^backlog\/tasks\/[^/]+\.md$/.test(file)
  ) {
    return "the PR changes more than this one task file under backlog/tasks/";
  }
  const from = before.view.task.status;
  const to = after.view.task.status;
  if (!STORY_FROM.includes(from) || !STORY_TO.includes(to)) {
    return `${from} to ${to} is not a story-lane transition`;
  }
  let branch: string | undefined;
  try {
    branch = parseFieldBlock(before.view.task.description).fields.branch;
  } catch (error) {
    if (!(error instanceof FieldBlockError)) throw error;
    return `its field block on the base does not parse: ${error.message}`;
  }
  if (branch === undefined || !branch.startsWith(`${change.id}/`)) {
    return `its field block on the base names no branch of ${change.id}`;
  }
  if (own.headRef !== branch) return `the PR's head ref is not its frozen branch ${branch}`;
  try {
    if (frozenPart(before.view.task) !== frozenPart(after.view.task)) {
      return "the PR changes more than its status, park entry, Implementation Notes, Final Summary and criteria check marks";
    }
  } catch (error) {
    if (!(error instanceof FieldBlockError)) throw error;
    return `its field block does not parse: ${error.message}`;
  }
  return null;
}

function name(state: string | null): string {
  return state === null ? "no file" : state;
}

/**
 * The failure message of a status change lane b may not write, or null when the change passes: a
 * story PR's own task-only change in CI's run (DIPO-570), or a Parked to Done of a story whose own
 * PR merged while it was parked (DIPO-468).
 */
function transitionFailure(
  change: TaskChange,
  diff: PrDiff,
  facts: PrFacts,
  from: string | null,
  to: string | null,
): string | null {
  const notOwn = notOwnStoryPr(change, diff, facts);
  if (notOwn === null) return null;
  const why = from === "Parked" && to === "Done" ? notMergedWhileParked(change, facts) : "";
  if (why === null) return null;
  const ownNote = facts.storyPr === undefined ? "" : `; nor is it its own story PR: ${notOwn}`;
  return `${change.id} moves from ${name(from)} to ${name(to)}, which a backlog PR may not do (0012)${why === "" ? "" : `: only a story whose own PR merged while it was parked may, and ${why}`}${ownNote}`;
}

/** Checks the PR. Every failure is reported, not only the first. */
export function checkBacklogPr(diff: PrDiff, facts: PrFacts): CheckResult {
  const failures: CheckFailure[] = [];
  const claimed = new Set(facts.claimed);
  const touched: StoryKey[] = [];

  const added = new Set(diff.added ?? []);
  const outside = diff.paths.filter(
    (path) =>
      !isBacklogFile(path) &&
      !isRoleFile(path) &&
      !isMemoryFile(path) &&
      !(ADDED_OUTSIDE_BACKLOG.includes(path) && added.has(path)),
  );
  if (outside.length > 0) {
    failures.push({
      rule: "backlog-only",
      message: `the PR changes paths that are not Backlog files (a .md file under backlog/, backlog/config.yml, a role file .dipo/roles/<name>.md, or .dipo/memory.md): ${outside.join(", ")}`,
    });
  }
  if (diff.memory !== undefined) {
    for (const problem of parseMemoryFile(diff.memory).problems) {
      failures.push({ rule: "backlog-only", message: `the PR's ${problem}` });
    }
  }
  const irregular = diff.irregular ?? [];
  if (irregular.length > 0) {
    failures.push({
      rule: "backlog-only",
      message: `the PR changes entries that are not regular files (a symlink, a submodule or an executable): ${irregular.join(", ")}`,
    });
  }

  for (const change of [...diff.tasks].toSorted((a, b) => a.id.localeCompare(b.id))) {
    const key = facts.keys[change.id];
    if (key !== undefined && !touched.includes(key)) touched.push(key);
    const fail = (rule: CheckRule, message: string) =>
      failures.push({ rule, task: change.id, ...(key === undefined ? {} : { key }), message });

    const after = change.after;
    if (after.where === "task" || after.where === "draft") {
      if (!after.view.ok) {
        fail("parses", `${change.id} does not parse: ${after.view.error}`);
      } else {
        try {
          parseFieldBlock(after.view.task.description);
        } catch (error) {
          if (!(error instanceof FieldBlockError)) throw error;
          fail("parses", `${change.id} has an invalid field block: ${error.message}`);
        }
      }
    }

    const from = stateOf(change.before);
    const to = stateOf(change.after);
    const beforeKnown = !(change.before.where === "task" && !change.before.view.ok);
    const afterKnown = !(after.where === "task" && !after.view.ok);
    if (beforeKnown && afterKnown && !allowed(from, to)) {
      const message = transitionFailure(change, diff, facts, from, to);
      if (message !== null) fail("transition", message);
    }

    if (to === "Ready" && from !== "Ready" && after.where === "task" && after.view.ok) {
      const task = after.view.task;
      const hash = gateContentHash(
        gateStoryFromView(
          task,
          task.subtasks.map((sub) => sub.id),
        ),
      );
      if (key === undefined) {
        if (!(facts.unkeyed ?? []).includes(hash)) {
          fail(
            "ready-decision",
            `${change.id} becomes Ready, but dipo knows no story with this id and holds no passing Ready gate decision for its content`,
          );
        }
      } else if (!(facts.passing[key] ?? []).includes(hash)) {
        fail(
          "ready-decision",
          `${change.id} becomes Ready without a passing Ready gate decision for its content; run \`ready ${change.id}\` again`,
        );
      }
    }

    if (key !== undefined && claimed.has(key)) {
      fail(
        "no-claim",
        `${change.id} has a live claim, so its changes belong in its story PR, not a backlog PR`,
      );
    }
  }

  return { passed: failures.length === 0, failures, touched };
}
