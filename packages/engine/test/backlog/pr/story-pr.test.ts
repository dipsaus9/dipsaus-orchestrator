// The structural check on a story PR's own task-only lifecycle changes (DIPO-570): from its frozen
// branch of this repository, the one task file under backlog/tasks/ moves through the story-lane
// rows of 0012 and only its status, park entry, Implementation Notes, Final Summary and criteria
// check marks change. The old barrier (a planning-lane PR may not move a story to In Review) and
// every bypass form still refuse, and a missing fact fails closed.

import { describe, expect, it } from "bun:test";

import {
  checkBacklogPr,
  type PrDiff,
  type PrFacts,
  type StoryPrFacts,
} from "../../../src/backlog/pr/check";
import type { PlainTask } from "../../../src/story-store/story";

const BRANCH = "TASK-1/add-csv";
const FILE = "backlog/tasks/task-1 - Story.md";
const STORY =
  "Story: As maintainer I want a story that passes the gate so that the run can pick it up.";

function block(extra: readonly string[] = [], branch = BRANCH): string {
  return [
    "```dipo",
    `branch: "${branch}"`,
    "unknowns: []",
    "test_plan:",
    "  entries:",
    '    - kind: "automated"',
    '      check: "the export writes one line per row"',
    ...extra,
    "```",
  ].join("\n");
}

const PARK = ["park:", '  reason: "verify-failing"', '  from: "In Progress"', '  note: "red"'];

interface Make {
  readonly status: string;
  readonly story?: string;
  readonly fields?: string;
  readonly criterion?: string;
  readonly checked?: boolean;
  readonly notes?: string;
  readonly summary?: string;
  readonly title?: string;
  readonly labels?: readonly string[];
}

function task(make: Make): PlainTask {
  return {
    file: `/office/${FILE}`,
    id: "TASK-1",
    title: make.title ?? "Story",
    status: make.status,
    assignee: [],
    created: "2026-10-12 11:28 (UTC)",
    labels: make.labels ?? ["tier:S"],
    subtasks: [],
    references: ["src/"],
    documentation: [],
    dependencies: [],
    description: `${make.story ?? STORY}\n\n${make.fields ?? block()}`,
    acceptanceCriteria: [
      {
        index: 1,
        checked: make.checked ?? false,
        text: make.criterion ?? "It works as described.",
      },
    ],
    definitionOfDone: [],
    modifiedFiles: [],
    comments: [],
    unknown: [],
    ...(make.notes === undefined ? {} : { implementationNotes: make.notes }),
    ...(make.summary === undefined ? {} : { finalSummary: make.summary }),
  };
}

const view = (t: PlainTask) => ({ where: "task", view: { ok: true, task: t } }) as const;

function diffOf(before: PlainTask, after: PlainTask, paths: readonly string[] = [FILE]): PrDiff {
  return { paths, tasks: [{ id: "TASK-1", before: view(before), after: view(after) }] };
}

const OWN: StoryPrFacts = { headRef: BRANCH, headRepo: "o/r", baseRepo: "o/r" };
const facts = (storyPr: StoryPrFacts | undefined): PrFacts => ({
  keys: {},
  claimed: [],
  passing: {},
  ...(storyPr === undefined ? {} : { storyPr }),
});

const rules = (diff: PrDiff, storyPr: StoryPrFacts | undefined = OWN) =>
  checkBacklogPr(diff, facts(storyPr)).failures.map((failure) => failure.rule);

const READY = task({ status: "Ready" });

const toReview = (make: Partial<Make>) => diffOf(READY, task({ status: "In Review", ...make }));

