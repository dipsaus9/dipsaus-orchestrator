// The Mac's side of the real-box network tests (DIPO-309, DIPO-343, DIPO-640): listeners on the
// Mac that count the connections they get, the interface the Mac routes an address through, and
// the line that tries a TLS handshake naming a registry inside a tunnel to another host.

import { createServer, type Server } from "node:net";

import { systemSpawn } from "../../src/platform/process";

/** A listener of the Mac that counts its connections. */
export interface MacListener {
  readonly server: Server;
  readonly port: number;
  /** How many connections it took so far. */
  got(): number;
}

/**
 * A listener on `host` of the Mac (all interfaces by default) with a free port, that counts the
 * connections it gets and closes each.
 */
export async function macListener(host = "0.0.0.0"): Promise<MacListener> {
  let got = 0;
  const server = createServer((socket) => {
    got += 1;
    socket.on("error", () => {});
    socket.end();
  });
  await new Promise<void>((resolve) => server.listen({ host, port: 0 }, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return { server, port: address.port, got: () => got };
}

/** Closes `listener`. */
export function closeMacListener(listener: MacListener): Promise<void> {
  return new Promise((resolve) => listener.server.close(() => resolve()));
}

/** The interface the Mac's route to `address` names, from `route -n get`. */
export async function routeOf(address: string): Promise<string> {
  const child = systemSpawn({
    cmd: ["/sbin/route", "-n", "get", address],
    env: { PATH: "/usr/bin:/bin" },
  });
  const text = await new Response(child.stdout).text();
  await child.exited;
  return /interface: (\S+)/.exec(text)?.[1] ?? "unknown";
}

/**
 * A Node script for a box: a tunnel to example.com through the proxy in `HTTPS_PROXY` (with the
 * box's proxy password), whose TLS handshake then names registry.npmjs.org. Exit 0 only if the
 * registry answered; `tls: ` starts its line when the handshake was closed.
 */
export const TLS_NAMING_A_REGISTRY = [
  'const net = require("net"), tls = require("tls");',
  "const u = new URL(process.env.HTTPS_PROXY);",
  'const auth = Buffer.from(decodeURIComponent(u.username) + ":" + decodeURIComponent(u.password)).toString("base64");',
  "const s = net.connect(Number(u.port), u.hostname, () => s.write(",
  '  "CONNECT example.com:443 HTTP/1.1\\r\\nHost: example.com:443\\r\\nProxy-Authorization: Basic " + auth + "\\r\\n\\r\\n"));',
  's.once("data", (d) => {',
  '  if (!String(d).startsWith("HTTP/1.1 200")) { console.log("tunnel: " + String(d).slice(0, 40)); process.exit(2); }',
  '  const t = tls.connect({ socket: s, servername: "registry.npmjs.org", rejectUnauthorized: false }, () =>',
  '    t.write("GET / HTTP/1.1\\r\\nHost: registry.npmjs.org\\r\\n\\r\\n"));',
  '  t.on("data", () => process.exit(0));',
  '  t.on("error", (e) => { console.log("tls: " + e.message); process.exit(1); });',
  '  t.on("close", () => { console.log("tls: closed"); process.exit(1); });',
  "});",
  's.on("error", (e) => { console.log("proxy: " + e.message); process.exit(3); });',
  "setTimeout(() => process.exit(4), 15000);",
].join("\n");
