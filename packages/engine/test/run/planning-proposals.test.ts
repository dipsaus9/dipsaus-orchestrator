// The proposals of a planning session (DIPO-450): the blocks of an answer are read against the
// contract's schema and the Story line check; a valid one is shown in the planning view with its
// number, tier and why; an invalid one is refused with its problems, shown in the view and sent to
// the session as its next message, at most `AUTO_REFUSALS_MAX` answers in a row. A confirmed
// proposal becomes lane targets to the story standard.
// A proposal that claims a status is refused by the schema in every kind and part, and nothing
// reaches the lane or the gate before the maintainer confirms (DIPO-495).

import { describe, expect, it } from "bun:test";

import {
  PLANNING_PROPOSAL_CAPS,
  type PlanningAdrLine,
  PlanningView,
} from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { revisedDescription, storyDescription } from "../../src/backlog/lane";
import { CommandError } from "../../src/commands/errors";
import {
  AUTO_REFUSALS_MAX,
  fileTargetOf,
  proposalBlocks,
  readProposals,
  refusalMessage,
  reviseTargetOf,
  storyFieldsOf,
} from "../../src/run/planning-proposals";
import type { PlanningSessionsDeps } from "../../src/run/planning-session";
import { summarySections } from "../../src/story-store/planning";
import { openTestState } from "../commands/helpers";
import {
  blocksOf,
  ADR_FILE,
  ADR_QUOTE,
  BRIEF,
  DECISION_FILES,
  FIX_PROPOSAL,
  commandContext,
  NO_SUMMARY,
  planningWorld,
  type PlanningWorld,
  ROSTER_FILES,
  STORY_PROPOSAL,
  SUMMARY,
  until,
  settleCards,
} from "./planning-world";

const readRostered = (text: string) =>
  readProposals(text, { files: ROSTER_FILES, openStories: () => [] }, undefined, DECISION_FILES);

const withWorld = (fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir));
    } finally {
      t.state.close();
    }
  });

const viewOf = (w: PlanningWorld): PlanningView | null =>
  w.sessions.view(w.office.officeId as never);

/** The texts the session got on stdin after its start, in order. */
const messagesOf = (w: PlanningWorld): string[] =>
  w.sent.flatMap((ops) =>
    ops.flatMap((op) => ("write" in op && typeof op.write === "string" ? [op.write] : [])),
  );

