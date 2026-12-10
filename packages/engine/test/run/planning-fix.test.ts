// A fix proposal (0026, DIPO-597): a story's fields without a tier and with a cause, held by the
// seven limits of 0026. Code refuses a fix that breaks one when the block is read, when the
// maintainer edits it and again at the Yes, and the refusal says to propose it as a story. A
// confirmed fix is filed through the planning lane as a tier S story. It fails closed: without the
// base's code owners file, or when a check cannot be made, nothing is journaled.

import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  FilingReviewAnswer,
  type OfficeId,
  type PlanningView,
  PlanningProposal,
} from "@dipsaus-orchestrator/contract";
import { withBareRemote, withTempDir } from "@dipsaus-orchestrator/testkit";

import { allEntries, FILE_KIND, fileKind, planningLane } from "../../src/backlog/lane";
import { backlogStoryStore } from "../../src/backlog/store";
import { CommandError } from "../../src/commands/errors";
import { evaluateGate } from "../../src/gate";
import { readGateInput } from "../../src/gate-decisions";
import { renderRoleFile } from "../../src/roles/file";
import {
  type FixFacts,
  fixStoryOf,
  readProposals,
  type RoleFacts,
} from "../../src/run/planning-proposals";
import {
  answerCountOf,
  outcomeOf,
  settableOf,
  tierMilestoneBlocks,
} from "../../src/run/filing-review";
import { pathForms } from "../../src/story-store/protected";
import { openTestState } from "../commands/helpers";
import { DEFAULT_CONFIG } from "../gate/fixtures";
import { BACKLOG_FIXTURE, laneSetup, publish } from "../backlog/lane/helpers";
import {
  blocksOf,
  CODEOWNERS_TEXT,
  commandContext,
  FIX_PROPOSAL,
  planningWorld,
  type PlanningWorld,
  type PlanningWorldOptions,
  ROSTER_FILES,
  settleCards,
  STORY_PROPOSAL,
  until,
} from "./planning-world";

const ROSTER: RoleFacts = {
  files: new Map([
    ...ROSTER_FILES,
    [
      ".dipo/roles/designer.md",
      renderRoleFile({ purpose: "Designs", instructions: "Design.", kind: "design" }),
    ],
    [
      ".dipo/roles/writer.md",
      renderRoleFile({ purpose: "Writes", instructions: "Write.", kind: "docs" }),
    ],
  ]),
  openStories: () => [],
};

const facts = (over: Partial<FixFacts> = {}): FixFacts => ({
  codeowners: CODEOWNERS_TEXT,
  storyFolders: ["backlog"],
  securityPhrases: DEFAULT_CONFIG.story.securityPhrases,
  dependencyDone: () => true,
  ...over,
});

/** The problems of reading `value` as a block of an answer, none when it is valid. */
function problemsOf(value: unknown, over?: Partial<FixFacts> | null): string[] {
  const [read] = readProposals(
    blocksOf(value),
    ROSTER,
    undefined,
    undefined,
    over === null ? undefined : { fixes: facts(over) },
  );
  if (read === undefined) throw new Error("no block read");
  return read.ok ? [] : [...read.problems];
}

const fix = (change: Record<string, unknown>) => ({ ...FIX_PROPOSAL, ...change });

describe("a fix proposal in the contract (0026)", () => {
  it("passes with a cause and no tier, and is refused with a tier, without a cause or with a cause that names no file and line", () => {
    expect(PlanningProposal.safeParse(FIX_PROPOSAL).success).toBe(true);
    expect(PlanningProposal.safeParse({ ...FIX_PROPOSAL, tier: "S" }).success).toBe(false);
    const { cause: _cause, ...none } = FIX_PROPOSAL;
    expect(PlanningProposal.safeParse(none).success).toBe(false);
    expect(PlanningProposal.safeParse(fix({ cause: "it reads past the end" })).success).toBe(false);
    expect(problemsOf(FIX_PROPOSAL)).toEqual([]);
  });

  it("files as a tier S story whose context opens with the cause", () => {
    const parsed = PlanningProposal.parse(fix({ context: "It is read in one place." }));
    if (parsed.kind !== "fix") throw new Error("expected a fix");
    const story = fixStoryOf(parsed);
    expect(story.tier).toBe("S");
    expect(story.context).toBe(
      "Cause: src/probe.ts:12 reads one line past the end of the file\n\nIt is read in one place.",
    );
    expect(story).not.toHaveProperty("cause");
    expect(fixStoryOf(PlanningProposal.parse(FIX_PROPOSAL) as never).context).toBe(
      "Cause: src/probe.ts:12 reads one line past the end of the file",
    );
  });
});