describe("a story PR's own task-only lifecycle changes (DIPO-570)", () => {
  it("passes Ready to In Review, to Done and to Parked with its park entry", () => {
    expect(rules(diffOf(READY, task({ status: "In Review", checked: true })))).toEqual([]);
    const done = task({
      status: "Done",
      checked: true,
      notes: "Found on main.",
      summary: "Already done.",
    });
    expect(rules(diffOf(READY, done))).toEqual([]);
    expect(rules(diffOf(READY, task({ status: "Parked", fields: block(PARK) })))).toEqual([]);
    expect(rules(diffOf(task({ status: "In Review" }), task({ status: "In Progress" })))).toEqual(
      [],
    );
  });

  it("refuses the same diff from another head ref, and a planning-lane PR (the old barrier)", () => {
    const diff = diffOf(READY, task({ status: "In Review" }));
    expect(rules(diff, { ...OWN, headRef: "dipo/backlog-2026-12-01" })).toEqual(["transition"]);
    expect(checkBacklogPr(diff, facts(undefined)).failures.map((f) => f.rule)).toEqual([
      "transition",
    ]);
    const message = checkBacklogPr(diff, facts(undefined)).failures[0]?.message;
    expect(message).toBe(
      "TASK-1 moves from Ready to In Review, which a backlog PR may not do (0012)",
    );
  });

  it("refuses each bypass form of the head ref and the head repository", () => {
    const diff = diffOf(READY, task({ status: "In Review" }));
    const refs = [
      `refs/heads/${BRANCH}`,
      `${BRANCH}/`,
      BRANCH.toLowerCase(),
      BRANCH.replace("a", "а"),
      ` ${BRANCH}`,
      `${BRANCH}\n`,
      "TASK-1",
    ];
    for (const headRef of refs) expect(rules(diff, { ...OWN, headRef })).toEqual(["transition"]);
    expect(rules(diff, { ...OWN, headRepo: "fork/r" })).toEqual(["transition"]);
    expect(rules(diff, { ...OWN, headRepo: "O/R" })).toEqual(["transition"]);
  });

  it("refuses a PR that changes another file, or moves the task to completed or archive", () => {
    const diff = diffOf(READY, task({ status: "In Review" }));
    for (const paths of [
      [FILE, "backlog/tasks/task-2 - Other.md"],
      [FILE, "backlog/config.yml"],
      [FILE, ".dipo/roles/developer.md"],
      ["backlog/completed/task-1 - Story.md"],
      ["backlog/archive/tasks/task-1 - Story.md"],
      ["backlog/tasks/sub/task-1 - Story.md"],
    ]) {
      expect(rules({ ...diff, paths })).toContain("transition");
    }
    expect(rules({ ...diff, paths: [FILE], added: [FILE] })).toEqual(["transition"]);
    const two = {
      ...diff,
      tasks: [...diff.tasks, { id: "TASK-2", before: view(READY), after: view(READY) }],
    };
    expect(rules(two)).toEqual(["transition"]);
    for (const after of [{ where: "completed" }] as const) {
      expect(
        rules({ paths: [FILE], tasks: [{ id: "TASK-1", before: view(READY), after }] }),
      ).toEqual(["transition"]);
    }
  });

  it("refuses a changed Story line, criterion text, test plan, branch, unknowns or other field", () => {
    const changed = [
      toReview({ story: `${STORY} And more.` }),
      toReview({ criterion: "It does something else." }),
      toReview({ title: "Another title" }),
      toReview({ labels: ["tier:L"] }),
      toReview({ fields: block().replace("one line per row", "two lines per row") }),
      toReview({ fields: block([], "TASK-1/other") }),
      toReview({
        fields: block().replace("unknowns: []", 'unknowns:\n  - q: "x"\n    status: "open"'),
      }),
      toReview({ fields: `${block()}\n` }),
      toReview({ story: `Extra text\n${STORY}` }),
    ];
    for (const diff of changed) expect(rules(diff)).toEqual(["transition"]);
    // A park entry added and a criterion ticked are the allowed edits.
    expect(
      rules(toReview({ fields: block(PARK), checked: true, notes: "n", summary: "s" })),
    ).toEqual([]);
  });

  it("refuses a transition the story lane has no row for", () => {
    for (const [from, to] of [
      ["Done", "In Progress"],
      ["Refined", "In Review"],
    ] as const) {
      expect(rules(diffOf(task({ status: from }), task({ status: to })))).toEqual(["transition"]);
    }
  });

  it("refuses when a fact is missing or empty, or the base task has no field block that parses", () => {
    const diff = diffOf(READY, task({ status: "In Review" }));
    for (const own of [
      { ...OWN, headRef: null },
      { ...OWN, headRef: "" },
      { ...OWN, headRepo: null },
      { ...OWN, headRepo: "" },
      { ...OWN, baseRepo: null },
      { ...OWN, baseRepo: "" },
    ]) {
      expect(rules(diff, own)).toEqual(["transition"]);
    }
    const noBlock = task({ status: "Ready", fields: "" });
    expect(rules(diffOf(noBlock, task({ status: "In Review", fields: "" })))).toEqual([
      "transition",
    ]);
    const broken = task({ status: "Ready", fields: "```dipo\nbranch: [\n```" });
    expect(
      rules(diffOf(broken, task({ status: "In Review", fields: "```dipo\nbranch: [\n```" }))),
    ).toContain("transition");
    // A base branch of another story does not count, whatever the head ref says.
    const other = task({ status: "Ready", fields: block([], "TASK-9/x") });
    const after = task({ status: "In Review", fields: block([], "TASK-9/x") });
    expect(rules(diffOf(other, after), { ...OWN, headRef: "TASK-9/x" })).toEqual(["transition"]);
  });
});