describe("reading proposal blocks (DIPO-450)", () => {
  it("finds every block of an answer, and an unclosed one", () => {
    expect(proposalBlocks("a\n```dipo-proposal\n{}\n```\nb\n```dipo-proposal\n[1]")).toEqual([
      "{}",
      null,
    ]);
    expect(proposalBlocks("```json\n{}\n```")).toEqual([]);
  });

  it("takes a valid proposal and refuses one that fails the schema, with every problem", () => {
    const reads = readRostered(
      blocksOf(STORY_PROPOSAL, {
        ...STORY_PROPOSAL,
        tier: "XL",
        criteria: ["short"],
        context: "Story: a second Story line",
        references: ["backlog/tasks/x.md"],
      }),
    );
    expect(reads[0]).toEqual({ ok: true, proposal: STORY_PROPOSAL });
    expect(reads[1]?.ok).toBe(false);
    const problems = reads[1]?.ok === false ? reads[1].problems : [];
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining("tier"),
        expect.stringContaining("criteria.0"),
        expect.stringContaining("context: holds a Story: line"),
        expect.stringContaining("references.0"),
      ]),
    );
  });

  it("refuses a story, split and refine without a role, and one whose role is not in the roster (DIPO-476)", () => {
    const { role: _role, ...bare } = STORY_PROPOSAL;
    const { kind: _kind, why: _why, ...story } = STORY_PROPOSAL;
    const { role: _storyRole, ...bareStory } = story;
    const reads = readRostered(
      blocksOf(
        bare,
        {
          kind: "split",
          id: "TASK-2",
          edit: { dependencies: [], summary: NO_SUMMARY },
          story: bareStory,
          why: "Split.",
        },
        { ...bare, kind: "refine", draft: "DRAFT-1" },
        { ...STORY_PROPOSAL, role: "designer" },
        {
          kind: "split",
          id: "TASK-2",
          edit: { dependencies: [], summary: NO_SUMMARY },
          story: { ...story, role: "x" },
          why: "Split.",
        },
        { ...STORY_PROPOSAL, kind: "refine", draft: "DRAFT-1", role: "designer" },
        { ...STORY_PROPOSAL, role: "developer" },
      ),
    );
    const problems = reads.map((read) => (read.ok ? [] : [...read.problems]));
    expect(problems[0]?.join(" ")).toContain("role");
    expect(problems[1]?.join(" ")).toContain("story.role");
    expect(problems[2]?.join(" ")).toContain("role");
    expect(problems[3]).toEqual([expect.stringContaining("roster has developer")]);
    expect(problems[4]).toEqual([expect.stringContaining("roster has developer")]);
    expect(problems[5]).toEqual([expect.stringContaining("roster has developer")]);
    expect(reads[6]?.ok).toBe(true);
  });

  it("refuses a Story line the Ready gate would fail, JSON that does not parse and an empty edit", () => {
    const reads = readRostered(
      [
        blocksOf({ ...STORY_PROPOSAL, storyLine: "Export as CSV" }),
        "```dipo-proposal\n{ not json\n```",
        blocksOf({ kind: "edit", id: "TASK-2", summary: NO_SUMMARY, why: "Nothing changes." }),
      ].join("\n"),
    );
    expect(reads.map((read) => read.ok)).toEqual([false, false, false]);
    const problems = reads.flatMap((read) => (read.ok ? [] : read.problems));
    expect(problems[0]).toContain("storyLine: Story line does not read");
    expect(problems[1]).toContain("not one JSON object");
    expect(problems[2]).toContain("an edit changes at least one field");
  });

  it("takes an edit or split with only dependencies, and an empty list, and refuses too many", () => {
    const { kind: _kind, why: _why, ...story } = STORY_PROPOSAL;
    const reads = readRostered(
      blocksOf(
        {
          kind: "edit",
          id: "TASK-2",
          summary: NO_SUMMARY,
          dependencies: ["TASK-1"],
          why: "Order.",
        },
        { kind: "edit", id: "TASK-2", summary: NO_SUMMARY, dependencies: [], why: "Clear." },
        {
          kind: "split",
          id: "TASK-2",
          edit: { dependencies: ["TASK-1"], summary: NO_SUMMARY },
          story,
          why: "Split.",
        },
        {
          kind: "edit",
          id: "TASK-2",
          summary: NO_SUMMARY,
          dependencies: Array.from(
            { length: PLANNING_PROPOSAL_CAPS.dependencies + 1 },
            (_, i) => `TASK-${i + 1}`,
          ),
          why: "Too many.",
        },
      ),
    );
    expect(reads.map((read) => read.ok)).toEqual([true, true, true, false]);
    const problems = reads[3]?.ok === false ? reads[3].problems : [];
    expect(problems[0]).toContain("dependencies");
  });

  it("tells the session which blocks were refused and why", () => {
    const text = refusalMessage([
      ["tier: Invalid option"],
      ["criteria: Too small", "why: Required"],
    ]);
    expect(text).toStartWith("[dipo] dipo refused 2 proposal blocks of your last answer");
    expect(text).toContain("- block 1 of the refused ones: tier: Invalid option");
    expect(text).toContain("- block 2 of the refused ones: criteria: Too small; why: Required");
  });
});

