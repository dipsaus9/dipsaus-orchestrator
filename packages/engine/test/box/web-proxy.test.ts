// The web route of the boxes (DIPO-268): the address rule over every refused range (IPv6 forms
// included), host-name normalisation, the registry routing to Safe-Chain, the refusals, that a
// tunnel goes to the address resolution returned and the rule checked (no second lookup), that
// plain HTTP proxying is refused, the connection caps and the idle timeout, that stop destroys open
// tunnels, and that the route starts with the first box and stops with the last. A reviewer
// session's own listener (DIPO-292) applies the same rule on loopback, also to every connection a
// redirect opens.
//
// The Mac's interfaces and the public stand-ins are documentation addresses: the Mac has
// 192.0.2.10/25 and 2001:db8:1::10/64, the box network is 198.51.100.1/24, and the rest of the
// documentation ranges play the public internet. The rule refuses documentation ranges; the tests
// lift that one refusal with `publicStandIns`. The proxy itself listens on loopback TCP, or on a
// Unix socket where the sandbox refuses loopback listens (DIPO-287), and its upstream connections
// are redirected to local test servers while the address asked for is kept.

import { connect, createServer, type Server, Socket } from "node:net";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "bun:test";

import { guardRuns, makeTempDir, ManualClock, removeTempDir } from "@dipsaus-orchestrator/testkit";

import {
  BoxAdmissions,
  BoxWebRoute,
  type AddressContext,
  checkAddress,
  type HostInterfaceAddress,
  isRegistryHost,
  normaliseHost,
  parseTunnelRequest,
  RegistryTunnels,
  SAFE_CHAIN_UPSTREAM_CONNECT_TIMEOUT_MS,
  type BoxWebProxyDeps,
  type BoxWebProxyOptions,
  type RunningBoxWebProxy,
  startBoxWebProxy,
  startSafeChainUpstreamProxy,
  WEB_PROXY_HEAD_LIMIT,
  WEB_PROXY_CONNECT_STAGGER_MS,
  WEB_PROXY_HEAD_TIMEOUT_MS,
  WEB_PROXY_LIMITS,
  type WebProxyEvent,
} from "../../src/box/web-proxy";
import { BOX_PLACEHOLDER_API_KEY } from "../../src/box/model-proxy";
import { SAFE_CHAIN_REGISTRY_HOSTS } from "../../src/box/safe-chain";

import { hello } from "./tls-hello";

const LOOPBACK = "127.0.0.1";
const BOX_HOST = "198.51.100.1";
const INTERFACES: readonly HostInterfaceAddress[] = [
  { address: "192.0.2.10", cidr: "192.0.2.10/25" },
  { address: "2001:db8:1::10", cidr: "2001:db8:1::10/64" },
  { address: BOX_HOST, cidr: `${BOX_HOST}/24` },
  { address: "fe80::1", cidr: "fe80::1/64" },
];
/** Every documentation prefix, as public stand-ins. */
const STAND_INS = [
  "192.0.2.0/24",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "2001:db8::/32",
  "3fff::/20",
];
const CONTEXT = { interfaces: INTERFACES, boxHostAddress: BOX_HOST, publicStandIns: STAND_INS };

function refusedBy(address: string, context: AddressContext = CONTEXT): string {
  const verdict = checkAddress(address, context);
  if (verdict.ok) throw new Error(`${address} passed, to ${verdict.connectTo}`);
  return verdict.reason;
}

describe("the address rule", () => {
  it("refuses every non-public IPv4 range, at both ends", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["0.0.0.0", "this network"],
      ["0.255.255.255", "this network"],
      ["10.0.0.0", "a private range"],
      ["10.255.255.255", "a private range"],
      ["100.64.0.0", "the shared address space"],
      ["100.127.255.255", "the shared address space"],
      ["127.0.0.1", "loopback"],
      ["127.255.255.255", "loopback"],
      ["169.254.0.0", "link-local"],
      ["169.254.255.255", "link-local"],
      ["172.16.0.0", "a private range"],
      ["172.31.255.255", "a private range"],
      ["192.0.0.0", "the IETF protocol assignments"],
      ["192.0.0.255", "the IETF protocol assignments"],
      ["192.88.99.0", "the 6to4 relay anycast range"],
      ["192.168.0.0", "a private range"],
      ["192.168.255.255", "a private range"],
      ["198.18.0.0", "the benchmarking range"],
      ["198.19.255.255", "the benchmarking range"],
      ["224.0.0.0", "multicast"],
      ["239.255.255.255", "multicast"],
      ["240.0.0.0", "a reserved range"],
      ["255.255.255.255", "a reserved range"],
    ];
    for (const [address, why] of cases) {
      expect(refusedBy(address)).toBe(`${address} is ${why}`);
    }
  });

  it("refuses the IPv4-mapped IPv6 form of every refused IPv4 address, in both notations", () => {
    expect(refusedBy("::ffff:127.0.0.1")).toBe("::ffff:127.0.0.1 is IPv4-mapped, loopback");
    expect(refusedBy("::ffff:7f00:1")).toBe("::ffff:7f00:1 is IPv4-mapped, loopback");
    expect(refusedBy("::FFFF:10.1.2.3")).toBe("::FFFF:10.1.2.3 is IPv4-mapped, a private range");
    expect(refusedBy("0:0:0:0:0:ffff:a9fe:a9fe")).toContain("IPv4-mapped, link-local");
    expect(refusedBy("::ffff:100.64.0.1")).toContain("IPv4-mapped, the shared address space");
    expect(refusedBy("::ffff:224.0.0.1")).toContain("IPv4-mapped, multicast");
    // The Mac's own addresses and the box network in mapped form.
    expect(refusedBy("::ffff:192.0.2.10")).toContain("one of the Mac's own addresses");
    expect(refusedBy("::ffff:198.51.100.9")).toContain("on the box network");
  });

  it("passes the IPv4-mapped form of a public address and connects to its IPv4 address", () => {
    expect(checkAddress("::ffff:203.0.113.7", CONTEXT)).toEqual({
      ok: true,
      connectTo: "203.0.113.7",
    });
    expect(checkAddress("::ffff:cb00:7107", CONTEXT)).toEqual({
      ok: true,
      connectTo: "203.0.113.7",
    });
  });

  it("refuses every IPv6 range that is not the public internet or embeds an IPv4 address", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["::", "the unspecified address"],
      ["::1", "loopback"],
      ["::203.0.113.7", "an IPv4-compatible address"],
      ["::ffff:0:cb00:7107", "an IPv4-translated address"],
      ["64:ff9b::203.0.113.7", "NAT64 (64:ff9b::/96)"],
      ["64:ff9b::7f00:1", "NAT64 (64:ff9b::/96)"],
      ["64:ff9b:1::1", "local-use NAT64"],
      ["100::1", "the discard range"],
      ["2001::1", "the IETF protocol assignments (Teredo among them)"],
      ["2001:0:4136:e378:8000:63bf:3fff:fdd2", "the IETF protocol assignments (Teredo among them)"],
      ["2001:1ff:ffff::1", "the IETF protocol assignments (Teredo among them)"],
      ["2002::1", "6to4 (2002::/16)"],
      ["2002:c000:0201::1", "6to4 (2002::/16)"],
      ["2002:7f00:1::1", "6to4 (2002::/16)"],
      ["fc00::1", "a unique local range"],
      ["fdff:ffff::1", "a unique local range"],
      ["fe80:0:0:1::1234", "link-local"],
      ["fe80:0:0:1::5%en0", "link-local"],
      ["febf::1", "link-local"],
      ["fec0::1", "site-local"],
      ["ff02::1", "multicast"],
      ["FF0E::1", "multicast"],
      ["4000::1", "not a global unicast address"],
      ["1fff::1", "not a global unicast address"],
    ];
    for (const [address, why] of cases) {
      expect(refusedBy(address)).toBe(`${address} is ${why}`);
    }
  });

  it("refuses the Mac's own addresses and its on-link prefixes", () => {
    expect(refusedBy("192.0.2.10")).toBe("192.0.2.10 is one of the Mac's own addresses");
    expect(refusedBy("192.0.2.100")).toBe(
      "192.0.2.100 is in an on-link prefix of the Mac (192.0.2.10/25)",
    );
    expect(refusedBy("2001:db8:1::10")).toBe("2001:db8:1::10 is one of the Mac's own addresses");
    expect(refusedBy("2001:db8:1:0:ffff::1")).toBe(
      "2001:db8:1:0:ffff::1 is in an on-link prefix of the Mac (2001:db8:1::10/64)",
    );
    // Just outside the prefixes.
    expect(checkAddress("192.0.2.200", CONTEXT)).toEqual({ ok: true, connectTo: "192.0.2.200" });
    expect(checkAddress("2001:db8:1:1::1", CONTEXT)).toEqual({
      ok: true,
      connectTo: "2001:db8:1:1::1",
    });
  });

  it("draws an on-link prefix exactly at its length", () => {
    const narrow = {
      interfaces: [{ address: "192.0.2.1", cidr: "192.0.2.1/25" }],
      boxHostAddress: BOX_HOST,
      publicStandIns: STAND_INS,
    };
    expect(refusedBy("192.0.2.127", narrow)).toContain("on-link prefix");
    expect(checkAddress("192.0.2.128", narrow)).toEqual({ ok: true, connectTo: "192.0.2.128" });
    const v6 = {
      interfaces: [{ address: "2001:db8::1", cidr: "2001:db8::1/63" }],
      boxHostAddress: BOX_HOST,
      publicStandIns: STAND_INS,
    };
    expect(refusedBy("2001:db8:0:1::1", v6)).toContain("on-link prefix");
    expect(checkAddress("2001:db8:0:2::1", v6)).toEqual({ ok: true, connectTo: "2001:db8:0:2::1" });
  });

  it("refuses the box network, by its interface's prefix or, without one, a /24", () => {
    expect(refusedBy(BOX_HOST)).toBe(`${BOX_HOST} is on the box network`);
    expect(refusedBy("198.51.100.250")).toBe("198.51.100.250 is on the box network");
    const unlisted = { interfaces: [], boxHostAddress: BOX_HOST, publicStandIns: STAND_INS };
    expect(refusedBy("198.51.100.250", unlisted)).toBe("198.51.100.250 is on the box network");
    expect(checkAddress("203.0.113.1", unlisted)).toEqual({ ok: true, connectTo: "203.0.113.1" });
  });

  it("refuses the documentation ranges unless a test names them as public stand-ins", () => {
    const plain = { interfaces: [], boxHostAddress: "2001:db8:ffff::1" };
    for (const address of [
      "192.0.2.77",
      "198.51.100.7",
      "203.0.113.7",
      "::ffff:203.0.113.7",
      "2001:db8::7",
      "3fff::7",
      "3fff:fff::7",
    ]) {
      expect(refusedBy(address, plain)).toEndWith("a documentation range");
    }
    // A stand-in lifts only the documentation refusal, never another range.
    const lifted = { ...plain, publicStandIns: ["10.0.0.0/8", "fc00::/7", "203.0.113.0/25"] };
    expect(refusedBy("10.1.2.3", lifted)).toBe("10.1.2.3 is a private range");
    expect(refusedBy("fd00::1", lifted)).toBe("fd00::1 is a unique local range");
    expect(checkAddress("203.0.113.7", lifted)).toEqual({ ok: true, connectTo: "203.0.113.7" });
    expect(refusedBy("203.0.113.200", lifted)).toBe("203.0.113.200 is a documentation range");
  });

  it("passes public addresses of both families", () => {
    expect(checkAddress("203.0.113.7", CONTEXT)).toEqual({ ok: true, connectTo: "203.0.113.7" });
    expect(checkAddress("2001:db8:2::7", CONTEXT)).toEqual({
      ok: true,
      connectTo: "2001:db8:2::7",
    });
  });

  it("refuses what is not an IP address", () => {
    expect(refusedBy("example.com")).toBe("example.com is not an IP address");
    expect(refusedBy("")).toBe(" is not an IP address");
  });
});

