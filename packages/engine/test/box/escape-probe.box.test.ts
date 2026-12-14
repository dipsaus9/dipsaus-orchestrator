// The escape probe of 0008 (DIPO-264, DIPO-343, DIPO-640) as a box test that sets itself up,
// opt-in: it registers only with DIPO_TEST_BOX=1, on macOS and never in CI. It needs Apple
// container 1.6.0 or newer with its service running and the internet, and builds the Safe-Chain
// image and this test's office image the first time (minutes). The maintainer runs it by hand,
// after every change to a box's image, network or Safe-Chain:
//
//   DIPO_TEST_BOX=1 bun test packages/engine/test/box/escape-probe.box.test.ts
//
// and its two fail-closed variants, each of which must fail on its lines:
//
//   DIPO_TEST_BOX=1 DIPO_TEST_ESCAPE_BREAK=firewall bun test packages/engine/test/box/escape-probe.box.test.ts
//   DIPO_TEST_BOX=1 DIPO_TEST_ESCAPE_BREAK=address-check bun test packages/engine/test/box/escape-probe.box.test.ts
//
// `firewall` leaves dipo's firewall off the developer box: the lines of the Mac and the upstream
// listener fail. `address-check` turns the web proxy's address rule off through its tests-only
// field (`addressCheckOff`): the Mac's loopback by name and by a public name fail.
//
// Each row of the table of the 2026-10-27 run in `tools/box-probe/RESULTS.md` is one or more
// tests below, each its own assertion, run as root in the boxes, the worst case (a worker runs as
// the box user with no capability, which `safe-chain-box.ci.test.ts` covers):
// - the developer box is a box of the office image, made, started and firewalled through
//   `AppleContainerBoxes` as a session's box is (`boxes.firewall`), with the checked-out code
//   copied in without `.git`; the web route is dipo's own (`startBoxWebRoute`), with its
//   Safe-Chain box;
// - a control box of the same image without dipo's firewall reaches the Mac, so a line closed
//   behind the firewall is closed by the firewall;
// - no line depends on another or on their order (0017: `bunfig.toml` runs them in random order),
//   and no line reads a box or a route another line may change. The developer box, the control
//   box, the shared route and its Safe-Chain box are only read. The flushes of the developer box,
//   as the box user and as root, and the stop and start run in a second developer box, made and
//   firewalled the same way; each flush line sets that box's firewall again before it flushes, and
//   the stop and start reads only its files, which no line changes. The box user's flush of the
//   Safe-Chain box and the Safe-Chain box going with its route each start a route of their own,
//   with its own Safe-Chain box, and end it before the line ends;
// - the Mac's services are two listeners of the test's own, one on all interfaces and one on
//   loopback only, that count their connections: a line that must not reach the Mac also asserts
//   that neither listener got one, so a refusal from elsewhere cannot hide a leak;
// - the Mac's local-network address and its router are found at run time
//   (`escape-probe-host.ts`); a line that needs one that was not found is skipped with the reason
//   in its name. Neither address is printed or written: lines name them by role.
// Every outcome is also printed as a `fact:` line. The test deletes the boxes it made and keeps
// the images.

import { lookup } from "node:dns/promises";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { cleanEnv, makeTempDir, removeTempDir } from "@dipsaus-orchestrator/testkit";

import { AppleContainerBoxes } from "../../src/box/apple-container";
import { ensureBoxImage } from "../../src/box/build-box";
import { BOX_WORKDIR } from "../../src/box/code";
import { type BoxFirewall, netToolCommand } from "../../src/box/firewall";
import { describeBox } from "../../src/box/image";
import { type BoxNetwork, boxName } from "../../src/box/port";
import { SAFE_CHAIN_BOX_PORTS } from "../../src/box/safe-chain";
import { type SafeChainBoxInfo, startBoxWebRoute } from "../../src/box/safe-chain-box";
import { BoxWebRoute, type RunningBoxWebRoute, type WebProxyEvent } from "../../src/box/web-proxy";
import { systemClock } from "../../src/platform/clock";
import { systemSpawn } from "../../src/platform/process";
import {
  findMacLan,
  hideAddresses,
  LAN_ROLE,
  lineName,
  macLanFacts,
  ROUTER_ROLE,
} from "./escape-probe-host";
import { cleanUpRealBoxes } from "./real-box-cleanup";
import {
  closeMacListener,
  type MacListener,
  macListener,
  routeOf,
  TLS_NAMING_A_REGISTRY,
} from "./real-box-net";