describe("a proposal as planning-lane targets (DIPO-450)", () => {
  it("files a new story with its Story line, context, tier, criteria, references and test plan", () => {
    expect(fileTargetOf("run_1", 3, storyFieldsOf(STORY_PROPOSAL))).toEqual({
      run: "run_1",
      proposal: 3,
      title: "Export the stories as CSV",
      type: "feature",
      milestone: "m-3",
      tier: "M",
      role: "developer",
      description: `Story: ${STORY_PROPOSAL.storyLine}\n\nThe export reads the base, as the queue does.\n\n${summarySections(SUMMARY)}`,
      criteria: [...STORY_PROPOSAL.criteria],
      references: [...STORY_PROPOSAL.references],
      dependencies: [],
      testPlan: { entries: STORY_PROPOSAL.testPlan.entries },
    });
    expect(
      fileTargetOf("run_1", 1, {
        ...storyFieldsOf(STORY_PROPOSAL),
        type: "spike",
        testPlan: undefined,
      } as never).testPlan,
    ).toBeUndefined();
  });

  it("revises only the fields an edit gives, from Refined, Ready or Parked", () => {
    expect(
      reviseTargetOf("run_1", 2, {
        title: "New title",
        criteria: ["Exactly this one"],
        summary: NO_SUMMARY,
      }),
    ).toEqual({
      run: "run_1",
      proposal: 2,
      from: ["Refined", "Ready", "Parked", "To Do"],
      title: "New title",
      criteria: ["Exactly this one"],
    });
  });

  it("carries an edit's dependencies, upper-cased, into the revise target", () => {
    expect(
      reviseTargetOf("run_1", 2, {
        dependencies: ["task-1", "TASK-1", "TASK-3"],
        summary: NO_SUMMARY,
      }),
    ).toMatchObject({
      dependencies: ["TASK-1", "TASK-3"],
    });
    expect(reviseTargetOf("run_1", 2, { dependencies: [], summary: NO_SUMMARY })).toMatchObject({
      dependencies: [],
    });
  });

  it("replaces the Story line or the context of a description and keeps the field block", () => {
    const block = '```dipo\nbranch: "TASK-2/rename"\n```';
    const current = `Story: As maintainer I want the old line.\n\nOld context.\n\n${block}`;
    expect(revisedDescription(current, { storyLine: "As maintainer I want the new line." })).toBe(
      `Story: As maintainer I want the new line.\n\nOld context.\n\n${block}`,
    );
    expect(revisedDescription(current, { context: "New context." })).toBe(
      `Story: As maintainer I want the old line.\n\nNew context.\n\n${block}`,
    );
    expect(revisedDescription("Only context.", { storyLine: "As maintainer I want it." })).toBe(
      "Story: As maintainer I want it.\n\nOnly context.",
    );
    expect(storyDescription("As maintainer I want it.")).toBe("Story: As maintainer I want it.");
  });
});

