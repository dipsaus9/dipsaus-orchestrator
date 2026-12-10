// The memory kind of the planning lane (DIPO-599; 0010, 0028) against a real temporary repository and
// the pinned Backlog CLI: a confirmed memory change is journaled and applied to `.dipo/memory.md`
// alone, with no Ready gate, and one the file no longer allows does not apply and says why.

import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { withBareRemote } from "@dipsaus-orchestrator/testkit";

import { allEntries, memoryKind, MEMORY_KIND } from "../../../src/backlog/lane";
import type { LaneOpKind } from "../../../src/backlog/lane";
import { BACKLOG_FIXTURE, laneSetup, publish } from "./helpers";

// Allowed the memory file, but it writes the office file too.
const officeWriter: LaneOpKind = {
  kind: "probe",
  paths: [".dipo/memory.md"],
  async apply(ctx) {
    mkdirSync(join(ctx.cwd, ".dipo"), { recursive: true });
    writeFileSync(join(ctx.cwd, ".dipo", "memory.md"), "- A. (2026-12-07)\n");
    writeFileSync(join(ctx.cwd, ".dipo", "office.yaml"), "x: 1\n");
    return { applies: true };
  },
};

const FIXTURE = { fixture: BACKLOG_FIXTURE };
const source = { run: "run_1", proposal: 1 };
const FILE = "- Tests never call Claude. (2026-12-01) [ADR 17]\n";

describe("the memory kind of the planning lane", () => {
  it("adds, edits and removes rules of .dipo/memory.md only, journaled in one backlog branch", async () => {
    await withBareRemote(async (repo) => {
      mkdirSync(join(repo.dir, ".dipo"), { recursive: true });
      writeFileSync(join(repo.dir, ".dipo", "memory.md"), FILE);
      await publish(repo);
      const s = await laneSetup(repo);
      s.kinds.set(memoryKind.kind, memoryKind);
      const lane = s.lane();
      const file = join(lane.worktreePath(), ".dipo", "memory.md");
      await lane.submit({
        kind: MEMORY_KIND,
        subject: "add",
        target: { ...source, action: "add", text: "The code wins.", date: "2026-12-09" },
      });
      await lane.submit({
        kind: MEMORY_KIND,
        subject: "edit",
        target: {
          ...source,
          action: "edit",
          rule: "The code wins.",
          text: "The code wins over a mock.",
          path: "docs/vision.md",
        },
      });
      expect(readFileSync(file, "utf8")).toBe(
        `${FILE}- The code wins over a mock. (2026-12-09) [docs/vision.md]\n`,
      );
      await lane.submit({
        kind: MEMORY_KIND,
        subject: "remove",
        target: { ...source, action: "remove", rule: "Tests never call Claude." },
      });
      expect(readFileSync(file, "utf8")).toBe(
        "- The code wins over a mock. (2026-12-09) [docs/vision.md]\n",
      );
      expect(allEntries(s.office).map((entry) => [entry.kind, entry.state])).toEqual([
        [MEMORY_KIND, "pushed"],
        [MEMORY_KIND, "pushed"],
        [MEMORY_KIND, "pushed"],
      ]);
    }, FIXTURE);
  });

  it("applies a change to .dipo/memory.md and drops one that writes another path outside backlog/", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await laneSetup(repo);
      s.kinds.set("probe", officeWriter);
      s.kinds.set(memoryKind.kind, memoryKind);
      const lane = s.lane();
      await lane.submit({ kind: "probe", subject: "office", target: {} });
      await lane.submit({
        kind: MEMORY_KIND,
        subject: "add",
        target: { ...source, action: "add", text: "The code wins.", date: "2026-12-09" },
      });
      const entries = allEntries(s.office);
      expect(entries[0]).toMatchObject({ kind: "probe", state: "dropped" });
      expect(entries[0]?.notice).toContain("outside backlog/: .dipo/office.yaml");
      expect(entries[1]).toMatchObject({ kind: MEMORY_KIND, state: "pushed" });
      expect(existsSync(join(lane.worktreePath(), ".dipo", "office.yaml"))).toBe(false);
      expect(readFileSync(join(lane.worktreePath(), ".dipo", "memory.md"), "utf8")).toBe(
        "- The code wins. (2026-12-09)\n",
      );
    }, FIXTURE);
  });

  it("does not apply an edit of a rule the file lost, and says why", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await laneSetup(repo);
      s.kinds.set(memoryKind.kind, memoryKind);
      const lane = s.lane();
      await lane.submit({
        kind: MEMORY_KIND,
        subject: "edit",
        target: { ...source, action: "edit", rule: "Gone.", text: "New." },
      });
      const [entry] = allEntries(s.office);
      expect(entry).toMatchObject({ kind: MEMORY_KIND, state: "dropped" });
      expect(entry?.notice).toContain("holds no rule");
      expect(existsSync(join(lane.worktreePath(), ".dipo", "memory.md"))).toBe(false);
    }, FIXTURE);
  });
});
