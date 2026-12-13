// The restarts of Safe-Chain's processes in a real Safe-Chain box (DIPO-625), opt-in: it registers
// only with DIPO_TEST_BOX=1, on macOS and never in CI, because it needs Apple container 1.6.0 or
// newer with its service running and the internet, and builds a Safe-Chain image of its own the
// first time (minutes). The maintainer runs it by hand:
//
//   DIPO_TEST_BOX=1 bun test packages/engine/test/box/safe-chain-restart.box.test.ts
//
// The route's restart margin is set so that a restart comes about 20 seconds after the start
// (`restartMarginMs`), where dipo's own is 10 minutes of the leaf's hour.
// - A restart in the same box: the same CA, a fresh leaf for registry.npmjs.org, an install through
//   the route passes, the log holds the lines from before it, and the old generation is stopped.
// - A Safe-Chain process that ended (DIPO-634): the npm process is killed in the real box; within the
//   check interval it runs again in a new generation, its end is logged with the log's tail, and an
//   install through the route passes; a registry tunnel in between is answered 502 or waits.
// - A session that spans a restart reads back the refusal it asked for after it.
// - A tunnel opened before the restart finishes on the old process; tunnels opened all through the
//   restart, switch included, all pass (those during the switch wait for the new forwarder); one
//   after it reaches the new process, with a fresh leaf; the old process stops once its tunnels
//   closed.
// - A restarted generation that dies, or never reports ready, ends the route, fail-closed.
// - With a CA margin of two days (`caMarginMs`) the route restarts nothing and refuses new
//   registry tunnels with the CA reason; no tunnel reaches a registry directly.
// - Another box reaches neither a Safe-Chain process's loopback port nor a forwarder port, before
//   and after a restart.
// Every outcome is also printed as a `fact:` line.

import { lookup } from "node:dns/promises";
import { connect as netConnect, Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { cleanEnv, makeTempDir, removeTempDir } from "@dipsaus-orchestrator/testkit";

import { AppleContainerBoxes } from "../../src/box/apple-container";
import { connectToBox } from "../../src/box/box-connect";
import { BUILD_BOX_RUN_PREFIX, type BoxNetwork, boxName } from "../../src/box/port";
import {
  SAFE_CHAIN_BOX_PORTS,
  SAFE_CHAIN_CA_REFUSAL,
  SAFE_CHAIN_RESTART_MARGIN_MS,
  SAFE_CHAIN_MALWARE_LIST_HOST,
  SAFE_CHAIN_RUN_DIR,
  SAFE_CHAIN_STOP_GENERATION,
  safeChainCaOf,
  safeChainLogFile,
} from "../../src/box/safe-chain";
import {
  markSafeChain,
  proxiedExchange,
  readSafeChain,
  SAFE_CHAIN_CHECK_ALLOWED_URL,
  SAFE_CHAIN_CHECK_BLOCKED_URL,
  type SafeChainBoxInfo,
  type SafeChainRouteDeps,
  startBoxWebRoute,
} from "../../src/box/safe-chain-box";
import type { BoxWebProxyDeps, RunningBoxWebRoute, WebProxyEvent } from "../../src/box/web-proxy";
import { systemClock } from "../../src/platform/clock";
import { systemSpawn } from "../../src/platform/process";
import { cleanUpRealBoxes } from "./real-box-cleanup";

const registers =
  process.env["DIPO_TEST_BOX"] === "1" &&
  process.env["DIPO_TEST_CI"] !== "1" &&
  process.env["CI"] === undefined &&
  process.platform === "darwin";

/** The raw box that keeps the box network's address on the Mac, and that is "another box". */
const KEEP_IMAGE = "docker.io/library/alpine:3.20";
/** This test's own Safe-Chain image: a dipo box image tag no plan of dipo's hashes to. */
const TEST_TAG = `dipo-box:${new Bun.CryptoHasher("sha256").update("DIPO-625 test Safe-Chain image").digest("hex")}`;
const TIMEOUT_MS = 30 * 60_000;
/** A leaf lasts an hour; the restart comes this long after the processes started. */
const RESTART_AFTER_MS = 20_000;
const LEAF_MS = 60 * 60_000;
const RESTART_MARGIN_MS = LEAF_MS - RESTART_AFTER_MS;

function fact(text: string): void {
  console.log(`fact: ${text}`);
}

async function waitFor(check: () => boolean | Promise<boolean>, what: string, ms = 180_000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (await check()) return;
    await Bun.sleep(250);
  }
  throw new Error(`never happened: ${what}`);
}

