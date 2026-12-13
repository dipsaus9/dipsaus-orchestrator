// The `settings` tool and the setup lines of `history` (DIPO-631, 0025), on a real state database
// file: every setting with its value, its description and where it is changed, a palette table held
// to the schema, and a start that stopped in setup or ran without the package cache in the history.

import { describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import { appendEntries } from "../../src/changelog/log";
import { schemaKeyPaths } from "../../src/config";
import { OFFICE_DEFAULTS, OfficeConfigSchema } from "../../src/config/schema";
import { changedIn, officeSettings, PALETTE_SETTINGS } from "../../src/config/settings";
import { createChatTools } from "../../src/run/chat-tools";
import { addOffice, openTestState } from "../commands/helpers";
import { keyOf, pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T631";

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

async function withTools(
  fn: (w: {
    call: (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;
    notice: (code: string, body: string) => void;
  }) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      pass(t, office, [task("TASK-1", { title: "First", status: "Ready" })]);
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        config: () => OFFICE_DEFAULTS,
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000C631",
        kind: "planning",
        thread: THREAD,
      };
      await fn({
        call: (name, input = {}) => tools.call(owner, name, input),
        notice: (code, body) =>
          appendEntries(
            office,
            [
              {
                type: "engine.notice",
                key: keyOf(office, "TASK-1") as never,
                delta: { level: "warn", code, text: body },
              },
            ],
            { at: t.clock.now() },
          ),
      });
    } finally {
      t.state.close();
    }
  });
}

describe("the settings tool (DIPO-631, 0025)", () => {
  it("lists a privacy key with its value and palette entry, and a cap with where it is changed", () =>
    withTools(async (w) => {
      const out = text(await w.call("settings"));
      expect(out).toContain("data from the office's settings");
      expect(out).toContain(
        `privacy.storePrompts = ${JSON.stringify(OFFICE_DEFAULTS.privacy.storePrompts)}`,
      );
      expect(out).toContain('the palette entry "Privacy: what dipo stores…"');
      expect(out).toContain(
        `caps.parallelRuns = ${OFFICE_DEFAULTS.caps.parallelRuns} | How many stories`,
      );
      expect(out).toContain(".dipo/office.yaml, by a story");
      expect(out).toContain(".dipo/office.local.yaml on this Mac");
    }));

  it("narrows to a key with its whole description, and refuses an unknown key", () =>
    withTools(async (w) => {
      const one = text(await w.call("settings", { key: "caps.parallelRuns" }));
      expect(one).toContain("settings: 1 of");
      expect(one).toContain("A fix round, a conflict hand-off");
      expect(text(await w.call("settings", { key: "privacy" }))).toContain("settings: 3 of");
      expect(text(await w.call("settings", { key: "nope.nothing" }))).toContain(
        "no setting named nope.nothing",
      );
    }));
});

describe("the settings list built from the schemas (DIPO-631)", () => {
  const leaves = schemaKeyPaths(OfficeConfigSchema)
    .filter((path) => path !== "version")
    .map((path) => (path.endsWith(".*") ? path.slice(0, -2) : path));

  it("maps every leaf key to a file, and and takes the description of the nearest section", () => {
    const settings = officeSettings(OFFICE_DEFAULTS);
    expect(settings.map((setting) => setting.key)).toEqual([...new Set(leaves)].toSorted());
    for (const setting of settings) {
      expect(setting.changedIn).toMatch(/office\.(local\.)?yaml/);
    }
    expect(changedIn("privacy.keepRawEvents")).not.toContain("office.yaml,");
    expect(changedIn("timeouts.workerStallMinutes")).toContain("office.local.yaml");
    expect(changedIn("timeouts.workerStallMinutes")).toContain("office.yaml");
  });

  it("holds the palette table to the schema: a key the schema lacks fails", () => {
    for (const key of Object.keys(PALETTE_SETTINGS)) expect(leaves).toContain(key);
  });
});

describe("the history of a start that did not go (DIPO-631)", () => {
  it("shows a start that stopped in setup with its reason and the install's lines", () =>
    withTools(async (w) => {
      w.notice(
        "setup.failed",
        "TASK-1 was not started: setup failed (the install failed).\nERR_PNPM_FETCH: 404 for left-pad",
      );
      const out = text(await w.call("history", { story: "TASK-1" }));
      expect(out).toContain("start stopped in setup: TASK-1 was not started: setup failed");
      expect(out).toContain("the install failed");
      expect(out).toContain("ERR_PNPM_FETCH: 404 for left-pad");
    }));

  it("shows a run that ran without the package cache with its reason", () =>
    withTools(async (w) => {
      w.notice(
        "run.packageCacheSkipped",
        "TASK-1 runs without the package cache: the cache folder is missing.",
      );
      w.notice("other.code", "not shown");
      const out = text(await w.call("history", { story: "TASK-1" }));
      expect(out).toContain("run without the package cache: TASK-1 runs without the package cache");
      expect(out).toContain("the cache folder is missing");
      expect(out).not.toContain("not shown");
    }));
});
