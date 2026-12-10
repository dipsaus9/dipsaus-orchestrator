// The memory section of a thread's first message (DIPO-601, 0028): the rules in full up to 4,000
// characters or the newest with a marker naming the `memory` tool, the 10 newest watch items of at
// most 160 characters each, a notice for a refused line, the whole within about 6,000 characters,
// and a sample first message as a golden file.

import { describe, expect, it } from "bun:test";

import type { MemoryRuleView, MemoryView, MemoryWatchView } from "@dipsaus-orchestrator/contract";

import { planningFirstMessage } from "../../src/run/planning-session";
import {
  MEMORY_RULES_MAX_CHARS,
  MEMORY_SECTION_MAX_CHARS,
  memorySectionText,
} from "../../src/run/planning-memory-section";
import { memoryRuleLine } from "../../src/views/memory";
import { expectGolden } from "./helpers";

const rule = (n: number, over: Partial<MemoryRuleView> = {}): MemoryRuleView => ({
  text: `Rule ${n} says what holds.`,
  date: `2026-11-${String((n % 28) + 1).padStart(2, "0")}`,
  line: n + 1,
  ...over,
});

const watch = (n: number, over: Partial<MemoryWatchView> = {}): MemoryWatchView => ({
  id: `${String(n).padStart(2, "0")}${"ab".repeat(31)}`,
  title: `Gap ${n}`,
  evidence: `src/gap${n}.ts:${n + 1} was seen here`,
  sightings: ["2026-12-01T10:00:00.000Z"],
  firstSeen: "2026-12-01T10:00:00.000Z",
  lastSeen: "2026-12-01T10:00:00.000Z",
  ageDays: 9,
  state: "watching",
  ...over,
});

const view = (over: Partial<MemoryView> = {}): MemoryView => ({
  rules: [],
  problems: [],
  watch: [],
  ...over,
});

describe("the memory section's rules", () => {
  it("holds every rule when they fit 4,000 characters", () => {
    const rules = Array.from({ length: 10 }, (_, n) => rule(n));
    const text = memorySectionText(view({ rules }));
    expect(text).toStartWith("Rules (10):");
    for (const one of rules) expect(text).toContain(memoryRuleLine(one));
    expect(text).not.toContain("memory tool lists all");
  });

  it("holds the newest rules that fit, with the tool marker, over 4,000 characters", () => {
    const rules = Array.from({ length: 30 }, (_, n) =>
      rule(n, {
        text: `Rule ${n} ${"x".repeat(200)}`,
        date: `2026-10-${String(n + 1).padStart(2, "0")}`,
      }),
    );
    const text = memorySectionText(view({ rules }));
    const lines = text.split("\n");
    const head = lines[0] ?? "";
    expect(head).toMatch(/^Rules \(the \d+ newest of 30; the memory tool lists all\):$/);
    const shown = lines.filter((line) => line.startsWith("- Rule "));
    expect(shown.length).toBeLessThan(30);
    expect(shown.join("\n").length).toBeLessThanOrEqual(MEMORY_RULES_MAX_CHARS);
    // The newest by date are the ones kept; the oldest is left out.
    expect(text).toContain("- Rule 29 ");
    expect(text).not.toContain("- Rule 0 ");
    expect(text).toContain(`(the ${shown.length} newest`);
  });

  it("shows a rule's check mark and keeps the rule", () => {
    const text = memorySectionText(
      view({ rules: [rule(1, { check: "docs/gone.md is not on the base", ref: "docs/gone.md" })] }),
    );
    expect(text).toContain("[docs/gone.md] -- check: docs/gone.md is not on the base");
  });
});