describe("host names and the request line", () => {
  it("normalises a host name: lower case, one trailing dot dropped", () => {
    expect(normaliseHost("Registry.NPMJS.org.")).toBe("registry.npmjs.org");
    expect(normaliseHost("example.com")).toBe("example.com");
    expect(normaliseHost("a_b-c.example")).toBe("a_b-c.example");
    expect(normaliseHost("registry.npmjs.org..")).toBeNull();
    expect(normaliseHost("")).toBeNull();
    expect(normaliseHost(".")).toBeNull();
    expect(normaliseHost("exa mple.com")).toBeNull();
    expect(normaliseHost(`${"a".repeat(64)}.example`)).toBeNull();
  });

  it("treats IP literals, numeric forms included, as no host name", () => {
    for (const literal of [
      "192.0.2.1",
      "192.0.2.1.",
      "2001:db8::1",
      "3221225985",
      "0xc0.2.1",
      "192.0.513",
      "0x7f",
    ]) {
      expect(normaliseHost(literal)).toBeNull();
    }
  });

  it("asks for a tunnel only with CONNECT to a host name and a valid port", () => {
    expect(parseTunnelRequest("CONNECT example.com:443 HTTP/1.1\r\nHost: x")).toEqual({
      ok: true,
      host: "example.com",
      port: 443,
    });
    expect(parseTunnelRequest("CONNECT Example.COM.:8443 HTTP/1.0")).toEqual({
      ok: true,
      host: "example.com",
      port: 8443,
    });
    expect(parseTunnelRequest("CONNECT [2001:db8::1]:443 HTTP/1.1")).toMatchObject({
      ok: false,
      status: 403,
      reason: "[2001:db8::1]:443 is an IP address, not a host name",
    });
    expect(parseTunnelRequest("CONNECT 192.0.2.1:443 HTTP/1.1")).toMatchObject({
      ok: false,
      status: 403,
      reason: "192.0.2.1 is an IP address, not a host name",
    });
    expect(parseTunnelRequest("CONNECT 3221225985:443 HTTP/1.1")).toMatchObject({
      ok: false,
      status: 403,
      reason: "3221225985 is an IP address, not a host name",
    });
    expect(parseTunnelRequest("CONNECT ::1:443 HTTP/1.1")).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(parseTunnelRequest("CONNECT bad_host!:443 HTTP/1.1")).toMatchObject({
      ok: false,
      status: 403,
      reason: "bad_host! is not a host name",
    });
    for (const authority of [
      "example.com:0",
      "example.com:65536",
      "example.com",
      "example.com:x",
    ]) {
      expect(parseTunnelRequest(`CONNECT ${authority} HTTP/1.1`)).toMatchObject({
        ok: false,
        status: 400,
      });
    }
    expect(parseTunnelRequest("GET http://example.com/ HTTP/1.1")).toMatchObject({
      ok: false,
      status: 405,
    });
    expect(parseTunnelRequest("hello")).toMatchObject({ ok: false, status: 400 });
  });

  it("knows every registry Safe-Chain checks", () => {
    for (const host of SAFE_CHAIN_REGISTRY_HOSTS) expect(isRegistryHost(host)).toBe(true);
    expect(isRegistryHost("example.com")).toBe(false);
    expect(isRegistryHost("registry.npmjs.org.example.com")).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// The proxy over real sockets, on two transports (DIPO-287): TCP on loopback, the way the proxy
// listens in dipo, and Unix sockets under the test temp root, through the proxy's `listen` seam.
// dipo's verify step on macOS runs under Seatbelt with a closed network, which refuses loopback TCP
// listens but allows Unix sockets under the step's temp root; there only the Unix transport runs.
// Everywhere else (CI's Linux run, a plain `bun test` on the Mac) both run.

/** Where a test server listens: a loopback TCP port, or a Unix socket path. */
type Endpoint = number | string;

function dial(endpoint: Endpoint, onConnect?: () => void): Socket {
  return typeof endpoint === "number"
    ? connect(endpoint, LOOPBACK, onConnect)
    : connect(endpoint, onConnect);
}

interface Transport {
  readonly name: string;
  readonly runs: boolean;
  /** Binds a test server and resolves with where it listens. */
  listen(server: Server): Promise<Endpoint>;
  /** An endpoint nothing listens on. */
  closed(): Promise<Endpoint>;
  /** Starts the proxy on this transport and resolves with it and where clients reach it. */
  startProxy(
    options: BoxWebProxyOptions,
    deps: BoxWebProxyDeps,
  ): Promise<{ proxy: RunningBoxWebProxy; endpoint: Endpoint }>;
}

function tcpListen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LOOPBACK, () => {
      server.off("error", reject);
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    });
  });
}

