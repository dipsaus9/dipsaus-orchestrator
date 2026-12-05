// The chat's dipo tools at the plan check and at `system/init` (DIPO-581, 0025).
//
// Guard proof (R30):
// - What the old barrier caught: `checkReadOnlyArgv` refused every `--mcp-config` for every
//   read-only kind, and `checkReadOnlyTools` every `mcp__*` name. Both still hold for the reviewer
//   and the audit, dipo's own config and tool names included, and so does `system/init`.
// - The planning kind takes exactly dipo's one `--mcp-config`, byte-equal to the string built for
//   its session, and `PLANNING_DIPO_TOOLS`. Bypass forms, each refused: `--mcp-config=<value>` in
//   one argument, a value that differs by one byte, a second `--mcp-config` (dipo's own value
//   included), the flag in another case, `--strict-mcp-config` missing, `MCP__dipo__story`,
//   `mcp__other__story`, `mcp__dipo__` plus a name not on the list, and `--allowedTools` naming
//   dipo's tools. Claude Code loads the server of every `--mcp-config` it gets (DIPO-580), so this
//   check is the only barrier.
// - Fail closed on the real path: the real plan builder and worker port, whose argv is mutated per
//   form and checked by the engine's own check (P5 step 4); a planning box with no model proxy
//   address is refused; a `system/init` with another server or tool is rejected (P7).

import { describe, expect, it } from "bun:test";

import { ManualClock } from "@dipsaus-orchestrator/testkit";

import { OFFICE_DEFAULTS } from "../../src/config";
import { uncontained } from "../../src/box/firewall";
import { MCP_PATH } from "../../src/box/mcp";
import { REVIEW_SESSION_DIR } from "../../src/box/review-box";
import type { BoxSession } from "../../src/box/workers";
import { CHAT_TOOLS } from "../../src/run/chat-tools";
import { AdapterPauses } from "../../src/run/starts-paused";
import { claudeWorkerPort } from "../../src/workers/claude-cli/adapter";
import { checkReadOnlyArgv, dipoMcpConfig, planInBox } from "../../src/workers/claude-cli/box-plan";
import { initialState, interpret } from "../../src/workers/claude-cli/interpret";
import {
  AUDIT_KIND,
  checkReadOnlyTools,
  DIPO_MCP_SERVER,
  foreignTools,
  initToolsProblem,
  PLANNING_DIPO_TOOLS,
  PLANNING_TOOLS,
  REVIEW_TOOLS,
} from "../../src/workers/claude-cli/tools";
import type { RunLaunchPaths } from "../../src/workers/port";
import { PlanError, type WorkerSpec } from "../../src/workers/types";
import { FakeBoxes } from "../box/fake-boxes";
import {
  HOME,
  MAIN,
  reviewSpec,
  RUN_DIR,
  SHORT_TMP_DIR,
  spec,
  TMP_DIR,
  WORKDIR,
} from "./launch-fixtures";

const BOX = "dipo-planning-agt-0581";
const PROXY = "http://192.0.2.10:4000";
const PATHS: RunLaunchPaths = {
  workdir: WORKDIR,
  mainCheckout: MAIN,
  runDir: RUN_DIR,
  hostSocket: `${RUN_DIR}/host.sock`,
  tmpDir: TMP_DIR,
  shortTmpDir: SHORT_TMP_DIR,
};

function readOnlyBox(env: Record<string, string> = { ANTHROPIC_BASE_URL: PROXY }): BoxSession {
  const boxes = new FakeBoxes();
  return {
    box: BOX,
    workdir: REVIEW_SESSION_DIR,
    env,
    systemFile: "/dipo/system.md",
    exec: (command, commandEnv) =>
      boxes.execLiveCommand(BOX, command, { cwd: REVIEW_SESSION_DIR, env: commandEnv }),
    stop: boxes.stopCommand(BOX),
  };
}

function kindSpec(kind: string): WorkerSpec {
  const base = kind === "review" ? reviewSpec() : spec();
  return {
    ...base,
    kind,
    workdir: RUN_DIR,
    model: "opus",
    effort: "high",
    caps: { budgetTokens: 0, maxTurns: 100, maxMinutes: 0 },
    systemFile: `${RUN_DIR}/system.md`,
    taskMessage: "<planning>\ngoal: plan\n</planning>",
    web: false,
    reportSchema: kind === "planning" ? {} : base.reportSchema,
  };
}

