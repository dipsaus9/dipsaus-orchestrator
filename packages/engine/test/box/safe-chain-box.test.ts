// dipo's web route with Safe-Chain in its own box (DIPO-343), on the fake backend: the image reused
// or built with no registry, the box made from it with its firewall (out only to the upstream
// listener, in only from the Mac on its two ports), the start script run as the box user with the
// upstream listener as its proxy, the CA bundle checked and written, and the check through the web
// proxy itself. Each way a start can fail stops what was started: the box is deleted and both
// listeners close (fail-closed). The real box is tested in safe-chain-box.ci.test.ts.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer, Socket } from "node:net";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import {
  OTHER_SAFE_CHAIN_CA_PEM,
  SAFE_CHAIN_CA_NOT_AFTER,
  SAFE_CHAIN_CA_PEM,
} from "./safe-chain-ca";
import { guardRuns, ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import { BUILD_DIR_IN_BOX, BUILD_STEPS_SCRIPT, BUILD_SYSTEM_SCRIPT } from "../../src/box/image";
import { BOX_NETWORK_NAME } from "../../src/box/apple-args";
import { BoxError, type BoxNetwork, type BoxProcess } from "../../src/box/port";
import type { ChildExit } from "@dipsaus-orchestrator/contract";
import { SAFE_CHAIN_RETIRE_POLL_MS } from "../../src/box/safe-chain-restart";
import {
  SAFE_CHAIN_BOX_PORTS,
  SAFE_CHAIN_CA_REFUSAL,
  SAFE_CHAIN_CHECK_INTERVAL_MS,
  SAFE_CHAIN_DEAD_PROCESSES,
  SAFE_CHAIN_LOAD_SECONDS_ENV,
  SAFE_CHAIN_RESTART_MARGIN_MS,
  SAFE_CHAIN_RESTART_SCRIPT,
  SAFE_CHAIN_RUN_DIR,
  SAFE_CHAIN_START_SCRIPT,
  SAFE_CHAIN_STOP_GENERATION,
  SAFE_CHAIN_SWITCH_TIMEOUT_MS,
  SAFE_CHAIN_SWITCH_WAIT_MS,
  safeChainGoFile,
  safeChainImageTag,
} from "../../src/box/safe-chain";
import type { SafeChainRouteEvent } from "../../src/box/safe-chain-box";
import { BoxWebRoute, type WebProxyEvent } from "../../src/box/web-proxy";
import {
  proxiedStatus,
  runSafeChainCheck,
  SAFE_CHAIN_CHECK_TIMEOUT_MS,
  SAFE_CHAIN_CHECK_ALLOWED_URL,
  SAFE_CHAIN_CHECK_BLOCKED_URL,
  safeChainCheckProblem,
  safeChainFailureDetail,
  SAFE_CHAIN_FAILURE_LINES,
  safeChainLoadSeconds,
  SAFE_CHAIN_READY_TIMEOUT_MS,
  startBoxWebRoute,
} from "../../src/box/safe-chain-box";
import {
  BOX_HOST_ADDRESS,
  FakeBoxes,
  type FakeBoxesOptions,
  type LiveReply,
  writeNetTools,
} from "./fake-boxes";

const PEM = SAFE_CHAIN_CA_PEM;
/** A certificate that is not Safe-Chain's CA (and not one Node reads). */
const NO_CA_PEM =
  "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIBATAKBggqhkjOPQQDAjA=\n-----END CERTIFICATE-----\n";
const BUNDLE = "/home/dipo/sc/tmp/safe-chain-ca-bundle-1.pem";
const NETWORK: BoxNetwork = { name: BOX_NETWORK_NAME, mode: "hostOnly", hostAddress: "127.0.0.1" };
const SAFE_CHAIN_BOX = "dipo-safe-chain-0123456789abcdef";
/** The leaf the fake downloads of the check report: what Safe-Chain makes. */
const LEAF_LIFETIME_MS = 60 * 60_000;

/** False only where a sandbox refuses loopback TCP listens; the route listens on TCP. */
async function loopbackListens(): Promise<boolean> {
  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
  } catch {
    return false;
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return true;
}

const RUNS = guardRuns(
  "SANDBOX_REFUSES_LOOPBACK",
  "the sandbox refuses loopback TCP listens, so the web route cannot start here",
  await loopbackListens(),
);

/** Whether a new connection to the loopback `port` is taken. */
function reachable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

interface Setup {
  readonly ready?: LiveReply;
  readonly cat?: { readonly code: number; readonly stdout: string };
  readonly built?: boolean;
  readonly boxes?: FakeBoxesOptions;
  readonly statuses?: Readonly<Record<string, number>>;
  /** The route's clock; a fresh manual one by default. */
  readonly clock?: ManualClock;
  /** True: the check's downloads go through the web proxy as a box makes them (`proxiedStatus`). */
  readonly realDownload?: boolean;
  /** Where the web proxy's connection to the Safe-Chain box lands; a port nothing listens on by default. */
  readonly safeChainPort?: number;
  /** True: the web proxy's connection to the Safe-Chain box never opens (it never forwards). */
  readonly safeChainSilent?: boolean;
  /** Runs before each download of the check, with the boxes. */
  readonly onDownload?: (url: string, boxes: FakeBoxes) => Promise<void> | void;
  /** Every line the route's box calls log, by level (DIPO-625). */
  readonly logs?: { level: string; message: string; fields: Readonly<Record<string, unknown>> }[];
  /** Tests only: the route's restart margin and its CA margin (DIPO-625). */
  readonly restartMarginMs?: number;
  readonly caMarginMs?: number;
  /** Tests only: how often the route checks its processes (DIPO-634); the default one. */
  readonly checkIntervalMs?: number;
  /** How long the leaf the fake check sees is valid; an hour by default. */
  readonly leafLifetimeMs?: number;
  /** Filled while the route starts: its boxes, and the ports it listens on (web proxy first). */
  readonly seen?: { boxes: FakeBoxes | null; readonly ports: number[] };
}

async function route(tmp: string, setup: Setup = {}) {
  const clock = setup.clock ?? new ManualClock();
  const tag = safeChainImageTag();
  const toolsRoot = join(tmp, "tools");
  if (setup.built !== false) writeNetTools(toolsRoot, tag);
  const downloads: { proxy: string; ca: string; url: string }[] = [];
  const boxes = new FakeBoxes({
    images: setup.built === false ? [] : [tag],
    live: (_box, command) =>
      command[0] === SAFE_CHAIN_START_SCRIPT
        ? (setup.ready ?? { stdout: `{"ready":true,"bundle":"${BUNDLE}"}\n`, hang: true })
        : { code: 1 },
    exec: (_box, command) =>
      command[0] === "cat" ? { stderr: "", ...(setup.cat ?? { code: 0, stdout: PEM }) } : undefined,
    ...setup.boxes,
  });
  if (setup.seen !== undefined) setup.seen.boxes = boxes;
  const caFile = join(tmp, "route", "ca.pem");
  const routeEvents: SafeChainRouteEvent[] = [];
  const proxyEvents: WebProxyEvent[] = [];
  const connects: string[] = [];
  const started = await startBoxWebRoute(
    NETWORK,
    {
      info: (message, fields) => setup.logs?.push({ level: "info", message, fields }),
      warn: (message, fields) => setup.logs?.push({ level: "warn", message, fields }),
      ...(setup.restartMarginMs === undefined ? {} : { restartMarginMs: setup.restartMarginMs }),
      ...(setup.caMarginMs === undefined ? {} : { caMarginMs: setup.caMarginMs }),
      ...(setup.checkIntervalMs === undefined ? {} : { checkIntervalMs: setup.checkIntervalMs }),
      boxes,
      clock,
      scratchRoot: join(tmp, "scratch"),
      toolsRoot,
      caFile,
      boxId: () => "0123456789abcdef",
      buildId: () => "fedcba9876543210",
      ...(setup.realDownload === true
        ? {}
        : {
            download: async (proxy: string, ca: string, url: string) => {
              downloads.push({ proxy, ca, url });
              await setup.onDownload?.(url, boxes);
              const now = clock.now();
              return {
                status:
                  setup.statuses?.[url] ??
                  (url === SAFE_CHAIN_CHECK_ALLOWED_URL
                    ? 200
                    : url === SAFE_CHAIN_CHECK_BLOCKED_URL
                      ? 403
                      : 0),
                leaf: {
                  notBefore: now,
                  notAfter: now + (setup.leafLifetimeMs ?? LEAF_LIFETIME_MS),
                },
              };
            },
          }),
      onRoute: (event) => routeEvents.push(event),
    },
    {
      clock,
      onEvent: (event) => proxyEvents.push(event),
      // Each upstream connection is recorded and lands on a port nothing listens on.
      connect: (address, port) => {
        connects.push(`${address}:${port}`);
        if (setup.safeChainSilent === true) return new Socket();
        return connect(setup.safeChainPort ?? 1, "127.0.0.1");
      },
      listen: (server, host, port) =>
        new Promise<void>((resolve, reject) => {
          server.once("error", reject);
          server.listen(port, host, () => {
            const address = server.address();
            if (typeof address === "object" && address !== null)
              setup.seen?.ports.push(address.port);
            resolve();
          });
        }),
    },
  );
  return { started, boxes, caFile, downloads, tag, routeEvents, proxyEvents, connects };
}

/** The first line a CONNECT to `target` through the proxy on the loopback `port` gets back. */
function connectLine(port: number, target: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`),
    );
    let text = "";
    socket.on("data", (chunk) => {
      text += chunk.toString("latin1");
      if (text.includes("\r\n")) {
        socket.destroy();
        resolve(text.split("\r\n")[0] ?? "");
      }
    });
    socket.on("error", () => resolve(""));
    socket.on("close", () => resolve(text.split("\r\n")[0] ?? ""));
  });
}

describe.skipIf(!RUNS)("the web route with Safe-Chain in its box", () => {
  it("sends no tunnel to the Safe-Chain box once Safe-Chain ends, and says so (fail-closed)", () =>
    withTempDir(async (tmp) => {
      const { started, boxes, routeEvents, proxyEvents, connects } = await route(tmp);
      if (!started.ok) throw new Error(started.reason);
      // While it runs, a registry tunnel goes to the box (whose fake port answers nothing).
      expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 502 Bad Gateway",
      );
      expect(connects).toEqual([`192.168.65.9:${SAFE_CHAIN_BOX_PORTS.npm}`]);
      // The box goes away: its start script's exec ends with it.
      await boxes.stop(SAFE_CHAIN_BOX);
      for (let i = 0; i < 10 && routeEvents.length === 0; i += 1) await Bun.sleep(5);
      expect(routeEvents).toEqual([{ kind: "safeChainEnded", box: SAFE_CHAIN_BOX, code: 137 }]);
      expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
      expect(await connectLine(started.route.port, "pypi.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
      // No further connection was made, to the box or anywhere else.
      expect(connects).toHaveLength(1);
      expect(proxyEvents.at(-1)).toEqual({
        kind: "refused",
        target: "pypi.org:443",
        reason: "Safe-Chain is not running, so no registry is reached",
      });
      // A stop now is no news: the route's own end is expected.
      await started.route.stop();
      expect(routeEvents).toHaveLength(1);
    }));

  it("reports a Safe-Chain box it could not delete", () =>
    withTempDir(async (tmp) => {
      const { started, boxes, routeEvents } = await route(tmp);
      if (!started.ok) throw new Error(started.reason);
      boxes.delete = async () => {
        throw new BoxError("box.failed", "container delete failed");
      };
      await started.route.stop();
      expect(routeEvents).toEqual([
        { kind: "safeChainDeleteFailed", box: SAFE_CHAIN_BOX, reason: "container delete failed" },
      ]);
    }));

  it("makes the box from the Safe-Chain image behind its firewall, starts Safe-Chain and checks it", () =>
    withTempDir(async (tmp) => {
      const { started, boxes, caFile, downloads, tag } = await route(tmp);
      if (!started.ok) throw new Error(started.reason);
      const box = boxes.boxes.get(SAFE_CHAIN_BOX);
      expect(box?.spec.image).toBe(tag);
      expect(box?.spec.netTools).toBe(join(tmp, "tools", tag.split(":")[1] ?? ""));
      expect(box?.state).toBe("running");
      // Out only to the upstream listener, in only from the Mac on the two Safe-Chain ports.
      const firewall = boxes.firewalls.find((entry) => entry.box === SAFE_CHAIN_BOX)?.firewall;
      expect(firewall?.hostAddress).toBe("127.0.0.1");
      expect(firewall?.inbound).toEqual([SAFE_CHAIN_BOX_PORTS.npm, SAFE_CHAIN_BOX_PORTS.pypi]);
      const upstreamPort = firewall?.ports[0] ?? 0;
      expect(upstreamPort).not.toBe(started.route.port);
      expect(await reachable(upstreamPort)).toBe(true);
      // The start script as the box user, with only the upstream listener as its proxy.
      expect(boxes.liveExecs).toEqual([
        {
          box: SAFE_CHAIN_BOX,
          command: [SAFE_CHAIN_START_SCRIPT],
          env: {
            HTTPS_PROXY: `http://127.0.0.1:${upstreamPort}`,
            [SAFE_CHAIN_LOAD_SECONDS_ENV]: String(
              safeChainLoadSeconds(SAFE_CHAIN_READY_TIMEOUT_MS),
            ),
          },
        },
      ]);
      expect(readFileSync(caFile, "utf8")).toBe(PEM);
      // The check went through the web proxy the boxes use, trusting the box's CA only.
      expect(downloads).toEqual([
        { proxy: started.route.url, ca: PEM, url: SAFE_CHAIN_CHECK_ALLOWED_URL },
        { proxy: started.route.url, ca: PEM, url: SAFE_CHAIN_CHECK_BLOCKED_URL },
      ]);
      // The box lives as long as the route.
      await started.route.stop();
      expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
      expect(existsSync(caFile)).toBe(false);
      expect(await reachable(started.route.port)).toBe(false);
      expect(await reachable(upstreamPort)).toBe(false);
    }));

  it("builds the Safe-Chain image when it is missing, with no CA bundle and no registry", () =>
    withTempDir(async (tmp) => {
      const { started, boxes, tag } = await route(tmp, { built: false });
      if (!started.ok) throw new Error(started.reason);
      expect(boxes.commits).toEqual([tag]);
      expect(boxes.log).toContain("create dipo-build-fedcba9876543210");
      expect(boxes.log).toContain("delete dipo-build-fedcba9876543210");
      const steps = boxes.execs
        .filter((exec) => exec.box === "dipo-build-fedcba9876543210")
        .map((exec) => exec.command.join(" "));
      expect(steps).toContain(`/bin/sh ${BUILD_DIR_IN_BOX}/${BUILD_SYSTEM_SCRIPT}`);
      expect(steps).toContain(`/bin/sh ${BUILD_DIR_IN_BOX}/${BUILD_STEPS_SCRIPT}`);
      // The build reached out only through the web proxy, before Safe-Chain ran.
      const buildFirewall = boxes.firewalls.find((entry) => entry.box.startsWith("dipo-build-"));
      expect(buildFirewall?.firewall).toEqual({
        hostAddress: BOX_HOST_ADDRESS,
        ports: [started.route.port],
      });
      await started.route.stop();
    }));

  for (const [what, setup, reason] of [
    [
      "Safe-Chain reports it could not start",
      {
        ready: {
          stdout: '{"ready":false,"reason":"the npm Safe-Chain process did not start its proxy"}\n',
          code: 1,
        },
      },
      "the npm Safe-Chain process did not start its proxy",
    ],
    [
      "the start script ends without a ready line",
      { ready: { stdout: "", code: 1 } },
      "it stopped before it was ready",
    ],
    [
      "Safe-Chain names a CA bundle outside its temp folder",
      { ready: { stdout: '{"ready":true,"bundle":"/etc/passwd"}\n', hang: true } },
      "outside its temp folder",
    ],
    [
      "the CA bundle is not PEM certificates",
      { cat: { code: 0, stdout: "export EVIL=1\n" } },
      "not PEM certificates",
    ],
    [
      "Safe-Chain lets its test package through",
      { statuses: { [SAFE_CHAIN_CHECK_BLOCKED_URL]: 200 } },
      "did not refuse its test package",
    ],
    [
      "the box's firewall cannot be set",
      { boxes: { firewallFails: new BoxError("box.firewallFailed", "no netfilter") } },
      "no netfilter",
    ],
  ] as const) {
    it(`fails closed when ${what}: the box is deleted and both listeners close`, () =>
      withTempDir(async (tmp) => {
        const { started, boxes, caFile, downloads } = await route(tmp, setup as Setup);
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain(reason);
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
        expect(existsSync(caFile)).toBe(false);
        const listened = boxes.firewalls[0]?.firewall.ports[0];
        if (listened !== undefined) expect(await reachable(listened)).toBe(false);
        if (what !== "Safe-Chain lets its test package through") expect(downloads).toEqual([]);
      }));
  }
});

