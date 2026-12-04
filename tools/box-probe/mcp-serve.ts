// The probe's MCP endpoint alone, with no model route and no token (DIPO-580, 0025 P7): serves
// `/mcp` on its own port, with `extra` as the variant that lists a 22nd tool.
//
// Serve:  bun tools/box-probe/mcp-serve.ts <listen-host> <listen-port> [plain|extra]

import { handleMcp, type McpVariant } from "./mcp";

const [host, port, variant] = process.argv.slice(2);
if (host === undefined || port === undefined) {
  console.error("usage: mcp-serve.ts <listen-host> <listen-port> [plain|extra]");
  process.exit(2);
}

Bun.serve({
  hostname: host,
  port: Number(port),
  async fetch(request, server) {
    const answer = await handleMcp(
      request,
      server.requestIP(request)?.address ?? "unknown",
      console.log,
      variant === "extra" ? ("extra" satisfies McpVariant) : "plain",
    );
    return answer ?? new Response("not found", { status: 404 });
  },
});
console.log(`ready: mcp endpoint on ${host}:${port}`);
