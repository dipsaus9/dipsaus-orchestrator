// A confirmed fix's line under the conversation and in UP NEXT (0026, DIPO-598): `◌ fix · filing…`,
// then `✓ filed DIPO-n · starts when its filing lands`, or `✗ filed DIPO-n Refined, not started:` with
// the gate's first message, then the story's way: started, merged or parked.

import { describe, expect, it } from "bun:test";

import type { PlanningProposalView, PlanningView, StoryId } from "@dipsaus-orchestrator/contract";

import { type Chain, upNextSpans } from "./chain";
import { filingRows } from "./planning";
import { spansText } from "./spans";

const FIX = {
  kind: "fix",
  title: "Stop the probe from reading past its file",
  type: "bug",
  milestone: "m-7",
  role: "developer",
  storyLine:
    "As maintainer I want the probe to stop at the end of its file so that it never fails on a short one.",
  cause: "src/probe.ts:12 reads one line past the end of the file",
  criteria: ["The probe stops at the last line of a short file"],
  references: ["src/probe.ts"],
  testPlan: { entries: [{ kind: "automated", check: "(unit) a short file ends the probe" }] },
  summary: { notDoing: [], adrLines: [], risks: [] },
  why: "One line in one place.",
};

const view = (item: Partial<PlanningProposalView>): PlanningView =>
  ({
    proposals: [{ n: 1, proposal: FIX, state: "filed", at: "2026-12-10T10:00:00.000Z", ...item }],
  }) as unknown as PlanningView;

const lines = (planning: PlanningView, ascii = false): string[] =>
  filingRows(planning, null, 140, { ascii } as never).map((row) => spansText(row));

describe("a confirmed fix's line (0026)", () => {
  it("reads fix · filing… while the filing is under way", () => {
    expect(lines(view({ state: "filing" }))[0]).toStartWith(
      " ◌ fix · filing… · fix: Stop the probe",
    );
  });

  it("reads filed DIPO-n · starts when its filing lands once the lane applied it", () => {
    const [line] = lines(
      view({ stories: ["DIPO-12"], gate: ["DIPO-12 is Ready: the gate passed"] }),
    );
    expect(line).toStartWith(
      " ✓ filed DIPO-12 · starts when its filing lands · fix: Stop the probe",
    );
  });

  it("reads Refined, not started: with the gate's first message", () => {
    const [line] = lines(
      view({ stories: ["DIPO-12"], gate: ["DIPO-12 is Refined: criteria are missing"] }),
    );
    expect(line).toStartWith(" ✗ filed DIPO-12 Refined, not started: criteria are missing");
  });

  it.each([
    ["started", " ✓ filed DIPO-12 · started"],
    ["merged", " ✓ filed DIPO-12 · merged"],
    ["parked", " ✗ filed DIPO-12 · parked"],
  ] as const)("follows the story to %s", (state, expected) => {
    const [line] = lines(view({ stories: ["DIPO-12"], fixStart: { state } }));
    expect(line).toStartWith(expected);
  });

  it("says why a start was refused or cancelled, and draws the ascii twins", () => {
    const refused = view({
      stories: ["DIPO-12"],
      fixStart: { state: "refused", why: "work.run skipped it: pickupCheckFailed" },
    });
    expect(lines(refused)[0]).toContain(
      "✗ filed DIPO-12 · not started: work.run skipped it: pickupCheckFailed",
    );
    const cancelled = view({
      stories: ["DIPO-12"],
      fixStart: { state: "cancelled", why: "the story was parked" },
    });
    expect(lines(cancelled)[0]).toContain("filed DIPO-12 · start cancelled: the story was parked");
    expect(lines(view({ state: "filing" }), true)[0]).toStartWith(" ~ fix · filing... · fix: Stop");
  });

  it("leaves a story proposal's line as it was", () => {
    const story = view({
      proposal: { ...FIX, kind: "story", tier: "S" } as never,
      stories: ["DIPO-3"],
    });
    expect(lines(story)[0]).toStartWith(" ✓ filed as DIPO-3 · Stop the probe");
  });
});

const level = (...ids: number[]): StoryId[] => ids.map((id) => `DIPO-${id}` as StoryId);

describe("UP NEXT names a waiting fix first (0026)", () => {
  it("says fix DIPO-n starts when a slot frees, before the chain", () => {
    const chain: Chain = {
      rows: [{ levels: [level(1), level(2)] }],
      nodes: [],
      fixes: level(30),
    };
    expect(spansText(upNextSpans(chain, "→") ?? [])).toBe(
      "fix DIPO-30 starts when a slot frees; When DIPO-1 merges → 2 starts",
    );
  });

  it("names it when nothing else waits, and several fixes in order", () => {
    expect(spansText(upNextSpans({ rows: [], nodes: [], fixes: level(30, 31) }, "→") ?? [])).toBe(
      "fix DIPO-30 starts when a slot frees; fix DIPO-31 starts when a slot frees",
    );
    expect(upNextSpans({ rows: [], nodes: [], fixes: [] }, "→")).toBeNull();
  });
});