/** A stand-in web proxy on the loopback: answers each CONNECT with `answer`, or never. */
async function standInProxy(answer: string | null) {
  const closed: boolean[] = [];
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      if (answer !== null) socket.write(answer);
    });
    socket.once("close", () => closed.push(true));
  });
  const port = await new Promise<number>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    }),
  );
  return { server, port, closed };
}

describe.skipIf(!RUNS)("one download of the check, as a box makes it", () => {
  it("rejects a tunnel the web proxy refuses: its 403 never passes for Safe-Chain's", async () => {
    const proxy = await standInProxy("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    const attempt = proxiedStatus(
      { host: "127.0.0.1", port: proxy.port },
      "127.0.0.1",
      PEM,
      SAFE_CHAIN_CHECK_BLOCKED_URL,
      new ManualClock(),
    );
    await expect(attempt).rejects.toThrow("the web proxy refused the tunnel (403)");
    // The check then fails: no 403 status counts.
    expect(
      safeChainCheckProblem({
        allowed: 200,
        attempts: 1,
        blocked: "the web proxy refused the tunnel (403)",
      }),
    ).toContain("did not refuse its test package");
    for (let i = 0; i < 20 && proxy.closed.length === 0; i += 1) await Bun.sleep(5);
    expect(proxy.closed).toEqual([true]);
    proxy.server.close();
  });

  it("closes its connection when the attempt runs out of time", async () => {
    const proxy = await standInProxy(null);
    const clock = new ManualClock();
    const attempt = proxiedStatus(
      { host: "127.0.0.1", port: proxy.port },
      "127.0.0.1",
      PEM,
      SAFE_CHAIN_CHECK_ALLOWED_URL,
      clock,
    );
    await Bun.sleep(20);
    clock.advance(SAFE_CHAIN_CHECK_TIMEOUT_MS);
    await expect(attempt).rejects.toThrow("timed out");
    for (let i = 0; i < 20 && proxy.closed.length === 0; i += 1) await Bun.sleep(5);
    expect(proxy.closed).toEqual([true]);
    proxy.server.close();
  });
});

