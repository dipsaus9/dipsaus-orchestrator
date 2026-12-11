// Inputs and verdict of the Ready gate (0012, R26 from 0014). The caller reads
// the story, the office's active tasks and its milestones through the Backlog CLI, and the base
// tree's file paths through git (R29), and passes them in; the gate itself reads nothing.

import type { RoleKind } from "@dipsaus-orchestrator/contract";

import type { OfficeConfig } from "../config/schema";

/**
 * `ready` evaluates R01a, `pickup` (the re-check inside `work.run`) R01b; both add R02 to R30, and
 * `pickup` adds R31. The warning R29 runs in both modes, the warning R32 in `ready` only.
 */
export type GateMode = "ready" | "pickup";

export const GATE_RULES = [
  "R01a",
  "R01b",
  "R02",
  "R03",
  "R04",
  "R05",
  "R06",
  "R07",
  "R08",
  "R09",
  "R10",
  "R11",
  "R12",
  "R13",
  "R14",
  "R15",
  "R16",
  "R17",
  "R18",
  "R19",
  "R20",
  "R21",
  "R22",
  "R23",
  "R24",
  "R25",
  "R26",
  "R29",
  "R30",
  "R31",
  "R32",
] as const;
export type GateRule = (typeof GATE_RULES)[number];

/**
 * A short plain-words name per rule, so a view names a failure without 0012's table at hand
 * (DIPO-616): `fix the Story line (R05)`. The short form of that table.
 */
export const GATE_RULE_NAMES: Readonly<Record<GateRule, string>> = {
  R01a: "Status",
  R01b: "Status",
  R02: "Field block",
  R03: "Subtasks",
  R04: "Title",
  R05: "Story line",
  R06: "Type",
  R07: "Milestone",
  R08: "Criteria",
  R09: "Criteria text",
  R10: "Banned phrases",
  R11: "References",
  R12: "Reference paths",
  R13: "Dependencies",
  R14: "Dependency cycle",
  R15: "Unknowns",
  R16: "Tier",
  R17: "Role",
  R18: "Branch",
  R19: "Branch in use",
  R20: "Test plan",
  R21: "Manual test",
  R22: "Spike ADR",
  R23: "Spike test plan",
  R24: "Role scope",
  R25: "Design inputs",
  R26: "Contract size",
  R29: "Test plan names",
  R30: "Security criteria",
  R31: "Protected paths",
  R32: "Story size",
};

export interface GateCriterion {
  /** The number Backlog.md prints, `#<n>`. */
  readonly index: number;
  readonly checked: boolean;
  readonly text: string;
}

/** The story under evaluation, as `task view --plain` shows it (a subset of `PlainTask`). */
export interface GateStory {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly type?: string;
  readonly milestone?: string;
  readonly labels: readonly string[];
  /** The full description, `dipo` field block included. */
  readonly description: string;
  readonly acceptanceCriteria: readonly GateCriterion[];
  /** Declared scope (F8). */
  readonly references: readonly string[];
  /** Inputs (F9). */
  readonly documentation: readonly string[];
  readonly dependencies: readonly string[];
  /** Ids from `task list -p <ID>` (R03). */
  readonly subtasks: readonly string[];
  /** Extra instructions (F17). */
  readonly implementationPlan?: string;
  /** The dependencies that are not Done on the base, from `openDependencies` (DIPO-179). */
  readonly waitingOn?: readonly GateDependency[];
}

/** A dependency of the story that is not Done: its id, and its status when the CLI read it. */
export interface GateDependency {
  readonly id: string;
  readonly status?: string;
}

/** One active task of the office (0012: any task `task list --plain` returns). */
export interface GateTask {
  readonly id: string;
  readonly dependencies: readonly string[];
  /** F15 from its field block, when it has one that parses. */
  readonly branch?: string;
}

/** A roster role (0001). `code: false` marks a non-code role such as a designer (M4). */
export interface GateRole {
  readonly name: string;
  readonly code: boolean;
  readonly kind: RoleKind;
}

/** The office configuration keys the gate reads. */
export interface GateConfig {
  readonly story: OfficeConfig["story"];
  readonly prompt: Pick<OfficeConfig["prompt"], "contractMax">;
}

export interface GateInput {
  readonly story: GateStory;
  /** Every active task, the story itself included when it is active. */
  readonly activeTasks: readonly GateTask[];
  /** Milestone ids and names that exist in the office (R07). */
  readonly milestones: readonly string[];
  /** The folders the story store keeps its stories in (`StoryStore.storyFolders`), for R12. */
  readonly storyFolders: readonly string[];
  readonly config: GateConfig;
  /** The roles of the office's role files (0017); none when absent. */
  readonly roster?: readonly GateRole[];
  /**
   * Every file path of the base tree, repo-relative (`git ls-tree -r` at the base commit), for
   * R29's bare test file names (DIPO-251). Absent means no file is known, so a bare name is then
   * covered only by a Reference that is a file of that name.
   */
  readonly baseFiles?: readonly string[];
}

export interface GateFailure {
  readonly rule: GateRule;
  /** `ready <ID> failed <rule>: <0012 message>`, or `ready <ID> warning <rule>: …` for a warning. */
  readonly message: string;
}

export interface GateResult {
  readonly mode: GateMode;
  /** True only with zero failures. */
  readonly passed: boolean;
  /** Every failure, in rule order. */
  readonly failures: readonly GateFailure[];
  /**
   * Every warning (R29, DIPO-251; R32, DIPO-467), `ready <ID> warning <rule>: <message>`, in rule order; absent
   * when none. Warnings do not change `passed`.
   */
  readonly warnings?: readonly GateFailure[];
  /** The open dependencies of the story, absent when none (DIPO-179); they do not change `passed`. */
  readonly waitingOn?: readonly GateDependency[];
}
