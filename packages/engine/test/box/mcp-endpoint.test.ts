// dipo's MCP endpoint on the model proxy's listener (DIPO-581, 0025): the real proxy
// handler with the real tools over a real state database. A planning session's box calls `story`;
// an address no running session owns and a session of any other kind get 403 before the body is
// read; every other method gets -32601 or 405; an unknown tool or an extra key -32602; an office
// named in a header or the body is ignored; a body over 4,096 bytes gets 413 before it is parsed.

import { describe, expect, it } from "bun:test";

import { withTempDir } from "@dipsaus-orchestrator/testkit";

import {
  MCP_MAX_BODY_BYTES,
  MCP_PATH,
  MCP_PROTOCOL_VERSION,
  type McpTools,
} from "../../src/box/mcp";
import {
  createModelProxyHandler,
  type ModelUsageLedger,
  type ProxyOwner,
  type UpstreamFetch,
} from "../../src/box/model-proxy";
import { SecretToken } from "../../src/box/token";
import type { OfficeHandle } from "../../src/db/office";
import { CHAT_TOOLS, createChatTools } from "../../src/run/chat-tools";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";

const TOKEN = new SecretToken("fake-box-login-for-tests-0123456789");
const HOST = "192.0.2.1";
const CHAT = "192.0.2.20";
const DEVELOPER = "192.0.2.21";
const REVIEWER = "192.0.2.22";
const AUDIT = "192.0.2.23";
const NOBODY = "192.0.2.99";

interface World {
  readonly t: TestState;
  readonly office: OfficeHandle;
  readonly other: OfficeHandle;
  readonly handle: (request: Request, peer?: string) => Promise<Response>;
  readonly calls: string[];
  readonly upstream: string[];
  readonly log: string[];
}

function ownerOf(office: string, kind: ProxyOwner["kind"]): ProxyOwner {
  return {
    office,
    run: `run_${kind}`,
    agent: `agt_${kind}`,
    kind,
    ...(kind === "planning" ? { thread: "run_planning" } : {}),
  };
}

const withWorld = (fn: (w: World) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const other = addOffice(t, "other");
      pass(t, office, [task("TASK-1", { title: "Add the CSV export" })]);
      pass(t, other, [task("TASK-1", { title: "OFFICE-B-ONLY" })]);
      const owners: Record<string, ProxyOwner> = {
        [CHAT]: ownerOf(office.officeId, "planning"),
        [DEVELOPER]: ownerOf(office.officeId, "implement"),
        [REVIEWER]: ownerOf(office.officeId, "review"),
        [AUDIT]: ownerOf(office.officeId, "audit"),
      };
      const ledger: ModelUsageLedger = {
        owner: (address) => owners[address] ?? null,
        open: () => () => {},
      };
      const calls: string[] = [];
      const real = createChatTools({ read: (id) => t.state.readOffice(id), clock: t.clock });
      const tools: McpTools = {
        list: () => real.list(),
        call: (owner, name, input) => {
          calls.push(name);
          return real.call(owner, name, input);
        },
      };
      const upstream: string[] = [];
      const fetch: UpstreamFetch = async (url) => {
        upstream.push(url);
        return new Response("{}");
      };
      const log: string[] = [];
      const proxy = createModelProxyHandler(TOKEN, ledger, {
        mcp: tools,
        fetch,
        log: (line) => log.push(line),
      });
      await fn({
        t,
        office,
        other,
        handle: (request, peer = CHAT) => proxy(request, peer),
        calls,
        upstream,
        log,
      });
    } finally {
      t.state.close();
    }
  });

let nextId = 1;