describe("the Safe-Chain check", () => {
  it("passes only an allowed download and a refused test package", () => {
    expect(safeChainCheckProblem({ allowed: 200, attempts: 1, blocked: 403 })).toBeNull();
    expect(safeChainCheckProblem({ allowed: 502, attempts: 3, blocked: 403 })).toContain(
      "after 3 attempts (502)",
    );
    expect(safeChainCheckProblem({ allowed: 200, attempts: 1, blocked: 200 })).toContain(
      "did not refuse its test package safe-chain-test (200)",
    );
    expect(safeChainCheckProblem({ allowed: 200, attempts: 1, blocked: "reset" })).toContain(
      "(reset)",
    );
  });

  it("tries the allowed download again on the clock, and the blocked one once", async () => {
    const clock = new ManualClock();
    const tries: string[] = [];
    const answers = [503, 200];
    const check = runSafeChainCheck(clock, async (url) => {
      tries.push(url);
      return url === SAFE_CHAIN_CHECK_ALLOWED_URL ? (answers.shift() ?? 0) : 403;
    });
    for (let i = 0; i < 20 && tries.length < 2; i += 1) {
      await Promise.resolve();
      clock.advance(2_000);
    }
    expect(await check).toBeNull();
    expect(tries).toEqual([
      SAFE_CHAIN_CHECK_ALLOWED_URL,
      SAFE_CHAIN_CHECK_ALLOWED_URL,
      SAFE_CHAIN_CHECK_BLOCKED_URL,
    ]);
  });
});

