import { describe, expect, it } from "bun:test";

import { handleMcp, MCP_TOOLS, STORY_FIRST_LINE } from "../../tools/box-probe/mcp";

// The 21 names of 0025 (sections 1 and 2), written out so the module's list is checked against them.
const ADR_TOOLS = [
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

const URL_MCP = "http://127.0.0.1/mcp";

async function post(body: unknown, lines: string[] = []): Promise<Response> {
  const response = await handleMcp(
    new Request(URL_MCP, { method: "POST", body: JSON.stringify(body) }),
    "192.168.64.5",
    (line) => lines.push(line),
  );
  if (response === undefined) throw new Error("not handled");
  return response;
}

describe("the probe's /mcp endpoint (DIPO-580, 0025)", () => {
  it("lists 21 distinct tools", () => {
    expect([...MCP_TOOLS]).toEqual(ADR_TOOLS);
    expect(MCP_TOOLS).toHaveLength(21);
    expect(new Set(MCP_TOOLS).size).toBe(21);
  });

  it("answers initialize, ping and tools/list as plain JSON", async () => {
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(init.headers.get("content-type")).toContain("application/json");
    const result = ((await init.json()) as { result: { serverInfo: { name: string } } }).result;
    expect(result.serverInfo.name).toBe("dipo");
    const ping = await post({ jsonrpc: "2.0", id: 2, method: "ping" });
    expect(await ping.json()).toEqual({ jsonrpc: "2.0", id: 2, result: {} });
    const list = await post({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const tools = ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools;
    expect(tools.map((tool) => tool.name)).toEqual(ADR_TOOLS);
  });

  it("answers tools/call with fixture text, and refuses an unknown tool", async () => {
    const call = await post({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "story", arguments: { story: "DIPO-1" } },
    });
    const text = ((await call.json()) as { result: { content: { text: string }[] } }).result
      .content[0]?.text;
    expect(text?.split("\n")[0]).toBe(STORY_FIRST_LINE);
    const other = await post({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "desk" },
    });
    expect(JSON.stringify(await other.json())).toContain("desk: probe fixture text");
    const unknown = await post({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "resume" },
    });
    expect(((await unknown.json()) as { error: { code: number } }).error.code).toBe(-32602);
  });

  it("answers a notification with 202 and no body", async () => {
    const response = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  it("refuses resources, prompts and sampling with -32601, and GET and DELETE with 405", async () => {
    for (const method of ["resources/read", "prompts/get", "sampling/createMessage"]) {
      const response = await post({ jsonrpc: "2.0", id: 7, method, params: {} });
      expect(((await response.json()) as { error: { code: number } }).error.code).toBe(-32601);
    }
    for (const method of ["GET", "DELETE"]) {
      const response = await handleMcp(new Request(URL_MCP, { method }), "10.0.0.1", () => {});
      expect(response?.status).toBe(405);
    }
  });

  it("logs one line per request with the peer address and the method, and ignores other paths", async () => {
    const lines: string[] = [];
    await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, lines);
    expect(lines).toEqual(["192.168.64.5 POST /mcp tools/list"]);
    const other = await handleMcp(
      new Request("http://127.0.0.1/v1/messages", { method: "POST" }),
      "x",
      () => {},
    );
    expect(other).toBeUndefined();
  });

  it("lists a 22nd tool in the extra variant only", async () => {
    const response = await handleMcp(
      new Request(URL_MCP, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      "x",
      () => {},
      "extra",
    );
    if (response === undefined) throw new Error("not handled");
    const tools = ((await response.json()) as { result: { tools: { name: string }[] } }).result
      .tools;
    expect(tools).toHaveLength(22);
    expect(tools[21]?.name).toBe("extra");
  });
});