describe("the seven limits of a fix refuse, and tell the chat to propose a story (0026)", () => {
  const six = ["one", "two", "three", "four", "five", "six"].map(
    (word) => `The probe ${word} is checked`,
  );
  const nine = Array.from({ length: 9 }, (_, n) => `src/probe${n}.ts`);

  it.each([
    ["1 criteria", fix({ criteria: six }), "limit 1: a fix has at most 5 criteria"],
    ["1 references", fix({ references: nine }), "limit 1: a fix has at most 8 references"],
    ["2", fix({ references: ["docs/decisions/0001-x.md"] }), "limit 2"],
    ["3 code owners", fix({ references: ["install.sh"] }), "limit 3"],
    ["3 release path folder", fix({ references: [".github/workflows/ci.yml"] }), "limit 3"],
    ["3 protected", fix({ references: [".dipo/office.yaml"] }), "limit 3"],
    ["4 title", fix({ title: "Tighten the guard of the probe" }), "limit 4"],
    [
      "4 story line",
      fix({
        storyLine:
          "As maintainer I want the sandbox setting to apply so that the probe never leaves its box.",
      }),
      "limit 4",
    ],
    ["5 spike", fix({ type: "spike", testPlan: undefined }), "limit 5: a fix is no spike"],
    [
      "5 not applicable",
      fix({ testPlan: { notApplicable: "Nothing to test here, it is text" } }),
      "limit 5: a fix changes behaviour",
    ],
    ["7 design", fix({ role: "designer" }), "limit 7"],
  ])("limit %s", (_name, value, expected) => {
    const problems = problemsOf(value);
    expect(problems.some((problem) => problem.includes(expected))).toBe(true);
    expect(problems.filter((problem) => problem.includes("limit"))).toSatisfy((list: string[]) =>
      list.every((problem) => problem.endsWith("propose it as a story")),
    );
  });

  it("limit 6: refuses a dependency that is not Done, and passes one that is", () => {
    const value = fix({ dependencies: ["TASK-7"] });
    expect(problemsOf(value, { dependencyDone: () => false })).toContain(
      "limit 6: dependency TASK-7 is not Done; a fix that waits is no fix; propose it as a story",
    );
    expect(problemsOf(value, { dependencyDone: (id) => id === "TASK-7" })).toEqual([]);
  });

  it("limit 7: a docs role passes, and a role outside the roster is refused", () => {
    expect(problemsOf(fix({ role: "writer" }))).toEqual([]);
    expect(problemsOf(fix({ role: "ghost" })).join(" ")).toContain("not in the roster");
  });

  it("holds the limits exactly: 5 criteria and 8 references pass", () => {
    const five = six.slice(0, 5);
    expect(problemsOf(fix({ criteria: five, references: nine.slice(0, 8) }))).toEqual([]);
  });
});

