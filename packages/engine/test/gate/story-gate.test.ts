// The Ready gate against an office on the pinned Backlog CLI and real git (DIPO-71 test plan): the
// read `story.gate` on a failing fixture story returns every failure message and stores nothing,
// and inputs that cannot be read answer contract codes, on one office. The pickup-mode decision on
// the CLI and the contract codes after `backlog task archive` run in CI only, in
// story-gate.ci.test.ts (DIPO-79); the fast local rules of the decision are in store.test.ts.
// The story.gate test runs real git and the pinned Backlog CLI several times: it took about 4 seconds
// on an idle machine and timed out at 5 seconds on a busy one, so it has its own 30 second limit
// (0017, Timeouts) and stays local.

import { describe, expect, it } from "bun:test";

import { type OfficeId, StoryId, StoryKey } from "@dipsaus-orchestrator/contract";

import { ruleCount } from "../../src/gate/evaluate";
import { CommandError } from "../../src/commands/errors";
import { GATE_RULE_NAMES, GATE_RULES } from "../../src/gate";
import {
  cachedGateTasks,
  evaluationOf,
  GateStore,
  storyGateResult,
} from "../../src/gate-decisions";
import { systemSpawn } from "../../src/platform/process";
import { countRows } from "../commands/helpers";
import { backlog, CLI, failed, key, publish, read, withGatedOffice } from "./gated-office";
import { backlogStoryStore } from "../../src/backlog/store";
import { description, ID, input, PASSING_BLOCK, ROSTER } from "./fixtures";

describe("the names, texts and Story line story.gate sends (DIPO-616)", () => {
  const KEY = StoryKey.parse("sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C07");
  const result = (line: string | undefined) =>
    storyGateResult(
      KEY,
      evaluationOf(
        StoryId.parse(ID),
        input(
          {
            description:
              line === undefined
                ? `Context: the export runs nightly.\n\n${PASSING_BLOCK}`
                : description(PASSING_BLOCK, line),
          },
          { roster: ROSTER },
        ),
      ),
    );

  it("names every R05 failure of a Story line with a backtick and code, and sends the line", () => {
    const line =
      "As maintainer I want the export to call `writeRows()` for every row of the table so that I can open the nightly data in a spreadsheet.";
    const gate = result(`Story: ${line}`);
    expect(gate.storyLine).toBe(line);
    expect(gate.failures).toEqual([
      {
        rule: "R05",
        message: `ready ${ID} failed R05: Story line holds a backtick; write it in plain words`,
        name: "Story line",
        text: "Story line holds a backtick; write it in plain words",
      },
      {
        rule: "R05",
        message: `ready ${ID} failed R05: Story line holds code (\`writeRows()\`); write it in plain words`,
        name: "Story line",
        text: "Story line holds code (`writeRows()`); write it in plain words",
      },
    ]);
  });

  it("sends no storyLine for a story without one, and names its R05 failure", () => {
    const gate = result(undefined);
    expect("storyLine" in gate).toBe(false);
    expect(gate.failures).toEqual([
      {
        rule: "R05",
        message: `ready ${ID} failed R05: no Story line; add one line that starts with Story:`,
        name: "Story line",
        text: "no Story line; add one line that starts with Story:",
      },
    ]);
  });

  it("names and texts every warning the same way", () => {
    const gate = storyGateResult(
      KEY,
      evaluationOf(
        StoryId.parse(ID),
        input(
          {
            description: description(
              PASSING_BLOCK.replace("the export writes", "rows.test.ts: the export writes"),
            ),
          },
          { roster: ROSTER },
        ),
      ),
    );
    expect(gate.warnings?.length).toBeGreaterThan(0);
    for (const warning of gate.warnings ?? []) {
      expect(warning.name).toBe(GATE_RULE_NAMES[warning.rule]);
      expect(warning.message).toBe(`ready ${ID} warning ${warning.rule}: ${warning.text}`);
    }
  });

  it("has a plain-words name for every rule, Story line for R05", () => {
    for (const rule of GATE_RULES) expect(GATE_RULE_NAMES[rule].trim()).not.toBe("");
    expect(Object.keys(GATE_RULE_NAMES).toSorted()).toEqual([...GATE_RULES].toSorted());
    expect(GATE_RULE_NAMES.R05).toBe("Story line");
    expect(GATE_RULE_NAMES.R17).toBe("Role");
  });
});