describe("the memory section's watch items and notices", () => {
  it("lists the 10 newest watch items in at most 160 characters each, without filed ones", () => {
    const items = [
      watch(99, { state: "filed" }),
      ...Array.from({ length: 12 }, (_, n) =>
        watch(n, {
          evidence: `src/gap${n}.ts:1 ${"long ".repeat(60)}`,
          ...(n === 0 ? { due: true } : {}),
        }),
      ),
    ];
    const text = memorySectionText(view({ watch: items }));
    const lines = text.split("\n");
    expect(lines).toContain("Watch list (the 10 newest of 12; the memory tool lists all):");
    const shown = lines.filter((line) => line.startsWith("- ") && line.includes("Gap "));
    expect(shown).toHaveLength(10);
    for (const line of shown) expect(line.length).toBeLessThanOrEqual(160);
    expect(shown[0]).toMatch(/^- 00abab\w{6} Gap 0 -- /);
    expect(shown[0]).toEndWith("[seen 1 time, 9 days old, due]");
    expect(text).not.toContain("Gap 99");
    expect(text).not.toContain("Gap 10 ");
  });

  it("names a refused line of the memory file in a notice", () => {
    const text = memorySectionText(
      view({
        rules: [rule(1)],
        problems: [".dipo/memory.md:3: not a rule; a rule is `- <text> (<YYYY-MM-DD>)`"],
      }),
    );
    expect(text).toContain("Left out of the rules");
    expect(text).toContain("- .dipo/memory.md:3: not a rule");
  });

  it("is empty with no rule, item or notice, and when memory is not loaded", () => {
    expect(memorySectionText(view())).toBe("");
    expect(memorySectionText(undefined)).toBe("");
    expect(memorySectionText(view({ watch: [watch(1, { state: "filed" })] }))).toBe("");
  });

  it("stays within about 6,000 characters at the most of every part", () => {
    const text = memorySectionText(
      view({
        rules: Array.from({ length: 40 }, (_, n) => rule(n, { text: "y".repeat(240) })),
        problems: Array.from(
          { length: 30 },
          (_, n) => `.dipo/memory.md:${n + 1}: ${"z".repeat(300)}`,
        ),
        watch: Array.from({ length: 20 }, (_, n) =>
          watch(n, { evidence: `src/a.ts:1 ${"e".repeat(400)}` }),
        ),
      }),
    );
    expect(text.length).toBeLessThanOrEqual(MEMORY_SECTION_MAX_CHARS);
    expect(text).toContain("and 27 more refused lines");
  });
});

describe("the first message", () => {
  const facts = {
    kind: "plan" as const,
    goal: "Plan the next milestone",
    record: "",
    drafts: [],
    desk: [],
    runs: [],
    roles: [{ name: "developer", purpose: "Builds the story" }],
    retro: "",
    commit: "0123456789abcdef0123456789abcdef01234567",
    preferences: "Keep stories small.",
    proposalSchema: { type: "object" },
  };

  it("holds no memory section when the office has none", () => {
    expect(planningFirstMessage({ ...facts, memory: view() })).not.toContain("<memory>");
    expect(planningFirstMessage(facts)).not.toContain("<memory>");
  });

  it("holds the memory section after the preferences and before the record, as a golden file", async () => {
    const text = planningFirstMessage({
      ...facts,
      memory: view({
        rules: [
          rule(3, { text: "The code wins over a stale mock.", date: "2026-12-01", ref: "ADR 17" }),
          rule(4, {
            text: "No new dependency without the maintainer.",
            date: "2026-01-02",
            check: "decided 342 days ago, more than 180",
          }),
        ],
        problems: [".dipo/memory.md:9: not a rule"],
        watch: [
          watch(1, {
            id: "3f2a9c1b7d4e" + "0".repeat(52),
            title: "PR poll retry",
            evidence: "src/pr-poll.ts:12 retries at once",
            sightings: [
              "2026-11-20T10:00:00.000Z",
              "2026-12-02T10:00:00.000Z",
              "2026-12-08T10:00:00.000Z",
            ],
            ageDays: 20,
            due: true,
          }),
        ],
      }),
    });
    const at = (tag: string) => text.indexOf(tag);
    expect(at("<preferences>")).toBeLessThan(at("<memory>"));
    expect(at("<memory>")).toBeLessThan(at("<record>"));
    await expectGolden("first-message-planning-memory.md", `${text}\n`);
  });
});