function unixListen(server: Server, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/**
 * True only on macOS when a TCP listen on loopback is refused: dipo's verify step there runs under
 * Seatbelt with a closed network (DIPO-114, DIPO-287). A Linux step gets a loopback of its own, so
 * on Linux a refused loopback listen still fails the TCP tests. Only the sandbox's refusal (EPERM
 * or EACCES) counts; any other listen error leaves the TCP tests on, so they fail visibly.
 */
async function sandboxRefusesLoopback(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  const probe = createServer();
  try {
    await tcpListen(probe);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM" || code === "EACCES";
  }
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return false;
}

const TCP_RUNS = guardRuns(
  "SANDBOX_REFUSES_LOOPBACK",
  "the sandbox refuses loopback TCP listens, so the web proxy runs over Unix sockets only",
  !(await sandboxRefusesLoopback()),
);

const servers: Server[] = [];
const proxies: RunningBoxWebProxy[] = [];
/** The directory of the Unix sockets, made on first use. */
let socketDir: string | null = null;
let socketCount = 0;

/** A fresh, short Unix socket path under the test temp root. */
function socketPath(): string {
  socketDir ??= makeTempDir();
  socketCount += 1;
  return join(socketDir, `s${socketCount}.sock`);
}

const TCP: Transport = {
  name: "TCP on loopback",
  runs: TCP_RUNS,
  listen: tcpListen,
  /** A local port with nothing listening on it. */
  async closed() {
    const server = createServer();
    const port = await tcpListen(server);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    return port;
  },
  async startProxy(options, deps) {
    // No `listen` seam: the proxy's own TCP listen is what this transport tests.
    const proxy = await startBoxWebProxy(options, deps);
    return { proxy, endpoint: proxy.port };
  },
};

const UNIX: Transport = {
  name: "Unix sockets",
  runs: true,
  async listen(server) {
    const path = socketPath();
    await unixListen(server, path);
    return path;
  },
  async closed() {
    return socketPath();
  },
  async startProxy(options, deps) {
    const path = socketPath();
    const proxy = await startBoxWebProxy(options, {
      ...deps,
      listen: (server) => unixListen(server, path),
    });
    return { proxy, endpoint: path };
  },
};

afterEach(async () => {
  for (const proxy of proxies.splice(0)) await proxy.stop();
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

afterAll(() => {
  if (socketDir !== null) removeTempDir(socketDir);
});

/** An upstream that answers each chunk with `upstream:<chunk>` and keeps the tunnel open. */
async function echoServer(
  transport: Transport,
): Promise<{ endpoint: Endpoint; sockets: Socket[] }> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on("data", (chunk) => socket.write(`upstream:${chunk.toString("latin1")}`));
    socket.on("error", () => {});
  });
  servers.push(server);
  return { endpoint: await transport.listen(server), sockets };
}

/** A stand-in for the Safe-Chain box: records the head it gets, then echoes. */
async function fakeSafeChain(
  transport: Transport,
): Promise<{ endpoint: Endpoint; heads: string[] }> {
  const heads: string[] = [];
  const server = createServer((socket) => {
    let buffer = "";
    let open = false;
    socket.on("data", (chunk) => {
      if (open) {
        socket.write(`safe-chain:${chunk.toString("latin1")}`);
        return;
      }
      buffer += chunk.toString("latin1");
      const end = buffer.indexOf("\r\n\r\n");
      if (end === -1) return;
      heads.push(buffer.slice(0, end + 4));
      open = true;
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      const rest = buffer.slice(end + 4);
      if (rest !== "") socket.write(`safe-chain:${rest}`);
    });
    socket.on("error", () => {});
  });
  servers.push(server);
  return { endpoint: await transport.listen(server), heads };
}

/** Where the fake Safe-Chain box is known to the proxy (DIPO-343): an address on the box network. */
const SAFE_CHAIN_TARGET = {
  address: "192.0.2.199",
  ports: { npm: 8101, pypi: 8102 },
} as const;

interface Harness {
  readonly proxy: RunningBoxWebProxy;
  /** Where clients reach the proxy. */
  readonly endpoint: Endpoint;
  readonly clock: ManualClock;
  readonly events: WebProxyEvent[];
  /** Every upstream connection the proxy asked for, as `address:port`. */
  readonly connects: string[];
  /** Every host name the proxy resolved. */
  readonly lookups: string[];
  /** The fake Safe-Chain box: the heads it got. */
  readonly safeChain: { heads: string[] };
  /** Makes the Safe-Chain box stop or run again for the proxy (DIPO-343). */
  readonly setSafeChain: (running: boolean) => void;
  /** The registry tunnels the proxy kept, by the harness clock (DIPO-396). */
  readonly tunnels: RegistryTunnels;
  readonly upstream: { endpoint: Endpoint; sockets: Socket[] };
}

/**
 * A proxy on `transport` whose resolver answers from `dns` (each entry a list per call, the last
 * repeated), whose Mac has INTERFACES, and whose upstreams land on local test servers: Safe-Chain's
 * port on the fake Safe-Chain, addresses in `dead` on an endpoint nothing listens on, anything else
 * on the echo server. The address and port asked for are kept in `connects`.
 */
async function harness(
  transport: Transport,
  dns: Record<string, ReadonlyArray<readonly string[]>> = {},
  dead: readonly string[] = [],
  limits: BoxWebProxyOptions["limits"] = {},
  admissions?: BoxAdmissions,
  extra: Pick<BoxWebProxyDeps, "addressCheckOff"> = {},
): Promise<Harness> {
  const clock = new ManualClock();
  const events: WebProxyEvent[] = [];
  const connects: string[] = [];
  const lookups: string[] = [];
  const fake = await fakeSafeChain(transport);
  let safeChain: typeof SAFE_CHAIN_TARGET | null = SAFE_CHAIN_TARGET;
  const upstream = await echoServer(transport);
  const closed = await transport.closed();
  const tunnels = new RegistryTunnels(clock);
  const { proxy, endpoint } = await transport.startProxy(
    {
      network: { hostAddress: LOOPBACK },
      safeChain: () => safeChain,
      limits,
      tunnels,
      ...(admissions === undefined ? {} : { admissions }),
    },
    {
      ...extra,
      clock,
      publicStandIns: STAND_INS,
      onEvent: (event) => events.push(event),
      interfaces: () => INTERFACES,
      resolve: async (host) => {
        const seen = lookups.filter((name) => name === host).length;
        lookups.push(host);
        const answers = dns[host];
        if (answers === undefined) throw new Error(`${host} does not resolve`);
        return answers[Math.min(seen, answers.length - 1)] ?? [];
      },
      connect: (address, port) => {
        connects.push(`${address}:${port}`);
        if (dead.includes(address)) return dial(closed);
        if (address === SAFE_CHAIN_TARGET.address) return dial(fake.endpoint);
        return dial(upstream.endpoint);
      },
    },
  );
  proxies.push(proxy);
  return {
    proxy,
    endpoint,
    clock,
    events,
    connects,
    lookups,
    safeChain: { heads: fake.heads },
    setSafeChain: (running) => {
      safeChain = running ? SAFE_CHAIN_TARGET : null;
    },
    tunnels,
    upstream,
  };
}

/** Waits, a few real ms at a time, until `done` holds; fails after two seconds. */
async function until(done: () => boolean): Promise<void> {
  for (let tries = 0; tries < 100 && !done(); tries += 1) await Bun.sleep(20);
  expect(done()).toBe(true);
}

/**
 * Sends `head` to the proxy, then `payload` once a 200 comes back. Resolves with everything
 * received when `until` matches it or the connection closes, and closes the client.
 */
