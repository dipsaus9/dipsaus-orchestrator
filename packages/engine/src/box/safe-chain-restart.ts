// The restarts of dipo's Safe-Chain processes in their box (DIPO-625; 0008). Safe-Chain makes each
// host's leaf certificate for one hour, when the host is first asked for, and keeps it for the life
// of its process; its CA lasts 24 hours and is made anew, silently, when one hour or less of it is
// left. dipo's web route lives as long as any box uses it, so its processes are replaced before
// their leaves expire, in the same box, with the same CA:
//
// 1. After the leaf lifetime the start check read, less a margin, counted from the start of the
//    processes now serving (a generation), the restart script (`safeChainRestartScript`) starts a
//    new generation beside them. It keeps the run folder, so the CA and the logs survive, and
//    prints `prepared` once both new processes have loaded their malware lists.
// 2. dipo checks the new bundle's Safe-Chain CA is the one the boxes copied (a different one would
//    break every box that runs), then tells the script to switch: it stops the old forwarders'
//    listening parents (their forked tunnels stay on the old process) and binds new forwarders to
//    the new processes on the same ports, so the Safe-Chain box's firewall does not change. While
//    it switches, `switching` is set and a registry tunnel waits for it (`web-proxy.ts`).
// 3. The old generation stops once no tunnel to it is open, and at the latest when its leaf expires.
//
// A process that ended (DIPO-634): every `SAFE_CHAIN_CHECK_INTERVAL_MS`, when a registry tunnel was
// closed with no byte, and before a box's install (`check`), each process of the current generation
// is looked for in the box. A missing one starts a new generation through the same restart, with one
// warn line and one notice that name it and its log's tail; registry tunnels wait for it as for a
// switch, and the install waits for it or fails at once with the route's end.
//
// Fail-closed: a restart whose process dies, never reports ready, or makes another CA ends the route
// as a Safe-Chain that ended does (`onEnded`): no tunnel goes to the box from then on.
//
// The CA is never renewed under running boxes, which copied its bundle when they acquired the route
// and read it only at start. Once a restart would find one hour of it left, plus the margin, no
// restart is made and the route refuses new registry tunnels with `SAFE_CHAIN_CA_REFUSAL`, until
// the last box releases it: it then stops, and the next box starts a route with a new CA.

import {
  caAllowsRestart,
  isCertificateBundle,
  leafLifetimeMs,
  type LeafValidity,
  restartDelayMs,
  SAFE_CHAIN_CA_REFUSAL,
  SAFE_CHAIN_CHECK_INTERVAL_MS,
  SAFE_CHAIN_DEAD_PROCESSES,
  SAFE_CHAIN_ECOSYSTEMS,
  SAFE_CHAIN_LOAD_SECONDS_ENV,
  SAFE_CHAIN_RESTART_MARGIN_MS,
  SAFE_CHAIN_RESTART_SCRIPT,
  SAFE_CHAIN_STOP_GENERATION,
  SAFE_CHAIN_SWITCH_TIMEOUT_MS,
  SAFE_CHAIN_TMP_DIR,
  safeChainCaExpiry,
  safeChainCaOf,
  safeChainGoFile,
  safeChainLogFile,
} from "./safe-chain";
import { cleanDoorText } from "./door";
import type { BoxLog, BoxPort, BoxProcess } from "./port";
import type { RegistryTunnels } from "./web-proxy";
import type { Clock, TimerHandle } from "@dipsaus-orchestrator/contract";
import type { SafeChainEcosystem } from "../prompts/safe-chain";

/** How often an old generation is checked for open tunnels. */
export const SAFE_CHAIN_RETIRE_POLL_MS = 5_000;
/** How many lines of a process's log a notice of its end shows, and how many characters. */
const LOG_TAIL_LINES = 10;
const LOG_TAIL_CHARS = 1_000;
/** How long one short command of a restart may take in the box. */
const COMMAND_TIMEOUT_MS = 10_000;

/** The loopback port each Safe-Chain process of a generation reported, when its script said. */
export type GenerationPorts = Readonly<Partial<Record<SafeChainEcosystem, number>>>;

/** One generation: the exec that runs its processes and when it started. */
export interface Generation {
  readonly n: number;
  readonly process: BoxProcess;
  /** The Mac's time its script started, in ms. */
  readonly spawnedAt: number;
  readonly ports: GenerationPorts;
}

