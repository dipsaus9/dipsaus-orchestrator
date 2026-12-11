// The Claude Code tools of each worker kind (0002, 0008, 0020, DIPO-310, DIPO-318, DIPO-447,
// DIPO-452). The engine says only which kind a session is and whether its developer may use the
// web; the tool names live here, and no spec can ask for any other tool.
//
// A read-only kind (`review`, `planning`, `audit`) is checked again where its tools leave dipo and
// where they come back: `checkReadOnlyTools` refuses any name that is not exactly one of the kind's
// own, so a writing tool asked for in another case (`bash`), as a rule (`Bash(*)`), under an alias
// (`MultiEdit`, `NotebookEdit`, `Task`) or from an MCP server (`mcp__<server>__<tool>`) never runs.
// The one exception is the planning kind's second exact list, dipo's own tools (0025): a name
// `mcp__dipo__<tool>` on `PLANNING_DIPO_TOOLS`, for that kind only, in that exact case.

import { PlanError, type WorkerSpec } from "../types";

/** The developer's tools in its box: read, edit, write, search the files and run the shell. */
export const DEVELOPER_TOOLS: readonly string[] = ["Read", "Edit", "Write", "Glob", "Grep", "Bash"];

/**
 * The web tools of the developer, which always has the web in its box (0008, DIPO-164); the
 * reviewer and the planner always have them too. The adapter's output lines read the same list.
 */
export const WEB_TOOLS: readonly string[] = ["WebSearch", "WebFetch"];

/**
 * The only tools a `review` session may have (0002): it reads the read-only copy of the pushed
 * commit and may search the web. No shell, no Edit or Write, and so no git or gh.
 */
export const REVIEW_TOOLS: readonly string[] = ["Read", "Glob", "Grep", ...WEB_TOOLS];

/**
 * The only tools a `planning` session may have (DIPO-447): it reads and searches the read-only
 * copy of the base branch with the backlog, and may search and fetch the web. Nothing writes, runs
 * or starts another agent: what it proposes, dipo files.
 */
export const PLANNING_TOOLS: readonly string[] = ["Read", "Glob", "Grep", ...WEB_TOOLS];

/**
 * The kind of an idea's audit session (DIPO-452): its own kind, mapped to the planning tool set and
 * nothing more. Only this exact name is the audit: another case or an alias names no kind and gets
 * no tools.
 */
export const AUDIT_KIND = "audit";

/** The one MCP server a session may have: dipo's endpoint on the model proxy (0025). */
export const DIPO_MCP_SERVER = "dipo";

/** What Claude Code puts before the name of a tool of dipo's server: `mcp__dipo__<tool>`. */
export const DIPO_MCP_PREFIX = `mcp__${DIPO_MCP_SERVER}__`;

/**
 * The second exact list of the planning kind (0025): dipo's read tools as Claude Code names them,
 * `mcp__dipo__<tool>`, the tools built so far. Each wave of 0025 adds its own. No other kind has
 * them: a reviewer's or an audit's plan or `system/init` that names one is refused.
 */
export const PLANNING_DIPO_TOOLS: readonly string[] = [
  "story",
  "desk",
  "queue",
  "office",
  "git_refs",
  "git_log",
  "git_show",
  "git_diff",
  "history",
  "run",
  "run_tail",
  "background",
  "backlog_prs",
  "drafts",
  "retro",
  "why",
  "pr",
  "ci_log",
  "memory",
<<<<<<< a91e3c33f2daf2d4bcdf0cb9226cb7399dc7285d
  "check_start",
  "check_result",
=======
  "code_map",
  "code_symbol",
>>>>>>> 3180ff0bc62e21451ef6d293977d50101365e721
].map((tool) => `${DIPO_MCP_PREFIX}${tool}`);

/** The kinds whose sessions only read, with their tool sets. */
const READ_ONLY_TOOLS: Readonly<Record<string, readonly string[]>> = {
  review: REVIEW_TOOLS,
  planning: PLANNING_TOOLS,
  [AUDIT_KIND]: PLANNING_TOOLS,
};