/** The status of a GET sent down a held tunnel. */
const finish = (secure: TLSSocket, path: string): Promise<number> =>
  new Promise((resolve, reject) => {
    let text = "";
    secure.once("error", reject);
    secure.on("data", (chunk: Buffer) => {
      text += chunk.toString("latin1");
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(text);
      if (status !== null) resolve(Number(status[1]));
    });
    secure.write(`GET ${path} HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n`);
  });

const restarted = (logs: { message: string }[], n: number) =>
  logs.filter((entry) => entry.message.includes("was restarted")).length >= 2 * n;

if (registers) {
  const cleanup = cleanUpRealBoxes(import.meta.path);
  const root = makeTempDir();
  const env = cleanEnv();
  const toolsRoot = join(root, "box-net-tools");
  const boxes = new AppleContainerBoxes({
    stateLabel: cleanup.stateLabel,
    spawn: systemSpawn,
    clock: systemClock,
    env: { PATH: env["PATH"] ?? "/usr/bin:/bin:/usr/local/bin", HOME: homedir() },
    netToolsRoot: toolsRoot,
  });
  const keepRun = `${BUILD_BOX_RUN_PREFIX}${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const keep = boxName(keepRun);
  let network: BoxNetwork | null = null;

  /** A route as dipo starts it, with the restart margins of the test. */
  const start = async (
    deps: Partial<SafeChainRouteDeps> = {},
    proxy: Partial<BoxWebProxyDeps> = {},
  ) => {
    const events: WebProxyEvent[] = [];
    const logs: { message: string; fields: Readonly<Record<string, unknown>> }[] = [];
    const ended: string[] = [];
    let info: SafeChainBoxInfo | null = null;
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    const started = await startBoxWebRoute(
      network as BoxNetwork,
      {
        boxes,
        clock: systemClock,
        scratchRoot: join(root, "scratch"),
        toolsRoot,
        caFile: join(root, "route", "ca.pem"),
        imageTag: TEST_TAG,
        boxId: () => id,
        restartMarginMs: RESTART_MARGIN_MS,
        onSafeChain: (box) => {
          info = box;
        },
        onRoute: (event) => ended.push(event.kind),
        info: (message, fields) => logs.push({ message, fields }),
        warn: (message, fields) => logs.push({ message: `warn: ${message}`, fields }),
        ...deps,
      },
      { clock: systemClock, onEvent: (event) => events.push(event), ...proxy },
    );
    if (!started.ok) throw new Error(started.reason);
    return { route: started.route, events, logs, ended, box: `dipo-safe-chain-${id}`, info };
  };

  /** One GET through the route, with the leaf it saw and, if given, as the box `credentials` names it. */
  const exchange = (
    route: RunningBoxWebRoute,
    ca: string,
    url: string,
    onLeaf?: (leaf: { notBefore: number; notAfter: number } | null) => void,
    credentials?: string,
  ) =>
    proxiedExchange(
      {
        proxy: route,
        hostAddress: (network as BoxNetwork).hostAddress,
        ca,
        url,
        clock: systemClock,
        ...(credentials === undefined ? {} : { credentials }),
      },
      onLeaf,
    );

  /** A TLS connection to registry.npmjs.org through the route, held open: the CA of the route's file. */
  const hold = async (route: RunningBoxWebRoute, ca: string): Promise<TLSSocket> => {
    const raw = connectToBox({
      address: route.host,
      port: route.port,
      hostAddress: (network as BoxNetwork).hostAddress,
    });
    await new Promise<void>((resolve, reject) => {
      raw.once("error", reject);
      raw.once("connect", () =>
        raw.write(
          "CONNECT registry.npmjs.org:443 HTTP/1.1\r\nHost: registry.npmjs.org:443\r\n\r\n",
        ),
      );
      raw.once("data", (chunk) => {
        if (chunk.toString("latin1").startsWith("HTTP/1.1 200")) resolve();
        else reject(new Error(`refused: ${chunk.toString("latin1").split("\r\n")[0]}`));
      });
    });
    return await new Promise<TLSSocket>((resolve, reject) => {
      const secure = tlsConnect({ socket: raw, servername: "registry.npmjs.org", ca });
      secure.once("error", reject);
      secure.once("secureConnect", () => resolve(secure));
    });
  };

  /** Whether a short exec in the Safe-Chain box succeeds. */
  const works = async (box: string, script: string): Promise<boolean> =>
    (await boxes.exec(box, ["sh", "-c", script], { timeoutMs: 15_000 })).code === 0;

  /** Whether the keep box reaches `address:port` (its connection is taken within 3 seconds). */
  const keepReaches = async (address: string, port: number): Promise<boolean> =>
    (
      await boxes.exec(keep, ["sh", "-c", `timeout 3 nc ${address} ${port} < /dev/null`], {
        timeoutMs: 15_000,
      })
    ).code === 0;

  beforeAll(async () => {
    expect(await boxes.check()).toMatchObject({ ok: true });
    network = await boxes.network();
    await boxes.create({ runId: keepRun, image: KEEP_IMAGE, network });
    await boxes.start(keep);
  }, TIMEOUT_MS);

  afterAll(async () => {
    await boxes.delete(keep).catch(() => {});
    await boxes.deleteImage(TEST_TAG).catch(() => {});
    removeTempDir(root);
  }, TIMEOUT_MS);

  describe("the restarts of Safe-Chain's processes on real boxes (DIPO-625)", () => {
    it(
      "restarts in the same box: the same CA, a fresh leaf, the log kept, an install passes",
      async () => {
        const { route, logs, box } = await start();
        try {
          const ca = await Bun.file(route.caFile).text();
          const before = (await boxes.exec(box, ["wc", "-l", safeChainLogFile("npm")])).stdout;
          const leaves: { notBefore: number; notAfter: number }[] = [];
          await exchange(
            route,
            ca,
            SAFE_CHAIN_CHECK_ALLOWED_URL,
            (leaf) => leaf !== null && leaves.push(leaf),
          );
          await waitFor(() => restarted(logs, 1), "the restart");
          const npm = logs.find((entry) => entry.fields["process"] === "npm");
          fact(
            `restart: ${JSON.stringify(npm?.fields)} (margin ${SAFE_CHAIN_RESTART_MARGIN_MS} ms is dipo's own)`,
          );
          // The same CA serves the new leaf, and an install through the route passes.
          expect(safeChainCaOf(await Bun.file(route.caFile).text())).toBe(safeChainCaOf(ca));
          const after: { notBefore: number; notAfter: number }[] = [];
          const status = await exchange(
            route,
            ca,
            SAFE_CHAIN_CHECK_ALLOWED_URL,
            (leaf) => leaf !== null && after.push(leaf),
          );
          expect(status).toBe(200);
          expect(after[0]?.notBefore).toBeGreaterThan(leaves[0]?.notBefore ?? Infinity);
          // The log still holds the lines from before the restart.
          const lines = Number(
            (await boxes.exec(box, ["wc", "-l", safeChainLogFile("npm")])).stdout
              .trim()
              .split(" ")[0],
          );
          expect(lines).toBeGreaterThan(Number(before.trim().split(" ")[0]));
          expect(await works(box, `grep -q is-number ${safeChainLogFile("npm")}`)).toBe(true);
          // The old generation was stopped once no tunnel was open to it.
          await waitFor(
            async () => !(await works(box, `kill -0 "$(cat ${SAFE_CHAIN_RUN_DIR}/pid/npm.0)"`)),
            "the old generation stopped",
            60_000,
          );
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );

    it(
      "starts the npm process again when it ended, and an install through the route passes (DIPO-634)",
      async () => {
        const { route, logs, box, ended } = await start({
          restartMarginMs: SAFE_CHAIN_RESTART_MARGIN_MS,
          checkIntervalMs: 2_000,
        });
        try {
          const ca = await Bun.file(route.caFile).text();
          expect(await exchange(route, ca, SAFE_CHAIN_CHECK_ALLOWED_URL)).toBe(200);
          expect(await route.ready?.()).toBeNull();
          // Its process ends, as the one of the field test did; its forwarder stays.
          expect(await works(box, `kill -9 "$(cat ${SAFE_CHAIN_RUN_DIR}/pid/npm.0)"`)).toBe(true);
          await waitFor(() => restarted(logs, 1), "the process was started again", 120_000);
          const warned = logs.filter((entry) => entry.message.includes("ended in its box"));
          fact(`ended: ${JSON.stringify(warned.map((entry) => entry.fields))}`);
          expect(warned).toHaveLength(1);
          expect(ended).toContain("safeChainProcessEnded");
          expect(await exchange(route, ca, SAFE_CHAIN_CHECK_ALLOWED_URL)).toBe(200);
          expect(await exchange(route, ca, SAFE_CHAIN_CHECK_BLOCKED_URL)).toBe(403);
          expect(await route.ready?.()).toBeNull();
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );

    it(
      "reads back a refusal asked for by a session that spans a restart",
      async () => {
        const { route, logs, box } = await start();
        try {
          const ca = await Bun.file(route.caFile).text();
          const token = new URL(route.admit("box-a", [])).password;
          const mark = await markSafeChain(boxes, box, systemClock);
          await waitFor(() => restarted(logs, 1), "the restart");
          const refused = await exchange(
            route,
            ca,
            SAFE_CHAIN_CHECK_BLOCKED_URL,
            undefined,
            `dipo-box:${token}`,
          );
          expect(refused).toBe(403);
          const found = await readSafeChain(boxes, box, mark, {
            clock: systemClock,
            client: "box-a",
            tunnels: route.tunnels,
          });
          fact(`refusals read back: ${JSON.stringify(found)}`);
          expect(found.refusals.map((refusal) => refusal.ecosystem)).toContain("npm");
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );

    it(
      "serves a tunnel opened before the restart on the old process, the ones during it, and the next on the new",
      async () => {
        const { route, logs, box } = await start();
        try {
          const ca = await Bun.file(route.caFile).text();
          const old = await hold(route, ca);
          const oldFrom = Date.parse(old.getPeerCertificate().valid_from);
          // Tunnels all through the restart, the switch included: none fails, none is direct.
          const outcomes: string[] = [];
          while (!restarted(logs, 1)) {
            outcomes.push(
              await exchange(route, ca, SAFE_CHAIN_CHECK_ALLOWED_URL).then(
                String,
                (e: Error) => e.message,
              ),
            );
            await Bun.sleep(100);
          }
          fact(
            `tunnels during the restart: ${outcomes.length}, not 200: ${outcomes.filter((o) => o !== "200").length}`,
          );
          expect(outcomes.filter((outcome) => outcome !== "200")).toEqual([]);
          // The open tunnel finishes on the old process, which is still there.
          expect(await works(box, `kill -0 "$(cat ${SAFE_CHAIN_RUN_DIR}/pid/npm.0)"`)).toBe(true);
          expect(await finish(old, "/is-number/-/is-number-7.0.0.tgz")).toBe(200);
          old.destroy();
          // A tunnel now reaches the new process: its leaf is fresh.
          const leaves: { notBefore: number; notAfter: number }[] = [];
          expect(
            await exchange(
              route,
              ca,
              SAFE_CHAIN_CHECK_ALLOWED_URL,
              (leaf) => leaf !== null && leaves.push(leaf),
            ),
          ).toBe(200);
          expect(leaves[0]?.notBefore).toBeGreaterThan(oldFrom);
          await waitFor(
            async () => !(await works(box, `kill -0 "$(cat ${SAFE_CHAIN_RUN_DIR}/pid/npm.0)"`)),
            "the old generation stopped once its tunnels closed",
            60_000,
          );
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );

    it(
      "ends the route, fail-closed, when a restarted generation dies",
      async () => {
        const { route, logs, ended, box, events } = await start();
        await waitFor(() => restarted(logs, 1), "the restart");
        // Every process and forwarder of the generation: its exec then ends.
        await boxes.exec(box, ["sh", "-c", SAFE_CHAIN_STOP_GENERATION, "sh", "1"]);
        await boxes.exec(box, [
          "sh",
          "-c",
          `for f in ${SAFE_CHAIN_RUN_DIR}/pid/*.socat; do kill "$(cat "$f")"; done`,
        ]);
        await waitFor(() => ended.length === 1, "the route ended");
        fact(`ended: ${ended.join(", ")}`);
        expect(ended).toEqual(["safeChainEnded"]);
        const ca = await Bun.file(route.caFile).text();
        expect(
          await exchange(route, ca, SAFE_CHAIN_CHECK_ALLOWED_URL).catch((e: Error) => e.message),
        ).toContain("503");
        expect(
          events.filter((e) => e.kind === "direct" && !e.upstream && e.host.endsWith("npmjs.org")),
        ).toEqual([]);
        await route.stop();
      },
      TIMEOUT_MS,
    );

    it(
      "ends the route, fail-closed, when a restarted generation never reports ready",
      async () => {
        const listed = new Set(
          (await lookup(SAFE_CHAIN_MALWARE_LIST_HOST, { all: true })).map((entry) => entry.address),
        );
        let block = false;
        const { route, ended, events } = await start(
          // The restart's script then gives up loading after 40 s.
          { readyTimeoutMs: 60_000 },
          {
            connectBox: (options) => netConnect(options),
            connect: (address, port) =>
              block && listed.has(address) ? new Socket() : netConnect({ host: address, port }),
          },
        );
        block = true;
        await waitFor(() => ended.length === 1, "the route ended", 300_000);
        fact(`ended after a restart that could not load its list: ${ended.join(", ")}`);
        expect(ended).toEqual(["safeChainEnded"]);
        expect(
          events.filter((e) => e.kind === "direct" && !e.upstream && e.host.endsWith("npmjs.org")),
        ).toEqual([]);
        await route.stop();
      },
      TIMEOUT_MS,
    );

    it(
      "restarts nothing near the CA's expiry and refuses new registry tunnels with the CA reason",
      async () => {
        const { route, logs, events, box } = await start({
          caMarginMs: 2 * 24 * 60 * 60_000,
        });
        try {
          await waitFor(
            () => logs.some((entry) => entry.message.includes("CA is about to expire")),
            "the CA warning",
          );
          expect(restarted(logs, 1)).toBe(false);
          const ca = await Bun.file(route.caFile).text();
          const answer = await exchange(route, ca, SAFE_CHAIN_CHECK_ALLOWED_URL).catch(
            (e: Error) => e.message,
          );
          fact(`a tunnel near the CA's expiry: ${String(answer)}`);
          expect(String(answer)).toContain("503");
          expect(events.at(-1)).toMatchObject({ kind: "refused", reason: SAFE_CHAIN_CA_REFUSAL });
          // Nothing reached a registry any other way, and the old process still stands.
          expect(
            events.filter(
              (e) =>
                e.kind === "direct" &&
                !e.upstream &&
                (e.host.endsWith("npmjs.org") || e.host.endsWith("pypi.org")),
            ),
          ).toEqual([]);
          expect(await works(box, `kill -0 "$(cat ${SAFE_CHAIN_RUN_DIR}/pid/npm.0)"`)).toBe(true);
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );

    it(
      "keeps another box from a process's port and a forwarder's port, before and after a restart",
      async () => {
        const { route, logs, info } = await start();
        try {
          const address = (info as SafeChainBoxInfo | null)?.address ?? "";
          const reach = async () => {
            const ports = Object.values(SAFE_CHAIN_BOX_PORTS);
            const loopback = logs
              .flatMap((entry) => [entry.fields["oldPort"], entry.fields["newPort"]])
              .filter((port): port is number => typeof port === "number");
            const results = await Promise.all(
              [...ports, ...loopback].map((port) => keepReaches(address, port)),
            );
            return results;
          };
          expect((await reach()).every((reached) => !reached)).toBe(true);
          await waitFor(() => restarted(logs, 1), "the restart");
          const after = await reach();
          fact(`another box reaches: ${JSON.stringify(after)} (every entry false)`);
          expect(after.every((reached) => !reached)).toBe(true);
        } finally {
          await route.stop();
        }
      },
      TIMEOUT_MS,
    );
  });
}
