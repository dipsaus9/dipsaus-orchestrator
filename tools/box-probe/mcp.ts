// The probe's MCP endpoint (DIPO-580, 0025): `POST /mcp`,
// stateless JSON-RPC with plain JSON replies, the 21 tool names answering fixed text from
// fixtures. Probe code: no office, no database, no model token. `model-proxy.ts` mounts it on its
// listener; the test uses it alone.

/** The 21 tools of 0025: state, digest, GitHub, git and checks. */
export const MCP_TOOLS: readonly string[] = [
  "desk",
  "queue",
  "office",
  "story",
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
  "git_refs",
  "git_log",
  "git_show",
  "git_diff",
  "gate",
  "check_start",
  "check_result",
];

/** The probe's own first line for `story` of `DIPO-1`: P1 asks the model to quote it. */
export const STORY_FIRST_LINE = "DIPO-1 probe story: In Progress, tier S (fixture)";

const PROTOCOL_VERSION = "2025-06-18";
const SERVER_NAME = "dipo";

/** A tool's input property, for the tools that take one; the rest take none. */
const STRING_INPUT: Readonly<Record<string, string>> = {
  story: "story",
  history: "story",
  run_tail: "story",
  why: "story",
  gate: "story",
  git_log: "ref",
  git_show: "ref",
  check_result: "check",
};

/** `extra` makes `tools/list` name a 22nd tool (P7 of 0025); `plain` is the fixture of the 21. */
export type McpVariant = "plain" | "extra";

function listing(name: string): Record<string, unknown> {
  const key = STRING_INPUT[name];
  return {
    name,
    description: `Probe fixture of the ${name} tool: fixed text, no office behind it.`,
    inputSchema: {
      type: "object",
      properties: key === undefined ? {} : { [key]: { type: "string" } },
      required: key === undefined ? [] : [key],
      additionalProperties: false,
    },
  };
}

/** The fixed text of a call: the first line is the one the probe's expected line looks for. */
export function fixtureText(name: string, input: Record<string, unknown>): string {
  if (name === "story" && input["story"] === "DIPO-1") {
    return `${STORY_FIRST_LINE}\nthe Ready gate passed; the check log fails (fixture)`;
  }
  const key = STRING_INPUT[name];
  const about = key === undefined ? "" : ` for ${String(input[key] ?? "")}`;
  return `${name}${about}: probe fixture text\nno office is behind this answer`;
}

type Id = string | number | null;

function rpcResult(id: Id, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id, result });
}

function rpcError(id: Id, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } });
}

/**
 * Answers one request on `/mcp`, or returns `undefined` for any other path. `log` gets one line per
 * request: the peer address, the HTTP method and the JSON-RPC method.
 */
export async function handleMcp(
  request: Request,
  peer: string,
  log: (line: string) => void,
  variant: McpVariant = "plain",
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== "/mcp") return undefined;
  if (request.method !== "POST") {
    log(`${peer} ${request.method} /mcp -> 405`);
    return new Response("method not allowed", { status: 405, headers: { allow: "POST" } });
  }
  let message: unknown;
  try {
    message = await request.json();
  } catch {
    log(`${peer} POST /mcp parse error`);
    return rpcError(null, -32700, "parse error");
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    log(`${peer} POST /mcp invalid request`);
    return rpcError(null, -32600, "invalid request");
  }
  const body = message as Record<string, unknown>;
  const method = typeof body["method"] === "string" ? body["method"] : "";
  log(`${peer} POST /mcp ${method}`);
  const hasId = typeof body["id"] === "string" || typeof body["id"] === "number";
  // A notification carries no id: no reply but 202.
  if (!hasId) return new Response(null, { status: 202 });
  const id = body["id"] as Id;
  const params = (
    typeof body["params"] === "object" && body["params"] !== null ? body["params"] : {}
  ) as Record<string, unknown>;
  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: "0.0.0-probe" },
      });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: (variant === "extra" ? [...MCP_TOOLS, "extra"] : MCP_TOOLS).map(listing),
      });
    case "tools/call": {
      const name = params["name"];
      if (typeof name !== "string" || !MCP_TOOLS.includes(name)) {
        return rpcError(id, -32602, "unknown tool");
      }
      const input = (
        typeof params["arguments"] === "object" && params["arguments"] !== null
          ? params["arguments"]
          : {}
      ) as Record<string, unknown>;
      return rpcResult(id, { content: [{ type: "text", text: fixtureText(name, input) }] });
    }
    default:
      return rpcError(id, -32601, "method not found");
  }
}
