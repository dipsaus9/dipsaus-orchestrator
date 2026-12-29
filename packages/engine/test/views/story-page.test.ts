// The story page and the diagnosis reads (0030) on a real state database: `story.page` shows the
// story's own text, its rounds against its caps, its fix rounds by source, the maintainer's steers
// with their delivery, the history with who did each step, the cost per role, the live lines and its
// actions; a parked story carries its diagnosis, and `story.why` returns the same diagnosis the chat's
// why digest prints first. Every result parses against the contract.

import { describe, expect, it } from "bun:test";

import {
  Diagnosis,
  RequestId,
  type RunId,
  StoryPage,
  type StoryPage as StoryPageT,
} from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { OfficeDirectory } from "../../src/commands/offices";
import { buildRegistry } from "../../src/commands/registry";
import type { OfficeHandle } from "../../src/db/office";
import { DESK_SOURCES } from "../../src/overview/desk";
import { FAILED_TEXT_RETRY_MS, storyPageFeature } from "../../src/overview/story-page";
import { executeRead } from "../../src/reads/execute";
import { appendRunStep, endRun } from "../../src/records/run-records";
import { storyHistory } from "../../src/views/history";
import { steerState, storyPageOf, storyTextOf } from "../../src/views/story-page";
import { whyOf } from "../../src/views/why";
import { memoryLogger } from "../db/helpers";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";
import { backlogLayout } from "../story-store/backlog";
import { type StartedRun, startRun } from "./helpers";

const DESCRIPTION = [
  "Story: As maintainer I want one page per story so that I see where it stands.",
  "",
  "The page reads what dipo records.",
  "",
  "```dipo",
  "branch: TASK-1/page",
  "```",
].join("\n");

const TEXT = storyTextOf(DESCRIPTION, [
  { index: 1, text: "The page shows the rounds" },
  { index: 2, text: "The page shows the cost" },
]);

let request = 0;
const nextRequest = (): RequestId => {
  request += 1;
  return RequestId.parse(`01J9ZK5Q8W3V4X6Y7Z${String(request).padStart(8, "0")}`);
};

function directory(office: OfficeHandle): OfficeDirectory {
  return {
    get: (id) => (id === office.officeId ? office : undefined),
    load: async () => ({ ok: true, office }),
  };
}

async function read<T>(
  t: TestState,
  office: OfficeHandle,
  name: string,
  story: string,
): Promise<T> {
  let texts = 0;
  const feature = storyPageFeature({
    desk: { ...DESK_SOURCES, stories: backlogLayout },
    text: async () => {
      texts += 1;
      return TEXT;
    },
  });
  const registry = buildRegistry([feature]);
  const call = async (): Promise<T> => {
    const reply = await executeRead(
      { registry, offices: directory(office), clock: t.clock },
      { requestId: nextRequest(), name, args: { office: office.officeId, story } },
    );
    if (!reply.ok) throw new Error(`${name} failed: ${reply.error.code} ${reply.error.message}`);
    return reply.result as T;
  };
  const first = await call();
  // A second read of an unchanged story reads its task file no more.
  await call();
  if (name === "story.page") expect(texts).toBe(1);
  return first;
}

async function withRun(
  fn: (t: TestState, office: OfficeHandle, started: StartedRun, dir: string) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      pass(t, office, [task("TASK-1", { title: "Show the story page", status: "Ready" })]);
      const started = startRun(t, office, "TASK-1", dir, { loopCap: 8, budget: 1_000_000 });
      await fn(t, office, started, dir);
    } finally {
      t.state.close();
    }
  });
}