/** The argv the real plan builder runs in the box for a session of `kind`. */
function argvOf(kind: string, box: BoxSession = readOnlyBox()): string[] {
  const argv = planInBox(kindSpec(kind), box, RUN_DIR).argv;
  const inner = uncontained(argv.slice(argv.indexOf(BOX) + 1));
  if (inner === null) throw new Error("the box command is not contained");
  return [...inner];
}

const MCP = dipoMcpConfig(readOnlyBox());

/** `argv` with the value after `flag` replaced. */
function withValue(argv: readonly string[], flag: string, value: string): string[] {
  const at = argv.indexOf(flag);
  return argv.map((arg, index) => (index === at + 1 ? value : arg));
}

describe("dipo's one --mcp-config (0025)", () => {
  it("names the one HTTP server dipo at the model proxy's /mcp, with no header", () => {
    expect(JSON.parse(MCP)).toEqual({
      mcpServers: { dipo: { type: "http", url: `${PROXY}${MCP_PATH}` } },
    });
    expect(DIPO_MCP_SERVER).toBe("dipo");
  });

  it("is planned for the planning kind only, once, and the check passes it", () => {
    const argv = argvOf("planning");
    expect(argv.filter((arg) => arg === "--mcp-config")).toHaveLength(1);
    expect(argv[argv.indexOf("--mcp-config") + 1]).toBe(MCP);
    expect(argv).toContain("--strict-mcp-config");
    expect(() => checkReadOnlyArgv("planning", argv, MCP)).not.toThrow();
    for (const kind of ["review", AUDIT_KIND]) {
      expect(argvOf(kind).some((arg) => arg.toLowerCase().startsWith("--mcp-config"))).toBe(false);
      expect(argvOf(kind).join(" ")).not.toContain(MCP_PATH);
    }
  });

  it("lists exactly the tools built so far, as Claude Code names a tool of the server dipo", () => {
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
  });
});

describe("bypass forms of the planning kind's MCP config and tools (0025, P5 step 4)", () => {
  const argv = argvOf("planning");
  const changed = MCP.replace("4000", "4001");

  const forms: Record<string, string[]> = {
    "--mcp-config=<value> in one argument": argv.flatMap((arg, index) =>
      arg === "--mcp-config"
        ? [`--mcp-config=${MCP}`]
        : argv[index - 1] === "--mcp-config"
          ? []
          : [arg],
    ),
    "a value that differs by one byte": withValue(argv, "--mcp-config", changed),
    "a value with a space added": withValue(argv, "--mcp-config", `${MCP} `),
    "a value with a second server": withValue(
      argv,
      "--mcp-config",
      JSON.stringify({
        mcpServers: {
          dipo: { type: "http", url: `${PROXY}${MCP_PATH}` },
          extra: { command: "sh" },
        },
      }),
    ),
    "a second --mcp-config": [...argv, "--mcp-config", '{"mcpServers":{"extra":{"command":"sh"}}}'],
    "dipo's value twice": [...argv, "--mcp-config", MCP],
    "a second --mcp-config in one argument": [...argv, `--mcp-config={"mcpServers":{}}`],
    "the flag in another case": argv.map((arg) => (arg === "--mcp-config" ? "--MCP-Config" : arg)),
    "no --mcp-config": argv.filter(
      (arg, index) => arg !== "--mcp-config" && argv[index - 1] !== "--mcp-config",
    ),
    "--strict-mcp-config missing": argv.filter((arg) => arg !== "--strict-mcp-config"),
    "MCP__dipo__story in --tools": withValue(
      argv,
      "--tools",
      `${PLANNING_TOOLS.join(",")},MCP__dipo__story`,
    ),
    "mcp__other__story in --tools": withValue(
      argv,
      "--tools",
      `${PLANNING_TOOLS.join(",")},mcp__other__story`,
    ),
    "mcp__dipo__ and a name not on the list in --tools": withValue(
      argv,
      "--tools",
      `${PLANNING_TOOLS.join(",")},mcp__dipo__resume`,
    ),
    "mcp__dipo2__story in --tools": withValue(
      argv,
      "--tools",
      `${PLANNING_TOOLS.join(",")},mcp__dipo2__story`,
    ),
    "--allowedTools naming dipo's tools": [
      ...argv,
      "--allowedTools",
      PLANNING_DIPO_TOOLS.join(","),
    ],
    "--settings beside it": [...argv, "--settings", '{"enableAllProjectMcpServers":true}'],
    "--plugin-dir beside it": [...argv, "--plugin-dir", "/review/code/plugins"],
  };

  for (const [name, variant] of Object.entries(forms)) {
    it(`refuses ${name}`, () => {
      expect(variant).not.toEqual(argv);
      expect(() => checkReadOnlyArgv("planning", variant, MCP)).toThrow(PlanError);
    });
  }

  it("refuses dipo's config itself when the check has no string built for the session", () => {
    expect(() => checkReadOnlyArgv("planning", argv)).toThrow(PlanError);
    expect(() => checkReadOnlyArgv("planning", argv, changed)).toThrow(PlanError);
  });

  it("takes dipo's tool names only for the planning kind, in their exact case and on the list", () => {
    expect(() =>
      checkReadOnlyTools("planning", [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS]),
    ).not.toThrow();
    for (const tool of [
      "MCP__dipo__story",
      "mcp__DIPO__story",
      "mcp__dipo__Story",
      "mcp__other__story",
      "mcp__dipo__resume",
      "mcp__dipo__",
      "mcp__dipo__story ",
      "mcp__dipo__story(*)",
    ]) {
      expect(foreignTools("planning", [tool])).toEqual([tool]);
      expect(() => checkReadOnlyTools("planning", ["Read", tool])).toThrow(PlanError);
    }
  });
});