/** A JSON-RPC request to `/mcp`; without `id` a notification. */
function rpc(
  method: string,
  params?: unknown,
  options: { readonly id?: number | null; readonly headers?: Record<string, string> } = {},
): Request {
  const id = options.id === undefined ? nextId++ : options.id;
  return new Request(`http://${HOST}:4000${MCP_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...options.headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      ...(id === null ? {} : { id }),
      method,
      ...(params === undefined ? {} : { params }),
    }),
  });
}

interface RpcAnswer {
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly code: number; readonly message: string };
}

async function answerOf(response: Response): Promise<RpcAnswer> {
  expect(response.status).toBe(200);
  return (await response.json()) as RpcAnswer;
}

/** The text of a `tools/call` result. */
function callText(answer: RpcAnswer): string {
  const content = answer.result?.["content"] as { type: string; text: string }[] | undefined;
  return content?.[0]?.text ?? "";
}

describe("a planning session's box calls dipo's tools on /mcp (0025)", () => {
  it("answers initialize, ping and tools/list as plain JSON", () =>
    withWorld(async (w) => {
      const init = await w.handle(rpc("initialize", { protocolVersion: MCP_PROTOCOL_VERSION }));
      expect(init.headers.get("content-type")).toContain("application/json");
      expect((await answerOf(init)).result).toEqual({
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "dipo", version: "1" },
      });
      expect((await answerOf(await w.handle(rpc("ping")))).result).toEqual({});
      const listed = (await answerOf(await w.handle(rpc("tools/list")))).result?.["tools"];
      const shown = listed as {
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
      }[];
<<<<<<< e39501e452ad79b2f49fc2e6c120f38536463c0c
      expect(shown.map((tool) => tool.name)).toEqual([
        "story",
        "desk",
        "queue",
        "office",
        "pr",
        "ci_log",
      ]);
=======
      expect(shown.map((tool) => tool.name)).toEqual(CHAT_TOOLS.map((tool) => tool.name));
>>>>>>> 3cf1edf966af6015d8581c0903b4cccad71b58fc
      expect(shown[0]).toEqual({
        name: "story",
        description: expect.any(String),
        inputSchema: {
          type: "object",
          properties: { story: expect.objectContaining({ type: "string" }) },
          required: ["story"],
          additionalProperties: false,
        },
      });
      // desk, queue and office take no input at all.
<<<<<<< e39501e452ad79b2f49fc2e6c120f38536463c0c
      for (const tool of shown.slice(1, 4)) {
=======
      for (const tool of shown.filter((candidate) =>
        ["desk", "queue", "office"].includes(candidate.name),
      )) {
>>>>>>> 3cf1edf966af6015d8581c0903b4cccad71b58fc
        expect(tool.inputSchema).toEqual({
          type: "object",
          properties: {},
          required: [],
          additionalProperties: false,
        });
      }
      // pr and ci_log take whole numbers and booleans, and no repository, URL or command.
      expect(shown[4]?.inputSchema).toEqual({
        type: "object",
        properties: {
          number: expect.objectContaining({ type: "integer", minimum: 1 }),
          fresh: expect.objectContaining({ type: "boolean" }),
        },
        required: ["number"],
        additionalProperties: false,
      });
      expect(Object.keys((shown[5]?.inputSchema["properties"] as object) ?? {})).toEqual([
        "number",
        "story",
        "check",
        "lines",
        "fresh",
      ]);
      // Nothing of it reached the model upstream.
      expect(w.upstream).toEqual([]);
    }));

  it("calls story for the office the registry binds, and ignores an office named in a header or the body", () =>
    withWorld(async (w) => {
      const answer = await answerOf(
        await w.handle(
          rpc(
            "tools/call",
            { name: "story", arguments: { story: "TASK-1" }, office: w.other.officeId },
            { headers: { "x-dipo-office": w.other.officeId } },
          ),
        ),
      );
      expect(answer.result?.["isError"]).toBe(false);
      const text = callText(answer);
      expect(text.split("\n")[0]).toMatch(/^story TASK-1 as of /);
      expect(text).toContain("Add the CSV export");
      expect(text).not.toContain("OFFICE-B-ONLY");
      expect(w.log.at(-1)).toBe(`POST ${MCP_PATH} "tools/call" "story" ok`);
    }));

  it("answers a notification with 202 and no body", () =>
    withWorld(async (w) => {
      const response = await w.handle(rpc("notifications/initialized", undefined, { id: null }));
      expect(response.status).toBe(202);
      expect(await response.text()).toBe("");
    }));
});

describe("what /mcp refuses (0025)", () => {
  it("refuses an address no running session owns, and a developer, reviewer or audit session, with 403 before the body is read", () =>
    withWorld(async (w) => {
      for (const peer of [NOBODY, DEVELOPER, REVIEWER, AUDIT]) {
        const request = rpc("tools/call", { name: "story", arguments: { story: "TASK-1" } });
        const response = await w.handle(request, peer);
        expect(response.status).toBe(403);
        expect(request.bodyUsed).toBe(false);
      }
      const unknown = await w.handle(rpc("tools/list"), "not an address");
      expect(unknown.status).toBe(403);
      expect(w.calls).toEqual([]);
      expect(w.upstream).toEqual([]);
    }));

  it("gives -32601 for resources, prompts and sampling, and 405 for GET and DELETE", () =>
    withWorld(async (w) => {
      for (const method of [
        "resources/read",
        "resources/list",
        "prompts/get",
        "sampling/createMessage",
        "logging/setLevel",
      ]) {
        const answer = await answerOf(await w.handle(rpc(method, { uri: "file:///etc/passwd" })));
        expect(answer.error?.code).toBe(-32601);
      }
      for (const method of ["GET", "DELETE", "PUT"]) {
        const response = await w.handle(new Request(`http://${HOST}:4000${MCP_PATH}`, { method }));
        expect(response.status).toBe(405);
        expect(response.headers.get("allow")).toBe("POST");
      }
      expect(w.calls).toEqual([]);
    }));

  it("gives -32602 for an unknown tool and for an input key outside the schema, an office included", () =>
    withWorld(async (w) => {
      for (const params of [
        { name: "resume", arguments: { story: "TASK-1" } },
        { name: "story", arguments: { story: "TASK-1", status: "Done" } },
        { name: "story", arguments: { story: "TASK-1", office: w.other.officeId } },
        { name: "story", arguments: { story: "TASK-1; drop table stories" } },
        { name: "story", arguments: "TASK-1" },
        { arguments: { story: "TASK-1" } },
      ]) {
        const answer = await answerOf(await w.handle(rpc("tools/call", params)));
        expect(answer.error?.code).toBe(-32602);
      }
    }));

  it("refuses a 10,000-byte body with 413 before it is parsed, with or without its length", () =>
    withWorld(async (w) => {
      expect(MCP_MAX_BODY_BYTES).toBe(4096);
      const padding = "x".repeat(10_000);
      const body = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "story", arguments: { story: "TASK-1" }, padding },
      });
      expect(new TextEncoder().encode(body).byteLength).toBeGreaterThan(10_000);
      const declared = await w.handle(
        new Request(`http://${HOST}:4000${MCP_PATH}`, { method: "POST", body }),
      );
      expect(declared.status).toBe(413);
      // A stream with no declared length is cut off once it passes the limit.
      const bytes = new TextEncoder().encode(body);
      const streamed = await w.handle(
        new Request(`http://${HOST}:4000${MCP_PATH}`, {
          method: "POST",
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              for (let at = 0; at < bytes.length; at += 1000) {
                controller.enqueue(bytes.slice(at, at + 1000));
              }
              controller.close();
            },
          }),
        }),
      );
      expect(streamed.status).toBe(413);
      expect(w.calls).toEqual([]);
    }));

  it("answers a body that is not one JSON-RPC message with a parse or request error", () =>
    withWorld(async (w) => {
      const post = (body: string) =>
        w.handle(new Request(`http://${HOST}:4000${MCP_PATH}`, { method: "POST", body }));
      expect((await answerOf(await post("{not json"))).error?.code).toBe(-32700);
      expect((await answerOf(await post("[]"))).error?.code).toBe(-32600);
      expect((await answerOf(await post('{"id":1,"method":"ping"}'))).error?.code).toBe(-32600);
    }));
});
