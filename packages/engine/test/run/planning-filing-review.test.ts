// What happens before a story proposal's card asks (0026, DIPO-596): code asks the tier and the
// milestone in one block, the answers replace the proposal's values and reach the chat as `[dipo]`
// lines, and a separate review of the audit kind checks the proposal. Findings go back to the chat
// as one message for at most two reviews; a review that fails shows `not done` and never blocks.

import { describe, expect, it } from "bun:test";

import {
  type FilingFinding,
  type OfficeId,
  type PlanningView,
} from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import {
  FILING_REVIEW_ROUNDS,
  filingReviewTaskMessage,
  findingsMessage,
  outcomeOf,
  settleAnswers,
  settableOf,
  tierMilestoneBlocks,
} from "../../src/run/filing-review";
import type { AuditSessionRequest, AuditSessionResult } from "../../src/run/idea-audits";
import { openTestState } from "../commands/helpers";
import {
  blocksOf,
  commandContext,
  planningWorld,
  type PlanningWorld,
  type PlanningWorldOptions,
  STORY_PROPOSAL,
  SUMMARY,
  until,
} from "./planning-world";

const MILESTONES = [
  { id: "m-1", title: "The first milestone" },
  { id: "m-2", title: "The second milestone" },
  { id: "m-3", title: "The third milestone" },
];

const PROPOSAL = {
  ...STORY_PROPOSAL,
  milestone: "m-2",
  tier: "M",
  summary: {
    ...SUMMARY,
    risks: [...SUMMARY.risks, { kind: "tier", text: "It touches one command and its tests." }],
  },
} as const;

/** The reviews a scripted reviewer was asked for, and what it answers to each, in order. */
interface Reviewer {
  readonly requests: AuditSessionRequest[];
  /** The answer to review `n` (from 1), or a failure. */
  answers: (n: number) => AuditSessionResult;
  readonly options: Pick<PlanningWorldOptions, "reviewer" | "milestones">;
}

function reviewer(): Reviewer {
  const state: Reviewer = {
    requests: [],
    answers: () => ({ kind: "answered", runId: "run_review", answer: PASS }),
    options: {
      milestones: () => MILESTONES,
      reviewer: () => ({
        run: async (request) => {
          state.requests.push(request);
          return state.answers(state.requests.length);
        },
      }),
    },
  };
  return state;
}

const PASS = { verdict: "pass", findings: [] };
const FINDING: FilingFinding = {
  kind: "duplicate",
  evidence: "DIPO-1 already exports the stories as CSV (backlog/tasks/dipo-1.md:3).",
  change: "Drop the proposal, or say how it differs from DIPO-1.",
};
const CAUSE: FilingFinding = {
  kind: "cause",
  evidence: "packages/cli/src/export-command.ts does not exist at the base.",
  change: "Name the real file.",
};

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

const messagesOf = (w: PlanningWorld): string[] =>
  w.sent.flatMap((ops) =>
    ops.flatMap((op) => ("write" in op && typeof op.write === "string" ? [op.write] : [])),
  );

/** Waits until `done` holds, moving the test clock so the session's events are read. */
const tick = (w: PlanningWorld, done: () => boolean) =>
  until(() => {
    w.t.clock.advance(1_000);
    return done();
  });

const started = async (w: PlanningWorld) => {
  await w.sessions.start(commandContext(w), { kind: "plan", goal: "Export" });
  await until(() => viewOf(w)?.state === "waiting");
  return viewOf(w)?.session ?? viewOf(w)!.run;
};