function exchange(
  endpoint: Endpoint,
  head: string,
  options: { payload?: string; until?: (text: string) => boolean } = {},
): Promise<{ text: string; closed: boolean; socket: Socket }> {
  return new Promise((resolve) => {
    const socket = dial(endpoint, () => socket.write(head));
    let text = "";
    let sent = false;
    let done = false;
    const finish = (closed: boolean) => {
      if (done) return;
      done = true;
      resolve({ text, closed, socket });
    };
    socket.on("data", (chunk) => {
      text += chunk.toString("latin1");
      if (
        !sent &&
        options.payload !== undefined &&
        text.includes("\r\n\r\n") &&
        text.startsWith("HTTP/1.1 200")
      ) {
        sent = true;
        socket.write(options.payload);
      }
      if (options.until?.(text) === true) finish(false);
    });
    socket.on("error", () => {});
    socket.on("close", () => finish(true));
  });
}

/** Whether a new connection to `endpoint` is taken. */
function reachable(endpoint: Endpoint): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = dial(endpoint);
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

const connectHead = (target: string, extra = "") =>
  `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${extra}\r\n`;

/** A Basic proxy authorization header line for the box password `password` (DIPO-282). */
const auth = (password: string) =>
  `Proxy-Authorization: Basic ${Buffer.from(`dipo:${password}`).toString("base64")}\r\n`;