function recordWork(t: TestState, office: OfficeHandle, started: StartedRun): void {
  const at = t.clock.now();
  office.immediate(() => {
    appendRunStep(office, started.run, "phase", "build", at);
    appendRunStep(office, started.run, "loop", "verify", at);
    appendRunStep(office, started.run, "loop", "verify", at);
    office.run(
      `insert into usage_totals (office_id, run_id, agent_id, model, role, tier, input, output,
         turns, elapsed_ms, updated_at, cost_micros)
       values ($office_id, $run, $agent, 'haiku', 'developer', 'S', 200000, 59000, 12, 1000, $at, 2700000)`,
      { run: started.run, agent: started.agent, at },
    );
    office.run(
      `insert into run_intents (office_id, run_id, intent_id, kind, detail, state, created_at, outcome)
       values ($office_id, $run, 1, 'steer', 'feedback steer req1 now Keep the old reader', 'resolved', $at, 'read'),
              ($office_id, $run, 2, 'steer', 'feedback verify - next Fix the two tests', 'pending', $at, null),
              ($office_id, $run, 3, 'steer', 'feedback steer req2 now And the new one', 'pending', $at, null),
              ($office_id, $run, 4, 'steer', 'feedback steer req3 now Never read', 'resolved', $at, 'unread'),
              ($office_id, $run, 5, 'steer', 'feedback ci - next Fix CI', 'pending', $at, null)`,
      { run: started.run, at },
    );
    office.run(
      `insert into feedback_items (office_id, run_id, item_id, source, signature, head_sha, round,
         repeat, intent_id, text, created_at)
       values ($office_id, $run, 1, 'verify', 's1', 'h1', 1, 0, 2, '2 tests fail', $at),
              ($office_id, $run, 2, 'verify', 's2', 'h1', 1, 0, 2, 'lint fails', $at),
              ($office_id, $run, 3, 'ci', 's3', 'h2', 2, 0, 5, 'CI shard 2 fails', $at),
              ($office_id, $run, 4, 'review', 's4', 'h2', 2, 0, 5, 'a finding', $at)`,
      { run: started.run, at },
    );
    office.run(
      `insert into output_chunks (office_id, run_id, source, from_offset, to_offset, agent_id, text, at)
       values ($office_id, $run, 'worker', 0, 40, $agent, $text, $at)`,
      {
        run: started.run,
        agent: started.agent,
        text: "bun test\nstory-page.test.ts · 2 pass\n",
        at,
      },
    );
  });
}