describe("the bypass forms of a fix's limits (0026)", () => {
  it.each([
    ["a leading ./", "./docs/decisions/0001-x.md", "limit 2"],
    ["a doubled leading ./", "././docs/decisions/0001-x.md", "limit 2"],
    ["a dot segment inside", "docs/./decisions/0001-x.md", "limit 2"],
    ["a doubled slash", "docs//decisions/0001-x.md", "limit 2"],
    ["mixed case", "Docs/Decisions/0001-x.md", "limit 2"],
    ["a leading ./ on the release path", "./install.sh", "limit 3"],
    ["mixed case on the release path", "Install.SH", "limit 3"],
    ["mixed case under CI", ".GitHub/workflows/ci.yml", "limit 3"],
    ["a dot segment under CI", ".github/./workflows/ci.yml", "limit 3"],
    ["mixed case on a protected file", ".Mcp.json", "limit 3"],
  ])("refuses a reference with %s", (_name, reference, expected) => {
    const problems = problemsOf(fix({ references: [reference] }));
    expect(problems.some((problem) => problem.includes(expected))).toBe(true);
  });

  it("refuses a reference with a look-alike character, and folds it to the folder it imitates", () => {
    // The schema's plain-path rule refuses the character at the door ...
    const problems = problemsOf(fix({ references: ["docs/ｄecisions/0001-x.md"] }));
    expect(problems.join(" ")).toContain("plain repo-relative path");
    expect(PlanningProposal.safeParse(fix({ references: ["docs/ｄecisions/a.md"] })).success).toBe(
      false,
    );
    // ... and the guard's own forms fold it, so a path that reached it would still be caught.
    expect(pathForms("docs/ｄecisions/a.md")).toContain("docs/decisions/a.md");
    expect(pathForms("./Docs//Decisions/a.md")).toEqual(["docs/decisions/a.md"]);
    expect(pathForms("../outside")).toEqual([]);
  });

  it.each([
    ["a plural", "Tighten the guards of the probe", "Fix the probe"],
    ["a plural deny rule", "Fix the deny rules of the probe", "Fix the probe"],
    ["a possessive", "Fix the guard's message", "Fix the probe"],
    ["a quoted phrase", 'Fix the "guard" of the probe', "Fix the probe"],
    ["a single-quoted phrase", "Fix the 'permission check' of the probe", "Fix the probe"],
    ["a hyphenated phrase", "Fix the permission-check of the probe", "Fix the probe"],
    ["capitals", "Fix the SANDBOX SETTING of the probe", "Fix the probe"],
    ["a compatibility form", "Fix the ｇuard of the probe", "Fix the probe"],
  ])("refuses a security phrase as %s in the title", (_name, title) => {
    expect(problemsOf(fix({ title })).some((problem) => problem.includes("limit 4"))).toBe(true);
  });

  it("refuses a security phrase in the Story line in plural and quoted form", () => {
    for (const phrase of ['the "guards"', "the 'deny rules'", "the guard​s"]) {
      const storyLine = `As maintainer I want ${phrase} to stay as they are so that the probe is safe.`;
      const problems = problemsOf(fix({ storyLine }));
      expect(problems.some((problem) => problem.includes("limit 4"))).toBe(true);
    }
  });

  it("does not take a word that only contains a phrase", () => {
    expect(problemsOf(fix({ title: "Fix the guardian of the probe" }))).toEqual([]);
    expect(problemsOf(fix({ title: "Fix the vanguard of the probe" }))).toEqual([]);
  });
});

describe("a fix fails closed (0026)", () => {
  it("is refused when the base's code owners file cannot be read", () => {
    const problems = problemsOf(FIX_PROPOSAL, { codeowners: null });
    expect(problems.join(" ")).toContain("code owners file cannot be read");
    expect(problems.every((problem) => problem.endsWith("propose it as a story"))).toBe(true);
  });

  it("is refused while the base is not loaded, and when a check throws", () => {
    expect(problemsOf(FIX_PROPOSAL, null).join(" ")).toContain("limits cannot be checked yet");
    const boom = problemsOf(fix({ dependencies: ["TASK-7"] }), {
      dependencyDone: () => {
        throw new Error("the index is gone");
      },
    });
    expect(boom.join(" ")).toContain("could not be checked (the index is gone)");
  });

  it("passes with no code owners file at all", () => {
    expect(problemsOf(FIX_PROPOSAL, { codeowners: "" })).toEqual([]);
  });
});