/** Settles `work` while moving `clock` on, so the check's retries and deadlines fall due. */
async function settled<T>(work: Promise<T>, clock: ManualClock): Promise<T> {
  const state = { done: false };
  void work.finally(() => (state.done = true)).catch(() => {});
  for (let i = 0; i < 2_000 && !state.done; i += 1) {
    await Bun.sleep(1);
    clock.advance(1_000);
  }
  return work;
}

/** A stand-in Safe-Chain box port: answers every CONNECT with `answer`. */
async function standInSafeChain(answer: string) {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => socket.end(answer));
  });
  const port = await new Promise<number>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    }),
  );
  return { server, port };
}

// What the check refuses, each pinned as a route that does not start (R30, DIPO-383).
describe.skipIf(!RUNS)("what the Safe-Chain check refuses", () => {
  for (const [what, statuses, reason] of [
    [
      "the allowed download answers 502",
      { [SAFE_CHAIN_CHECK_ALLOWED_URL]: 502 },
      "did not work after 3 attempts (502)",
    ],
    [
      "the allowed download answers 404",
      { [SAFE_CHAIN_CHECK_ALLOWED_URL]: 404 },
      "did not work after 3 attempts (404)",
    ],
    [
      "safe-chain-test answers 404",
      { [SAFE_CHAIN_CHECK_BLOCKED_URL]: 404 },
      "did not refuse its test package safe-chain-test (404)",
    ],
  ] as const) {
    it(`does not start the route when ${what}`, () =>
      withTempDir(async (tmp) => {
        const clock = new ManualClock();
        const { started, boxes, caFile } = await settled(route(tmp, { statuses, clock }), clock);
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain(reason);
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
        expect(existsSync(caFile)).toBe(false);
      }));
  }

  it("does not take a 403 before TLS, from a proxy, for Safe-Chain's refusal", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const standIn = await standInSafeChain("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
      try {
        const { started, boxes } = await settled(
          route(tmp, { clock, realDownload: true, safeChainPort: standIn.port }),
          clock,
        );
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain("the web proxy refused the tunnel (403)");
        expect(started.reason).toContain("did not work after 3 attempts");
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
      } finally {
        standIn.server.close();
      }
    }));

  it("does not start the route when the tunnel to Safe-Chain is refused", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const { started, boxes, proxyEvents } = await settled(
        route(tmp, { clock, realDownload: true }),
        clock,
      );
      expect(started.ok).toBe(false);
      if (started.ok) return;
      expect(started.reason).toContain(
        "did not work after 3 attempts (the web proxy refused the tunnel (502))",
      );
      expect(proxyEvents).toContainEqual({
        kind: "refused",
        target: "registry.npmjs.org:443",
        reason: "the Safe-Chain box did not answer",
      });
      expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
    }));
});

/** 300 long lines of `what`, as a box that prints a lot. */
const many = (what: string) =>
  Array.from({ length: 300 }, (_, i) => `${what} ${i} ${"x".repeat(300)}`).join("\n");