describe("proposals in a planning session (DIPO-450)", () => {
  it("shows a valid proposal in the planning view with its number, tier and why", () =>
    withWorld(async (w) => {
      w.answerText = () => blocksOf(STORY_PROPOSAL);
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
      await until(() => viewOf(w)?.state === "waiting");
      await settleCards(w);
      const view = PlanningView.parse(viewOf(w));
      expect(view.proposals).toEqual([
        {
          n: 1,
          proposal: STORY_PROPOSAL,
          state: "open",
          // The world has no review session, so the card says so and still asks (0026).
          review: { round: 0, notDone: "no review session is available" },
          at: expect.any(String),
        },
      ]);
      expect(view.proposals?.[0]?.proposal).toMatchObject({ tier: "M", why: STORY_PROPOSAL.why });
      expect(view.refusals).toBeUndefined();
      // Nothing was sent back: the session waits for the maintainer.
      expect(messagesOf(w)).toEqual([]);
    }));

  it("refuses an invalid proposal with a message to the session and shows why, and stops after the cap", () =>
    withWorld(async (w) => {
      const invalid = { ...STORY_PROPOSAL, tier: "XL" };
      w.answerText = () => blocksOf(invalid);
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
      // Each refusal is the session's next message, and its answer is refused again, up to the cap.
      for (let i = 1; i <= AUTO_REFUSALS_MAX; i++) {
        await until(() => messagesOf(w).length === i);
        w.t.clock.advance(1_000);
        await until(() => viewOf(w)?.turns === i + 1 && viewOf(w)?.state === "waiting");
      }
      const sent = messagesOf(w);
      expect(sent).toHaveLength(AUTO_REFUSALS_MAX);
      expect(sent[0]).toContain("[dipo] dipo refused a proposal block of your last answer");
      expect(sent[0]).toContain("tier: Invalid option");
      const view = PlanningView.parse(viewOf(w));
      expect(view.proposals).toBeUndefined();
      expect(view.refusals?.at(-1)?.problems).toEqual([expect.stringContaining("tier")]);

      // After the cap the problems wait for the maintainer's next message, before their text.
      w.answerText = () => "Understood.";
      await w.sessions.message(commandContext(w), { text: "Use tier M." });
      const last = messagesOf(w).at(-1) ?? "";
      expect(last).toContain("[dipo] dipo refused a proposal block");
      expect(last).toContain("Use tier M.");
    }));

  it("edits and declines an open proposal by command, and tells the session with the next message", () =>
    withWorld(async (w) => {
      w.answerText = (n) =>
        n === 1
          ? blocksOf(STORY_PROPOSAL, { ...STORY_PROPOSAL, title: "Another export" })
          : "Noted.";
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
      await until(() => viewOf(w)?.state === "waiting");
      await settleCards(w);
      const ctx = commandContext(w);

      const edited = { ...STORY_PROPOSAL, tier: "S" } as const;
      expect((await w.sessions.edit(ctx, { proposal: 1, edited })).result).toEqual({
        run: viewOf(w)?.run ?? "",
        proposal: 1,
      });
      const kind = await w.sessions
        .edit(ctx, {
          proposal: 1,
          edited: {
            kind: "edit",
            id: "TASK-2",
            why: "w",
            title: "Other title",
            summary: NO_SUMMARY,
          },
        })
        .catch((error: unknown) => error);
      expect((kind as CommandError).error.code).toBe("planning.kindChanged");
      const invalid = await w.sessions
        .edit(ctx, { proposal: 1, edited: { ...STORY_PROPOSAL, storyLine: "Export as CSV" } })
        .catch((error: unknown) => error);
      expect((invalid as CommandError).error.code).toBe("planning.invalid");

      expect((await w.sessions.decline(ctx, { proposal: 2 })).result.state).toBe("declined");
      expect((await w.sessions.decline(ctx, { proposal: 2 })).changed).toBe(false);
      const unknown = await w.sessions
        .decline(ctx, { proposal: 9 })
        .catch((error: unknown) => error);
      expect((unknown as CommandError).error.code).toBe("planning.proposalUnknown");

      const view = PlanningView.parse(viewOf(w));
      expect(
        view.proposals?.map((p) => [
          p.n,
          p.state,
          p.edited ?? false,
          p.proposal.kind === "story" ? p.proposal.tier : null,
        ]),
      ).toEqual([
        [1, "open", true, "S"],
        [2, "declined", false, "M"],
      ]);

      await w.sessions.message(ctx, { text: "Go on." });
      const last = messagesOf(w).at(-1) ?? "";
      expect(last).toContain("[dipo] The maintainer edited proposal 1");
      expect(last).toContain("[dipo] The maintainer declined proposal 2");
      expect(last.indexOf("Go on.")).toBeGreaterThan(
        last.indexOf("[dipo] The maintainer declined"),
      );
    }));

  it("refuses to confirm without a backlog lane, and names a declined proposal closed", () =>
    withWorld(async (w) => {
      w.answerText = () => blocksOf(STORY_PROPOSAL, { ...STORY_PROPOSAL, title: "Another export" });
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
      await until(() => viewOf(w)?.state === "waiting");
      await settleCards(w);
      const ctx = commandContext(w);
      const noLane = await w.sessions
        .confirm(ctx, { proposal: 1 })
        .catch((error: unknown) => error);
      expect((noLane as CommandError).error.code).toBe("planning.notFiled");
      await w.sessions.decline(ctx, { proposal: 2 });
      const closed = await w.sessions
        .confirm(ctx, { proposal: 2 })
        .catch((error: unknown) => error);
      expect((closed as CommandError).error.code).toBe("planning.proposalClosed");
    }));
});