describe("a fix asks only its milestone (0026)", () => {
  const MILESTONES = [
    { id: "m-1", title: "The first" },
    { id: "m-3", title: "The third" },
  ];
  const parsed = PlanningProposal.parse(FIX_PROPOSAL);
  const fixSettable = settableOf(parsed);
  const storySettable = settableOf(PlanningProposal.parse(STORY_PROPOSAL));

  it("builds one Milestone question for a fix and never splits a proposal between blocks", () => {
    expect(fixSettable).toMatchObject({ tier: "S", milestone: "m-3", fix: true });
    expect(answerCountOf(fixSettable as never)).toBe(1);
    const asked = (n: number, settable: NonNullable<typeof fixSettable>) => ({
      n,
      title: `Proposal ${n}`,
      settable,
    });
    const [only] = tierMilestoneBlocks([asked(1, fixSettable as never)], MILESTONES);
    expect(only?.map((question) => question.header)).toEqual(["Milestone"]);
    expect(only?.[0]?.options[0]).toMatchObject({ label: "m-3", recommended: true });
    const blocks = tierMilestoneBlocks(
      [
        asked(1, fixSettable as never),
        asked(2, storySettable as never),
        asked(3, storySettable as never),
      ],
      MILESTONES,
    );
    expect(blocks.map((block) => block.map((question) => question.header))).toEqual([
      ["Milestone", "Tier", "Milestone"],
      ["Tier", "Milestone"],
    ]);
  });
});

describe("the filing review answers fix-size (0026)", () => {
  it("takes a fix-size finding as a finding", () => {
    const answer = {
      verdict: "findings",
      findings: [
        {
          kind: "fix-size" as const,
          evidence: "The cause spans src/probe.ts:12 and src/reader.ts:40, two modules.",
          change: "Propose it as a story.",
        },
      ],
    };
    expect(FilingReviewAnswer.safeParse(answer).success).toBe(true);
    expect(outcomeOf(answer)).toEqual({ kind: "findings", findings: answer.findings });
    expect(
      outcomeOf({ verdict: "findings", findings: [{ ...answer.findings[0], kind: "size" }] }),
    ).toMatchObject({
      kind: "not-done",
    });
  });
});

const withWorld = (options: () => PlanningWorldOptions, fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir, options()));
    } finally {
      t.state.close();
    }
  });

const viewOf = (w: PlanningWorld): PlanningView | null =>
  w.sessions.view(w.office.officeId as OfficeId);

/** Waits until `done` holds, moving the test clock so the session's events are read. */
const tick = (w: PlanningWorld, done: () => boolean) =>
  until(() => {
    w.t.clock.advance(1_000);
    return done();
  });

const MILESTONE_LIST = [{ id: "m-3", title: "The third" }];

