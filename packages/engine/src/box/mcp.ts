// dipo's MCP endpoint (0025): `POST /mcp` on the model proxy's listener, the one way the chat's
// read-only box reaches dipo. Ported from the probe's handler (tools/box-probe/mcp.ts, DIPO-580).
//
// - Stateless Streamable HTTP without server push: one JSON-RPC message per POST, answered as plain
//   JSON. `initialize`, `ping`, `tools/list` and `tools/call` are answered; a notification gets 202;
//   every other method gets -32601, and every other HTTP method on the path 405. No session state is
//   held, so a daemon restart costs a session only the calls in flight.
// - The binding is the peer address (as the model route's, 0008): the model proxy finds the owner
//   in the box-address registry and refuses with 403, before the body is read, an address no
//   running session owns and a session whose kind is not `planning`. Office, run and thread come
//   from that record; a header or a body field that names an office is never read, and no tool
//   input has one.
// - A body over `MCP_MAX_BODY_BYTES` is refused with 413 before it is parsed.
// - The tools behind it are `McpTools`, given by the engine (`run/chat-tools.ts`): an unknown tool
//   or an input outside its strict schema is -32602, and a tool's own refusal (a limit, a failed
//   read) is a result with `isError`, which the model reads and answers from.

import type { ProxyOwner } from "./model-proxy";

/** The path of the endpoint on the model proxy's listener. */
export const MCP_PATH = "/mcp";
/** The only HTTP method the endpoint answers. */
export const MCP_METHOD = "POST";
/** The largest request body the endpoint reads (0025). */
export const MCP_MAX_BODY_BYTES = 4096;
/** The protocol version the endpoint answers `initialize` with, as the probe measured it. */
export const MCP_PROTOCOL_VERSION = "2025-06-18";
/** The server's name in `initialize`. */
export const MCP_SERVER_NAME = "dipo";

/** JSON-RPC error codes the endpoint answers with. */
export const RPC_PARSE_ERROR = -32700;
export const RPC_INVALID_REQUEST = -32600;
export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INVALID_PARAMS = -32602;

/** One tool as `tools/list` names it. */
export interface McpToolListing {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

/** What one `tools/call` came to. */
export type McpCallOutcome =
  /** No tool has that name: -32602. */
  | { readonly kind: "unknown-tool" }
  /** The input is outside the tool's strict schema: -32602 with `message`. */
  | { readonly kind: "bad-input"; readonly message: string }
  /** The tool's text; `isError` for a tool error the model reads. */
  | { readonly kind: "result"; readonly text: string; readonly isError: boolean };

/** dipo's tools behind the endpoint, each call bound to the session the registry names. */
export interface McpTools {
  /** The fixed list `tools/list` answers. */
  list(): readonly McpToolListing[];
  call(
    owner: ProxyOwner,
    name: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<McpCallOutcome>;
}

type RpcId = string | number | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The text of a refusal; it names no header and no body. */
export function mcpRefusal(status: number, text: string): Response {
  return new Response(`${text}\n`, {
    status,
    headers: { "content-type": "text/plain", ...(status === 405 ? { allow: MCP_METHOD } : {}) },
  });
}

function rpcResult(id: RpcId, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id, result });
}

function rpcError(id: RpcId, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } });
}

/**
 * The body of `request`, read only up to `MCP_MAX_BODY_BYTES`: null once it holds more, whatever
 * its `content-length` said, so a larger body is never parsed.
 */
async function boundedBody(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MCP_MAX_BODY_BYTES) return null;
  if (request.body === null) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > MCP_MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(next.value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** One JSON-RPC message, or the error answer when the body is none. */
function parseMessage(body: Uint8Array): Record<string, unknown> | Response {
  let message: unknown;
  try {
    message = JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    return rpcError(null, RPC_PARSE_ERROR, "parse error");
  }
  // A batch is not part of the stateless protocol the endpoint speaks.
  if (!isRecord(message) || message["jsonrpc"] !== "2.0" || typeof message["method"] !== "string") {
    return rpcError(null, RPC_INVALID_REQUEST, "invalid request");
  }
  return message;
}

/** `tools/call`: the tool's name and its input, or -32602. */
async function callTool(
  id: RpcId,
  params: Record<string, unknown>,
  owner: ProxyOwner,
  tools: McpTools,
): Promise<{ readonly response: Response; readonly line: string }> {
  const name = params["name"];
  const input = params["arguments"] ?? {};
  if (typeof name !== "string" || !isRecord(input)) {
    return {
      response: rpcError(id, RPC_INVALID_PARAMS, "a call names a tool and an object input"),
      line: "refused: params",
    };
  }
  const shown = JSON.stringify(name.slice(0, 60));
  const outcome = await tools.call(owner, name, input);
  switch (outcome.kind) {
    case "unknown-tool":
      return {
        response: rpcError(id, RPC_INVALID_PARAMS, "unknown tool"),
        line: `${shown} refused: unknown tool`,
      };
    case "bad-input":
      return {
        response: rpcError(id, RPC_INVALID_PARAMS, outcome.message),
        line: `${shown} refused: input`,
      };
    case "result":
      return {
        response: rpcResult(id, {
          content: [{ type: "text", text: outcome.text }],
          isError: outcome.isError,
        }),
        line: `${shown} ${outcome.isError ? "tool error" : "ok"}`,
      };
  }
}

/**
 * Answers one `POST /mcp` from `owner`'s box, which the model proxy already found to be a running
 * planning session's. `log` gets one line per request: the JSON-RPC method, the tool and how it
 * ended, never an input or a result.
 */
export async function serveMcp(
  request: Request,
  owner: ProxyOwner,
  tools: McpTools,
  log: (line: string) => void,
): Promise<Response> {
  const body = await boundedBody(request);
  if (body === null) {
    log(`POST ${MCP_PATH} -> 413`);
    return mcpRefusal(413, "request too large");
  }
  const message = parseMessage(body);
  if (message instanceof Response) {
    log(`POST ${MCP_PATH} -> invalid message`);
    return message;
  }
  const method = message["method"] as string;
  const shown = JSON.stringify(method.slice(0, 60));
  const rawId = message["id"];
  // A notification carries no id: no reply but 202.
  if (typeof rawId !== "string" && typeof rawId !== "number") {
    log(`POST ${MCP_PATH} ${shown} -> 202`);
    return new Response(null, { status: 202 });
  }
  const id: RpcId = rawId;
  const params = isRecord(message["params"]) ? message["params"] : {};
  switch (method) {
    case "initialize":
      log(`POST ${MCP_PATH} ${shown}`);
      return rpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_SERVER_NAME, version: "1" },
      });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      log(`POST ${MCP_PATH} ${shown}`);
      return rpcResult(id, { tools: tools.list() });
    case "tools/call": {
      const called = await callTool(id, params, owner, tools);
      log(`POST ${MCP_PATH} ${shown} ${called.line}`);
      return called.response;
    }
    default:
      log(`POST ${MCP_PATH} ${shown} -> method not found`);
      return rpcError(id, RPC_METHOD_NOT_FOUND, "method not found");
  }
}
