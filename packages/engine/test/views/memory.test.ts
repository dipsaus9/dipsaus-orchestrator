// The chat's memory as one answer (0028, DIPO-601): a rule is `check` for a path or ADR gone from
// the base or an age past `ruleDays`, a watch item is `stale` past `watchDays`, due from its third
// sighting and `filed` once filed; nothing is dropped or rewritten, and `office.memory` returns
// the same marks.

import { describe, expect, it } from "bun:test";

import { RequestId, officeMemory } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { buildRegistry } from "../../src/commands/registry";
import { officeFeature } from "../../src/office/feature";
import { addWatch, fileWatch, seeWatch } from "../../src/records/ideas";
import { MEMORY_FILE } from "../../src/roles/memory";
import { memoryView, type MemoryBase } from "../../src/views/memory";
import { addOffice, openTestState } from "../commands/helpers";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-10T12:00:00Z");
const SETTINGS = { ruleDays: 180, watchDays: 60 };

const FILE = [
  "# Rules",
  "- Fresh and anchored. (2026-12-01) [docs/design]",
  "- Its path is gone. (2026-12-01) [docs/gone.md]",
  "- Its ADR is gone. (2026-12-01) [ADR 99]",
  "- Its ADR is there. (2026-12-01) [ADR 17]",
  "- Decided long ago. (2026-01-01)",
  "not a rule at all",
  "",
].join("\n");

const base = (text: string | null = FILE): MemoryBase => ({
  files: new Map(text === null ? [] : [[MEMORY_FILE, text]]),
  present: new Set(["docs/design"]),
  decisions: new Map([["docs/decisions/0017-tests.md", ""]]),
});

describe("the rules of the memory view", () => {
  it("marks a missing path or ADR and an old rule check, and drops nothing", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const view = memoryView(office, base(), SETTINGS, NOW);
        const by = new Map(view.rules.map((rule) => [rule.text, rule.check]));
        expect(view.rules).toHaveLength(5);
        expect(by.get("Fresh and anchored.")).toBeUndefined();
        expect(by.get("Its path is gone.")).toBe("docs/gone.md is not on the base");
        expect(by.get("Its ADR is gone.")).toBe("ADR 99 is not on the base");
        expect(by.get("Its ADR is there.")).toBeUndefined();
        expect(by.get("Decided long ago.")).toBe("decided 343 days ago, more than 180");
        expect(view.problems).toHaveLength(1);
        expect(view.problems[0]).toContain(`${MEMORY_FILE}:7`);
      } finally {
        t.state.close();
      }
    }));

  it("marks nothing it cannot know, and answers no rules without a loaded base", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const unknown = memoryView(
          office,
          { files: new Map([[MEMORY_FILE, FILE]]) },
          { ruleDays: 10_000, watchDays: 60 },
          NOW,
        );
        expect(unknown.rules.every((rule) => rule.check === undefined)).toBe(true);
        expect(memoryView(office, undefined, SETTINGS, NOW).rules).toEqual([]);
        expect(memoryView(office, base(null), SETTINGS, NOW).rules).toEqual([]);
      } finally {
        t.state.close();
      }
    }));
});

describe("the watch list of the memory view", () => {
  it("marks stale, due and filed items, newest first, and drops nothing", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const add = (title: string, at: number) => {
          const added = office.immediate(() =>
            addWatch(office, { title, evidence: `src/${title}.ts:1 seen`, thread: null, at }),
          );
          if (!added.added) throw new Error("not added");
          return added.id;
        };
        add("old", NOW - 100 * DAY);
        const often = add("often", NOW - 20 * DAY);
        office.immediate(() => {
          seeWatch(office, often, NOW - 10 * DAY);
          seeWatch(office, often, NOW - 1 * DAY);
        });
        const renewed = add("renewed", NOW - 90 * DAY);
        office.immediate(() => seeWatch(office, renewed, NOW - 5 * DAY));
        const filed = add("filed", NOW - 3 * DAY);
        office.immediate(() => fileWatch(office, filed, NOW));
        const view = memoryView(office, base(), SETTINGS, NOW);
        expect(view.watch.map((item) => `${item.title}:${item.state}`)).toEqual([
          "filed:filed",
          "often:watching",
          "renewed:watching",
          "old:stale",
        ]);
        const item = (title: string) => view.watch.find((entry) => entry.title === title);
        expect(item("often")?.due).toBe(true);
        expect(item("often")?.sightings).toHaveLength(3);
        expect(item("often")?.ageDays).toBe(20);
        expect(item("old")?.due).toBeUndefined();
        expect(item("renewed")?.ageDays).toBe(90);
      } finally {
        t.state.close();
      }
    }));
});

describe("office.memory", () => {
  it("is a contract read that returns the rules, the watch list and their marks", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        office.immediate(() =>
          addWatch(office, { title: "gap", evidence: "src/a.ts:1 x", thread: null, at: NOW }),
        );
        const manager = {
          memoryView: (_office: unknown, handle: typeof office) =>
            memoryView(handle, base(), SETTINGS, NOW),
        };
        const registry = buildRegistry([officeFeature(manager as never)]);
        const read = registry.read(officeMemory.name);
        if (read === undefined) throw new Error("office.memory is not registered");
        const answer = officeMemory.result.parse(
          read.handle(
            {
              clock: t.clock,
              requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z8A9B0C1D"),
              office,
              stories: new Map(),
              registry,
            },
            { office: office.officeId },
          ),
        );
        expect(answer.rules).toHaveLength(5);
        expect(answer.rules.filter((rule) => rule.check !== undefined)).toHaveLength(3);
        expect(answer.problems).toHaveLength(1);
        expect(answer.watch.map((item) => item.title)).toEqual(["gap"]);
      } finally {
        t.state.close();
      }
    }));
});