describe("a fix in the planning session (0026)", () => {
  it("asks only the milestone, then shows the card with the review's fix-size finding", () => {
    const requests: string[] = [];
    return withWorld(
      () => ({
        milestones: () => MILESTONE_LIST,
        reviewer: () => ({
          run: async (request) => {
            requests.push(request.taskMessage("c".repeat(40)));
            return {
              kind: "answered",
              runId: "run_review",
              answer: {
                verdict: "findings",
                findings: [
                  {
                    kind: "fix-size" as const,
                    evidence: "Two modules (src/a.ts:1).",
                    change: "Make it a story.",
                  },
                ],
              },
            };
          },
        }),
      }),
      async (w) => {
        w.answerText = (n) => (n === 1 ? blocksOf(FIX_PROPOSAL) : "I stand by it.");
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Probe" });
        await until(() => viewOf(w)?.state === "waiting");
        const [block] = viewOf(w)?.questions ?? [];
        expect(block?.questions.map((question) => question.header)).toEqual(["Milestone"]);
        expect(viewOf(w)?.proposals).toBeUndefined();
        await w.sessions.answer(commandContext(w), {
          thread: (viewOf(w)?.session ?? viewOf(w)?.run) as never,
          block: block?.id ?? "",
          answers: [{ option: 0 }],
        });
        await tick(w, () => (viewOf(w)?.proposals?.length ?? 0) === 1);
        // The review got the fix as data, a fix is tier S whatever was asked.
        expect(requests[0]).toContain('"kind": "fix"');
        expect(requests[0]).toContain('"cause": "src/probe.ts:12');
        const [card] = viewOf(w)?.proposals ?? [];
        expect(card?.proposal).toMatchObject({ kind: "fix", milestone: "m-3" });
        expect(card?.proposal).not.toHaveProperty("tier");
        expect(card?.review?.findings?.[0]).toMatchObject({ kind: "fix-size" });
      },
    );
  });

  it("refuses an Edit that breaks a limit, for each limit, and keeps the proposal as it was", () =>
    withWorld(
      () => ({ milestones: () => MILESTONE_LIST }),
      async (w) => {
        w.answerText = (n) => (n === 1 ? blocksOf(FIX_PROPOSAL) : "Noted.");
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Probe" });
        await until(() => viewOf(w)?.state === "waiting");
        await settleCards(w);
        const edits: [string, Record<string, unknown>][] = [
          [
            "limit 1",
            { criteria: ["a", "b", "c", "d", "e", "f"].map((l) => `Criterion ${l} holds`) },
          ],
          ["limit 2", { references: ["./docs/decisions/0022-planning-sessions.md"] }],
          ["limit 3", { references: ["Install.sh"] }],
          ["limit 4", { title: "Loosen the guards of the probe" }],
          ["limit 5", { type: "spike", testPlan: undefined }],
          ["limit 6", { dependencies: ["TASK-99"] }],
          ["limit 7", { role: "ghost" }],
        ];
        for (const [limit, change] of edits) {
          const refused = await w.sessions
            .edit(commandContext(w), { proposal: 1, edited: fix(change) as never })
            .catch((error: unknown) => error);
          expect((refused as CommandError).error.code).toBe("planning.invalid");
          expect((refused as CommandError).error.message).toContain(
            limit === "limit 7" ? "roster" : limit,
          );
        }
        expect(viewOf(w)?.proposals?.[0]?.proposal).toMatchObject({ references: ["src/probe.ts"] });
        // An edit inside the limits is taken.
        const ok = await w.sessions.edit(commandContext(w), {
          proposal: 1,
          edited: fix({ title: "Stop the probe at the end of its file" }) as never,
        });
        expect(ok.changed).toBe(true);
      },
    ));

  it("refuses a fix whose block breaks a limit at the read, and tells the chat to propose a story", () =>
    withWorld(
      () => ({ milestones: () => MILESTONE_LIST }),
      async (w) => {
        w.answerText = (n) =>
          n === 1 ? blocksOf(fix({ references: ["docs/decisions/0001-x.md"] })) : "Noted.";
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Probe" });
        await tick(w, () =>
          w.sent.some((ops) =>
            ops.some((op) => "write" in op && String(op.write).includes("propose it as a story")),
          ),
        );
        expect(viewOf(w)?.proposals).toBeUndefined();
        expect(viewOf(w)?.questions ?? []).toHaveLength(0);
        expect(viewOf(w)?.refusals?.[0]?.problems.join(" ")).toContain("limit 2");
      },
    ));
});

/** The task file of `id` under `dir`, by its id prefix. */
function fileOf(dir: string, id: string): string {
  const tasks = join(dir, "backlog", "tasks");
  const name = readdirSync(tasks).find((file) => file.startsWith(`${id.toLowerCase()} - `));
  if (name === undefined) throw new Error(`no task file of ${id}`);
  return readFileSync(join(tasks, name), "utf8");
}

/** A repository with the milestone the fix names, published, and the lane set up on it. */
const setup = async (repo: Parameters<Parameters<typeof withBareRemote>[0]>[0]) => {
  mkdirSync(join(repo.dir, "backlog", "milestones"), { recursive: true });
  writeFileSync(
    join(repo.dir, "backlog", "milestones", "m-3 - rituals.md"),
    '---\nid: m-3\ntitle: "M3 Rituals"\n---\n',
  );
  await publish(repo);
  const s = await laneSetup(repo);
  s.kinds.set(FILE_KIND, fileKind);
  return s;
};