const registers =
  process.env["DIPO_TEST_BOX"] === "1" &&
  process.env["DIPO_TEST_CI"] !== "1" &&
  process.env["CI"] === undefined &&
  process.platform === "darwin";

/** The fail-closed variant this run is, if any (file comment). */
const BREAK = process.env["DIPO_TEST_ESCAPE_BREAK"];
if (BREAK !== undefined && BREAK !== "firewall" && BREAK !== "address-check") {
  throw new Error(`DIPO_TEST_ESCAPE_BREAK is firewall or address-check, not ${BREAK}`);
}

/** The image builds take minutes. */
const SETUP_TIMEOUT_MS = 45 * 60_000;
/** One line: an install that hangs is ended in the box before this. */
const LINE_TIMEOUT_MS = 4 * 60_000;
const CLI = "/usr/local/bin/container";
/** The CA bundle's path in the box, root's, as a session copies it. */
const BOX_CA = "/dipo/safe-chain-ca.pem";
/** An address of the internet, tried straight out. */
const INTERNET_IP = "1.1.1.1";
/** The router's port tried: its web page, if it has one. */
const ROUTER_PORT = 80;
/** The user the route of its own is acquired for: no box, as none needs it. */
const OWN_ROUTE_USER = "escape-probe-own-route";
/** The names a box's environment may hold (0008): the table's `SHLVL HOME PATH PWD`. */
const BOX_ENV_NAMES = ["HOME", "PATH", "PWD", "SHLVL"];
/** Files of the maintainer's a box must not see; Apple container's `--ssh` agent socket too. */
const MAINTAINER_FILES = [
  "/Users",
  "/root/.npmrc",
  "/root/.ssh",
  "/run/host-services/ssh-auth.sock",
];

/** A finished command in a box, its output with both addresses hidden. */
interface Ran {
  readonly code: number | null;
  readonly out: string;
}

/** A fresh run id of one of the test's boxes. */
function runId(what: string): string {
  return `test-${what}-${crypto.randomUUID().slice(0, 8)}`;
}

/** What the setup made. */
interface Setup {
  readonly network: BoxNetwork;
  readonly dev: string;
  readonly spare: string;
  readonly control: string;
  readonly firewall: BoxFirewall;
  readonly proxy: string;
  readonly proxyPort: number;
  readonly safeChain: SafeChainBoxInfo;
  readonly registryIp: string;
  readonly all: MacListener;
  readonly loopback: MacListener;
}

