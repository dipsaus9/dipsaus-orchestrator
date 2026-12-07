// The memory proposals of a planning session (DIPO-599, 0028): checked against the memory file on
// the base, turned into a lane target, and filed through the planning lane when confirmed.

import { describe, expect, it } from "bun:test";

import { OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { checkProposal, memoryTargetOf, type RoleFacts } from "../../src/run/planning-proposals";
import type { PlanningLane } from "../../src/story-store/planning";
import { openTestState } from "../commands/helpers";
import { blocksOf, commandContext, planningWorld, until } from "./planning-world";

const FILE = "- Tests never call Claude. (2026-12-01) [ADR 17]\n";

function facts(memory: string | undefined = FILE): RoleFacts {
  return {
    files: new Map(memory === undefined ? [] : [[".dipo/memory.md", memory]]),
    openStories: () => [],
  };
}

const ADD = {
  kind: "memory",
  action: "add",
  text: "The code wins.",
  why: "Decided today.",
} as const;

const problemsOf = (value: unknown, roles: RoleFacts | null = facts()): string[] => {
  const read = checkProposal(value, roles ?? undefined);
  return read.ok ? [] : [...read.problems];
};

describe("checking memory proposals", () => {
  it("accepts an add, an edit and a remove", () => {
    expect(checkProposal(ADD, facts()).ok).toBe(true);
    expect(
      checkProposal(
        { kind: "memory", action: "edit", rule: "Tests never call Claude.", adr: 17, why: "Ref." },
        facts(),
      ).ok,
    ).toBe(true);
    expect(
      checkProposal(
        { kind: "memory", action: "remove", rule: "Tests never call Claude.", why: "Stale." },
        facts(),
      ).ok,
    ).toBe(true);
    expect(checkProposal(ADD, facts(undefined)).ok).toBe(true);
  });

  it("refuses an edit or a remove of a rule the file does not hold", () => {
    expect(
      problemsOf({ kind: "memory", action: "remove", rule: "No such rule.", why: "x" }).join(),
    ).toContain('holds no rule with the text "No such rule."');
    expect(
      problemsOf({ kind: "memory", action: "edit", rule: "No.", text: "Other.", why: "x" }).join(),
    ).toContain("holds no rule");
  });

  it("refuses a rule over 240 characters and a 41st rule", () => {
    expect(problemsOf({ ...ADD, text: "x".repeat(241) }).join()).toContain("240");
    const full = Array.from({ length: 40 }, (_, n) => `- Rule ${n}. (2026-12-07)`).join("\n");
    expect(problemsOf(ADD, facts(full)).join()).toContain("holds 40 rules already");
  });

  it("refuses a malformed shape: an add without text, a path and an ADR together, a bad day", () => {
    expect(problemsOf({ kind: "memory", action: "add", why: "x" }).join()).toContain(
      "needs its text",
    );
    expect(problemsOf({ ...ADD, path: "docs/a.md", adr: 3 }).join()).toContain("not both");
    expect(problemsOf({ ...ADD, date: "yesterday" }).join()).toContain("must be a day");
    expect(
      problemsOf({ kind: "memory", action: "remove", rule: "a", text: "b", why: "x" }).join(),
    ).toContain("removal names only the rule");
  });

  it("refuses memory proposals while the files are not loaded, and in a roles session", () => {
    expect(problemsOf(ADD, null).join()).toContain("not loaded");
    const read = checkProposal(ADD, facts(), "roles");
    expect(read.ok).toBe(false);
  });
});

describe("the memory target", () => {
  it("gives an add the day of the confirm and an edit only the fields it names", () => {
    expect(memoryTargetOf("run", 1, ADD, "2026-12-09")).toEqual({
      run: "run",
      proposal: 1,
      action: "add",
      text: "The code wins.",
      date: "2026-12-09",
    });
    expect(
      memoryTargetOf(
        "run",
        2,
        { kind: "memory", action: "edit", rule: " Old. ", text: " New. ", adr: 5, why: "x" },
        "2026-12-09",
      ),
    ).toEqual({ run: "run", proposal: 2, action: "edit", rule: "Old.", text: "New.", adr: 5 });
  });
});

describe("confirming a memory proposal", () => {
  it("journals one memory operation in the lane, with no Ready gate, and tells the session", async () => {
    await withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const targets: unknown[] = [];
        const lane = {
          changeMemory: async (target: unknown) => {
            targets.push(target);
            return { opId: targets.length };
          },
          outcomeOf: () => ({ outcome: "applied", notice: null, merged: false }),
          flush: async () => null,
        } as unknown as PlanningLane;
        const w = planningWorld(t, dir, { lane: () => lane, roleFiles: () => facts().files });
        w.answerText = (n) =>
          n === 1
            ? blocksOf(ADD, {
                kind: "memory",
                action: "remove",
                rule: "Tests never call Claude.",
                why: "Stale.",
              })
            : "Noted.";
        const { run } = (
          await w.sessions.start(commandContext(w), { kind: "plan", goal: "Remember" })
        ).result;
        const officeId = OfficeId.parse(w.office.officeId);
        await until(() => w.sessions.view(officeId)?.state === "waiting");
        expect(w.sessions.view(officeId)?.proposals?.map((p) => p.proposal.kind)).toEqual([
          "memory",
          "memory",
        ]);
        const ctx = commandContext(w);
        for (const proposal of [1, 2]) await w.sessions.confirm(ctx, { proposal });
        expect(targets).toEqual([
          expect.objectContaining({ run, proposal: 1, action: "add", text: "The code wins." }),
          { run, proposal: 2, action: "remove", rule: "Tests never call Claude." },
        ]);
        await w.sessions.message(ctx, { text: "Next." });
        const last =
          w.sent
            .at(-1)
            ?.flatMap((op) => ("write" in op ? [op.write] : []))
            .join("") ?? "";
        expect(last).toContain("the memory change (add) goes in dipo's backlog PR");
        expect(last).toContain("applies in threads once that PR has merged");
      } finally {
        t.state.close();
      }
    });
  });
});