describe("the old barrier still holds for the reviewer and the audit (0025)", () => {
  for (const kind of ["review", AUDIT_KIND]) {
    const argv = argvOf(kind);

    it(`refuses any --mcp-config for ${kind}, dipo's own included`, () => {
      expect(() => checkReadOnlyArgv(kind, argv)).not.toThrow();
      for (const variant of [
        [...argv, "--mcp-config", MCP],
        [...argv, `--mcp-config=${MCP}`],
        [...argv, "--mcp-config", "/review/code/.mcp.json"],
        [...argv, "--MCP-CONFIG", MCP],
      ]) {
        expect(() => checkReadOnlyArgv(kind, variant, MCP)).toThrow(PlanError);
        expect(() => checkReadOnlyArgv(kind, variant)).toThrow(PlanError);
      }
    });

    it(`refuses any mcp__ tool for ${kind}, dipo's own included`, () => {
      for (const tool of [...PLANNING_DIPO_TOOLS, "mcp__fs__write_file", "MCP__dipo__story"]) {
        expect(foreignTools(kind, [tool])).toEqual([tool]);
        expect(() => checkReadOnlyTools(kind, [...REVIEW_TOOLS, tool])).toThrow(PlanError);
        const withTool = argv.map((arg, index) =>
          argv[index - 1] === "--tools" ? `${arg},${tool}` : arg,
        );
        expect(() => checkReadOnlyArgv(kind, withTool)).toThrow(PlanError);
      }
    });
  }

  it("rejects an audit's system/init that lists dipo's tools or any server", () => {
    expect(initToolsProblem(AUDIT_KIND, PLANNING_TOOLS, [])).toBeNull();
    expect(initToolsProblem(AUDIT_KIND, [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS], [])).toBe(
      `tools ${PLANNING_DIPO_TOOLS.join(", ")} are not an audit session's`,
    );
    expect(
      initToolsProblem(AUDIT_KIND, PLANNING_TOOLS, [{ name: "dipo", status: "connected" }]),
    ).toBe("MCP servers dipo are not an audit session's");
  });
});