// The added readiness (DIPO-383): each Safe-Chain process loads its malware list before the start
// script's ready line, and a failed start says what the box printed and the upstream listener did.
describe.skipIf(!RUNS)(
  "the Safe-Chain box's readiness and a failed start's detail (DIPO-383)",
  () => {
    it("fails closed when Safe-Chain cannot load its malware list: no ready line, no check, the detail", () =>
      withTempDir(async (tmp) => {
        const why =
          "the npm Safe-Chain process could not load its malware list in time: curl: (22) The requested URL returned error: 500";
        const { started, boxes, caFile, downloads } = await route(tmp, {
          ready: { stdout: `npm warming\n{"ready":false,"reason":"${why}"}\n`, code: 1 },
        });
        expect(started.ok).toBe(false);
        if (started.ok) return;
        const [first, ...detail] = started.reason.split("\n");
        expect(first).toBe(
          `the box web route did not start: Safe-Chain did not start in its box: ${why}`,
        );
        expect(detail).toEqual([
          `the Safe-Chain box ${SAFE_CHAIN_BOX} printed (last 2 lines):`,
          "  npm warming",
          `  {"ready":false,"reason":"${why}"}`,
          "the upstream listener's events: none",
        ]);
        expect(downloads).toEqual([]);
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
        expect(existsSync(caFile)).toBe(false);
      }));

    it("keeps a failed start's whole reason within 40 lines, however much the box printed", () =>
      withTempDir(async (tmp) => {
        const { started } = await route(tmp, {
          ready: {
            stdout: `${many("out")}\n{"ready":false,"reason":"first\\nsecond\\nthird"}\n`,
            stderr: `${many("err")}\n`,
            code: 1,
          },
        });
        expect(started.ok).toBe(false);
        if (started.ok) return;
        const lines = started.reason.split("\n");
        expect(lines.length).toBeLessThanOrEqual(SAFE_CHAIN_FAILURE_LINES);
        // The first line is one line, with none of the box's raw output.
        expect(lines[0]).toBe(
          "the box web route did not start: Safe-Chain did not start in its box: first second third",
        );
        expect(lines.every((line) => line.length <= 250)).toBe(true);
      }));

    it("sends no tunnel to the Safe-Chain box while its start script still loads, and fails when the box ends then", () =>
      withTempDir(async (tmp) => {
        const seen: { boxes: FakeBoxes | null; ports: number[] } = { boxes: null, ports: [] };
        const starting = route(tmp, { ready: { hang: true }, seen });
        for (let i = 0; i < 200 && (seen.boxes?.liveExecs.length ?? 0) === 0; i += 1) {
          await Bun.sleep(2);
        }
        expect(seen.boxes?.liveExecs).toHaveLength(1);
        const proxyPort = seen.ports[0] ?? 0;
        // During the wait a registry tunnel is refused, and nothing is opened to the box.
        expect(await connectLine(proxyPort, "registry.npmjs.org:443")).toBe(
          "HTTP/1.1 503 Service Unavailable",
        );
        await seen.boxes?.stop(SAFE_CHAIN_BOX);
        const { started, connects, downloads } = await starting;
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain("it stopped before it was ready");
        expect(connects).toEqual([]);
        expect(downloads).toEqual([]);
      }));

    it("does not start the route when Safe-Chain printed its ready line but never forwards", () =>
      withTempDir(async (tmp) => {
        const clock = new ManualClock();
        const { started, proxyEvents, boxes } = await settled(
          route(tmp, { clock, realDownload: true, safeChainSilent: true }),
          clock,
        );
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain("did not work after 3 attempts");
        expect(started.reason).toContain("timed out");
        expect(proxyEvents.filter((event) => event.kind === "registry")).toEqual([]);
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
      }));

    it("never passes a check during which Safe-Chain ended", () =>
      withTempDir(async (tmp) => {
        const { started, boxes } = await route(tmp, {
          onDownload: async (url, fake) => {
            if (url !== SAFE_CHAIN_CHECK_ALLOWED_URL) return;
            await fake.stop(SAFE_CHAIN_BOX);
            await Bun.sleep(5);
          },
        });
        expect(started.ok).toBe(false);
        if (started.ok) return;
        expect(started.reason).toContain("Safe-Chain ended during it");
        expect(boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
      }));

    it("leaves the start script time before dipo's own wait for its ready line ends", () => {
      expect(safeChainLoadSeconds(SAFE_CHAIN_READY_TIMEOUT_MS)).toBe(160);
      expect(safeChainLoadSeconds(40_000)).toBe(20);
      expect(safeChainLoadSeconds(5_000)).toBe(1);
    });
  },
);

/** An upstream listener event, numbered. */
const event = (n: number): WebProxyEvent => ({
  kind: "refused",
  target: "malware-list.aikido.dev:443",
  reason: `no address of malware-list.aikido.dev answered (${n})`,
});

describe("a failed start's detail (DIPO-383)", () => {
  it("carries the box's last output and the upstream listener's last events, in 40 lines at most", () => {
    const output = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n");
    const events = Array.from({ length: 30 }, (_, i) => event(i));
    const lines = safeChainFailureDetail({ box: SAFE_CHAIN_BOX, output, events }).split("\n");
    // The reason's first line comes before these.
    expect(lines).toHaveLength(SAFE_CHAIN_FAILURE_LINES - 1);
    expect(lines[0]).toBe(`the Safe-Chain box ${SAFE_CHAIN_BOX} printed (last 22 lines):`);
    expect(lines[1]).toBe("  line 78");
    expect(lines[22]).toBe("  line 99");
    expect(lines[23]).toBe("the upstream listener's events (last 15 of 30):");
    expect(lines[24]).toBe(`  ${JSON.stringify(event(15))}`);
    expect(lines.at(-1)).toBe(`  ${JSON.stringify(event(29))}`);
  });

  it("names the host Safe-Chain could not reach", () => {
    const detail = safeChainFailureDetail({ box: SAFE_CHAIN_BOX, output: "", events: [event(1)] });
    expect(detail.split("\n")).toEqual([
      `the Safe-Chain box ${SAFE_CHAIN_BOX} printed nothing`,
      "the upstream listener's events (last 1 of 1):",
      `  ${JSON.stringify(event(1))}`,
    ]);
  });

  it("cleans the box's text and cuts long lines, and says nothing without a box", () => {
    const detail = safeChainFailureDetail({
      box: SAFE_CHAIN_BOX,
      output: `\u001b[31mred\u001b[0m\n${"x".repeat(500)}`,
      events: [],
    });
    const lines = detail.split("\n");
    expect(lines[1]).not.toContain("\u001b");
    expect(lines[1]).toContain("red");
    expect(lines[2]).toBe(`  ${"x".repeat(200)}`);
    expect(lines.at(-1)).toBe("the upstream listener's events: none");
    expect(safeChainFailureDetail({ box: null, output: "x", events: [event(1)] })).toBe("");
  });
});

// The restarts of Safe-Chain's processes in their box (DIPO-625), on the fake backend: the restart
// script is driven by the test, line by line, as the real one prints them.

/** A restart script's exec in the box, driven by the test. */
function restartScript() {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const stdout = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) });
  const { promise: exited, resolve } = Promise.withResolvers<ChildExit>();
  let open = true;
  const end = (code: number | null) => {
    if (!open) return;
    open = false;
    out.close();
    resolve({ code, signal: null });
  };
  const process: BoxProcess = {
    stdin: { write: () => {}, end: () => {} },
    stdout,
    stderr: new ReadableStream<Uint8Array>({ start: (c) => c.close() }),
    exited,
    kill: () => end(null),
  };
  return {
    process,
    end,
    say: (line: string) => out.enqueue(new TextEncoder().encode(`${line}\n`)),
  };
}

/** Makes the restart scripts of `boxes` the test's; the ones started so far, in order. */
function scriptRestarts(boxes: FakeBoxes) {
  const scripts: ReturnType<typeof restartScript>[] = [];
  const original = boxes.execLive.bind(boxes);
  boxes.execLive = (name, command, options) => {
    if (command[0] !== SAFE_CHAIN_RESTART_SCRIPT) return original(name, command, options);
    boxes.liveExecs.push({
      box: name,
      command,
      ...(options?.env === undefined ? {} : { env: options.env }),
    });
    const script = restartScript();
    scripts.push(script);
    return script.process;
  };
  return scripts;
}