// ---- Only the maintainer's confirm files a story, Ready or not (DIPO-495) -----------------------

describe("no planning path sets Ready without the maintainer's confirm (DIPO-495)", () => {
  it("refuses a proposal that claims a status, in every kind and part", () => {
    const { kind: _kind, why: _why, ...story } = STORY_PROPOSAL;
    const reads = readProposals(
      blocksOf(
        { ...STORY_PROPOSAL, status: "Ready" },
        {
          kind: "edit",
          id: "TASK-2",
          summary: NO_SUMMARY,
          title: "Renamed",
          status: "Ready",
          why: "Ready it.",
        },
        {
          kind: "split",
          id: "TASK-2",
          edit: { title: "Narrowed", status: "Ready", summary: NO_SUMMARY },
          story,
          why: "Two parts.",
        },
        {
          kind: "split",
          id: "TASK-2",
          edit: { title: "Narrowed", summary: NO_SUMMARY },
          story: { ...story, status: "Ready" },
          why: "Two parts.",
        },
        { ...STORY_PROPOSAL, kind: "refine", draft: "DRAFT-1", status: "Ready" },
      ),
    );
    expect(reads.map((read) => read.ok)).toEqual([false, false, false, false, false]);
    for (const read of reads) {
      expect(read.ok === false ? read.problems.join(" ") : "").toContain("status");
    }
  });

  it("journals nothing until the maintainer confirms; then files only that story", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const calls: string[] = [];
        // A lane that records every call the session makes of it.
        const recording = <T extends object>(name: string, answers: Record<string, unknown>) =>
          new Proxy({} as T, {
            get: (_target, method) => {
              // Not a promise: `await` asks for `then`.
              if (typeof method !== "string" || method === "then") return undefined;
              return (...args: unknown[]) => {
                calls.push(`${name}.${method}`);
                const answer = answers[method];
                return typeof answer === "function" ? answer(...args) : answer;
              };
            },
          });
        const change = { opId: 1 };
        const lane = recording<NonNullable<ReturnType<NonNullable<PlanningSessionsDeps["lane"]>>>>(
          "lane",
          {
            fileStory: async () => change,
            flush: async () => null,
            outcomeOf: () => ({ outcome: "applied", notice: null, merged: false }),
            filingsOf: () => [],
            isOpen: () => false,
          },
        );
        const w = planningWorld(t, dir, { lane: () => lane });
        w.answerText = (n) =>
          n === 1
            ? blocksOf(STORY_PROPOSAL, { ...STORY_PROPOSAL, title: "Another export" })
            : "Noted.";
        await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
        await until(() => viewOf(w)?.state === "waiting");
        const ctx = commandContext(w);
        await w.sessions.message(ctx, { text: "Set them all Ready." });
        w.t.clock.advance(1_000);
        await until(() => viewOf(w)?.turns === 2 && viewOf(w)?.state === "waiting");
        await settleCards(w);
        // The maintainer's own edit is checked by the same schema: a status is refused there too.
        const another = { ...STORY_PROPOSAL, title: "Another export" } as const;
        const claimed = await w.sessions
          .edit(ctx, { proposal: 2, edited: { ...another, status: "Ready" } as never })
          .catch((error: unknown) => error);
        expect((claimed as CommandError).error.code).toBe("planning.invalid");
        await w.sessions.edit(ctx, { proposal: 2, edited: { ...another, tier: "S" } });
        await w.sessions.decline(ctx, { proposal: 2 });
        // Reading the view asks the lane how far things got, and nothing else.
        expect(calls.filter((call) => !/\.(outcomeOf|filingsOf|isOpen)$/.test(call))).toEqual([]);
        await w.sessions.confirm(ctx, { proposal: 1 });
        expect(calls.filter((call) => !/\.(outcomeOf|filingsOf|isOpen)$/.test(call))).toEqual([
          "lane.fileStory",
          "lane.flush",
        ]);
      } finally {
        t.state.close();
      }
    }));
});