for (const transport of [TCP, UNIX]) {
  describe.skipIf(!transport.runs)(`the web proxy over ${transport.name}`, () => {
    it("listens on the box network's host address and refuses to listen on every interface", async () => {
      const { proxy, endpoint } = await harness(transport);
      expect(proxy.host).toBe(LOOPBACK);
      expect(proxy.port).toBe(typeof endpoint === "number" ? endpoint : 0);
      expect(proxy.url).toBe(`http://${LOOPBACK}:${proxy.port}`);
      const clock = new ManualClock();
      for (const hostAddress of ["0.0.0.0", "::", "", "not-an-address"]) {
        await expect(
          startBoxWebProxy({ network: { hostAddress }, safeChain: () => null }, { clock }),
        ).rejects.toThrow("the web proxy cannot listen on");
      }
    });

    it("tunnels to the address it resolved and checked, and never resolves the name again", async () => {
      // A rebinding name: public on the first answer, loopback on every later one.
      const h = await harness(transport, { "rebind.example": [["203.0.113.7"], [LOOPBACK]] });
      const result = await exchange(h.endpoint, connectHead("rebind.example:443"), {
        payload: "ping",
        until: (text) => text.includes("upstream:ping"),
      });
      expect(result.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      expect(result.text).toContain("upstream:ping");
      expect(h.lookups).toEqual(["rebind.example"]);
      expect(h.connects).toEqual(["203.0.113.7:443"]);
      expect(h.events).toEqual([
        { kind: "direct", host: "rebind.example", port: 443, address: "203.0.113.7" },
      ]);
      result.socket.destroy();
    });

    it("adds no login to a model request a box sends through it to the model host (DIPO-425)", async () => {
      // The bypass of the model proxy's count: the web route is a byte tunnel, so the model host
      // gets only what the box sent, its placeholder key, and spends nothing of the maintainer's.
      const h = await harness(transport, { "api.anthropic.com": [["203.0.113.30"]] });
      const request =
        "POST /v1/messages HTTP/1.1\r\nHost: api.anthropic.com\r\n" +
        `x-api-key: ${BOX_PLACEHOLDER_API_KEY}\r\ncontent-length: 2\r\n\r\n{}`;
      const result = await exchange(h.endpoint, connectHead("api.anthropic.com:443"), {
        payload: request,
        until: (text) => text.includes("{}"),
      });
      // What reached the model host is the box's own bytes, with no credential added.
      expect(result.text).toContain(`upstream:${request}`);
      expect(result.text.toLowerCase()).not.toContain("authorization");
      expect(h.connects).toEqual(["203.0.113.30:443"]);
      result.socket.destroy();
    });

    it("connects to the IPv4 address of an IPv4-mapped answer, and to an IPv6 one as given", async () => {
      const h = await harness(transport, {
        "mapped.example": [["::ffff:203.0.113.8"]],
        "six.example": [["2001:db8:2::8"]],
      });
      for (const host of ["mapped.example", "six.example"]) {
        const result = await exchange(h.endpoint, connectHead(`${host}:443`), {
          payload: "x",
          until: (text) => text.includes("upstream:x"),
        });
        result.socket.destroy();
      }
      expect(h.connects).toEqual(["203.0.113.8:443", "2001:db8:2::8:443"]);
    });

    it("tries the next checked address when one does not answer", async () => {
      const h = await harness(transport, { "two.example": [["203.0.113.9", "203.0.113.10"]] }, [
        "203.0.113.9",
      ]);
      const result = await exchange(h.endpoint, connectHead("two.example:443"), {
        payload: "ping",
        until: (text) => text.includes("upstream:ping"),
      });
      expect(result.text).toContain("upstream:ping");
      expect(h.connects).toEqual(["203.0.113.9:443", "203.0.113.10:443"]);
      result.socket.destroy();
    });

    it("answers 502 when no checked address answers", async () => {
      const h = await harness(transport, { "down.example": [["203.0.113.9"]] }, ["203.0.113.9"]);
      const result = await exchange(h.endpoint, connectHead("down.example:443"));
      expect(result.text).toStartWith("HTTP/1.1 502 Bad Gateway");
      // Said, with why each address failed (DIPO-383).
      const said = h.events.find((event) => event.kind === "refused");
      expect(said).toMatchObject({ kind: "refused", target: "down.example:443" });
      expect(said?.kind === "refused" ? said.reason : "").toStartWith(
        "no address of down.example answered (203.0.113.9: ",
      );
    });

    it("refuses a name with any refused address, before connecting", async () => {
      const h = await harness(transport, {
        "mixed.example": [["203.0.113.7", "10.0.0.1"]],
        "mac.example": [["192.0.2.10"]],
        "lan.example": [["192.0.2.33"]],
        "loopback.example": [["::1"]],
        "nat64.example": [["64:ff9b::a00:1"]],
        "sixtofour.example": [["2002:c000:0201::1"]],
        "mapped.example": [["::ffff:10.0.0.1"]],
        "empty.example": [[]],
      });
      const hosts = [
        "mixed.example",
        "mac.example",
        "lan.example",
        "loopback.example",
        "nat64.example",
        "sixtofour.example",
        "mapped.example",
        "empty.example",
        "nowhere.example",
      ];
      for (const host of hosts) {
        const result = await exchange(h.endpoint, connectHead(`${host}:443`));
        expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
        expect(result.closed).toBe(true);
      }
      expect(h.connects).toEqual([]);
      const reasons = h.events.map((event) =>
        event.kind === "refused" ? event.reason : event.kind,
      );
      expect(reasons).toEqual([
        "mixed.example resolves to 10.0.0.1 is a private range",
        "mac.example resolves to 192.0.2.10 is one of the Mac's own addresses",
        "lan.example resolves to 192.0.2.33 is in an on-link prefix of the Mac (192.0.2.10/25)",
        "loopback.example resolves to ::1 is loopback",
        "nat64.example resolves to 64:ff9b::a00:1 is NAT64 (64:ff9b::/96)",
        "sixtofour.example resolves to 2002:c000:0201::1 is 6to4 (2002::/16)",
        "mapped.example resolves to ::ffff:10.0.0.1 is IPv4-mapped, a private range",
        "empty.example resolves to no address",
        "nowhere.example does not resolve",
      ]);
    });

    it("refuses IP literals without resolving them", async () => {
      const h = await harness(transport);
      for (const target of [
        "192.0.2.1:443",
        "[2001:db8::1]:443",
        "3221225985:443",
        "203.0.113.7.:443",
      ]) {
        const result = await exchange(h.endpoint, connectHead(target));
        expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      }
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([]);
    });

    it("passes a name of the Mac's loopback only with the tests-only address check off, never an IP literal or a registry alias (DIPO-640)", async () => {
      // What the escape probe's fail-closed variant turns off: with it, the loopback name tunnels.
      const dns = { "localhost.example": [[LOOPBACK]] };
      const plain = await harness(transport, dns);
      const refused = await exchange(plain.endpoint, connectHead("localhost.example:443"));
      expect(refused.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      expect(plain.connects).toEqual([]);
      const off = await harness(transport, dns, [], {}, undefined, { addressCheckOff: true });
      const passed = await exchange(off.endpoint, connectHead("localhost.example:443"), {
        payload: "ping",
        until: (text) => text.includes("upstream:ping"),
      });
      expect(passed.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      expect(off.connects).toEqual([`${LOOPBACK}:443`]);
      passed.socket.destroy();
      for (const target of [`${LOOPBACK}:443`, "registry.npmjs.com:443"]) {
        const still = await exchange(off.endpoint, connectHead(target));
        expect(still.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      }
      expect(off.connects).toEqual([`${LOOPBACK}:443`]);
    });

    it("sends registry tunnels to Safe-Chain with the host name normalised and none of the box's headers", async () => {
      const h = await harness(transport);
      const npm = await exchange(
        h.endpoint,
        connectHead("Registry.NPMJS.org.:443", "Proxy-Authorization: Basic c2VjcmV0\r\n"),
        { payload: "hello", until: (text) => text.includes("safe-chain:hello") },
      );
      expect(npm.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      npm.socket.destroy();
      const pypi = await exchange(h.endpoint, connectHead("files.pythonhosted.org:443"), {
        payload: "hi",
        until: (text) => text.includes("safe-chain:hi"),
      });
      pypi.socket.destroy();
      expect(h.safeChain.heads).toEqual([
        "CONNECT registry.npmjs.org:443 HTTP/1.1\r\nHost: registry.npmjs.org:443\r\n\r\n",
        "CONNECT files.pythonhosted.org:443 HTTP/1.1\r\nHost: files.pythonhosted.org:443\r\n\r\n",
      ]);
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([
        `${SAFE_CHAIN_TARGET.address}:${SAFE_CHAIN_TARGET.ports.npm}`,
        `${SAFE_CHAIN_TARGET.address}:${SAFE_CHAIN_TARGET.ports.pypi}`,
      ]);
      expect(h.events).toEqual([
        { kind: "registry", host: "registry.npmjs.org", port: 443 },
        { kind: "registry", host: "files.pythonhosted.org", port: 443 },
      ]);
    });

    it("keeps each registry tunnel with the box its password names, and none for a wrong, stale or missing one (DIPO-396)", async () => {
      const passwords = ["pw-a", "pw-b", "pw-a-again"];
      const admissions = new BoxAdmissions(() => passwords.shift() ?? "spent");
      admissions.admit("dipo-a", []);
      admissions.admit("dipo-b", []);
      const h = await harness(transport, { "cdn.example": [["203.0.113.7"]] }, [], {}, admissions);
      const seen = (ecosystem: "npm" | "pypi", from: number, to: number) => {
        const clients = h.tunnels.during(ecosystem, from, to);
        return clients.kind === "seen" ? clients.boxes : clients.kind;
      };
      /** One registry tunnel to Safe-Chain, closed by the box at once; when it opened. */
      const tunnel = async (target: string, extra: string): Promise<number> => {
        const opened = h.clock.now();
        const result = await exchange(h.endpoint, connectHead(target, extra), {
          payload: "x",
          until: (got) => got.includes("safe-chain:x"),
        });
        expect(result.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
        h.clock.advance(1_000);
        result.socket.destroy();
        const ecosystem = target.startsWith("pypi") ? "pypi" : "npm";
        // Closed once the proxy saw it close: no longer open just after now.
        await until(() => seen(ecosystem, h.clock.now() + 1, h.clock.now() + 1).length === 0);
        h.clock.advance(10_000);
        return opened;
      };
      const a = await tunnel("registry.npmjs.org:443", auth("pw-a"));
      const b = await tunnel("registry.npmjs.org:443", auth("pw-b"));
      const bPypi = await tunnel("pypi.org:443", auth("pw-b"));
      const missing = await tunnel("registry.npmjs.org:443", "");
      const wrong = await tunnel("registry.npmjs.org:443", auth("guessed"));
      // Admitted again: its earlier password names no box any more.
      admissions.admit("dipo-a", []);
      const stale = await tunnel("registry.npmjs.org:443", auth("pw-a"));
      const again = await tunnel("registry.npmjs.org:443", auth("pw-a-again"));
      expect(seen("npm", a, a + 1_000)).toEqual(["dipo-a"]);
      expect(seen("npm", b, b + 1_000)).toEqual(["dipo-b"]);
      expect(seen("pypi", bPypi, bPypi + 1_000)).toEqual(["dipo-b"]);
      // Another ecosystem's tunnel at that time is not the npm process's.
      expect(seen("npm", bPypi, bPypi + 1_000)).toEqual([]);
      for (const at of [missing, wrong, stale]) expect(seen("npm", at, at + 1_000)).toEqual([null]);
      expect(seen("npm", again, again + 1_000)).toEqual(["dipo-a"]);
      // A span over two tunnels names both.
      expect(seen("npm", a, b)).toEqual(["dipo-a", "dipo-b"]);
      // Still a tunnel to Safe-Chain, each of them: a password only names the box.
      expect(h.safeChain.heads).toHaveLength(7);

      // What does not go to Safe-Chain is no registry tunnel: an alias or a zone's other name, a
      // registry on another port, a direct tunnel, and a registry while no Safe-Chain box runs.
      const quiet = h.clock.now();
      for (const target of [
        "registry.npmjs.com:443",
        "www.npmjs.org:443",
        "registry.npmjs.org:80",
      ]) {
        const refused = await exchange(h.endpoint, connectHead(target, auth("pw-a-again")));
        expect(refused.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      }
      const direct = await exchange(
        h.endpoint,
        connectHead("cdn.example:443", auth("pw-a-again")),
        {
          payload: hello("cdn.example").toString("latin1"),
          until: (got) => got.includes("upstream:"),
        },
      );
      expect(direct.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      h.setSafeChain(false);
      const down = await exchange(
        h.endpoint,
        connectHead("registry.npmjs.org:443", auth("pw-a-again")),
      );
      expect(down.text).toStartWith("HTTP/1.1 503 Service Unavailable\r\n");
      expect(seen("npm", quiet, h.clock.now())).toEqual([]);
      expect(seen("pypi", quiet, h.clock.now())).toEqual([]);
      direct.socket.destroy();
    });

    it("refuses a registry on any port but the TLS port, so it never goes direct", async () => {
      const h = await harness(transport, { "registry.npmjs.org": [["203.0.113.7"]] });
      const result = await exchange(h.endpoint, connectHead("registry.npmjs.org:80"));
      expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([]);
    });

    it("refuses every registry tunnel while no Safe-Chain box runs, and never sends one direct (DIPO-343)", async () => {
      const h = await harness(transport, {
        "registry.npmjs.org": [["203.0.113.7"]],
        "pypi.org": [["203.0.113.8"]],
      });
      h.setSafeChain(false);
      for (const target of ["registry.npmjs.org:443", "Registry.NPMJS.org.:443", "pypi.org:443"]) {
        const result = await exchange(h.endpoint, connectHead(target));
        expect(result.text).toStartWith("HTTP/1.1 503 Service Unavailable\r\n");
      }
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([]);
      expect(h.safeChain.heads).toEqual([]);
      expect(h.events.map((event) => event.kind)).toEqual(["refused", "refused", "refused"]);
      // Once the box runs again, a registry goes to it.
      h.setSafeChain(true);
      const npm = await exchange(h.endpoint, connectHead("registry.npmjs.org:443"), {
        payload: "x",
        until: (text) => text.includes("safe-chain:x"),
      });
      npm.socket.destroy();
      expect(h.connects).toEqual([`${SAFE_CHAIN_TARGET.address}:${SAFE_CHAIN_TARGET.ports.npm}`]);
    });

    it("fails closed when the Safe-Chain box does not answer: 502, and no registry is reached (DIPO-343)", async () => {
      const h = await harness(transport, { "registry.npmjs.org": [["203.0.113.7"]] }, [
        SAFE_CHAIN_TARGET.address,
      ]);
      const result = await exchange(h.endpoint, connectHead("registry.npmjs.org:443"), {
        payload: "GET / HTTP/1.1\r\n\r\n",
      });
      expect(result.text).toStartWith("HTTP/1.1 502 Bad Gateway\r\n");
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([`${SAFE_CHAIN_TARGET.address}:${SAFE_CHAIN_TARGET.ports.npm}`]);
      expect(h.upstream.sockets).toEqual([]);
      expect(h.events).toEqual([
        {
          kind: "refused",
          target: "registry.npmjs.org:443",
          reason: "the Safe-Chain box did not answer",
        },
      ]);
    });

    it("refuses another name of a registry before resolving it: an alias, a CDN name, a mirror, a zone (DIPO-281)", async () => {
      const h = await harness(transport, { "registry.npmjs.com": [["203.0.113.7"]] });
      for (const target of [
        "registry.npmjs.com:443",
        "Registry.NPMJS.com.:443",
        "registry.npmjs.org.cdn.cloudflare.net:443",
        "dualstack.python.map.fastly.net:443",
        "registry.npmmirror.com:443",
        "test.pypi.org:443",
        "www.npmjs.org:443",
        "x.pythonhosted.org:443",
      ]) {
        const result = await exchange(h.endpoint, connectHead(target));
        expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      }
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([]);
      expect(h.events.every((event) => event.kind === "refused")).toBe(true);
    });

    it("passes a TLS tunnel whose hello names the CONNECT host on to the upstream (DIPO-281)", async () => {
      const h = await harness(transport, { "cdn.example": [["203.0.113.7"]] });
      const bytes = hello("cdn.example");
      const result = await exchange(h.endpoint, connectHead("cdn.example:443"), {
        payload: bytes.toString("latin1"),
        until: (text) => text.includes("upstream:"),
      });
      expect(result.text).toContain(`upstream:${bytes.toString("latin1")}`);
      result.socket.destroy();
    });

    it("closes a tunnel to a harmless name whose hello asks for a registry on the same CDN (DIPO-281)", async () => {
      const h = await harness(transport, { "cdn.example": [["203.0.113.7"]] });
      const bytes = hello("registry.npmjs.org");
      const result = await exchange(h.endpoint, connectHead("cdn.example:443"), {
        payload: bytes.toString("latin1"),
      });
      expect(result.closed).toBe(true);
      expect(result.text).toBe("HTTP/1.1 200 Connection Established\r\n\r\n");
      // Nothing the box sent reached the upstream.
      expect(h.upstream.sockets.every((socket) => socket.bytesRead === 0)).toBe(true);
      expect(h.events).toEqual([
        { kind: "direct", host: "cdn.example", port: 443, address: "203.0.113.7" },
        {
          kind: "refused",
          target: "cdn.example:443",
          reason: "the TLS handshake asks for registry.npmjs.org, not cdn.example",
        },
      ]);
    });

    it("closes a clear-text tunnel that names a registry, before the request goes on (DIPO-281)", async () => {
      const h = await harness(transport, { "cdn.example": [["203.0.113.7"]] });
      const result = await exchange(h.endpoint, connectHead("cdn.example:80"), {
        payload: "GET /left-pad HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n",
      });
      expect(result.closed).toBe(true);
      expect(result.text).not.toContain("upstream:");
      expect(h.upstream.sockets.every((socket) => socket.bytesRead === 0)).toBe(true);
      expect(h.events.at(-1)).toEqual({
        kind: "refused",
        target: "cdn.example:80",
        reason: "the tunnel names registry.npmjs.org in clear text",
      });
    });

    it("closes a tunnel whose start never arrives whole within the head timeout (DIPO-281)", async () => {
      const h = await harness(transport, { "cdn.example": [["203.0.113.7"]] });
      const bytes = hello("cdn.example");
      const pending = exchange(h.endpoint, connectHead("cdn.example:443"), {
        payload: bytes.subarray(0, 20).toString("latin1"),
      });
      await Bun.sleep(50);
      h.clock.advance(WEB_PROXY_HEAD_TIMEOUT_MS);
      const result = await pending;
      expect(result.closed).toBe(true);
      expect(h.events.at(-1)).toMatchObject({
        kind: "refused",
        reason: "the tunnel's first bytes did not arrive in time",
      });
    });

    it("reaches a listed local port of the Mac only for an admitted box, and no other port (DIPO-282)", async () => {
      const admissions = new BoxAdmissions(() => "secret-a");
      admissions.admit("dipo-a", [5432]);
      const h = await harness(transport, {}, [], {}, admissions);
      const listed = await exchange(
        h.endpoint,
        connectHead("host.dipo.internal:5432", auth("secret-a")),
        { payload: "ping", until: (text) => text.includes("upstream:ping") },
      );
      expect(listed.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      listed.socket.destroy();
      expect(h.connects).toEqual([`${LOOPBACK}:5432`]);
      for (const [target, extra] of [
        ["host.dipo.internal:6379", auth("secret-a")],
        ["host.dipo.internal:5432", ""],
        ["host.dipo.internal:5432", auth("guessed")],
        ["HOST.dipo.internal.:6379", auth("secret-a")],
      ] as const) {
        const result = await exchange(h.endpoint, connectHead(target, extra));
        expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      }
      admissions.forget("dipo-a");
      const forgotten = await exchange(
        h.endpoint,
        connectHead("host.dipo.internal:5432", auth("secret-a")),
      );
      expect(forgotten.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      expect(h.connects).toEqual([`${LOOPBACK}:5432`]);
      expect(h.lookups).toEqual([]);
      expect(refusals(h.events)).toEqual([
        "port 6379 of the Mac is not listed in the office config (box.localPorts)",
        "the tunnel names no box dipo admitted, so it reaches no local port",
        "the tunnel names no box dipo admitted, so it reaches no local port",
        "port 6379 of the Mac is not listed in the office config (box.localPorts)",
        "the tunnel names no box dipo admitted, so it reaches no local port",
      ]);
      expect(h.events[0]).toEqual({ kind: "local", port: 5432 });
    });

    it("reaches no local port of the Mac without admissions, and never by the Mac's addresses (DIPO-282)", async () => {
      const h = await harness(transport, { "mac.example": [["192.0.2.10"]] });
      const local = await exchange(h.endpoint, connectHead("host.dipo.internal:5432"));
      expect(local.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      const byName = await exchange(h.endpoint, connectHead("mac.example:5432"));
      expect(byName.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      expect(h.connects).toEqual([]);
      expect(refusals(h.events)).toEqual([
        "the Mac's local ports are reached only from a box",
        "mac.example resolves to 192.0.2.10 is one of the Mac's own addresses",
      ]);
    });

    it("refuses plain HTTP proxying with 405, so it is no open forward proxy", async () => {
      const h = await harness(transport, { "example.com": [["203.0.113.7"]] });
      const result = await exchange(
        h.endpoint,
        "GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n",
      );
      expect(result.text).toStartWith("HTTP/1.1 405 Method Not Allowed\r\nAllow: CONNECT\r\n");
      expect(result.closed).toBe(true);
      expect(h.lookups).toEqual([]);
      expect(h.connects).toEqual([]);
    });

    it("closes a client whose head is too long or too slow", async () => {
      const h = await harness(transport);
      const long = await exchange(h.endpoint, `CONNECT ${"a".repeat(WEB_PROXY_HEAD_LIMIT + 10)}`);
      expect(long).toMatchObject({ text: "", closed: true });
      // A whole head at once that is still too long.
      const padded = await exchange(
        h.endpoint,
        connectHead("example.com:443", `X-Pad: ${"a".repeat(WEB_PROXY_HEAD_LIMIT)}\r\n`),
      );
      expect(padded).toMatchObject({ text: "", closed: true });
      const slow = exchange(h.endpoint, "CONNECT example.com:443 HTTP/1.1\r\n");
      await Bun.sleep(50);
      h.clock.advance(WEB_PROXY_HEAD_TIMEOUT_MS);
      expect(await slow).toMatchObject({ text: "", closed: true });
      expect(h.connects).toEqual([]);
    });

    it("caps client connections per box source address, and takes one again once a slot frees", async () => {
      const h = await harness(transport, { "open.example": [["203.0.113.7"]] }, [], {
        maxConnectionsPerSource: 1,
      });
      const tunnel = (head = connectHead("open.example:443")) =>
        exchange(h.endpoint, head, {
          payload: "ping",
          until: (text) => text.includes("upstream:ping"),
        });
      const first = await tunnel();
      expect(first.text).toContain("upstream:ping");
      const second = await tunnel();
      expect(second.text).toStartWith("HTTP/1.1 503 Service Unavailable\r\n");
      expect(second.closed).toBe(true);
      expect(h.events.at(-1)).toMatchObject({ kind: "refused" });
      expect(h.events.at(-1)).toHaveProperty("reason", expect.stringContaining("connections from"));
      first.socket.destroy();
      let third = await tunnel();
      for (let i = 0; i < 50 && third.text.startsWith("HTTP/1.1 503"); i += 1) {
        await Bun.sleep(10);
        third = await tunnel();
      }
      expect(third.text).toContain("upstream:ping");
      third.socket.destroy();
    });

    it("caps client connections over all boxes", async () => {
      const h = await harness(transport, { "open.example": [["203.0.113.7"]] }, [], {
        maxConnections: 1,
      });
      const first = await exchange(h.endpoint, connectHead("open.example:443"), {
        payload: "ping",
        until: (text) => text.includes("upstream:ping"),
      });
      const second = await exchange(h.endpoint, connectHead("open.example:443"));
      expect(second.text).toStartWith("HTTP/1.1 503 Service Unavailable\r\n");
      expect(h.events.at(-1)).toEqual({
        kind: "refused",
        target: expect.any(String),
        reason: "over the cap of 1 connections in all",
      });
      first.socket.destroy();
    });

    it("closes a tunnel with no traffic for the idle timeout, counting traffic either way", async () => {
      expect(WEB_PROXY_LIMITS).toEqual({
        maxConnections: 512,
        maxConnectionsPerSource: 128,
        idleTimeoutMs: 600_000,
      });
      const h = await harness(transport, { "idle.example": [["203.0.113.7"]] }, [], {
        idleTimeoutMs: 1_000,
      });
      const result = await exchange(h.endpoint, connectHead("idle.example:443"), {
        payload: "ping",
        until: (text) => text.includes("upstream:ping"),
      });
      const socket = result.socket;
      const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
      h.clock.advance(900);
      const echoed = new Promise<void>((resolve) => {
        const onData = (chunk: Buffer) => {
          if (chunk.toString("latin1").includes("upstream:more")) {
            socket.off("data", onData);
            resolve();
          }
        };
        socket.on("data", onData);
      });
      socket.write("more");
      await echoed;
      h.clock.advance(900);
      await Bun.sleep(20);
      expect(socket.destroyed).toBe(false);
      h.clock.advance(100);
      await closed;
      expect(socket.destroyed).toBe(true);
    });

    it("destroys open tunnels on stop and closes its port", async () => {
      const h = await harness(transport, { "open.example": [["203.0.113.7"]] });
      const client = dial(h.endpoint, () => client.write(connectHead("open.example:443")));
      client.on("error", () => {});
      await new Promise<void>((resolve) => client.once("data", () => resolve()));
      const closed = new Promise<void>((resolve) => client.once("close", () => resolve()));
      await h.proxy.stop();
      await closed;
      expect(client.destroyed).toBe(true);
      expect(await reachable(h.endpoint)).toBe(false);
    });

    it("stops with the last box of its route", async () => {
      const clock = new ManualClock();
      const route = new BoxWebRoute(async () => {
        const started = await transport.startProxy(
          { network: { hostAddress: LOOPBACK }, safeChain: () => null },
          { clock },
        );
        return { endpoint: started.endpoint, stop: () => started.proxy.stop() };
      });
      const { endpoint } = await route.acquire("dipo-a");
      expect(await reachable(endpoint)).toBe(true);
      await route.release("dipo-a");
      expect(await reachable(endpoint)).toBe(false);
    });
  });
}

const refusals = (events: readonly WebProxyEvent[]) =>
  events.flatMap((event) => (event.kind === "refused" ? [event.reason] : []));

/** A route whose start and stop are logged. */
function counted() {
  const log: string[] = [];
  let starts = 0;
  const route = new BoxWebRoute(async () => {
    starts += 1;
    const id = starts;
    log.push(`start ${id}`);
    return {
      id,
      stop: async () => {
        log.push(`stop ${id}`);
      },
    };
  });
  return { route, log };
}

// ---------------------------------------------------------------------------------------------
// Safe-Chain's own listener (DIPO-343): only the Safe-Chain box, only the hosts it reaches, on the
// TLS port, under the address rule. TCP only: it knows the Safe-Chain box by its source address.

/** Safe-Chain's own listener (DIPO-343) whose clients count as the Safe-Chain box from `source`. */
async function upstreamHarness(
  source: string | null,
  limits?: BoxWebProxyOptions["limits"],
  hosts: Readonly<Record<string, readonly string[]>> = {},
  silent: readonly string[] = [],
) {
  const clock = new ManualClock();
  const events: WebProxyEvent[] = [];
  const connects: string[] = [];
  const upstream = await echoServer(TCP);
  const proxy = await startSafeChainUpstreamProxy(
    {
      network: { hostAddress: LOOPBACK },
      source: () => source,
      ...(limits === undefined ? {} : { limits }),
    },
    {
      clock,
      publicStandIns: STAND_INS,
      onEvent: (event) => events.push(event),
      interfaces: () => INTERFACES,
      resolve: async (host) => {
        const listed = hosts[host];
        if (listed !== undefined) return listed;
        if (host === "registry.npmjs.org" || host === "malware-list.aikido.dev") {
          return ["203.0.113.7"];
        }
        if (host === "example.com") return ["203.0.113.9"];
        throw new Error(`${host} does not resolve`);
      },
      connect: (address, port) => {
        connects.push(`${address}:${port}`);
        // An address that drops the connection: it never opens and never fails (DIPO-383).
        if (silent.includes(address)) return new Socket();
        return dial(upstream.endpoint);
      },
    },
  );
  proxies.push(proxy);
  return { proxy, events, connects, upstream, clock };
}

describe.skipIf(!TCP_RUNS)("the web proxy's connection into the box network (DIPO-343)", () => {
  it("connects to the Safe-Chain box from the box network's host address, never unbound", async () => {
    const fake = await fakeSafeChain(TCP);
    const seen: unknown[] = [];
    const proxy = await startBoxWebProxy(
      { network: { hostAddress: LOOPBACK }, safeChain: () => SAFE_CHAIN_TARGET },
      {
        clock: new ManualClock(),
        connectBox: (options) => {
          seen.push(options);
          return dial(fake.endpoint);
        },
      },
    );
    proxies.push(proxy);
    const result = await exchange(proxy.port, connectHead("pypi.org:443"), {
      payload: "x",
      until: (text) => text.includes("safe-chain:x"),
    });
    result.socket.destroy();
    expect(seen).toEqual([
      {
        host: SAFE_CHAIN_TARGET.address,
        port: SAFE_CHAIN_TARGET.ports.pypi,
        localAddress: LOOPBACK,
      },
    ]);
  });
});

/** Opens `count` connections to the loopback `port` and keeps them open. */
async function openConnections(port: number, count: number): Promise<Socket[]> {
  const sockets: Socket[] = [];
  for (let i = 0; i < count; i += 1) {
    const socket = dial(port);
    socket.on("error", () => {});
    await new Promise<void>((resolve) => socket.once("connect", () => resolve()));
    sockets.push(socket);
  }
  return sockets;
}

describe.skipIf(!TCP_RUNS)("the Safe-Chain upstream listener", () => {
  it("does not let a dead first address hold Safe-Chain's fetch of its malware list up (DIPO-383)", async () => {
    const h = await upstreamHarness(
      LOOPBACK,
      undefined,
      { "malware-list.aikido.dev": ["203.0.113.5", "203.0.113.7"] },
      ["203.0.113.5"],
    );
    const bytes = hello("malware-list.aikido.dev");
    const result = exchange(h.proxy.port, connectHead("malware-list.aikido.dev:443"), {
      payload: bytes.toString("latin1"),
      until: (text) => text.includes("upstream:"),
    });
    for (let i = 0; i < 50 && h.connects.length === 0; i += 1) await Bun.sleep(2);
    expect(h.connects).toEqual(["203.0.113.5:443"]);
    // The second address is tried after the stagger, long before the first one's deadline.
    h.clock.advance(WEB_PROXY_CONNECT_STAGGER_MS);
    const done = await result;
    expect(done.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
    expect(h.connects).toEqual(["203.0.113.5:443", "203.0.113.7:443"]);
    expect(h.events).toContainEqual({
      kind: "direct",
      host: "malware-list.aikido.dev",
      port: 443,
      address: "203.0.113.7",
      upstream: true,
    });
    done.socket.destroy();
  });

  it("says which addresses did not answer when none of a host's does (DIPO-383)", async () => {
    const h = await upstreamHarness(
      LOOPBACK,
      undefined,
      { "malware-list.aikido.dev": ["203.0.113.5", "203.0.113.6"] },
      ["203.0.113.5", "203.0.113.6"],
    );
    const result = exchange(h.proxy.port, connectHead("malware-list.aikido.dev:443"));
    for (let i = 0; i < 50 && h.connects.length === 0; i += 1) await Bun.sleep(2);
    h.clock.advance(SAFE_CHAIN_UPSTREAM_CONNECT_TIMEOUT_MS + WEB_PROXY_CONNECT_STAGGER_MS);
    const done = await result;
    expect(done.text).toStartWith("HTTP/1.1 502 Bad Gateway");
    expect(h.events).toEqual([
      {
        kind: "refused",
        target: "malware-list.aikido.dev:443",
        reason: `no address of malware-list.aikido.dev answered (203.0.113.5: no answer in ${SAFE_CHAIN_UPSTREAM_CONNECT_TIMEOUT_MS} ms; 203.0.113.6: no answer in ${SAFE_CHAIN_UPSTREAM_CONNECT_TIMEOUT_MS} ms)`,
      },
    ]);
  });

  it("tunnels the Safe-Chain box to a registry and to its malware lists, a TLS hello naming each", async () => {
    const h = await upstreamHarness(LOOPBACK);
    for (const host of ["registry.npmjs.org", "malware-list.aikido.dev"]) {
      const bytes = hello(host);
      const result = await exchange(h.proxy.port, connectHead(`${host}:443`), {
        payload: bytes.toString("latin1"),
        until: (text) => text.includes("upstream:"),
      });
      expect(result.text).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
      result.socket.destroy();
    }
    expect(h.connects).toEqual(["203.0.113.7:443", "203.0.113.7:443"]);
  });

  it("refuses any host Safe-Chain does not reach, an alias, an IP literal, the Mac and a port but 443", async () => {
    const h = await upstreamHarness(LOOPBACK);
    for (const target of [
      "example.com:443",
      "registry.npmjs.com:443",
      "104.16.3.34:443",
      "host.dipo.internal:443",
      "registry.npmjs.org:80",
    ]) {
      const result = await exchange(h.proxy.port, connectHead(target));
      expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
    }
    expect(h.connects).toEqual([]);
  });

  it("closes a tunnel whose TLS hello names another host than the CONNECT", async () => {
    const h = await upstreamHarness(LOOPBACK);
    const result = await exchange(h.proxy.port, connectHead("registry.npmjs.org:443"), {
      payload: hello("example.com").toString("latin1"),
    });
    expect(result.closed).toBe(true);
    expect(h.upstream.sockets.every((socket) => socket.bytesRead === 0)).toBe(true);
    expect(h.events.at(-1)).toMatchObject({ kind: "refused", target: "registry.npmjs.org:443" });
  });

  it("caps its connections over all, not per source: every one comes from the Safe-Chain box", async () => {
    // More than the per-source cap of a box listener, all from one address, are taken.
    const many = WEB_PROXY_LIMITS.maxConnectionsPerSource + 2;
    const h = await upstreamHarness(LOOPBACK);
    const held = await openConnections(h.proxy.port, many);
    await Bun.sleep(50);
    expect(h.events.filter((event) => event.kind === "refused")).toEqual([]);
    for (const socket of held) socket.destroy();
    // The overall cap still holds.
    const capped = await upstreamHarness(LOOPBACK, { maxConnections: 2 });
    const two = await openConnections(capped.proxy.port, 2);
    const third = await exchange(capped.proxy.port, connectHead("registry.npmjs.org:443"));
    expect(third.text).toStartWith("HTTP/1.1 503 Service Unavailable\r\n");
    for (const socket of two) socket.destroy();
  });

  it("takes no client but the Safe-Chain box, and none while it has no address", async () => {
    for (const source of ["192.0.2.199", null]) {
      const h = await upstreamHarness(source);
      const result = await exchange(h.proxy.port, connectHead("registry.npmjs.org:443"));
      expect(result.text).toStartWith("HTTP/1.1 403 Forbidden\r\n");
      expect(h.connects).toEqual([]);
      expect(h.events).toEqual([
        {
          kind: "refused",
          target: "registry.npmjs.org:443",
          reason: "127.0.0.1 is not the Safe-Chain box; this listener serves only Safe-Chain",
        },
      ]);
    }
  });
});

describe("the web route of the boxes", () => {
  it("starts with the first box that uses it and stops with the last", async () => {
    const { route, log } = counted();
    const [a, b] = await Promise.all([route.acquire("dipo-a"), route.acquire("dipo-b")]);
    expect(a).toBe(b);
    expect(log).toEqual(["start 1"]);
    await route.release("dipo-a");
    expect(route.running).toBe(true);
    expect(route.users).toEqual(["dipo-b"]);
    await route.release("dipo-unknown");
    expect(route.running).toBe(true);
    await route.release("dipo-b");
    expect(route.running).toBe(false);
    expect(log).toEqual(["start 1", "stop 1"]);
    await route.acquire("dipo-c");
    await route.close();
    expect(log).toEqual(["start 1", "stop 1", "start 2", "stop 2"]);
    expect(route.users).toEqual([]);
  });

  it("does not count a box whose start failed, and starts again on the next use", async () => {
    let fail = true;
    const route = new BoxWebRoute(async () => {
      if (fail) throw new Error("no Safe-Chain");
      return { stop: async () => {} };
    });
    await expect(route.acquire("dipo-a")).rejects.toThrow("no Safe-Chain");
    expect(route.running).toBe(false);
    expect(route.users).toEqual([]);
    fail = false;
    await route.acquire("dipo-a");
    expect(route.running).toBe(true);
  });
});

describe("the registry tunnels of the web route (DIPO-396)", () => {
  it("names who had a tunnel of an ecosystem open in a span, open tunnels to the end of time", () => {
    const clock = new ManualClock(1_000);
    const tunnels = new RegistryTunnels(clock);
    const closeA = tunnels.opened("dipo-a", "npm", 1_000);
    clock.advance(500);
    closeA();
    closeA();
    tunnels.opened(null, "npm", 3_000);
    tunnels.opened("dipo-b", "pypi", 3_000);
    expect(tunnels.during("npm", 0, 999)).toEqual({ kind: "seen", boxes: [] });
    expect(tunnels.during("npm", 1_200, 1_200)).toEqual({ kind: "seen", boxes: ["dipo-a"] });
    expect(tunnels.during("npm", 1_501, 2_999)).toEqual({ kind: "seen", boxes: [] });
    expect(tunnels.during("npm", 2_000, 9_999_999)).toEqual({ kind: "seen", boxes: [null] });
    expect(tunnels.during("pypi", 0, 9_999_999)).toEqual({ kind: "seen", boxes: ["dipo-b"] });
  });

  it("keeps the last closed tunnels it may, and calls a span from before them forgotten", () => {
    const clock = new ManualClock(0);
    const tunnels = new RegistryTunnels(clock, 10);
    const open = tunnels.opened("dipo-long", "npm", 0);
    for (let n = 0; n < 11; n += 1) {
      clock.advance(1_000);
      tunnels.opened(`dipo-${n}`, "npm", clock.now())();
    }
    // Eleven closed, ten kept at most: the oldest two went at once, so up to their close is forgotten.
    expect(tunnels.during("npm", 2_000, 2_000)).toEqual({ kind: "forgotten" });
    expect(tunnels.during("npm", 2_001, 3_000)).toEqual({
      kind: "seen",
      boxes: ["dipo-long", "dipo-2"],
    });
    // A tunnel still open is never forgotten.
    open();
    expect(tunnels.during("npm", 11_000, 11_000)).toEqual({
      kind: "seen",
      boxes: ["dipo-10", "dipo-long"],
    });
  });
});
