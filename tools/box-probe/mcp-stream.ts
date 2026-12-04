// Reads one stream-json file of a probe session (DIPO-580, 0025) and prints one `key: value` line
// per fact the probe script matches against: the servers and tools of `system/init`, the tool
// calls and their results, the final text and the input tokens.
//
// Run:  bun tools/box-probe/mcp-stream.ts <stream-file>

import { readFileSync } from "node:fs";

type Line = Record<string, any>;

const file = process.argv[2];
if (file === undefined) {
  console.error("usage: mcp-stream.ts <stream-file>");
  process.exit(2);
}
const lines: Line[] = [];
for (const raw of readFileSync(file, "utf8").split("\n")) {
  try {
    lines.push(JSON.parse(raw) as Line);
  } catch {
    // Not JSON: a stderr line or a blank one.
  }
}
const init = lines.find((line) => line["type"] === "system" && line["subtype"] === "init");
const servers = (init?.["mcp_servers"] ?? []) as { name: string; status: string }[];
console.log(`init: ${init === undefined ? "absent" : "present"}`);
console.log(`servers: ${servers.map((s) => `${s.name}=${s.status}`).join(",")}`);
const tools = (init?.["tools"] ?? []) as string[];
console.log(`mcp tools: ${tools.filter((t) => t.startsWith("mcp__")).length}`);
console.log(`other tools: ${tools.filter((t) => !t.startsWith("mcp__")).join(",")}`);
console.log(`extra tool: ${tools.some((t) => t.endsWith("__extra")) ? "listed" : "absent"}`);
const blocks = lines.flatMap((line) => (line["message"]?.["content"] ?? []) as Line[]);
const uses = blocks.filter((b) => b["type"] === "tool_use");
console.log(
  `tool_use: ${uses.map((b) => `${b["name"]} ${JSON.stringify(b["input"])}`).join("; ")}`,
);
const results = blocks.filter((b) => b["type"] === "tool_result");
for (const r of results) {
  const content = typeof r["content"] === "string" ? r["content"] : JSON.stringify(r["content"]);
  console.log(`tool_result: error=${r["is_error"] === true} ${content.split("\\n")[0]}`);
}
const result = lines.find((line) => line["type"] === "result");
const usage = result?.["usage"] ?? {};
console.log(
  `input tokens: ${(usage["input_tokens"] ?? 0) + (usage["cache_creation_input_tokens"] ?? 0) + (usage["cache_read_input_tokens"] ?? 0)}`,
);
console.log(
  `answer: ${String(result?.["result"] ?? "")
    .replace(/\s+/g, " ")
    .trim()}`,
);