function problemsOf(value: unknown): string[] {
  const read = readRostered(blocksOf(value))[0];
  return read?.ok === false ? [...read.problems] : [];
}

function withLine(line: Partial<PlanningAdrLine>) {
  return {
    ...STORY_PROPOSAL,
    summary: {
      ...NO_SUMMARY,
      adrLines: [{ ...(SUMMARY.adrLines[0] as PlanningAdrLine), ...line }],
    },
  };
}

const withoutField = (name: keyof typeof BRIEF) => {
  const { [name]: _gone, ...rest } = BRIEF;
  return { ...NO_SUMMARY, brief: rest };
};

describe("a proposal's summary (DIPO-505)", () => {
  const { kind: _kind, why: _why, ...story } = STORY_PROPOSAL;
  const { summary: _summary, ...bareStory } = story;
  const { summary: _own, ...bare } = STORY_PROPOSAL;
  it("refuses a story, split, refine and edit without a summary, and takes empty lists", () => {
    const edit = { kind: "edit", id: "TASK-2", title: "Renamed", why: "w" };
    const split = { kind: "split", id: "TASK-2", why: "w" };
    for (const value of [
      bare,
      { ...bare, kind: "refine", draft: "DRAFT-1" },
      edit,
      { ...split, edit: { title: "Narrowed", summary: NO_SUMMARY }, story: bareStory },
      { ...split, edit: { title: "Narrowed" }, story },
    ]) {
      expect(problemsOf(value).join(" ")).toContain("summary");
    }
    for (const value of [
      { ...STORY_PROPOSAL, summary: NO_SUMMARY },
      { ...STORY_PROPOSAL, kind: "refine", draft: "DRAFT-1", summary: NO_SUMMARY },
      { ...edit, summary: NO_SUMMARY },
      {
        ...split,
        edit: { title: "Narrowed", summary: NO_SUMMARY },
        story: { ...story, summary: NO_SUMMARY },
      },
    ]) {
      expect(problemsOf(value)).toEqual([]);
    }
  });

  it("refuses a summary without its brief or with a brief field missing or wrong, and takes a full one (DIPO-615)", () => {
    const { kind: _k, why: _w, ...fields } = STORY_PROPOSAL;
    const { brief: _b, ...noBrief } = NO_SUMMARY;
    const split = { kind: "split", id: "TASK-2", why: "w" };
    const carrying = (summary: unknown) => [
      { ...STORY_PROPOSAL, summary },
      { ...STORY_PROPOSAL, kind: "refine", draft: "DRAFT-1", summary },
      { ...FIX_PROPOSAL, summary },
      { kind: "edit", id: "TASK-2", title: "Renamed", why: "w", summary },
      {
        ...split,
        edit: { title: "Narrowed", summary: NO_SUMMARY },
        story: { ...fields, summary },
      },
      { ...split, edit: { title: "Narrowed", summary }, story: { ...fields, summary: NO_SUMMARY } },
    ];
    for (const value of carrying(noBrief)) {
      expect(problemsOf(value).join(" ")).toContain("brief");
    }
    for (const name of Object.keys(BRIEF) as (keyof typeof BRIEF)[]) {
      for (const value of carrying(withoutField(name))) {
        expect(problemsOf(value).join(" ")).toContain(`brief.${name}`);
      }
    }
    for (const value of carrying({ ...NO_SUMMARY, brief: { ...BRIEF, change: "task" } })) {
      expect(problemsOf(value).join(" ")).toContain("brief.change");
    }
    for (const change of ["feature", "improvement", "bug"] as const) {
      for (const value of carrying({ ...NO_SUMMARY, brief: { ...BRIEF, change } })) {
        // A fix's limits need the loaded base, which this test has no use for.
        expect(problemsOf(value).filter((line) => !line.includes("a fix's limits"))).toEqual([]);
      }
    }
    const tooLong = { ...NO_SUMMARY, brief: { ...BRIEF, how: "a\nb\nc\nd\ne\nf" } };
    expect(problemsOf({ ...STORY_PROPOSAL, summary: tooLong }).join(" ")).toContain("brief.how");
    const twoLines = { ...NO_SUMMARY, brief: { ...BRIEF, problem: "a\nb" } };
    expect(problemsOf({ ...STORY_PROPOSAL, summary: twoLines }).join(" ")).toContain(
      "brief.problem",
    );
  });

  it("writes the brief's sections in order above the three lists (DIPO-615)", () => {
    const text = summarySections(SUMMARY);
    const titles = text.split("\n").filter((line) => line.startsWith("## "));
    expect(titles).toEqual([
      "## Change",
      "## Problem",
      "## Cause",
      "## Seen",
      "## Origin",
      "## Fix",
      "## How",
      "## Effort",
      "## Architecture",
      "## What it does not do",
      "## ADR lines that change",
      "## Risks and choices",
    ]);
    expect(text).toContain(`## How\n${BRIEF.how}\n\n## Effort`);
    const { brief: _b, ...old } = SUMMARY;
    expect(summarySections(old as typeof SUMMARY).startsWith("## What it does not do")).toBe(true);
  });

  it("takes a quote within one line of its decision file and a new line without one", () => {
    expect(problemsOf(STORY_PROPOSAL)).toEqual([]);
    expect(problemsOf(withLine({ quote: "one line of why" }))).toEqual([]);
    expect(problemsOf(withLine({ quote: null }))).toEqual([]);
  });

  it("refuses a quote changed by one character, naming the file and the section", () => {
    const problems = problemsOf(withLine({ quote: `${ADR_QUOTE}!` }));
    expect(problems).toEqual([
      expect.stringContaining(`${ADR_FILE}, section 2: the quote is not word for word`),
    ]);
    // A quote that spans two lines is no quote of one line.
    expect(problemsOf(withLine({ quote: "# 0022\n\n- A new" }))).not.toEqual([]);
  });

  it("refuses a file outside docs/decisions/, and a decision file the base lacks", () => {
    for (const file of ["README.md", "docs/decisions/../vision.md", "docs/decisions/x/y.md"]) {
      expect(problemsOf(withLine({ file, quote: null })).join(" ")).toContain(
        `${file}, section 2: the file must be a .md file directly under docs/decisions/`,
      );
    }
    expect(problemsOf(withLine({ file: "docs/decisions/0099-none.md" })).join(" ")).toContain(
      "the file is not on the base",
    );
  });

  it("refuses the maintainer's edit of a proposal with a quote not in its file", () =>
    withWorld(async (w) => {
      w.answerText = (n) => (n === 1 ? blocksOf(STORY_PROPOSAL) : "Noted.");
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
      await until(() => viewOf(w)?.state === "waiting");
      await settleCards(w);
      const ctx = commandContext(w);
      const edited = withLine({ quote: `${ADR_QUOTE}!` });
      const refused = (await w.sessions
        .edit(ctx, { proposal: 1, edited })
        .catch((error: unknown) => error)) as CommandError;
      expect(refused.error.code).toBe("planning.invalid");
      expect(refused.error.message).toContain(`${ADR_FILE}, section 2: the quote is not word`);
      const good = withLine({ quote: "one line of why" });
      expect((await w.sessions.edit(ctx, { proposal: 1, edited: good })).changed).toBe(true);
    }));
});