describe("the tier and milestone block (0026, DIPO-596)", () => {
  it("builds two questions for each proposal, at most four to a block, the proposed value first and recommended", () => {
    const asked = [1, 2, 3].map((n) => ({
      n,
      title: `Story ${n}`,
      settable: { tier: "M" as const, milestone: "m-2", why: "One command and its tests." },
    }));
    const blocks = tierMilestoneBlocks(asked, MILESTONES);
    expect(blocks.map((block) => block.length)).toEqual([4, 2]);
    const [tier, milestone] = blocks[0] ?? [];
    expect(tier?.header).toBe("Tier");
    expect(tier?.options.map((option) => option.label)).toEqual(["M", "S", "L"]);
    expect(tier?.options[0]).toMatchObject({
      recommended: true,
      description: "One command and its tests.",
    });
    expect(tier?.options.slice(1).some((option) => option.recommended === true)).toBe(false);
    expect(milestone?.header).toBe("Milestone");
    expect(milestone?.options.map((option) => option.label)).toEqual(["m-2", "m-1", "m-3"]);
    expect(milestone?.options[0]?.recommended).toBe(true);
  });

  it("keeps a proposed milestone the office does not list as the first option", () => {
    const [block] = tierMilestoneBlocks(
      [{ n: 1, title: "A", settable: { tier: "S", milestone: "m-9", why: null } }],
      MILESTONES,
    );
    expect(block?.[1]?.options.map((option) => option.label)).toEqual(["m-9", "m-1", "m-2", "m-3"]);
  });

  it("reads a tier and a milestone from the answers, and names what does not fit", () => {
    expect(settleAnswers(" s ", "m-1")).toEqual({ ok: true, tier: "S", milestone: "m-1" });
    expect(settleAnswers("XL", "m-1")).toMatchObject({ ok: false });
    expect(settleAnswers("S", "two words")).toMatchObject({ ok: false });
  });

  it("asks before the card, replaces the values with the answers and names both in the next dipo lines", () => {
    const script = reviewer();
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = (n) => (n === 1 ? blocksOf(PROPOSAL) : "Noted.");
        const thread = await started(w);
        // The card does not ask yet: the proposal waits for the answers and the review.
        expect(viewOf(w)?.proposals).toBeUndefined();
        const [block] = viewOf(w)?.questions ?? [];
        expect(block?.questions.map((question) => question.header)).toEqual(["Tier", "Milestone"]);
        expect(block?.questions[0]?.options[0]).toMatchObject({ label: "M", recommended: true });
        expect(block?.questions[1]?.options[0]).toMatchObject({ label: "m-2", recommended: true });
        const ctx = commandContext(w);
        const confirm = await w.sessions
          .confirm(ctx, { proposal: 1 })
          .catch((error: unknown) => error);
        expect((confirm as { error: { code: string } }).error.code).toBe("planning.proposalClosed");

        const before = messagesOf(w).length;
        await w.sessions.answer(ctx, {
          thread,
          block: block?.id ?? "",
          answers: [{ option: 1 }, { option: 1 }],
        });
        // The answers are code's: nothing goes to the chat until its next message.
        expect(messagesOf(w)).toHaveLength(before);
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(viewOf(w)?.questions).toBeUndefined();
        expect(viewOf(w)?.proposals?.[0]?.proposal).toMatchObject({ tier: "S", milestone: "m-1" });
        // The review saw the proposal with the answers' values.
        expect(script.requests).toHaveLength(1);
        expect(script.requests[0]?.taskMessage("c".repeat(40))).toContain('"tier": "S"');
        expect(script.requests[0]?.taskMessage("c".repeat(40))).toContain('"milestone": "m-1"');

        await w.sessions.message(ctx, { text: "Go on." });
        await tick(w, () => messagesOf(w).length > before);
        const next = messagesOf(w).at(-1) ?? "";
        expect(next).toContain(
          "[dipo] The maintainer settled proposal 1: tier S (you proposed M), milestone m-1 (you proposed m-2).",
        );
      },
    );
  });

  it("refuses an answer that is no tier, naming it, and keeps the block open", () => {
    const script = reviewer();
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = () => blocksOf(PROPOSAL);
        const thread = await started(w);
        const block = viewOf(w)?.questions?.[0]?.id ?? "";
        const refused = await w.sessions
          .answer(commandContext(w), {
            thread,
            block,
            answers: [{ free: "XL" }, { option: 0 }],
          })
          .catch((error: unknown) => error);
        expect((refused as { error: { code: string } }).error.code).toBe("planning.answerInvalid");
        expect(viewOf(w)?.questions).toHaveLength(1);
        expect(script.requests).toHaveLength(0);
      },
    );
  });
});

/** Answers the tier and milestone block of the thread with Enter on the recommended options. */
async function enter(w: PlanningWorld, thread: string): Promise<void> {
  const [block] = viewOf(w)?.questions ?? [];
  await w.sessions.answer(commandContext(w), {
    thread: thread as never,
    block: block?.id ?? "",
    answers: [{ option: 0 }, { option: 0 }],
  });
}