describe("a confirmed fix through the real lane (0026)", () => {
  it("files a tier S story that passes the Ready gate as any story, on the Yes", async () => {
    await withBareRemote(
      async (repo) => {
        const s = await setup(repo);
        const lane = s.lane();
        const w = planningWorld(s.t, repo.root, {
          office: s.office,
          lane: () => planningLane(lane),
          milestones: () => MILESTONE_LIST,
        });
        w.answerText = (n) => (n === 1 ? blocksOf(FIX_PROPOSAL) : "Noted.");
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Probe" });
        await until(() => viewOf(w)?.state === "waiting");
        await settleCards(w);
        const confirmed = await w.sessions.confirm(commandContext(w), { proposal: 1 });
        expect(confirmed.result.state).toBe("filed");
        const [id] = confirmed.result.stories;
        // The Yes journaled the filing with a start of origin chat, for the thread (0026).
        const filed = allEntries(s.office).filter((entry) => entry.kind === FILE_KIND);
        expect(filed).toHaveLength(1);
        expect(filed[0]?.target).toMatchObject({
          proposal: 1,
          start: { origin: "chat", thread: viewOf(w)?.run },
        });
        // The thread's line shows the fix waiting for its filing to land (0026).
        expect(viewOf(w)?.proposals?.[0]?.fixStart).toEqual({ state: "waiting" });
        const worktree = lane.worktreePath();
        const text = fileOf(worktree, id ?? "");
        expect(text).toContain("tier:S");
        expect(text).toContain("role:developer");
        expect(text).toContain("type: bug");
        expect(text).toContain("milestone: m-3");
        expect(text).toContain("Cause: src/probe.ts:12 reads one line past the end of the file");
        expect(text).toContain(`Story: ${FIX_PROPOSAL.storyLine}`);
        const input = await readGateInput(
          backlogStoryStore(s.cli),
          worktree,
          id ?? "",
          DEFAULT_CONFIG,
        );
        expect(
          evaluateGate(
            { ...input, roster: [{ name: "developer", code: true, kind: "code" }] },
            "ready",
          ).failures,
        ).toEqual([]);
      },
      { fixture: BACKLOG_FIXTURE },
    );
  }, 30_000);

  it("refuses at the Yes when the code owners file cannot be read, or owns a reference now, and journals nothing", async () => {
    await withBareRemote(
      async (repo) => {
        const s = await setup(repo);
        const lane = s.lane();
        let owners: string | null = CODEOWNERS_TEXT;
        const w = planningWorld(s.t, repo.root, {
          office: s.office,
          lane: () => planningLane(lane),
          milestones: () => MILESTONE_LIST,
          codeowners: () => owners,
        });
        w.answerText = (n) => (n === 1 ? blocksOf(FIX_PROPOSAL) : "Noted.");
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Probe" });
        await until(() => viewOf(w)?.state === "waiting");
        await settleCards(w);
        expect(viewOf(w)?.proposals).toHaveLength(1);

        const ctx = commandContext(w);
        // The base's code owners file became unreadable after the card asked.
        owners = null;
        const unreadable = await w.sessions.confirm(ctx, { proposal: 1 }).catch((e: unknown) => e);
        expect((unreadable as CommandError).error.code).toBe("planning.notFiled");
        expect((unreadable as CommandError).error.message).toContain("propose it as a story");
        // ... and then it owns the fix's file.
        owners = `${CODEOWNERS_TEXT}src/ @maintainer\n`;
        const owned = await w.sessions.confirm(ctx, { proposal: 1 }).catch((e: unknown) => e);
        expect((owned as CommandError).error.code).toBe("planning.notFiled");
        expect((owned as CommandError).error.message).toContain("limit 3");
        // Nothing reached the lane's journal or its worktree.
        expect(allEntries(s.office)).toEqual([]);
        const tasks = join(lane.worktreePath(), "backlog", "tasks");
        expect(
          existsSync(tasks) ? readdirSync(tasks).filter((f) => f.includes("probe")) : [],
        ).toEqual([]);
        expect(viewOf(w)?.proposals?.[0]?.state).toBe("open");
      },
      { fixture: BACKLOG_FIXTURE },
    );
  }, 30_000);
});