describe("the Ready gate on the Backlog CLI", () => {
  it("counts the rules a mode checks, warnings included", () => {
    expect(ruleCount("ready")).toBe(29);
    // Pickup adds R31, and R32 warns only at Ready.
    expect(ruleCount("pickup")).toBe(ruleCount("ready"));
  });

  it(
    "story.gate returns every failure of a failing story and stores nothing; unreadable inputs answer contract codes",
    () =>
      withGatedOffice(async ({ repo, s, engineGit, index, office, officeId }) => {
        const reply = await read(s, { office: officeId, story: "TASK-2" });
        if (!reply.ok) throw new Error(`${reply.error.code}: ${reply.error.message}`);
        expect(reply.result).toEqual({
          story: "TASK-2",
          key: key(office, "TASK-2"),
          passed: false,
          // The rules the Ready gate checks, warnings included, for `Gate ✓ N rules` (DIPO-460).
          rules: ruleCount("ready"),
          storyLine:
            "As maintainer I want the export setting to have one name everywhere so that I never guess which name applies.",
          failures: [
            failed(
              "TASK-2",
              "R06",
              "type is missing or not one of feature, bug, enhancement, task, chore, docs, spike",
            ),
            failed("TASK-2", "R07", "milestone is missing or does not exist"),
            failed("TASK-2", "R11", "no declared scope; add at least one path with --ref"),
            failed("TASK-2", "R17", "needs a role label role:<name>; the roster has developer"),
            failed(
              "TASK-2",
              "R18",
              'branch "" must be TASK-2/<slug> with a lowercase hyphenated slug',
            ),
          ],
        });
        // TASK-1 is Ready: the read checks it in pickup mode (DIPO-511), so R01a never fails it and
        // the rule count is the pickup count. Its first failure is the type rule, as for any story.
        const ready = await read(s, { office: officeId, story: "TASK-1" });
        if (!ready.ok) throw new Error(`${ready.error.code}: ${ready.error.message}`);
        const readyResult = ready.result as {
          rules: number;
          failures: { rule: string; message: string }[];
        };
        expect(readyResult.rules).toBe(ruleCount("pickup"));
        expect(readyResult.failures.map((f) => f.rule)).not.toContain("R01a");
        expect(readyResult.failures[0]).toEqual(
          failed(
            "TASK-1",
            "R06",
            "type is missing or not one of feature, bug, enhancement, task, chore, docs, spike",
          ),
        );
        expect(countRows(office, "gates")).toBe(0);
        expect(countRows(office, "gate_decisions")).toBe(0);

        const unknown = await read(s, { office: officeId, story: "TASK-99" });
        expect(unknown.ok ? "ok" : unknown.error.code).toBe("story.unknown");

        // The contract codes, on the same office (the fast local version; the full case with
        // `backlog task archive` is in story-gate.ci.test.ts, DIPO-79).
        const offices = {
          get: (id: OfficeId) => s.manager.get(id),
          config: (id: OfficeId) => s.manager.config(id),
          roster: (id: OfficeId) => s.manager.roster(id),
        };
        const deps = { git: engineGit, index, offices, clock: s.clock, ids: s.ids };
        const story = StoryId.parse("TASK-1");
        const broken = new GateStore({
          ...deps,
          stories: backlogStoryStore({ spawn: systemSpawn, command: ["false"], env: repo.env }),
        });
        const cliError = await broken.checkStory(officeId, story).catch((error: unknown) => error);
        expect((cliError as CommandError).error).toMatchObject({
          code: "backlog.unreadable",
          details: { office: officeId, story: "TASK-1" },
        });
        const unconfigured = new GateStore({
          ...deps,
          offices: { ...offices, config: () => undefined },
          stories: backlogStoryStore(CLI(repo)),
        });
        const configError = await unconfigured
          .checkStory(officeId, story)
          .catch((error: unknown) => error);
        expect((configError as CommandError).error.code).toBe("config.invalid");
        const detached = new GateStore({
          ...deps,
          git: { forOffice: () => undefined },
          stories: backlogStoryStore(CLI(repo)),
        });
        const gitError = await detached
          .checkStory(officeId, story)
          .catch((error: unknown) => error);
        expect((gitError as CommandError).error).toMatchObject({
          code: "office.refused",
          details: { office: officeId, step: "git.version" },
        });

        // The tasks were mirrored at the base the office loaded. A commit that gives TASK-1 and
        // TASK-2 one branch moves `_base` on; the gate brings the mirror to that commit first, so
        // R19 sees the branch TASK-1 has there.
        const mirrored = (sha: string) => cachedGateTasks(office, sha)?.length;
        const before = (await repo.git("rev-parse", "HEAD")).trim();
        expect(mirrored(before)).toBeGreaterThan(0);
        const shared = '```dipo\nbranch: "TASK-2/shared-branch"\n```';
        await backlog(repo, ["task", "edit", "TASK-1", "-d", shared]);
        await backlog(repo, ["task", "edit", "TASK-2", "-d", shared]);
        const moved = await repo.commitAll("share a branch");
        await repo.git("push", "--quiet", "origin", "main");
        await engineGit.forOffice(officeId)?.fetch();
        expect(mirrored(moved)).toBeUndefined();
        const shareReply = await read(s, { office: officeId, story: "TASK-2" });
        if (!shareReply.ok)
          throw new Error(`${shareReply.error.code}: ${shareReply.error.message}`);
        expect(
          (shareReply.result as { failures: { message: string }[] }).failures.map((f) => f.message),
        ).toContain(
          failed("TASK-2", "R19", 'branch "TASK-2/shared-branch" is already used by TASK-1')
            .message,
        );
        expect(mirrored(moved)).toBeGreaterThan(0);
        expect(mirrored(before)).toBeUndefined();
        // The new description has no Story line: no storyLine, and R05 says so by name (DIPO-616).
        const shareResult = shareReply.result as { storyLine?: string; failures: unknown[] };
        expect(shareResult.storyLine).toBeUndefined();
        expect(shareResult.failures).toContainEqual(
          failed("TASK-2", "R05", "no Story line; add one line that starts with Story:"),
        );

        // Indexed, then removed on the base with git: the key resolves but the story is not there.
        await repo.git("rm", "--quiet", "-r", "backlog/tasks");
        await publish(repo, "remove the tasks");
        await engineGit.forOffice(officeId)?.fetch();
        const gone = await read(s, { office: officeId, story: "TASK-2" });
        expect(gone.ok ? "ok" : gone.error.message).toBe(
          "TASK-2 is not on the office's base branch main; the Ready gate reads the story as it is there, so push or merge it first.",
        );
        expect(countRows(office, "gates")).toBe(0);
      }),
    30000,
  );
});