const PREPARED = `{"prepared":true,"bundle":"${BUNDLE}","npm":41001,"pypi":42001}`;
const READY = `{"ready":true,"bundle":"${BUNDLE}","npm":41001,"pypi":42001}`;
const START_READY = `{"ready":true,"bundle":"${BUNDLE}","npm":40001,"pypi":40002}\n`;

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400 && !check(); i += 1) await Bun.sleep(5);
  if (!check()) throw new Error(`never happened: ${what}`);
}

const touched = (boxes: FakeBoxes) => boxes.execs.filter((e) => e.command[0] === "touch");
const stopped = (boxes: FakeBoxes) =>
  boxes.execs.filter(
    (e) => e.command[0] === "sh" && e.command.includes(SAFE_CHAIN_STOP_GENERATION),
  );

/** The route's setup for the restart tests: the clock, and a start script that reports its ports. */
const setup = (clock: ManualClock, more: Partial<Setup> = {}): Setup => ({
  clock,
  ready: { stdout: START_READY, hang: true },
  ...more,
});

describe.skipIf(!RUNS)("the restarts of Safe-Chain's processes (DIPO-625)", () => {
  it("restarts after the leaf's lifetime less the margin, counted from the start, and switches the forwarders", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const logs: NonNullable<Setup["logs"]> = [];
      const { started, boxes, routeEvents, connects } = await route(tmp, setup(clock, { logs }));
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS - 1);
      await Bun.sleep(20);
      expect(scripts).toHaveLength(0);
      clock.advance(1);
      await until(() => scripts.length === 1, "the restart script ran");
      const exec = boxes.liveExecs.at(-1);
      expect(exec?.command).toEqual([SAFE_CHAIN_RESTART_SCRIPT, "1"]);
      expect(exec?.env?.["HTTPS_PROXY"]).toStartWith("http://");
      expect(exec?.env?.[SAFE_CHAIN_LOAD_SECONDS_ENV]).toBeDefined();
      // Nothing switches before the new processes are prepared, and then dipo says go.
      expect(touched(boxes)).toHaveLength(0);
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      expect(touched(boxes)[0]?.command).toEqual(["touch", "--", safeChainGoFile(1)]);
      scripts[0]?.say(READY);
      await until(
        () => logs.some((l) => l.level === "info" && l.message.includes("restarted")),
        "logged",
      );
      const npm = logs.find((l) => l.fields["process"] === "npm");
      expect(npm?.fields).toMatchObject({
        generation: 1,
        oldPort: 40001,
        newPort: 41001,
        leafLifetimeMs: LEAF_LIFETIME_MS,
      });
      // The forwarder keeps its port: a tunnel goes to the same address and port.
      expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 502 Bad Gateway",
      );
      expect(connects).toEqual([`192.168.65.9:${SAFE_CHAIN_BOX_PORTS.npm}`]);
      expect(routeEvents).toEqual([]);
      // The next restart comes one interval after this one started.
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => scripts.length === 2, "the second restart ran");
      expect(boxes.liveExecs.at(-1)?.command).toEqual([SAFE_CHAIN_RESTART_SCRIPT, "2"]);
      await started.route.stop();
    }));

  it("does not end the route when the old generation's exec ends after a restart, but does when the new one dies", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const { started, boxes, routeEvents } = await route(tmp, setup(clock));
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => scripts.length === 1, "the restart script ran");
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      scripts[0]?.say(READY);
      await until(() => stopped(boxes).length === 1, "the old generation was stopped");
      expect(stopped(boxes)[0]?.command.at(-1)).toBe("0");
      // The old start script's exec ends with its processes: nothing to say.
      await boxes.stop(SAFE_CHAIN_BOX);
      await Bun.sleep(20);
      expect(routeEvents).toEqual([]);
      // The current generation's ends the route, fail-closed.
      scripts[0]?.end(7);
      await until(() => routeEvents.length === 1, "the route ended");
      expect(routeEvents).toEqual([{ kind: "safeChainEnded", box: SAFE_CHAIN_BOX, code: 7 }]);
      expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
    }));

  it("ends the route, fail-closed, when a restarted process dies, never reports ready, or makes another CA", async () => {
    for (const how of ["dies", "silent", "no switch", "other CA"] as const) {
      await withTempDir(async (tmp) => {
        const clock = new ManualClock();
        let reads = 0;
        const { started, boxes, routeEvents, connects } = await route(tmp, {
          ...setup(clock),
          boxes: {
            exec: (_box, command) =>
              command[0] === "cat"
                ? {
                    code: 0,
                    stderr: "",
                    stdout: (reads += 1) > 1 && how === "other CA" ? OTHER_SAFE_CHAIN_CA_PEM : PEM,
                  }
                : undefined,
          },
        });
        if (!started.ok) throw new Error(started.reason);
        const scripts = scriptRestarts(boxes);
        clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
        await until(() => scripts.length === 1, `${how}: the restart script ran`);
        if (how === "dies") scripts[0]?.end(1);
        else if (how === "silent") clock.advance(SAFE_CHAIN_READY_TIMEOUT_MS);
        else {
          scripts[0]?.say(PREPARED);
          if (how === "no switch") {
            await until(() => touched(boxes).length === 1, "the go file was made");
            clock.advance(SAFE_CHAIN_SWITCH_TIMEOUT_MS);
          }
        }
        await until(() => routeEvents.length === 1, `${how}: the route ended`);
        expect(routeEvents[0]).toMatchObject({ kind: "safeChainEnded", box: SAFE_CHAIN_BOX });
        // No tunnel goes anywhere from then on.
        expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
          "HTTP/1.1 503 Service Unavailable",
        );
        expect(connects).toEqual([]);
        await started.route.stop();
        expect(routeEvents).toHaveLength(1);
      });
    }
  });

  it("makes a tunnel opened during the switch wait for the new forwarder, then connect", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const { started, boxes, connects } = await route(tmp, setup(clock));
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => scripts.length === 1, "the restart script ran");
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      // The switch is on: the tunnel connects nowhere yet, and no registry is reached any other way.
      const answer = connectLine(started.route.port, "registry.npmjs.org:443");
      await Bun.sleep(50);
      expect(connects).toEqual([]);
      scripts[0]?.say(READY);
      expect(await answer).toBe("HTTP/1.1 502 Bad Gateway");
      expect(connects).toEqual([`192.168.65.9:${SAFE_CHAIN_BOX_PORTS.npm}`]);
      await started.route.stop();
    }));

  it("fails a tunnel closed when the switch takes longer than the wait", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const { started, boxes, connects, proxyEvents } = await route(tmp, setup(clock));
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => scripts.length === 1, "the restart script ran");
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      const answer = connectLine(started.route.port, "pypi.org:443");
      await Bun.sleep(50);
      clock.advance(SAFE_CHAIN_SWITCH_WAIT_MS);
      // Past the wait it tries the forwarder, which is not bound: 502, never a direct route.
      expect(await answer).toBe("HTTP/1.1 502 Bad Gateway");
      expect(connects).toEqual([`192.168.65.9:${SAFE_CHAIN_BOX_PORTS.pypi}`]);
      expect(proxyEvents.some((e) => e.kind === "direct")).toBe(false);
      await started.route.stop();
    }));

  it("keeps the old generation while a tunnel to it is open, and stops it at its leaf's expiry at the latest", async () => {
    for (const closes of [true, false]) {
      await withTempDir(async (tmp) => {
        const clock = new ManualClock();
        const taken = new Set<Socket>();
        const server = createServer((socket) => {
          taken.add(socket);
          socket.on("error", () => undefined);
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const leafLifetimeMs = 5 * 60_000;
        try {
          const address = server.address();
          const safeChainPort = typeof address === "object" && address !== null ? address.port : 0;
          const { started, boxes } = await route(
            tmp,
            setup(clock, { safeChainPort, leafLifetimeMs }),
          );
          if (!started.ok) throw new Error(started.reason);
          const scripts = scriptRestarts(boxes);
          // A tunnel to the first generation, open for the whole test.
          const client = connect(started.route.port, "127.0.0.1", () =>
            client.write(
              "CONNECT registry.npmjs.org:443 HTTP/1.1\r\nHost: registry.npmjs.org:443\r\n\r\n",
            ),
          );
          client.on("error", () => undefined);
          await until(() => started.route.tunnels.openIn(0) === 1, "the tunnel opened");
          // 5 minutes of leaf with a margin of 10: restarts after half of it.
          clock.advance(leafLifetimeMs / 2);
          await until(() => scripts.length === 1, "the restart script ran");
          scripts[0]?.say(PREPARED);
          await until(() => touched(boxes).length === 1, "the go file was made");
          scripts[0]?.say(READY);
          await Bun.sleep(30);
          clock.advance(SAFE_CHAIN_RETIRE_POLL_MS * 2);
          await Bun.sleep(30);
          expect(stopped(boxes)).toHaveLength(0);
          if (closes) {
            client.destroy();
            await until(() => started.route.tunnels.openIn(0) === 0, "the tunnel closed");
            clock.advance(SAFE_CHAIN_RETIRE_POLL_MS);
          } else {
            // Still open: it ends with the old leaf, which expires leafLifetimeMs after it started.
            clock.advance(leafLifetimeMs / 2 - SAFE_CHAIN_RETIRE_POLL_MS * 2);
          }
          await until(() => stopped(boxes).length === 1, "the old generation was stopped");
          expect(stopped(boxes)[0]?.command.at(-1)).toBe("0");
          client.destroy();
          await started.route.stop();
        } finally {
          for (const socket of taken) socket.destroy();
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      });
    }
  });

  it("restarts nothing near the CA's expiry, refuses new tunnels with its reason while in use, and is renewed when the last box leaves", () =>
    withTempDir(async (tmp) => {
      // 80 minutes of the CA are left; the restart, 50 minutes on, would leave 30: under 1 hour and the margin.
      const clock = new ManualClock(SAFE_CHAIN_CA_NOT_AFTER - 80 * 60_000);
      const logs: NonNullable<Setup["logs"]> = [];
      let routes = 0;
      const seen: Awaited<ReturnType<typeof route>>[] = [];
      const web = new BoxWebRoute(async () => {
        routes += 1;
        const made = await route(join(tmp, `route-${routes}`), setup(clock, { logs }));
        seen.push(made);
        if (!made.started.ok) throw new Error(made.started.reason);
        return made.started.route;
      });
      const first = await web.acquire("box-a");
      const scripts = scriptRestarts(seen[0]?.boxes as FakeBoxes);
      expect(await connectLine(first.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 502 Bad Gateway",
      );
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => logs.some((l) => l.level === "warn"), "the warning was logged");
      expect(scripts).toHaveLength(0);
      expect(logs.find((l) => l.level === "warn")?.message).toContain("CA is about to expire");
      expect(await connectLine(first.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
      expect(await connectLine(first.port, "pypi.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
      expect(seen[0]?.proxyEvents.at(-1)).toEqual({
        kind: "refused",
        target: "pypi.org:443",
        reason: SAFE_CHAIN_CA_REFUSAL,
      });
      expect(seen[0]?.connects).toHaveLength(1);
      // Another box joins the same route, which still refuses; it is renewed when the last leaves.
      expect(await web.acquire("box-b")).toBe(first);
      await web.release("box-a");
      expect(web.running).toBe(true);
      await web.release("box-b");
      expect(web.running).toBe(false);
      expect(seen[0]?.boxes.boxes.has(SAFE_CHAIN_BOX)).toBe(false);
      const second = await web.acquire("box-c");
      expect(second).not.toBe(first);
      expect(await connectLine(second.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 502 Bad Gateway",
      );
      await web.close();
    }));

  it("keeps the margin of the CA a test sets, so a short one refuses at the first restart", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const logs: NonNullable<Setup["logs"]> = [];
      const { started, boxes, proxyEvents } = await route(
        tmp,
        setup(clock, { logs, caMarginMs: 400 * 24 * 60 * 60_000 }),
      );
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      clock.advance(LEAF_LIFETIME_MS - SAFE_CHAIN_RESTART_MARGIN_MS);
      await until(() => logs.some((l) => l.level === "warn"), "the warning was logged");
      expect(scripts).toHaveLength(0);
      expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
        "HTTP/1.1 503 Service Unavailable",
      );
      expect(proxyEvents.at(-1)).toMatchObject({ kind: "refused", reason: SAFE_CHAIN_CA_REFUSAL });
      await started.route.stop();
    }));

  it("refuses to start a route whose check saw no leaf, or whose CA bundle holds no Safe-Chain CA", async () => {
    await withTempDir(async (tmp) => {
      const { started } = await route(tmp, { cat: { code: 0, stdout: NO_CA_PEM } });
      expect(started.ok).toBe(false);
      if (!started.ok) expect(started.reason).toContain("holds no Safe-Chain CA");
    });
  });
});

// A Safe-Chain process that ended while its box lives (DIPO-634), on the fake backend.

/** Short execs of a route whose processes the test says are `dead` (one ecosystem per line). */
function processExecs(state: { dead: string }): NonNullable<FakeBoxesOptions["exec"]> {
  return (_box, command) => {
    if (command[0] === "cat") return { code: 0, stdout: PEM, stderr: "" };
    if (command[0] === "tail") {
      return { code: 0, stdout: "Log ended, command: bun install\n", stderr: "" };
    }
    if (command[0] === "sh" && command.includes(SAFE_CHAIN_DEAD_PROCESSES)) {
      return { code: 0, stdout: state.dead, stderr: "" };
    }
    return undefined;
  };
}

const deadChecks = (boxes: FakeBoxes) =>
  boxes.execs.filter((e) => e.command.includes(SAFE_CHAIN_DEAD_PROCESSES));

describe.skipIf(!RUNS)("a Safe-Chain process that ended (DIPO-634)", () => {
  it("starts a new generation, with one warn line and one notice that name the process and its log", () =>
    withTempDir(async (tmp) => {
      const clock = new ManualClock();
      const logs: NonNullable<Setup["logs"]> = [];
      const state = { dead: "" };
      const { started, boxes, routeEvents } = await route(
        tmp,
        setup(clock, { logs, boxes: { exec: processExecs(state) } }),
      );
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      // Both run: the check finds nothing to do, however often it runs.
      clock.advance(SAFE_CHAIN_CHECK_INTERVAL_MS);
      await until(() => deadChecks(boxes).length === 1, "the first check ran");
      await Bun.sleep(20);
      expect(scripts).toHaveLength(0);
      state.dead = "npm\n";
      clock.advance(SAFE_CHAIN_CHECK_INTERVAL_MS);
      await until(() => scripts.length === 1, "the restart script ran");
      expect(boxes.liveExecs.at(-1)?.command).toEqual([SAFE_CHAIN_RESTART_SCRIPT, "1"]);
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      scripts[0]?.say(READY);
      await until(
        () => logs.some((l) => l.level === "info" && l.message.includes("restarted")),
        "restarted",
      );
      const warned = logs.filter((l) => l.level === "warn");
      expect(warned).toHaveLength(1);
      expect(warned[0]?.fields).toMatchObject({
        process: "npm",
        generation: 0,
        logTail: "Log ended, command: bun install",
      });
      expect(routeEvents).toEqual([
        {
          kind: "safeChainProcessEnded",
          box: SAFE_CHAIN_BOX,
          ecosystem: "npm",
          logTail: "Log ended, command: bun install",
        },
      ]);
      // The new generation runs: later checks start nothing, and its restart is not doubled.
      state.dead = "";
      clock.advance(SAFE_CHAIN_CHECK_INTERVAL_MS);
      await Bun.sleep(20);
      expect(scripts).toHaveLength(1);
      expect(deadChecks(boxes).at(-1)?.command.at(-1)).toBe("1");
      await started.route.stop();
    }));

  it("answers 502 to a tunnel the forwarder closes before a byte, and checks the processes at once", () =>
    withTempDir(async (tmp) => {
      const silent = createServer((socket) => socket.end());
      await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", () => resolve()));
      try {
        const address = silent.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;
        const state = { dead: "" };
        const { started, boxes, proxyEvents } = await route(
          tmp,
          setup(new ManualClock(), { safeChainPort: port, boxes: { exec: processExecs(state) } }),
        );
        if (!started.ok) throw new Error(started.reason);
        expect(deadChecks(boxes)).toHaveLength(0);
        expect(await connectLine(started.route.port, "registry.npmjs.org:443")).toBe(
          "HTTP/1.1 502 Bad Gateway",
        );
        expect(proxyEvents.at(-1)).toEqual({
          kind: "refused",
          target: "registry.npmjs.org:443",
          reason: "the Safe-Chain box did not answer",
        });
        await until(() => deadChecks(boxes).length === 1, "the check started");
        await started.route.stop();
      } finally {
        silent.close();
      }
    }));

  it("makes an install wait for the restart, and fail at once with its reason when it fails", () =>
    withTempDir(async (tmp) => {
      const state = { dead: "" };
      const { started, boxes, routeEvents } = await route(
        tmp,
        setup(new ManualClock(), { boxes: { exec: processExecs(state) } }),
      );
      if (!started.ok) throw new Error(started.reason);
      const scripts = scriptRestarts(boxes);
      expect(await started.route.ready?.()).toBeNull();
      state.dead = "pypi\n";
      const waiting = started.route.ready?.();
      await until(() => scripts.length === 1, "the restart script ran");
      scripts[0]?.say(PREPARED);
      await until(() => touched(boxes).length === 1, "the go file was made");
      scripts[0]?.say(READY);
      expect(await waiting).toBeNull();
      state.dead = "npm\n";
      const failing = started.route.ready?.();
      await until(() => scripts.length === 2, "the second restart script ran");
      scripts[1]?.end(7);
      const reason = await failing;
      expect(reason).toContain("generation 2");
      expect(routeEvents.map((e) => e.kind)).toContain("safeChainEnded");
      // Fails at once from then on.
      const before = boxes.execs.length;
      expect(await started.route.ready?.()).toBe(reason);
      expect(boxes.execs).toHaveLength(before);
    }));

  it.skipIf(process.platform !== "linux")(
    "names the ecosystems whose pid file names no live process (the box's own script)",
    () =>
      withTempDir(async (tmp) => {
        const pids = join(tmp, "pid");
        mkdirSync(pids, { recursive: true });
        const gone = Bun.spawn(["true"]);
        await gone.exited;
        const alive = Bun.spawn(["sleep", "30"]);
        try {
          writeFileSync(join(pids, "npm.3"), `${gone.pid}\n`);
          writeFileSync(join(pids, "pypi.3"), `${alive.pid}\n`);
          const run = (generation: string) =>
            Bun.spawnSync([
              "sh",
              "-c",
              SAFE_CHAIN_DEAD_PROCESSES.replace(SAFE_CHAIN_RUN_DIR, tmp),
              "sh",
              generation,
            ]).stdout.toString();
          expect(run("3")).toBe("npm\n");
          // No pid file of that generation: both are named.
          expect(run("4")).toBe("npm\npypi\n");
        } finally {
          alive.kill();
        }
      }),
  );
});
