// The gap check over the real KNOWN_GAPS and the backlog's task files (DIPO-535 test plan #2). It
// reads the committed backlog, so it runs in CI only: a box whose backlog is behind main would fail
// it for stories that exist on main.

import { describe, expect, it } from "bun:test";

import { gapProblems, gapTasks, KNOWN_GAPS } from "./mock-screens";

if (process.env["DIPO_TEST_CI"] === "1") {
  describe("the gap check over the real backlog (DIPO-535)", () => {
    it("holds every KNOWN_GAPS entry to an open story whose task names its screen file", () => {
      const read = gapTasks(new URL("../../../../backlog/tasks", import.meta.url).pathname);
      expect(gapProblems(KNOWN_GAPS, read)).toEqual([]);
    });
  });
}