/** The tools a read-only kind may name: its own, and for the planning kind dipo's (0025). */
function permittedTools(kind: string): readonly string[] | undefined {
  const own = READ_ONLY_TOOLS[kind];
  if (own === undefined || kind !== "planning") return own;
  return [...own, ...PLANNING_DIPO_TOOLS];
}

/** True for a kind whose sessions only read (`review`, `planning`, `audit`). */
export function isReadOnlyKind(kind: string): boolean {
  return Object.hasOwn(READ_ONLY_TOOLS, kind);
}

/**
 * The tools a session gets, from its kind alone, plus the web for a developer, which always has it
 * (0008): a `session` gets none (DIPO-310), a `review` the review set, a `planning` the planning
 * set, an `audit` the planning set too. Any other kind gets no tool list at all: it is refused,
 * never given the developer's.
 */
export function allowedTools(spec: Pick<WorkerSpec, "kind" | "web">): readonly string[] {
  switch (spec.kind) {
    case "session":
      return [];
    case "review":
      return REVIEW_TOOLS;
    case "planning":
    case AUDIT_KIND:
      return PLANNING_TOOLS;
    case "implement":
      return spec.web ? [...DEVELOPER_TOOLS, ...WEB_TOOLS] : DEVELOPER_TOOLS;
    default:
      throw new PlanError(`no tools are named for worker kind "${String(spec.kind)}"`);
  }
}

/**
 * The tool names of `tools` a read-only `kind` may not have: every name that is not exactly one of
 * the kind's own, or of dipo's for the planning kind. An empty list when all are its own; every
 * name for a kind that is not read-only.
 */
export function foreignTools(kind: string, tools: readonly string[]): string[] {
  const own = permittedTools(kind);
  return tools.filter((tool) => own === undefined || !own.includes(tool));
}

/** One MCP server as `system/init` names it, with its status (0025, measured U3). */
export interface InitServer {
  readonly name: string;
  readonly status: string;
}

/**
 * Why the `system/init` of a planning or audit session shows more than its plan gave it, or null
 * (DIPO-447, DIPO-452, 0025). `tools` are the listed ones without the report tool. A planning
 * session lists its own tools plus exactly `PLANNING_DIPO_TOOLS`, and its only server is `dipo`,
 * connected; an audit lists its own tools and no server.
 */
export function initToolsProblem(
  kind: "planning" | typeof AUDIT_KIND,
  tools: readonly string[],
  servers: readonly InitServer[],
): string | null {
  const whose = kind === AUDIT_KIND ? "an audit" : "a planning";
  const foreign = foreignTools(kind, tools);
  if (foreign.length > 0) return `tools ${foreign.join(", ")} are not ${whose} session's`;
  const dipo = kind === "planning";
  const missing = dipo ? PLANNING_DIPO_TOOLS.filter((tool) => !tools.includes(tool)) : [];
  if (missing.length > 0) return `dipo's tools ${missing.join(", ")} are missing`;
  const other = servers.filter((server) => !dipo || server.name !== DIPO_MCP_SERVER);
  if (other.length > 0) {
    return `MCP servers ${other.map((server) => server.name).join(", ")} are not ${whose} session's`;
  }
  if (!dipo) return null;
  const own = servers.filter((server) => server.name === DIPO_MCP_SERVER);
  if (own.length !== 1)
    return `the MCP server ${DIPO_MCP_SERVER} is listed ${own.length} times, not once`;
  const status = own[0]?.status;
  return status === "connected"
    ? null
    : `the MCP server ${DIPO_MCP_SERVER} is ${status}, not connected`;
}

/** Throws a `PlanError` unless every tool of `tools` is one of read-only `kind`'s own. */
export function checkReadOnlyTools(kind: string, tools: readonly string[]): void {
  const foreign = foreignTools(kind, tools);
  if (foreign.length > 0) {
    throw new PlanError(
      `a ${kind} session only reads: ${foreign.map((tool) => JSON.stringify(tool)).join(", ")} is not one of its tools (${(permittedTools(kind) ?? []).join(", ")})`,
    );
  }
}

/** Which web call a tool makes, for the run's counts (DIPO-164); undefined for any other tool. */
export function webCallOf(tool: string): "search" | "fetch" | undefined {
  if (tool === "WebSearch") return "search";
  if (tool === "WebFetch") return "fetch";
  return undefined;
}