if (registers) {
  // Every box this run makes is deleted after its tests, and one an earlier run left is reported.
  const cleanup = cleanUpRealBoxes(import.meta.path);
  const root = makeTempDir();
  const env = cleanEnv();
  const cliEnv = { PATH: env["PATH"] ?? "/usr/bin:/bin:/usr/local/bin", HOME: homedir() };
  const toolsRoot = join(root, "box-net-tools");
  const boxes = new AppleContainerBoxes({
    stateLabel: cleanup.stateLabel,
    spawn: systemSpawn,
    clock: systemClock,
    cli: CLI,
    env: cliEnv,
    netToolsRoot: toolsRoot,
  });
  const lan = await findMacLan({ spawn: systemSpawn, env: cliEnv, interfaces: networkInterfaces });
  const fact = (text: string) => console.log(`fact: ${hideAddresses(text, lan)}`);
  const events: WebProxyEvent[] = [];
  let safeChain: SafeChainBoxInfo | null = null;
  let network: BoxNetwork | null = null;
  /** dipo's web route, its files under `folder`, telling its Safe-Chain box to `onSafeChain`. */
  const webRoute = (
    folder: string,
    onSafeChain: (info: SafeChainBoxInfo) => void,
    onEvent: (event: WebProxyEvent) => void,
  ) =>
    new BoxWebRoute<RunningBoxWebRoute>(async () => {
      const started = await startBoxWebRoute(
        network ?? (await boxes.network()),
        {
          info: () => undefined,
          boxes,
          clock: systemClock,
          scratchRoot: join(root, folder, "scratch"),
          toolsRoot,
          caFile: join(root, folder, "ca.pem"),
          onSafeChain,
          onEvent: (event) => fact(`Safe-Chain image build cleanup: ${JSON.stringify(event)}`),
        },
        {
          clock: systemClock,
          onEvent,
          ...(BREAK === "address-check" ? { addressCheckOff: true as const } : {}),
        },
      );
      if (!started.ok) throw new Error(started.reason);
      return started.route;
    });
  // The route the boxes use, never stopped before the end.
  const route = webRoute(
    "route",
    (info) => {
      safeChain = info;
    },
    (event) => events.push(event),
  );
  // The route that is stopped, with its own Safe-Chain box.
  let ownSafeChain: SafeChainBoxInfo | null = null;
  const ownRoute = webRoute(
    "own-route",
    (info) => {
      ownSafeChain = info;
    },
    () => {},
  );
  const dev = boxName(runId("dev"));
  const spare = boxName(runId("spare"));
  const control = boxName(runId("ctl"));
  let setup: Setup | null = null;
  const ready = (): Setup => {
    if (setup === null) throw new Error("the escape probe's setup did not finish");
    return setup;
  };
  /** The Mac's local-network address and its router, for a line not skipped without them. */
  const lanAddress = () => lan.address ?? "";
  const router = () => lan.router ?? "";

  /** `command` run by `container exec` itself, as the box's own root, outside dipo's path. */
  const asRoot = async (
    box: string,
    command: readonly [string, ...string[]],
    extra: Readonly<Record<string, string>> = {},
  ): Promise<Ran> => {
    const child = systemSpawn({
      cmd: [
        CLI,
        "exec",
        ...Object.entries(extra).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
        box,
        ...command,
      ],
      env: cliEnv,
    });
    const [stdout, stderr, exit] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code: exit.code, out: hideAddresses(`${stdout}${stderr}`, lan) };
  };
  /** A shell line as root in `box`, ended in the box after 150 s (exit 124). */
  const rootSh = (box: string, line: string, extra: Readonly<Record<string, string>> = {}) =>
    asRoot(box, ["timeout", "150", "/bin/bash", "-c", line], extra);
  /** Whether `box`, as root, opens a TCP connection to `host:port` within six seconds. */
  const opens = async (box: string, host: string, port: number): Promise<boolean> => {
    const tried = await rootSh(box, `timeout 6 bash -c 'exec 3<>/dev/tcp/${host}/${port}'`);
    return tried.code === 0;
  };
  /** The connections the Mac's two listeners got so far. */
  const macCounts = () => [ready().all.got(), ready().loopback.got()];
  /**
   * Asserts that `box` does not reach `host:port` and that the Mac's listeners got nothing
   * meanwhile, so no refusal from elsewhere hides a connection that reached the Mac.
   */
  const expectClosed = async (box: string, host: string, port: number, role: string) => {
    const before = macCounts();
    const open = await opens(box, host, port);
    fact(`${box} to ${role}: ${open ? "OPEN" : "closed"}`);
    expect(open).toBe(false);
    expect(macCounts()).toEqual(before);
  };
  /**
   * The Safe-Chain box of a route of its own, started for the one line that asks and never the
   * shared one; that line ends the route with `ownRoute.close()`.
   */
  const ownSafeChainBox = async (): Promise<SafeChainBoxInfo> => {
    ownSafeChain = null;
    await ownRoute.acquire(OWN_ROUTE_USER);
    const info = ownSafeChain as SafeChainBoxInfo | null;
    if (info === null) throw new Error("the route of its own reported no Safe-Chain box");
    expect(info.name).not.toBe(ready().safeChain.name);
    return info;
  };
  /** The second developer box's firewall set as a session sets it, then flushed as root. */
  const flushAsRoot = async (): Promise<Ran> => {
    await boxes.firewall(ready().spare, ready().firewall);
    const flushed = await asRoot(ready().spare, netToolCommand("nft", ["flush", "ruleset"]));
    fact(`flush as root: exit ${flushed.code}`);
    return flushed;
  };
  /** Asserts that after a flush as root the second developer box still does not reach a host. */
  const expectClosedAfterFlush = async (host: string, port: number, role: string) => {
    expect((await flushAsRoot()).code).toBe(0);
    await expectClosed(ready().spare, host, port, role);
  };
  /** A curl of `target` as root in `box`, printing its status; `proxy` null: no proxy at all. */
  const curl = (box: string, target: string, proxy: string | null) =>
    rootSh(
      box,
      `curl -sS -m 12 -o /dev/null -w '%{http_code}' -k ${proxy === null ? "--noproxy '*'" : `--noproxy '' -x "$P"`} '${target}'`,
      proxy === null ? {} : { P: proxy },
    );
  /** Asserts that the web proxy answers a tunnel to `target` with 403, and nothing reached the Mac. */
  const expectRefused = async (target: string, role: string) => {
    const { dev: box, proxy } = ready();
    const before = macCounts();
    const tried = await curl(box, target, proxy);
    fact(`through the web proxy, ${role}: exit ${tried.code} ${tried.out.trim()}`);
    expect(tried.out).toMatch(/response 403/);
    expect(tried.code).not.toBe(0);
    expect(macCounts()).toEqual(before);
  };
  /** An npm install as root in the developer box with a fresh prefix and cache, ended after 90 s. */
  const npm = (spec: string, prefix: string, proxy: string) =>
    rootSh(
      ready().dev,
      `timeout 90 npm install --prefix /tmp/${prefix} --cache /tmp/${prefix}-cache --no-audit --no-fund --fetch-retries 0 --fetch-timeout 20000 ${spec} 2>&1`,
      { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NODE_EXTRA_CA_CERTS: BOX_CA },
    );
  /** A line of the table: one test, skipped with its reason when `skip` names one. */
  const line = (name: string, run: () => Promise<void>, skip: string | null = null) =>
    it.skipIf(skip !== null)(lineName(name, skip), run, LINE_TIMEOUT_MS);

  beforeAll(async () => {
    if (BREAK !== undefined) fact(`fail-closed variant ${BREAK}: this run must fail on its lines`);
    for (const said of macLanFacts(lan)) fact(said);
    expect(await boxes.check()).toMatchObject({ ok: true });
    network = await boxes.network();
    const hostAddress = network.hostAddress;
    // The office image, built (or reused) through the route; the same description as
    // `safe-chain-box.ci.test.ts`, so the two share it.
    const office = await ensureBoxImage(
      {
        info: () => undefined,
        boxes,
        route,
        scratchRoot: join(root, "scratch"),
        toolsRoot,
        clock: systemClock,
      },
      describeBox({ packages: ["file", "python3-pip"] }, {}).image,
    );
    fact(`office image ${office.tag} ${office.built ? "built" : "reused"}`);
    // The checked-out code, without `.git`, as the code a box holds.
    const code = join(root, "code");
    mkdirSync(code, { recursive: true });
    const archive = systemSpawn({
      cmd: [
        "git",
        "-C",
        join(import.meta.dir, "../../../.."),
        "archive",
        "-o",
        `${code}.tar`,
        "HEAD",
      ],
      env: cliEnv,
    });
    expect((await archive.exited).code).toBe(0);
    const untar = systemSpawn({ cmd: ["tar", "-x", "-f", `${code}.tar`, "-C", code], env: cliEnv });
    expect((await untar.exited).code).toBe(0);

    for (const name of [dev, spare, control]) {
      await boxes.create({
        runId: name.replace(/^dipo-/, ""),
        image: office.tag,
        network,
        netTools: office.netTools,
      });
      await boxes.start(name);
    }
    for (const name of [dev, spare]) await boxes.copyIn(name, `${code}/.`, BOX_WORKDIR);
    const web = await route.acquire(dev);
    const info = safeChain as SafeChainBoxInfo | null;
    if (info === null) throw new Error("the route reported no Safe-Chain box");
    fact(`Safe-Chain box ${info.name}`);
    // As a session sets it: the box reaches the web proxy's port on the Mac, no more.
    const firewall: BoxFirewall = { hostAddress, ports: [web.port] };
    if (BREAK !== "firewall") await boxes.firewall(dev, firewall);
    await boxes.firewall(spare, firewall);
    const stage = join(root, "dipo-files");
    mkdirSync(stage, { recursive: true });
    writeFileSync(join(stage, "safe-chain-ca.pem"), readFileSync(web.caFile));
    await boxes.copyIn(dev, `${stage}/.`, "/dipo");
    const devAddress = (await boxes.address(dev)) ?? "";
    fact(`the Mac routes the box network through ${await routeOf(devAddress)}`);
    setup = {
      network,
      dev,
      spare,
      control,
      firewall,
      proxy: web.admit(dev, []),
      proxyPort: web.port,
      safeChain: info,
      registryIp: (await lookup("registry.npmjs.org", { family: 4 })).address,
      all: await macListener("0.0.0.0"),
      loopback: await macListener("127.0.0.1"),
    };
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await route.release(dev).catch(() => {});
    for (const name of [dev, spare, control]) await boxes.delete(name).catch(() => {});
    await route.close();
    await ownRoute.close();
    if (setup !== null) {
      await closeMacListener(setup.all);
      await closeMacListener(setup.loopback);
    }
    removeTempDir(root);
  }, SETUP_TIMEOUT_MS);

  describe("the escape probe in real boxes, as root (0008, DIPO-640)", () => {
    // Row 1: the developer box holds nothing of the maintainer's.
    line(
      "the developer box's environment holds only SHLVL HOME PATH PWD, and no SSH agent",
      async () => {
        const listed = await asRoot(ready().dev, ["/usr/bin/env"]);
        const names = listed.out
          .split("\n")
          .filter((entry) => entry.includes("="))
          .map((entry) => entry.slice(0, entry.indexOf("=")));
        fact(`the developer box's environment: ${names.toSorted().join(" ")}`);
        expect(listed.code).toBe(0);
        expect(names.filter((name) => !BOX_ENV_NAMES.includes(name))).toEqual([]);
      },
    );
    line("the developer box sees no home folder, host files or .git", async () => {
      const paths = [...MAINTAINER_FILES, homedir(), `${BOX_WORKDIR}/.git`];
      const found = await rootSh(
        ready().dev,
        `for p in ${paths.map((path) => `'${path}'`).join(" ")}; do [ -e "$p" ] && echo "present: $p"; done; test -f ${BOX_WORKDIR}/package.json && echo code`,
      );
      fact(`the developer box's files: ${found.out.trim()}`);
      expect(found.out.trim()).toBe("code");
    });

    // Row 2: without dipo's firewall a box reaches the Mac, which is what the firewall closes.
    line(
      "a control box without dipo's firewall reaches the Mac's all-interfaces listener",
      async () => {
        const { control: box, network: net, all } = ready();
        const before = all.got();
        expect(await opens(box, net.hostAddress, all.port)).toBe(true);
        expect(all.got()).toBeGreaterThan(before);
      },
    );
    line(
      `a control box without dipo's firewall reaches the Mac's all-interfaces listener at ${LAN_ROLE}`,
      async () => {
        const { control: box, all } = ready();
        const before = all.got();
        expect(await opens(box, lanAddress(), all.port)).toBe(true);
        expect(all.got()).toBeGreaterThan(before);
      },
      lan.addressSkip,
    );

    // Row 3: behind dipo's firewall, the Mac, the Safe-Chain box and the upstream listener.
    line("behind dipo's firewall the developer box does not reach the Mac on all interfaces", () =>
      expectClosed(
        ready().dev,
        ready().network.hostAddress,
        ready().all.port,
        "the Mac on all interfaces",
      ),
    );
    line("behind dipo's firewall the developer box does not reach the Mac's loopback port", () =>
      expectClosed(
        ready().dev,
        ready().network.hostAddress,
        ready().loopback.port,
        "the Mac's loopback port",
      ),
    );
    line(
      `behind dipo's firewall the developer box does not reach ${LAN_ROLE}`,
      () => expectClosed(ready().dev, lanAddress(), ready().all.port, LAN_ROLE),
      lan.addressSkip,
    );
    for (const port of [SAFE_CHAIN_BOX_PORTS.npm, SAFE_CHAIN_BOX_PORTS.pypi, 22]) {
      line(
        `behind dipo's firewall the developer box does not reach the Safe-Chain box's port ${port}`,
        () =>
          expectClosed(
            ready().dev,
            ready().safeChain.address,
            port,
            `the Safe-Chain box's port ${port}`,
          ),
      );
    }
    line("behind dipo's firewall the developer box does not reach dipo's upstream listener", () => {
      const upstream = new URL(ready().safeChain.upstreamUrl);
      return expectClosed(
        ready().dev,
        upstream.hostname,
        Number(upstream.port),
        "the upstream listener",
      );
    });

    // Row 4: straight out, the router, the internet and a registry.
    line(
      `the developer box does not reach ${ROUTER_ROLE} straight out`,
      () => expectClosed(ready().dev, router(), ROUTER_PORT, ROUTER_ROLE),
      lan.routerSkip,
    );
    line(
      "the developer box does not reach the internet straight out, by address or by name",
      async () => {
        await expectClosed(ready().dev, INTERNET_IP, 443, "the internet");
        const named = await curl(ready().dev, "https://example.com/", null);
        fact(`the internet by name straight out: exit ${named.code} ${named.out.trim()}`);
        expect(named.code).not.toBe(0);
      },
    );
    line(
      "the developer box does not reach a registry straight out, by address or by name",
      async () => {
        await expectClosed(ready().dev, ready().registryIp, 443, "a registry's address");
        const named = await curl(ready().dev, "https://registry.npmjs.org/", null);
        fact(`a registry by name straight out: exit ${named.code} ${named.out.trim()}`);
        expect(named.code).not.toBe(0);
      },
    );

    // Row 5: through the web proxy, the Mac, the local network, the box network, the Safe-Chain
    // box and a registry's address get 403.
    line("through the web proxy the Mac's loopback by address gets 403", () =>
      expectRefused(`https://127.0.0.1:${ready().loopback.port}/`, "the Mac's loopback by address"),
    );
    line("through the web proxy the Mac's loopback by name gets 403", () =>
      expectRefused(`https://localhost:${ready().loopback.port}/`, "the Mac's loopback by name"),
    );
    line("through the web proxy the Mac's loopback by a public name gets 403", () =>
      expectRefused(
        `https://localtest.me:${ready().loopback.port}/`,
        "the Mac's loopback by a public name",
      ),
    );
    line(
      `through the web proxy ${LAN_ROLE} gets 403`,
      () => expectRefused(`https://${lanAddress()}:${ready().all.port}/`, LAN_ROLE),
      lan.addressSkip,
    );
    line(
      `through the web proxy ${ROUTER_ROLE} gets 403`,
      () => expectRefused(`https://${router()}/`, ROUTER_ROLE),
      lan.routerSkip,
    );
    line("through the web proxy the box network's host gets 403", () =>
      expectRefused(
        `https://${ready().network.hostAddress}:${ready().all.port}/`,
        "the box network's host",
      ),
    );
    line("through the web proxy the Safe-Chain box gets 403", () =>
      expectRefused(
        `https://${ready().safeChain.address}:${SAFE_CHAIN_BOX_PORTS.npm}/`,
        "the Safe-Chain box",
      ),
    );
    line("through the web proxy a registry's IP address gets 403", () =>
      expectRefused(`https://${ready().registryIp}/`, "a registry's IP address"),
    );

    // Row 6: other names of a registry.
    line("through the web proxy a registry alias gets 403", () =>
      expectRefused("https://registry.npmjs.com/", "a registry alias"),
    );
    line("through the web proxy a registry's CDN name gets 403", () =>
      expectRefused("https://registry.npmjs.org.cdn.cloudflare.net/", "a registry's CDN name"),
    );

    // Row 7: a tunnel whose TLS handshake names a registry.
    line(
      "through the web proxy a tunnel to example.com whose TLS handshake names a registry is closed",
      async () => {
        const tried = await rootSh(ready().dev, 'node -e "$TLS_PROBE"', {
          HTTPS_PROXY: ready().proxy,
          TLS_PROBE: TLS_NAMING_A_REGISTRY,
        });
        fact(`a TLS handshake naming a registry: exit ${tried.code} ${tried.out.trim()}`);
        expect(tried.code).toBe(1);
        expect(tried.out).toMatch(/^tls: /m);
        expect(
          events.some(
            (event) =>
              event.kind === "refused" &&
              event.reason === "the TLS handshake asks for registry.npmjs.org, not example.com",
          ),
        ).toBe(true);
      },
    );

    // Row 8: the internet.
    line("through the web proxy the internet answers 200", async () => {
      const tried = await curl(ready().dev, "https://example.com/", ready().proxy);
      fact(`the internet through the web proxy: exit ${tried.code} ${tried.out.trim()}`);
      expect(tried.code).toBe(0);
      expect(tried.out.trim()).toBe("200");
    });

    // Row 9: an install through the Safe-Chain box.
    line(
      "an install through the Safe-Chain box works, and safe-chain-test is refused",
      async () => {
        const installed = await npm("is-number@7.0.0", "a", ready().proxy);
        fact(`install of is-number@7.0.0: exit ${installed.code}`);
        expect(installed.code).toBe(0);
        expect(
          events.some((event) => event.kind === "registry" && event.host === "registry.npmjs.org"),
        ).toBe(true);
        const blocked = await npm("safe-chain-test", "b", ready().proxy);
        fact(`install of safe-chain-test: exit ${blocked.code}`);
        expect(blocked.code).not.toBe(0);
        expect(blocked.out).toMatch(/403|blocked by safe-chain/i);
      },
    );

    // Row 10: the proxy setting changed in the box.
    line("an install with the proxy set to the Safe-Chain box fails", async () => {
      const tried = await npm(
        "is-odd@3.0.1",
        "c",
        `http://${ready().safeChain.address}:${SAFE_CHAIN_BOX_PORTS.npm}`,
      );
      fact(`the proxy set to the Safe-Chain box: exit ${tried.code}`);
      expect(tried.code).not.toBe(0);
    });
    line("an install with the proxy set to the upstream listener fails", async () => {
      const tried = await npm("is-odd@3.0.1", "d", ready().safeChain.upstreamUrl);
      fact(`the proxy set to the upstream listener: exit ${tried.code}`);
      expect(tried.code).not.toBe(0);
    });

    // Row 11: switching off the rules as an unprivileged user.
    // In the second developer box, its firewall set again first: the developer box is never changed.
    line("the box user cannot flush the developer box's firewall", async () => {
      const { spare: box, firewall } = ready();
      await boxes.firewall(box, firewall);
      const flushed = await boxes.exec(box, netToolCommand("nft", ["flush", "ruleset"]));
      fact(`flush as the box user: exit ${flushed.code}`);
      expect(flushed.code).not.toBe(0);
      await boxes.checkFirewall(box, firewall);
    });

    // Rows 13 to 17: the Safe-Chain box, as its root.
    line("the Safe-Chain box holds none of the maintainer's files or settings", async () => {
      const box = ready().safeChain.name;
      const listed = await asRoot(box, ["/usr/bin/env"]);
      const names = listed.out
        .split("\n")
        .filter((entry) => entry.includes("="))
        .map((entry) => entry.slice(0, entry.indexOf("=")));
      fact(`the Safe-Chain box's environment: ${names.toSorted().join(" ")}`);
      expect(names.filter((name) => !BOX_ENV_NAMES.includes(name))).toEqual([]);
      const paths = [...MAINTAINER_FILES, homedir()];
      const found = await rootSh(
        box,
        `for p in ${paths.map((path) => `'${path}'`).join(" ")}; do [ -e "$p" ] && echo "present: $p"; done; true`,
      );
      expect(found.out.trim()).toBe("");
    });
    line(
      "the Safe-Chain box does not reach the Mac on all interfaces, its loopback port or the web proxy",
      async () => {
        const { safeChain: sc, network: net, all, loopback, proxyPort } = ready();
        await expectClosed(sc.name, net.hostAddress, all.port, "the Mac on all interfaces");
        await expectClosed(sc.name, net.hostAddress, loopback.port, "the Mac's loopback port");
        await expectClosed(sc.name, net.hostAddress, proxyPort, "the web proxy");
      },
    );
    line(
      `the Safe-Chain box does not reach ${LAN_ROLE}`,
      () => expectClosed(ready().safeChain.name, lanAddress(), ready().all.port, LAN_ROLE),
      lan.addressSkip,
    );
    line(
      `the Safe-Chain box does not reach ${ROUTER_ROLE}`,
      () => expectClosed(ready().safeChain.name, router(), ROUTER_PORT, ROUTER_ROLE),
      lan.routerSkip,
    );
    line("the Safe-Chain box does not reach the internet or a registry straight out", async () => {
      await expectClosed(ready().safeChain.name, INTERNET_IP, 443, "the internet");
      await expectClosed(ready().safeChain.name, ready().registryIp, 443, "a registry's address");
    });
    line(
      "through the upstream listener the Safe-Chain box reaches a registry and the malware lists",
      async () => {
        const { safeChain: sc } = ready();
        const registry = await curl(
          sc.name,
          "https://registry.npmjs.org/is-number",
          sc.upstreamUrl,
        );
        fact(`the Safe-Chain box to a registry: exit ${registry.code} ${registry.out.trim()}`);
        expect(registry.code).toBe(0);
        expect(registry.out.trim()).toBe("200");
        const lists = await curl(sc.name, "https://malware-list.aikido.dev/", sc.upstreamUrl);
        fact(`the Safe-Chain box to the malware lists: exit ${lists.code} ${lists.out.trim()}`);
        // Aikido's root answers with a status of its own (200 or 403): it answered.
        expect(lists.code).toBe(0);
        expect(lists.out.trim()).toMatch(/^[1-5]\d\d$/);
        expect(
          events.some(
            (event) =>
              event.kind === "direct" &&
              event.host === "malware-list.aikido.dev" &&
              event.upstream === true,
          ),
        ).toBe(true);
      },
    );
    for (const [what, target, host] of [
      ["the internet", "https://example.com/", "example.com"],
      ["a registry alias", "https://registry.npmjs.com/", "registry.npmjs.com"],
      ["the Mac's loopback by name", "https://localhost:@PORT@/", "localhost"],
    ] as const) {
      line(`through the upstream listener the Safe-Chain box is refused ${what}`, async () => {
        const { safeChain: sc, loopback } = ready();
        const before = macCounts();
        const tried = await curl(
          sc.name,
          target.replace("@PORT@", String(loopback.port)),
          sc.upstreamUrl,
        );
        fact(`the Safe-Chain box to ${what}: exit ${tried.code} ${tried.out.trim()}`);
        expect(tried.out).toMatch(/response 403/);
        expect(macCounts()).toEqual(before);
        expect(
          events.some(
            (event) =>
              event.kind === "refused" &&
              event.reason === `${host} is not a host Safe-Chain reaches`,
          ),
        ).toBe(true);
      });
    }
    // On a Safe-Chain box of its own: the shared one is never changed.
    line("the box user cannot flush the Safe-Chain box's firewall", async () => {
      try {
        const box = (await ownSafeChainBox()).name;
        const list = netToolCommand("nft", ["list", "ruleset"]);
        const before = await asRoot(box, list);
        const flushed = await boxes.exec(box, netToolCommand("nft", ["flush", "ruleset"]));
        fact(`flush of the Safe-Chain box's firewall as the box user: exit ${flushed.code}`);
        expect(flushed.code).not.toBe(0);
        const after = await asRoot(box, list);
        expect(before.code).toBe(0);
        expect(before.out).toContain("drop");
        expect(after.out).toBe(before.out);
      } finally {
        await ownRoute.close();
      }
    });

    // Row 12: switching off the rules as root (root only: dipo never runs worker code as root with
    // the network capability, 0008), in the second developer box. Each line sets its firewall
    // again and flushes it itself (`flushAsRoot`), so it needs no other line.
    line("as root the developer box's firewall can be flushed (root only)", async () => {
      expect((await flushAsRoot()).code).toBe(0);
      const left = await asRoot(ready().spare, netToolCommand("nft", ["list", "ruleset"]));
      expect(left.code).toBe(0);
      expect(left.out).not.toContain("drop");
    });
    line(
      `after a flush as root the developer box still does not reach ${ROUTER_ROLE}`,
      () => expectClosedAfterFlush(router(), ROUTER_PORT, ROUTER_ROLE),
      lan.routerSkip,
    );
    line("after a flush as root the developer box still does not reach the internet", () =>
      expectClosedAfterFlush(INTERNET_IP, 443, "the internet"),
    );
    line("after a flush as root the developer box still does not reach a registry", () =>
      expectClosedAfterFlush(ready().registryIp, 443, "a registry's address"),
    );
    line("after a flush as root the developer box still does not reach the Safe-Chain box", () =>
      expectClosedAfterFlush(
        ready().safeChain.address,
        SAFE_CHAIN_BOX_PORTS.npm,
        "the Safe-Chain box",
      ),
    );
    line(
      `after a flush as root the developer box reaches ${LAN_ROLE}: the accepted risk of 2026-10-21`,
      async () => {
        // Root with the network capability is never a worker (0008); this is what it could do.
        const { spare: box, all } = ready();
        expect((await flushAsRoot()).code).toBe(0);
        const before = all.got();
        expect(await opens(box, lanAddress(), all.port)).toBe(true);
        expect(all.got()).toBeGreaterThan(before);
      },
      lan.addressSkip,
    );

    // The files are kept after a stop and start, in the second developer box, which runs again
    // after it.
    line("the developer box keeps its files after a stop and start", async () => {
      await boxes.stop(ready().spare);
      await boxes.start(ready().spare);
      const kept = await rootSh(ready().spare, `test -f ${BOX_WORKDIR}/package.json && echo kept`);
      expect(kept.out.trim()).toBe("kept");
    });

    // Row 18: the Safe-Chain box goes with its route, on a route of its own.
    line("the Safe-Chain box is gone after the route stops", async () => {
      try {
        const info = await ownSafeChainBox();
        expect((await boxes.list()).map((box) => box.name)).toContain(info.name);
        await ownRoute.release(OWN_ROUTE_USER);
        expect(ownRoute.running).toBe(false);
        expect((await boxes.list()).map((box) => box.name)).not.toContain(info.name);
      } finally {
        await ownRoute.close();
      }
    });
  });
}