describe("story.page (0030)", () => {
  it("shows a running story's text, rounds, fix rounds, steers, history, cost, live lines and steer", () =>
    withRun(async (t, office, started) => {
      recordWork(t, office, started);
      const page = await read<StoryPageT>(t, office, "story.page", "TASK-1");
      expect(StoryPage.parse(page)).toEqual(page);
      expect(page).toMatchObject({
        at: t.clock.now(),
        story: "TASK-1",
        title: "Show the story page",
        lifecycle: "Ready",
        storyLine: "As maintainer I want one page per story so that I see where it stands.",
        description: "The page reads what dipo records.",
        diagnosis: null,
        pr: null,
      });
      expect(page.now.tone).toBe("plain");
      expect(page.now.text).toContain("loop 2 of 8");
      expect(page.criteria).toEqual([
        {
          n: 1,
          text: "The page shows the rounds",
          proof: expect.objectContaining({ kind: "none" }),
        },
        { n: 2, text: "The page shows the cost", proof: expect.objectContaining({ kind: "none" }) },
      ]);
      expect(page.rounds).toMatchObject({
        loops: { used: 2, cap: 8 },
        fixRounds: { count: 2, sources: { verify: 1, ci: 1, review: 0, conflict: 0 } },
        ciAttempts: { used: 0 },
        budget: { tokens: 259_000, tokenLimit: 1_000_000, turns: 12 },
      });
      expect(page.rounds?.budget.share).toBeCloseTo(0.259);
      // Only the maintainer's steers, with their delivery.
      expect(page.steers.map((s) => [s.text, s.state])).toEqual([
        ["Keep the old reader", "read"],
        ["And the new one", "pending"],
        ["Never read", null],
      ]);
      expect(page.history.map((e) => [e.actor, e.text.split(" (")[0]])).toEqual(
        expect.arrayContaining([
          ["dipo", `run ${started.run} started`],
          ["dipo", "fix round 1 sent"],
        ]),
      );
      expect(page.cost).toEqual([{ role: "developer", usd: 2.7, tokens: 259_000 }]);
      expect(page.live.map((line) => line.text)).toEqual([
        "bun test",
        "story-page.test.ts · 2 pass",
      ]);
      expect(page.actions).toEqual([
        {
          key: "M",
          label: "Steer",
          primary: false,
          argv: ["steer", "TASK-1", "--office", office.officeId],
          text: { position: "end" },
        },
      ]);
      expect(page.timeline.map((s) => [s.step, s.state])).toEqual([
        ["filed", "done"],
        ["ready", "done"],
        ["build", "now"],
        ["review", "todo"],
        ["ci", "todo"],
        ["merge", "todo"],
      ]);
    }));

  it("carries the diagnosis of a parked story, the review's proof and the question in its history", () =>
    withRun(async (t, office, started) => {
      const at = t.clock.now();
      office.immediate(() => {
        office.run(
          `insert into parks (office_id, park_id, key, story_id, run_id, reason, detail, at)
           values ($office_id, 1, $key, 'TASK-1', $run, 'ambiguous-spec', 'which reader stays', $at)`,
          { key: started.key, run: started.run, at },
        );
        office.run(
          `insert into questions (office_id, question_id, run_id, agent_id, kind, text, asked_at, park_id)
           values ($office_id, 'qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D', $run, $agent, 'question',
                   'Which reader stays?', $at, 1)`,
          { run: started.run, agent: started.agent, at },
        );
        office.run(
          `insert into review_verdicts (office_id, gate_id, run_id, key, round, model, commit_sha,
             code_tree_key, verdict, criteria, findings, summary, validation_notes, decided_at)
           values ($office_id, 'gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D', $run, $key, 1, 'sonnet', 'abc1234',
                   'tree', 'blocked', $criteria, '[]', 'one unmet', '', $at)`,
          {
            run: started.run,
            key: started.key,
            criteria: JSON.stringify([
              { n: 1, status: "met", evidence: "rounds.test.ts" },
              { n: 2, status: "unmet", evidence: "no cost row" },
            ]),
            at,
          },
        );
        endRun(office, started.run as RunId, at, "parked");
      });
      pass(t, office, [task("TASK-1", { title: "Show the story page", status: "Parked" })]);
      const page = await read<StoryPageT>(t, office, "story.page", "TASK-1");
      expect(StoryPage.parse(page)).toEqual(page);
      expect(page.diagnosis).toMatchObject({ state: "stopped", rule: "question-open" });
      expect(page.now).toEqual({ text: page.diagnosis?.cause ?? "", tone: "bad" });
      expect(page.actions[0]).toMatchObject({
        key: "t",
        argv: ["answer", "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", "--office", office.officeId],
        text: { flag: "--text" },
      });
      expect(page.criteria.map((c) => [c.n, c.proof.kind, c.proof.tone])).toEqual([
        [1, "review", "ok"],
        [2, "review", "bad"],
      ]);
      expect(page.history.map((e) => e.actor)).toEqual(
        expect.arrayContaining(["dipo", "developer", "reviewer"]),
      );
      expect(page.history.some((e) => e.text === "asked: Which reader stays?")).toBe(true);
      expect(page.timeline.find((s) => s.step === "review")).toMatchObject({
        state: "failed",
        ref: "round 1",
      });

      const why = await read<Diagnosis>(t, office, "story.why", "TASK-1");
      expect(Diagnosis.parse(why)).toEqual(why);
      expect(why).toEqual(page.diagnosis as Diagnosis);
      // The chat's why digest prints the same diagnosis first.
      const digest = whyOf(office, "TASK-1", { now: t.clock.now() });
      expect(digest?.diagnosis).toEqual(why);
      expect(digest?.lines[0]).toBe(`diagnosis: stopped; ${why.cause} (rule question-open)`);
    }));

  it("reads a task as a task, and keeps a failed read so the next poll does not read again", () =>
    withRun(async (t, office) => {
      const kinds: string[] = [];
      const feature = storyPageFeature({
        desk: { ...DESK_SOURCES, stories: backlogLayout },
        text: async (_office, _story, kind) => {
          kinds.push(kind);
          return null;
        },
      });
      const registry = buildRegistry([feature]);
      const readPage = async (): Promise<void> => {
        const reply = await executeRead(
          { registry, offices: directory(office), clock: t.clock },
          {
            requestId: nextRequest(),
            name: "story.page",
            args: { office: office.officeId, story: "TASK-1" },
          },
        );
        expect(reply.ok && (reply.result as StoryPageT).storyLine).toBeNull();
      };
      await readPage();
      await readPage();
      expect(kinds).toEqual(["task"]);
      // A failed read is tried again after a minute.
      t.clock.advance(FAILED_TEXT_RETRY_MS);
      await readPage();
      expect(kinds).toEqual(["task", "task"]);
    }));

  it("logs a failed read once per story and content hash, with its reason", () =>
    withRun(async (t, office) => {
      const logger = memoryLogger();
      let reads = 0;
      const feature = storyPageFeature({
        desk: { ...DESK_SOURCES, stories: backlogLayout },
        text: async () => {
          reads += 1;
          throw Object.assign(
            new Error("/office/_base/.git no longer points at /repo/.git/worktrees/_base"),
            { code: "git.worktreeChanged" },
          );
        },
        logger,
      });
      const registry = buildRegistry([feature]);
      const readPage = async (): Promise<void> => {
        const reply = await executeRead(
          { registry, offices: directory(office), clock: t.clock },
          {
            requestId: nextRequest(),
            name: "story.page",
            args: { office: office.officeId, story: "TASK-1" },
          },
        );
        expect(reply.ok && (reply.result as StoryPageT).description).toBeNull();
      };
      await readPage();
      await readPage();
      t.clock.advance(FAILED_TEXT_RETRY_MS);
      await readPage();
      // Read twice (once more after the retry wait), logged once.
      expect(reads).toBe(2);
      expect(logger.lines).toEqual([
        {
          level: "warn",
          message: "reading a story's text failed; its page shows no text",
          fields: {
            office: office.officeId,
            story: "TASK-1",
            kind: "task",
            hash: "hash-TASK-1",
            code: "git.worktreeChanged",
            reason: "/office/_base/.git no longer points at /repo/.git/worktrees/_base",
          },
        },
      ]);
      // A changed task file is read at once, and its failure is logged again.
      pass(t, office, [
        task("TASK-1", { title: "Show the story page", status: "Ready", contentHash: "hash-2" }),
      ]);
      await readPage();
      expect(reads).toBe(3);
      expect(logger.lines.map((line) => line.fields?.["hash"])).toEqual(["hash-TASK-1", "hash-2"]);
    }));

  it("has null text and numbered criteria when the story's text cannot be read", () =>
    withRun(async (t, office) => {
      const page = storyPageOf(office, "TASK-1", { now: t.clock.now() }, null);
      expect(page).not.toBeNull();
      expect(page?.storyLine).toBeNull();
      expect(page?.description).toBeNull();
      expect(storyPageOf(office, "TASK-99", { now: t.clock.now() }, null)).toBeNull();
    }));
});