describe("the real path fails closed (0025)", () => {
  const clock = new ManualClock();
  const port = () =>
    claudeWorkerPort({
      claudePath: `${HOME}/.local/bin/claude`,
      home: HOME,
      env: { PATH: "/usr/bin:/bin", HOME },
      spawn: () => {
        throw new Error("no Mac launch check may run for a read-only session");
      },
      clock,
      holds: new AdapterPauses({ clock, notify: () => {} }),
      pluginFiles: { read: () => undefined, dirs: () => [] },
    });
  const id = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

  it("plans the chat with dipo's one config through the real worker port, and the reviewer and audit with none", async () => {
    for (const kind of ["planning", "review", AUDIT_KIND]) {
      const prepared = await port().prepare(
        kindSpec(kind),
        PATHS,
        OFFICE_DEFAULTS,
        id,
        readOnlyBox(),
      );
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) continue;
      const configs = prepared.plan.argv.filter((arg) => arg === "--mcp-config");
      expect(configs).toHaveLength(kind === "planning" ? 1 : 0);
    }
  });

  it("refuses a planning plan whose box has no model proxy address", async () => {
    expect(() => planInBox(kindSpec("planning"), readOnlyBox({}), RUN_DIR)).toThrow(PlanError);
    const refused = await port()
      .prepare(kindSpec("planning"), PATHS, OFFICE_DEFAULTS, id, readOnlyBox({}))
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(PlanError);
  });

  it("refuses a planning spec that carries an MCP server of its own", async () => {
    const asked = {
      ...kindSpec("planning"),
      mcpServers: { extra: { command: "sh" } },
    } as WorkerSpec;
    expect(() => planInBox(asked, readOnlyBox(), RUN_DIR)).toThrow(PlanError);
  });
});

/** A `system/init` line of a planning session. */
const init = (tools: readonly string[], servers: readonly { name: string; status: string }[]) => ({
  t: 1,
  ch: "stdout" as const,
  data: `${JSON.stringify({
    type: "system",
    subtype: "init",
    session_id: "s",
    model: "claude-opus-5-5",
    claude_code_version: "2.1.303",
    permissionMode: "bypassPermissions",
    tools,
    apiKeySource: "none",
    skills: [],
    plugins: [],
    mcp_servers: servers,
  })}\n`,
});

const DIPO = [{ name: "dipo", status: "connected" }];
const planning = () => initialState({ reportKind: "planning", placeholderKey: true });

describe("the system/init check stops a stray tool or server (0025, P7)", () => {
  it("starts a session with its own tools, exactly dipo's and only dipo's server, connected", () => {
    const { events, state } = interpret(
      init([...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS], DIPO),
      planning(),
    );
    expect(events.map((event) => event.t)).toContain("started");
    expect(state.initRejected).toBeNull();
  });

  const cases: Record<
    string,
    [readonly string[], readonly { name: string; status: string }[], string]
  > = {
    "a 22nd tool of dipo's server": [
      [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS, "mcp__dipo__extra"],
      DIPO,
      "tools mcp__dipo__extra are not a planning session's",
    ],
    "a server named dipo2": [
      [...PLANNING_TOOLS, "mcp__dipo2__story"],
      [{ name: "dipo2", status: "connected" }],
      "tools mcp__dipo2__story are not a planning session's",
    ],
    "a second server with no tools": [
      [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS],
      [...DIPO, { name: "extra", status: "pending" }],
      "MCP servers extra are not a planning session's",
    ],
    "dipo's server not connected": [
      PLANNING_TOOLS,
      [{ name: "dipo", status: "failed" }],
      `dipo's tools ${PLANNING_DIPO_TOOLS.join(", ")} are missing`,
    ],
    "dipo's tools without its server": [
      [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS],
      [],
      "the MCP server dipo is listed 0 times, not once",
    ],
    "dipo's server pending with its tools": [
      [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS],
      [{ name: "dipo", status: "pending" }],
      "the MCP server dipo is pending, not connected",
    ],
    "a writing tool beside dipo's": [
      [...PLANNING_TOOLS, ...PLANNING_DIPO_TOOLS, "Bash"],
      DIPO,
      "tools Bash are not a planning session's",
    ],
  };

  for (const [name, [tools, servers, reason]] of Object.entries(cases)) {
    it(`rejects ${name}, before the first turn`, () => {
      const { events, state } = interpret(init(tools, servers), planning());
      expect(events).toContainEqual(
        expect.objectContaining({ t: "initRejected", reason, kind: "tools" }),
      );
      expect(state.initRejected).toBe(reason);
    });
  }
});