export interface RestartDeps {
  readonly boxes: Pick<BoxPort, "exec" | "execLive">;
  readonly clock: Clock;
  /** The Safe-Chain box. */
  readonly box: string;
  /** dipo's upstream listener, the proxy of Safe-Chain's own traffic. */
  readonly upstreamUrl: string;
  /** The web route's registry tunnels, to see which generation serves an open one. */
  readonly tunnels: Pick<RegistryTunnels, "openIn">;
  /** How long a restarted generation may take to report ready. */
  readonly readyTimeoutMs: number;
  /** The seconds the script may take to load the malware lists. */
  readonly loadSeconds: number;
  /** Overrides `SAFE_CHAIN_RESTART_MARGIN_MS`. Tests only. */
  readonly restartMarginMs?: number;
  /** Overrides the margin the CA must keep beyond one hour (`SAFE_CHAIN_RESTART_MARGIN_MS`). Tests only. */
  readonly caMarginMs?: number;
  readonly info: BoxLog;
  readonly warn: BoxLog;
  /** What a restart's script wrote on stderr or stdout beyond its lines, for the failure's detail. */
  readonly keep?: (text: string) => void;
  /** Overrides `SAFE_CHAIN_CHECK_INTERVAL_MS`. Tests only. */
  readonly checkIntervalMs?: number;
  /** A Safe-Chain process of the route ended and is started again (DIPO-634), with its log's tail. */
  readonly onProcessEnded?: (ended: {
    readonly ecosystem: SafeChainEcosystem;
    readonly generation: number;
    readonly logTail: string;
  }) => void;
  /** The route's end: a process died, was never ready, or made another CA. Called once. */
  readonly onEnded: (code: number | null, reason: string) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function within<T>(clock: Clock, ms: number, work: Promise<T>, label: string): Promise<T> {
  return new Promise((resolveWork, reject) => {
    const timer = clock.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    work.then(
      (value) => {
        clock.clearTimeout(timer);
        resolveWork(value);
      },
      (error: unknown) => {
        clock.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The JSON object lines of a script's stdout, one `next` at a time; null once the stream ends. */
export class JsonLines {
  readonly #read: () => Promise<{ done: boolean; value?: Uint8Array | undefined }>;
  readonly #decoder = new TextDecoder();
  readonly #into: ((text: string) => void) | undefined;
  #buffer = "";

  constructor(stream: ReadableStream<Uint8Array>, into?: (text: string) => void) {
    const reader = stream.getReader();
    this.#read = () => reader.read();
    this.#into = into;
  }

  async next(): Promise<Record<string, unknown> | null> {
    for (;;) {
      const at = this.#buffer.indexOf("\n");
      if (at >= 0) {
        const line = this.#buffer.slice(0, at).trim();
        this.#buffer = this.#buffer.slice(at + 1);
        try {
          const parsed: unknown = JSON.parse(line);
          if (typeof parsed === "object" && parsed !== null) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          // Not a line of the protocol.
        }
        continue;
      }
      const { done, value } = await this.#read();
      if (done || value === undefined) return null;
      const text = this.#decoder.decode(value, { stream: true });
      this.#into?.(text);
      this.#buffer += text;
    }
  }

  /** Reads and drops the rest, so the box's process never blocks on a full pipe. */
  drain(): void {
    void (async () => {
      try {
        while ((await this.next()) !== null) {
          // Dropped.
        }
      } catch {
        // The stream is gone.
      }
    })();
  }
}

/** The ports a script's line names, for each ecosystem it names one. */
export function portsOfLine(line: Record<string, unknown> | null): GenerationPorts {
  const ports: Partial<Record<SafeChainEcosystem, number>> = {};
  for (const ecosystem of SAFE_CHAIN_ECOSYSTEMS) {
    const port = line?.[ecosystem];
    if (typeof port === "number" && Number.isSafeInteger(port)) ports[ecosystem] = port;
  }
  return ports;
}

/**
 * The restarts of a started route's Safe-Chain processes. `adopt` the first generation (the start
 * script's), `begin` once the start check read the leaf, `stop` when the route stops.
 */
export class SafeChainRestarts {
  readonly #deps: RestartDeps;
  #current: Generation | null = null;
  #pending: Generation | null = null;
  #retired = new Set<number>();
  #timers = new Set<TimerHandle>();
  #switching: Promise<void> | null = null;
  #recovering: Promise<void> | null = null;
  #restarting: Promise<void> | null = null;
  #checking: Promise<string | null> | null = null;
  #restartTimer: TimerHandle | null = null;
  #endReason: string | null = null;
  #begun = false;
  #refusal: string | null = null;
  #lifetime = 0;
  #caExpiry = 0;
  #ca = "";
  #stopped = false;
  #ended = false;

  constructor(deps: RestartDeps) {
    this.#deps = deps;
  }

  /** The generation of the processes the forwarders lead to. */
  get generation(): number {
    return this.#current?.n ?? 0;
  }

  /** Set while the forwarders are switched; settles when they are, or the switch failed. */
  get switching(): Promise<void> | null {
    return this.#recovering ?? this.#switching;
  }

  /** Why registry tunnels are refused now (the CA is about to lapse); null while none is. */
  get refusal(): string | null {
    return this.#refusal;
  }

  /** Watches the first generation: its end, while it is the current one, ends the route. */
  adopt(first: Generation): void {
    this.#current = first;
    this.#watch(first);
  }

  /**
   * Starts the clock of the restarts from the leaf the start check saw and the CA bundle the boxes
   * copy. Returns why they cannot be kept, or null.
   */
  begin(leaf: LeafValidity, bundle: string): string | null {
    const lifetime = leafLifetimeMs(leaf);
    if (lifetime === null) return "the leaf certificate Safe-Chain presented has no lifetime";
    const ca = safeChainCaOf(bundle);
    const expiry = ca === null ? null : safeChainCaExpiry(bundle);
    if (ca === null || expiry === null) return "the CA bundle holds no Safe-Chain CA";
    this.#lifetime = lifetime;
    this.#ca = ca;
    this.#caExpiry = expiry;
    const first = this.#current;
    if (first !== null) this.#schedule(first.spawnedAt);
    this.#begun = true;
    this.#poll();
    return null;
  }

  /**
   * Checks that each Safe-Chain process of the current generation runs (DIPO-634), and starts a new
   * generation through the restart when one ended, with a warn line and a notice that name it and its
   * log's tail. Settles once that restart did, with why Safe-Chain cannot serve now (the route's end,
   * or the CA about to lapse), or null when it can. Never rejects.
   */
  check(): Promise<string | null> {
    this.#checking ??= this.#check().finally(() => {
      this.#checking = null;
    });
    return this.#checking;
  }

  async #check(): Promise<string | null> {
    if (this.#stopped) return "the web route stopped";
    if (this.#ended) return this.#endReason;
    if (!this.#begun) return null;
    if (this.#restarting !== null) {
      await this.#restarting;
      return this.#unavailable();
    }
    const current = this.#current as Generation;
    const dead = await this.#dead(current);
    if (dead.length === 0 || this.#stopped || this.#ended || this.#current !== current) {
      return this.#unavailable();
    }
    const recovering = Promise.withResolvers<void>();
    this.#recovering = recovering.promise;
    try {
      for (const ecosystem of dead) {
        const logTail = await this.#tail(ecosystem);
        this.#deps.warn("a Safe-Chain process ended in its box; starting it again", {
          box: this.#deps.box,
          process: ecosystem,
          generation: current.n,
          logTail,
        });
        this.#deps.onProcessEnded?.({ ecosystem, generation: current.n, logTail });
      }
      await this.#restart();
    } finally {
      this.#recovering = null;
      recovering.resolve();
    }
    return this.#unavailable();
  }

  #unavailable(): string | null {
    if (this.#stopped) return "the web route stopped";
    return this.#endReason ?? this.#refusal;
  }

  /** The ecosystems of `run` whose process is not running; none when the box cannot say. */
  async #dead(run: Generation): Promise<SafeChainEcosystem[]> {
    try {
      const got = await this.#deps.boxes.exec(
        this.#deps.box,
        ["sh", "-c", SAFE_CHAIN_DEAD_PROCESSES, "sh", String(run.n)],
        { timeoutMs: COMMAND_TIMEOUT_MS },
      );
      if (got.code !== 0) return [];
      const named = new Set(got.stdout.split("\n").map((line) => line.trim()));
      return SAFE_CHAIN_ECOSYSTEMS.filter((ecosystem) => named.has(ecosystem));
    } catch {
      // The box's own end is seen through the start script's exec.
      return [];
    }
  }

  /** The last lines of an ecosystem's log, cleaned. */
  async #tail(ecosystem: SafeChainEcosystem): Promise<string> {
    try {
      const got = await this.#deps.boxes.exec(
        this.#deps.box,
        ["tail", "-n", String(LOG_TAIL_LINES), "--", safeChainLogFile(ecosystem)],
        { timeoutMs: COMMAND_TIMEOUT_MS },
      );
      const text = cleanDoorText(got.stdout).trim();
      return text.slice(-LOG_TAIL_CHARS);
    } catch (error) {
      return `its log could not be read: ${messageOf(error)}`;
    }
  }