describe("the story's history, which the chat's history tool prints", () => {
  it("lists the questions with their answers and each fix round by its first finding's source", () =>
    withRun(async (t, office, started) => {
      recordWork(t, office, started);
      const at = t.clock.now();
      office.immediate(() =>
        office.run(
          `insert into questions (office_id, question_id, run_id, agent_id, kind, text, asked_at,
             answer, answered_at, closed_at, closed_how)
           values ($office_id, 'qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D', $run, $agent, 'question',
                   'Per run or per story?', $at, 'Per run', $at, $at, 'answered')`,
          { run: started.run, agent: started.agent, at },
        ),
      );
      const lines = storyHistory(office, "TASK-1")?.lines ?? [];
      const iso = new Date(at).toISOString();
      expect(lines).toEqual(
        expect.arrayContaining([
          `${iso} asked: Per run or per story?`,
          `${iso} answered: Per run`,
          `${iso} fix round 1 sent (verify, 2 findings)`,
          `${iso} fix round 2 sent (ci, 2 findings)`,
        ]),
      );
    }));
});

describe("steerState", () => {
  it("is null for a steer never delivered", () => {
    expect(steerState("resolved", "read")).toBe("read");
    expect(steerState("resolved", "resumed")).toBe("sent");
    expect(steerState("resolved", "unread")).toBeNull();
    expect(steerState("failed", null)).toBeNull();
  });
});

describe("storyTextOf", () => {
  it("keeps the Story line apart and drops it and the field block from the description", () => {
    expect(TEXT).toEqual({
      storyLine: "As maintainer I want one page per story so that I see where it stands.",
      description: "The page reads what dipo records.",
      criteria: [
        { n: 1, text: "The page shows the rounds" },
        { n: 2, text: "The page shows the cost" },
      ],
    });
    expect(storyTextOf("No story line here.", []).storyLine).toBeNull();
  });
});