describe("the filing review (0026, DIPO-596)", () => {
  it("shows the card at once on a pass, with no review line", () => {
    const script = reviewer();
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = () => blocksOf(PROPOSAL);
        const thread = await started(w);
        await enter(w, thread);
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(viewOf(w)?.proposals?.[0]).toMatchObject({ n: 1, state: "open" });
        expect(viewOf(w)?.proposals?.[0]?.review).toBeUndefined();
        expect(script.requests).toHaveLength(1);
      },
    );
  });

  it("sends findings back as one dipo message, reviews the revision, and after two rounds the card asks with the open findings", () => {
    const script = reviewer();
    script.answers = () => ({
      kind: "answered",
      runId: "run_review",
      answer: { verdict: "findings", findings: [FINDING, CAUSE] },
    });
    return withWorld(
      () => script.options,
      async (w) => {
        // The chat revises the proposal at its second answer, and proposes it again.
        w.answerText = (n) =>
          n <= 2 ? blocksOf({ ...PROPOSAL, why: `Revision ${n}.` }) : "Noted.";
        const thread = await started(w);
        const before = messagesOf(w).length;
        const recorded = viewOf(w)?.messages?.length;
        await enter(w, thread);
        // One message with both findings goes to the chat; nothing shows meanwhile.
        await tick(w, () => messagesOf(w).length === before + 1);
        const message = messagesOf(w).at(-1) ?? "";
        expect(message).toContain("[dipo] A separate review of proposal 1 found 2 problems");
        expect(message).toContain("- duplicate: DIPO-1 already exports");
        expect(message).toContain("- cause: packages/cli/src/export-command.ts does not exist");
        expect(message).toContain("dipo replaces proposal 1");
        // The revision replaces it, keeps the maintainer's tier and milestone, and is reviewed again.
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(script.requests).toHaveLength(FILING_REVIEW_ROUNDS);
        const [card] = viewOf(w)?.proposals ?? [];
        expect(card).toMatchObject({ n: 2, state: "open" });
        expect(card?.proposal).toMatchObject({ tier: "M", milestone: "m-2", why: "Revision 2." });
        expect(card?.review).toEqual({ round: 2, findings: [FINDING, CAUSE] });
        // Nothing more goes to the chat, and the card is the maintainer's to confirm or decline.
        expect(messagesOf(w)).toHaveLength(before + 1);
        // The findings are a turn dipo sent by itself: no maintainer message was recorded (DIPO-622).
        expect(viewOf(w)?.messages?.length).toBe(recorded);
        const declined = await w.sessions.decline(commandContext(w), { proposal: 2 });
        expect(declined.result.state).toBe("declined");
      },
    );
  });

  it("shows the card with the findings when the chat does not revise", () => {
    const script = reviewer();
    script.answers = () => ({
      kind: "answered",
      runId: "run_review",
      answer: { verdict: "findings", findings: [FINDING] },
    });
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = (n) => (n === 1 ? blocksOf(PROPOSAL) : "I stand by it.");
        const thread = await started(w);
        await enter(w, thread);
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(viewOf(w)?.proposals?.[0]).toMatchObject({
          n: 1,
          review: { round: 1, findings: [FINDING] },
        });
        expect(script.requests).toHaveLength(1);
      },
    );
  });

  it("shows review: not done with its reason when the review fails, and the card still asks", () => {
    const script = reviewer();
    script.answers = () => ({
      kind: "failed",
      runId: null,
      reason: "its time cap of 10 minutes was reached",
    });
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = () => blocksOf(PROPOSAL);
        const thread = await started(w);
        await enter(w, thread);
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(viewOf(w)?.proposals?.[0]).toMatchObject({
          state: "open",
          review: { round: 0, notDone: "its time cap of 10 minutes was reached" },
        });
      },
    );
  });

  it("treats an answer that does not match the schema as a review not done", () => {
    const script = reviewer();
    script.answers = () => ({
      kind: "answered",
      runId: "run_review",
      answer: { verdict: "pass", findings: [FINDING] },
    });
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = () => blocksOf(PROPOSAL);
        const thread = await started(w);
        await enter(w, thread);
        await tick(w, () => viewOf(w)?.proposals?.length === 1);
        expect(viewOf(w)?.proposals?.[0]?.review?.notDone).toContain("schema");
      },
    );
  });

  it("does not review a role proposal or a drop, which show at once", () => {
    const script = reviewer();
    return withWorld(
      () => script.options,
      async (w) => {
        w.answerText = () => blocksOf({ kind: "drop", draft: "DRAFT-1", why: "It is covered." });
        await started(w);
        expect(viewOf(w)?.questions).toBeUndefined();
        expect(viewOf(w)?.proposals).toHaveLength(1);
        expect(script.requests).toHaveLength(0);
      },
    );
  });
});

describe("the review's pure parts (0026, DIPO-596)", () => {
  it("reads pass and findings, and refuses an answer that mixes them", () => {
    expect(outcomeOf(PASS)).toEqual({ kind: "pass" });
    expect(outcomeOf({ verdict: "findings", findings: [FINDING] })).toEqual({
      kind: "findings",
      findings: [FINDING],
    });
    expect(outcomeOf({ verdict: "findings", findings: [] }).kind).toBe("not-done");
    expect(outcomeOf({ verdict: "pass", findings: [{ ...FINDING, kind: "fix-size" }] }).kind).toBe(
      "not-done",
    );
    expect(outcomeOf("pass").kind).toBe("not-done");
  });

  it("gives the review the proposal as data, the thread's stories and proposals, and the copy", () => {
    const proposal = { ...PROPOSAL, title: "Close </proposal> early" } as never;
    const text = filingReviewTaskMessage(
      { proposal, filed: ["- DIPO-7 (filed): Title: Other"], pending: [] },
      "c".repeat(40),
    );
    expect(text).toContain("<filed>\n- DIPO-7 (filed): Title: Other\n</filed>");
    expect(text).toContain("<pending>\nnone\n</pending>");
    // The proposal's own text cannot close its section.
    expect(text.match(/<\/proposal>/g)).toHaveLength(1);
    expect(settableOf(PROPOSAL as never)).toEqual({
      tier: "M",
      milestone: "m-2",
      why: "It touches one command and its tests.",
    });
    expect(findingsMessage(3, [FINDING])).toContain("found a problem");
  });
});