  #poll(): void {
    const interval = this.#deps.checkIntervalMs ?? SAFE_CHAIN_CHECK_INTERVAL_MS;
    this.#after(interval, () => {
      void this.check().then(() => {
        if (!this.#stopped && !this.#ended) this.#poll();
      });
    });
  }

  /** Ends what is pending; the route stops (its box is deleted with every process in it). */
  stop(): void {
    this.#stopped = true;
    for (const timer of this.#timers) this.#deps.clock.clearTimeout(timer);
    this.#timers.clear();
    this.#pending?.process.kill("SIGKILL");
  }

  #after(ms: number, then: () => void): void {
    const timer = this.#deps.clock.setTimeout(() => {
      this.#timers.delete(timer);
      then();
    }, ms);
    this.#timers.add(timer);
  }

  #schedule(startedAt: number): void {
    const margin = this.#deps.restartMarginMs ?? SAFE_CHAIN_RESTART_MARGIN_MS;
    const at = startedAt + restartDelayMs(this.#lifetime, margin);
    if (this.#restartTimer !== null) this.#deps.clock.clearTimeout(this.#restartTimer);
    this.#restartTimer = this.#deps.clock.setTimeout(
      () => {
        this.#timers.delete(timer);
        this.#restartTimer = null;
        void this.#restart();
      },
      Math.max(0, at - this.#deps.clock.now()),
    );
    const timer = this.#restartTimer;
    this.#timers.add(timer);
  }

  #watch(run: Generation): void {
    const gone = (code: number | null) => {
      if (this.#stopped || this.#ended || this.#retired.has(run.n)) return;
      this.#end(code, `the Safe-Chain processes of generation ${run.n} ended`);
    };
    void run.process.exited.then(
      (exit) => gone(exit.code),
      () => gone(null),
    );
  }

  #end(code: number | null, reason: string): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#endReason = reason;
    for (const timer of this.#timers) this.#deps.clock.clearTimeout(timer);
    this.#timers.clear();
    this.#pending?.process.kill("SIGKILL");
    this.#deps.warn(
      "Safe-Chain stopped working in its box; the web route sends it no more tunnels",
      {
        box: this.#deps.box,
        reason,
      },
    );
    this.#deps.onEnded(code, reason);
  }

  #restart(): Promise<void> {
    this.#restarting ??= this.#restartNow().finally(() => {
      this.#restarting = null;
    });
    return this.#restarting;
  }

  async #restartNow(): Promise<void> {
    if (this.#stopped || this.#ended) return;
    if (this.#restartTimer !== null) {
      this.#deps.clock.clearTimeout(this.#restartTimer);
      this.#timers.delete(this.#restartTimer);
      this.#restartTimer = null;
    }
    const deps = this.#deps;
    const now = deps.clock.now();
    if (!caAllowsRestart(this.#caExpiry, now, deps.caMarginMs ?? SAFE_CHAIN_RESTART_MARGIN_MS)) {
      this.#refusal = SAFE_CHAIN_CA_REFUSAL;
      deps.warn(
        "the Safe-Chain CA is about to expire: no more restarts, and new registry tunnels are refused until no box uses the route",
        { box: deps.box, caExpiresAt: new Date(this.#caExpiry).toISOString() },
      );
      return;
    }
    const old = this.#current as Generation;
    const n = old.n + 1;
    let lines: JsonLines | null = null;
    try {
      const process = deps.boxes.execLive(deps.box, [SAFE_CHAIN_RESTART_SCRIPT, String(n)], {
        env: {
          HTTPS_PROXY: deps.upstreamUrl,
          [SAFE_CHAIN_LOAD_SECONDS_ENV]: String(deps.loadSeconds),
        },
      });
      this.#pending = { n, process, spawnedAt: now, ports: {} };
      this.#watch(this.#pending);
      lines = new JsonLines(process.stdout, deps.keep);
      new JsonLines(process.stderr, deps.keep).drain();
      const prepared = await within(
        deps.clock,
        deps.readyTimeoutMs,
        lines.next(),
        "the restarted Safe-Chain's start",
      );
      await this.#checkPrepared(prepared);
      const ports = portsOfLine(prepared);
      this.#pending = { n, process, spawnedAt: now, ports };
      await this.#switch(n, lines, old, ports);
      lines.drain();
      this.#schedule(now);
    } catch (error) {
      lines?.drain();
      this.#end(null, `restarting Safe-Chain failed: ${messageOf(error)}`);
    }
  }

  /** The new generation is prepared: it names a bundle with the CA the boxes have. */
  async #checkPrepared(line: Record<string, unknown> | null): Promise<void> {
    const deps = this.#deps;
    if (line?.["prepared"] !== true) {
      const why =
        typeof line?.["reason"] === "string" ? line["reason"] : "it stopped before it was ready";
      throw new Error(why);
    }
    const bundle = line["bundle"];
    if (
      typeof bundle !== "string" ||
      !bundle.startsWith(`${SAFE_CHAIN_TMP_DIR}/`) ||
      bundle.includes("/../")
    ) {
      throw new Error("it named a CA bundle outside its temp folder");
    }
    const read = await deps.boxes.exec(deps.box, ["cat", "--", bundle], {
      timeoutMs: COMMAND_TIMEOUT_MS,
    });
    if (read.code !== 0 || !isCertificateBundle(read.stdout)) {
      throw new Error("its CA bundle is not PEM certificates");
    }
    if (safeChainCaOf(read.stdout) !== this.#ca) {
      throw new Error("it made another CA than the one the boxes trust");
    }
  }

  /**
   * Tells the script to switch the forwarders and waits for its ready line; then the new
   * generation is the current one and the old is retired. `switching` is set for all of it.
   */
  async #switch(
    n: number,
    lines: JsonLines,
    old: Generation,
    ports: GenerationPorts,
  ): Promise<void> {
    const deps = this.#deps;
    const switching = Promise.withResolvers<void>();
    this.#switching = switching.promise;
    try {
      const touched = await deps.boxes.exec(deps.box, ["touch", "--", safeChainGoFile(n)], {
        timeoutMs: COMMAND_TIMEOUT_MS,
      });
      if (touched.code !== 0) throw new Error("the switch of its forwarders could not be started");
      const ready = await within(
        deps.clock,
        SAFE_CHAIN_SWITCH_TIMEOUT_MS,
        lines.next(),
        "the switch of the forwarders",
      );
      if (ready?.["ready"] !== true) {
        const why = typeof ready?.["reason"] === "string" ? ready["reason"] : "it stopped";
        throw new Error(`the switch of the forwarders failed: ${why}`);
      }
      const next = this.#pending as Generation;
      this.#current = next;
      this.#pending = null;
      this.#retired.add(old.n);
      for (const ecosystem of SAFE_CHAIN_ECOSYSTEMS) {
        deps.info("a Safe-Chain process was restarted in its box", {
          box: deps.box,
          process: ecosystem,
          generation: n,
          oldPort: old.ports[ecosystem] ?? null,
          newPort: ports[ecosystem] ?? null,
          leafLifetimeMs: this.#lifetime,
        });
      }
      this.#retire(old);
    } finally {
      this.#switching = null;
      switching.resolve();
    }
  }

  /** Stops `old` once no tunnel to it is open, and at the latest when its leaf expires. */
  #retire(old: Generation): void {
    const deps = this.#deps;
    const expiry = old.spawnedAt + this.#lifetime;
    const check = () => {
      if (this.#stopped) return;
      const now = deps.clock.now();
      if (deps.tunnels.openIn(old.n) === 0 || now >= expiry) {
        void deps.boxes
          .exec(deps.box, ["sh", "-c", SAFE_CHAIN_STOP_GENERATION, "sh", String(old.n)], {
            timeoutMs: COMMAND_TIMEOUT_MS,
          })
          .catch((error: unknown) =>
            deps.warn("an old Safe-Chain generation could not be stopped", {
              box: deps.box,
              generation: old.n,
              reason: messageOf(error),
            }),
          );
        return;
      }
      this.#after(Math.min(SAFE_CHAIN_RETIRE_POLL_MS, expiry - now), check);
    };
    check();
  }
}
