// Safe-Chain in a box of its own (DIPO-343; 0004, 0008): what checks every package a box installs
// from a registry. Pure: the registries and the hosts Safe-Chain itself reaches, the one
// machine-wide Safe-Chain image and its scripts, and the check of a CA bundle. The box itself is
// started and checked in `safe-chain-box.ts`; dipo's web proxy sends each registry tunnel to it
// (`web-proxy.ts`).
//
// Why it looks like this (measured in DIPO-84 with Safe-Chain 1.5.12, in DIPO-343 and in DIPO-635, where the
// log lines were read from the pinned 1.5.30 binary, run on Linux arm64 outside a box):
// - Safe-Chain has no proxy mode. `safe-chain <manager> <args>` starts its checking proxy on the
//   box's loopback and runs the manager with `HTTPS_PROXY` pointing at it. dipo runs it with a
//   holder script in place of the manager: the holder reports `HTTPS_PROXY` and the CA bundle path,
//   then waits, so the proxy stays up for the life of the box.
// - Safe-Chain checks one ecosystem per process (`bun`: the npm registries; `pip3`: PyPI), so the
//   box runs two, and the web proxy sends each registry to its own (`SAFE_CHAIN_BOX_PORTS`). Each
//   is reached through a `socat` forwarder on the box network, since Safe-Chain listens only on the
//   box's loopback.
// - Safe-Chain sends its own traffic (the registries it checks, its malware lists) through the
//   proxy its own `HTTPS_PROXY` names: dipo's upstream listener, which reaches those hosts only.
// - Safe-Chain loads its malware list only when it checks its first package, not when it starts
//   (DIPO-383). The start script makes each process load it before the ready line, so a list that
//   cannot be loaded fails the start instead of the first install.
// - The packaged binary takes its install directory from its own path, so a copy at
//   `<dir>/bin/safe-chain` keeps its CA, certificates and caches in `<dir>`: a fresh CA in each
//   box, which lives as long as dipo's web route.
// - Safe-Chain 1.5.26 and 1.5.30 alike make a host's leaf certificate at the first request for it,
//   valid from that second (measured in DIPO-635). A box whose clock is a
//   fraction of a second behind rejects it, so the start script asks for every registry host
//   (`SAFE_CHAIN_LEAF_URLS`) before the ready line, trying again until the box accepts the leaf.
// - Safe-Chain prints what it refused only when the manager it wraps exits, which the holder never
//   does, so its own output names no refusal while the box lives. Its log file
//   (`SAFE_CHAIN_LOG_FILE`) is written at once: dipo reads each session's refusals from it
//   (`safeChainRefusalsOf`, DIPO-376). The log names no client box, so dipo ties each refusal to
//   its box by its time and the web proxy's registry tunnels (`refusalsOfBox`, DIPO-396).
// - The image is one for the whole machine, built from Debian's slim image pinned by digest
//   (`debianBase`), the box network tools and the official release binary pinned by sha256, with
//   no npm install: building it needs no Safe-Chain, while building an office image does.

import { createHash, X509Certificate } from "node:crypto";

import {
  refusalKey,
  type SafeChainEcosystem,
  type SafeChainFound,
  type SafeChainRefusal,
  type SafeChainUnknown,
  uniqueBy,
  unknownKey,
} from "../prompts/safe-chain";

import {
  apt,
  BOX_DEFAULTS,
  BUILD_BOOTSTRAP_SCRIPT,
  BUILD_DIR_IN_BOX,
  BUILD_STEPS_SCRIPT,
  BUILD_SYSTEM_SCRIPT,
  bootstrapLines,
  boxUserLines,
  debianBase,
  script,
} from "./image";
import { BOX_IMAGE_REPOSITORY } from "./port";
import { BOX_USER_HOME } from "./user";

/** npm-family registries Safe-Chain 1.5 checks (bun, npm, pnpm: npmjs; yarn 1: yarnpkg). */
export const SAFE_CHAIN_NPM_HOSTS = ["registry.npmjs.org", "registry.yarnpkg.com"] as const;
/** PyPI hosts Safe-Chain 1.5 checks (pip: the index and the files). */
export const SAFE_CHAIN_PYPI_HOSTS = ["pypi.org", "files.pythonhosted.org"] as const;
/** The registries a box reaches, only through Safe-Chain. */
export const SAFE_CHAIN_REGISTRY_HOSTS: readonly string[] = [
  ...SAFE_CHAIN_NPM_HOSTS,
  ...SAFE_CHAIN_PYPI_HOSTS,
];
/** Aikido's malware lists; Safe-Chain itself fetches them, boxes never reach them. */
export const SAFE_CHAIN_MALWARE_LIST_HOST = "malware-list.aikido.dev";
/** Every host the Safe-Chain box reaches, through dipo's upstream listener only. */
export const SAFE_CHAIN_UPSTREAM_HOSTS: readonly string[] = [
  ...SAFE_CHAIN_REGISTRY_HOSTS,
  SAFE_CHAIN_MALWARE_LIST_HOST,
];
/** The only port a registry, and a host Safe-Chain reaches, is tunnelled to. */
export const SAFE_CHAIN_TLS_PORT = 443;

export const SAFE_CHAIN_ECOSYSTEMS: readonly SafeChainEcosystem[] = ["npm", "pypi"];

/** The ecosystem whose Safe-Chain checks `host` (normal form), or null for any other host. */
export function ecosystemOf(host: string): SafeChainEcosystem | null {
  const name = host.toLowerCase();
  if ((SAFE_CHAIN_NPM_HOSTS as readonly string[]).includes(name)) return "npm";
  if ((SAFE_CHAIN_PYPI_HOSTS as readonly string[]).includes(name)) return "pypi";
  return null;
}

/** The ports of the Safe-Chain box on the box network, one per ecosystem (the forwarders). */
export const SAFE_CHAIN_BOX_PORTS: Readonly<Record<SafeChainEcosystem, number>> = {
  npm: 8101,
  pypi: 8102,
};

/** The run id prefix of the Safe-Chain box: its name is `dipo-safe-chain-<id>`. */
export const SAFE_CHAIN_BOX_RUN_PREFIX = "safe-chain-";

/**
 * The Safe-Chain release in the image: the official `safe-chain-linux-arm64` binary of the GitHub
 * release, checked against its sha256 (the release's own digest), as Node.js is
 * (`NODE_TARBALL_SHA256`). 1.5.30 (DIPO-635): 1.5.12, the version DIPO-84 measured, crashed on a download
 * that broke off; 1.5.26 and later forward such a response unmodified.
 */
export const SAFE_CHAIN_RELEASE = {
  version: "1.5.30",
  arm64Sha256: "2f42b9a2841ad52ed928b5331fda8ceb44dc9e781b601aca61e3774d8a1b01a4",
} as const;

/** Where the image holds Safe-Chain: the binary, the holders and the start script, root's. */
export const SAFE_CHAIN_IMAGE_DIR = "/opt/safe-chain";
/** The start script, run in the box as the box user. */
export const SAFE_CHAIN_START_SCRIPT = `${SAFE_CHAIN_IMAGE_DIR}/start.sh`;
/** The box user's folder each start makes afresh: Safe-Chain's install, CA and temp files. */
export const SAFE_CHAIN_RUN_DIR = `${BOX_USER_HOME}/sc`;
/** Where Safe-Chain writes its CA bundle: the run folder's temp folder. */
export const SAFE_CHAIN_TMP_DIR = `${SAFE_CHAIN_RUN_DIR}/tmp`;
/** Where each Safe-Chain process writes its log file (DIPO-376), in the run folder. */
export const SAFE_CHAIN_LOG_DIR = `${SAFE_CHAIN_RUN_DIR}/log`;

/** The log file of the Safe-Chain process of `ecosystem` in its box. */
export function safeChainLogFile(ecosystem: SafeChainEcosystem): string {
  return `${SAFE_CHAIN_LOG_DIR}/${ecosystem}.ndjson`;
}

/**
 * Safe-Chain's own variables for its log file (DIPO-376), as the start script sets them for one
 * process: the file, one JSON object per line, and every level, the verbose lines with the
 * refusals among them.
 */
function logFileEnv(ecosystem: SafeChainEcosystem): string {
  return `SAFE_CHAIN_LOG_FILE="${safeChainLogFile(ecosystem)}" SAFE_CHAIN_LOG_FILE_FORMAT=json SAFE_CHAIN_LOG_FILE_VERBOSITY=verbose`;
}
/** Variable the holder reads: the file it writes its report to. */
export const HOLDER_REPORT_ENV = "DIPO_SAFE_CHAIN_REPORT";

/**
 * The command Safe-Chain is started with for each ecosystem: a manager whose command needs the
 * proxy, so Safe-Chain starts it and runs the holder in the manager's place.
 */
export const SAFE_CHAIN_HOLDER_COMMANDS: Readonly<
  Record<SafeChainEcosystem, readonly [string, ...string[]]>
> = {
  npm: ["bun", "install"],
  pypi: ["pip3", "install", "dipo-safe-chain-holder"],
};

/** Largest CA bundle dipo copies out of the Safe-Chain box. */
export const CA_BUNDLE_LIMIT_BYTES = 4 * 1024 * 1024;

const CERTIFICATE_BLOCK =
  /-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----/g;

/**
 * Pure: true when a CA bundle holds PEM certificates and nothing else but `#` comment lines (what
 * Safe-Chain writes: its CA, the certifi roots with their comments, the runtime's roots).
 */
export function isCertificateBundle(text: string): boolean {
  if (text.length === 0 || text.length > CA_BUNDLE_LIMIT_BYTES) return false;
  const normal = text.replaceAll("\r\n", "\n");
  if (normal.match(CERTIFICATE_BLOCK) === null) return false;
  return normal
    .replace(CERTIFICATE_BLOCK, "")
    .split("\n")
    .every((line) => line.trim() === "" || line.startsWith("#"));
}

/**
 * A leaf certificate Safe-Chain made for a host, as the start check sees it (DIPO-625): when it is
 * valid, in ms. Safe-Chain keeps each host's leaf for the life of its process and never renews it.
 */
export interface LeafValidity {
  readonly notBefore: number;
  readonly notAfter: number;
}

/** Safe-Chain reuses its CA, on a start, only while more than this much of it is left. */
export const SAFE_CHAIN_CA_MIN_LEFT_MS = 60 * 60_000;
/** How long before a leaf expires its processes are replaced, so a restart has time to finish. */
export const SAFE_CHAIN_RESTART_MARGIN_MS = 10 * 60_000;
/** The most time dipo gives a restart's switch of the forwarders. */
export const SAFE_CHAIN_SWITCH_TIMEOUT_MS = 30_000;
/** The most a registry tunnel waits for a switch of the forwarders before it fails closed. */
export const SAFE_CHAIN_SWITCH_WAIT_MS = 5_000;
/** How often dipo checks that each Safe-Chain process of the route still runs (DIPO-634). */
export const SAFE_CHAIN_CHECK_INTERVAL_MS = 10_000;

/** Pure: how long a leaf is valid, in ms; null for one that is not valid for any time. */
export function leafLifetimeMs(leaf: LeafValidity): number | null {
  const lifetime = leaf.notAfter - leaf.notBefore;
  return Number.isFinite(lifetime) && lifetime > 0 ? lifetime : null;
}

/**
 * Pure: how long after a process starts the next one is started (DIPO-625): its leaf's lifetime
 * less the margin; half the lifetime when the margin is not shorter than the lifetime.
 */
export function restartDelayMs(lifetimeMs: number, marginMs: number): number {
  return lifetimeMs > marginMs ? lifetimeMs - marginMs : Math.floor(lifetimeMs / 2);
}

/** Pure: the PEM text of the certificate of Safe-Chain's own CA in a bundle, or null. */
export function safeChainCaOf(bundle: string): string | null {
  for (const block of bundle.replaceAll("\r\n", "\n").match(CERTIFICATE_BLOCK) ?? []) {
    try {
      if (new X509Certificate(block).subject.includes("safe-chain proxy")) return block;
    } catch {
      // Not a certificate Node reads.
    }
  }
  return null;
}

/** Pure: when Safe-Chain's own CA in a bundle expires, in ms; null when the bundle holds none. */
export function safeChainCaExpiry(bundle: string): number | null {
  const ca = safeChainCaOf(bundle);
  return ca === null ? null : Date.parse(new X509Certificate(ca).validTo);
}

/**
 * Pure: true when a restart at `now` would find the CA reusable (DIPO-625): Safe-Chain makes a new
 * CA, under boxes that copied the old one, once an hour or less of it is left. `marginMs` keeps the
 * restart clear of that.
 */
export function caAllowsRestart(caExpiry: number, now: number, marginMs: number): boolean {
  return caExpiry - now >= SAFE_CHAIN_CA_MIN_LEFT_MS + marginMs;
}

/** What a route says when it refuses a registry tunnel because its CA is about to lapse. */
export const SAFE_CHAIN_CA_REFUSAL =
  "the Safe-Chain CA expires; dipo renews it when no box uses the route";

/** The holder: stands in for the package manager, reports Safe-Chain's proxy and CA, and waits. */
export function holderScript(): string {
  return [
    "#!/bin/sh",
    "# dipo (DIPO-84, DIPO-343): stands in for the package manager, so Safe-Chain keeps its proxy up.",
    `report="$${HOLDER_REPORT_ENV}"`,
    // The third line is the holder's own pid: stopping it ends its Safe-Chain process (DIPO-625).
    `printf '%s\\n%s\\n%s\\n' "$HTTPS_PROXY" "$NODE_EXTRA_CA_CERTS" "$$" > "$report.tmp" && mv "$report.tmp" "$report" || exit 1`,
    "exec tail -f /dev/null",
    "",
  ].join("\n");
}

/** How long the start script waits for one Safe-Chain process to report its proxy, in seconds. */
export const SAFE_CHAIN_START_SECONDS = 150;
/**
 * Variable the start script reads: how many seconds from its start each Safe-Chain process may
 * take to load its malware list (DIPO-383). dipo sets it within its wait for the ready line.
 */
export const SAFE_CHAIN_LOAD_SECONDS_ENV = "DIPO_SAFE_CHAIN_LOAD_SECONDS";
/**
 * A request per ecosystem whose check makes that Safe-Chain process load its malware list, which
 * it does on the first package it checks and not before (measured with 1.5.12, DIPO-383): a
 * tarball for npm (a package document or a ping does not), a simple index page for PyPI.
 */
export const SAFE_CHAIN_LOAD_URLS: Readonly<Record<SafeChainEcosystem, string>> = {
  npm: "https://registry.npmjs.org/is-number/-/is-number-7.0.0.tgz",
  pypi: "https://pypi.org/simple/six/",
};
/**
 * The other registry host each process checks (DIPO-635): Safe-Chain makes a host's leaf
 * certificate at the first request for it, valid from that second, and keeps it. A box whose clock
 * is a fraction of a second behind rejects a leaf made at its first use, so the start script asks
 * for each such host before the ready line and tries again until the box accepts the leaf.
 */
export const SAFE_CHAIN_LEAF_URLS: Readonly<Record<SafeChainEcosystem, string>> = {
  npm: "https://registry.yarnpkg.com/",
  pypi: "https://files.pythonhosted.org/",
};
/** The load deadline when dipo names none (it always does). */
const SAFE_CHAIN_LOAD_SECONDS_DEFAULT = 160;
/** The most seconds one load request of the start script may take. */
const SAFE_CHAIN_LOAD_TRY_SECONDS = 15;

/** The start script's `fail`: one ready line that says why, then exit 1. */
export const SAFE_CHAIN_FAIL_FUNCTION =
  'fail() { printf \'{"ready":false,"reason":"%s"}\\n\' "$1"; exit 1; }';

/** The start script's deadline for loading the malware lists, from its own start. */
export const SAFE_CHAIN_DEADLINE_LINE = `deadline=$(( $(date +%s) + \${${SAFE_CHAIN_LOAD_SECONDS_ENV}:-${SAFE_CHAIN_LOAD_SECONDS_DEFAULT}} ))`;

/**
 * The start script's load of each Safe-Chain process's malware list (DIPO-383), after both
 * processes and their forwarders started and before the ready line: a request through the
 * process's own proxy on the box's loopback, tried again each second until it passes or the
 * deadline is reached; then `fail` names the process and curl's last error, so no ready line.
 * Needs `dir`, `bundle` (the CA bundle) and `deadline`.
 */
export function safeChainLoadLines(): string[] {
  return [
    "load() {",
    '  proxy=$(sed -n 1p "$dir/out/$1.$gen")',
    `  until curl -fsS -m ${SAFE_CHAIN_LOAD_TRY_SECONDS} -o /dev/null --proxy "$proxy" --cacert "$bundle" "$2" 2> "$dir/load-$1.err"; do`,
    '    if [ "$(date +%s)" -ge "$deadline" ]; then',
    `      fail "the $1 Safe-Chain process could not load its malware list in time: $(tr -d '"\\\\' < "$dir/load-$1.err" | tr '\\n' ' ' | cut -c1-200)"`,
    "    fi",
    "    sleep 1",
    "  done",
    "}",
    ...SAFE_CHAIN_ECOSYSTEMS.map(
      (ecosystem) => `load ${ecosystem} ${SAFE_CHAIN_LOAD_URLS[ecosystem]}`,
    ),
    // No -f: any answer shows the leaf was accepted; only a failed connection or TLS tries again.
    "reach() {",
    '  proxy=$(sed -n 1p "$dir/out/$1.$gen")',
    `  until curl -sS -m ${SAFE_CHAIN_LOAD_TRY_SECONDS} -o /dev/null --proxy "$proxy" --cacert "$bundle" "$2" 2> "$dir/reach-$1.err"; do`,
    '    if [ "$(date +%s)" -ge "$deadline" ]; then',
    `      fail "the $1 Safe-Chain process made no certificate the box accepts in time: $(tr -d '"\\\\' < "$dir/reach-$1.err" | tr '\\n' ' ' | cut -c1-200)"`,
    "    fi",
    "    sleep 1",
    "  done",
    "}",
    ...SAFE_CHAIN_ECOSYSTEMS.map(
      (ecosystem) => `reach ${ecosystem} ${SAFE_CHAIN_LEAF_URLS[ecosystem]}`,
    ),
  ];
}

/** The restart script, run in the box as the box user (DIPO-625). */
export const SAFE_CHAIN_RESTART_SCRIPT = `${SAFE_CHAIN_IMAGE_DIR}/restart.sh`;
/** How long a restart script waits for dipo to switch the forwarders, in seconds. */
export const SAFE_CHAIN_SWITCH_GO_SECONDS = 120;
/** The file dipo makes to tell the restart script of generation `gen` to switch the forwarders. */
export function safeChainGoFile(gen: number): string {
  return `${SAFE_CHAIN_RUN_DIR}/out/go.${gen}`;
}

/**
 * One Safe-Chain process of the start and restart scripts, with the holder in the manager's place.
 * It reports in `out/<ecosystem>.$gen`; the script sets `gen` (0 for the start script, DIPO-625).
 * The restart script appends to the log the start script made, so the refusals before it stay.
 */
function startLines(ecosystem: SafeChainEcosystem, restart: boolean): string[] {
  const command = SAFE_CHAIN_HOLDER_COMMANDS[ecosystem].join(" ");
  return [
    `${HOLDER_REPORT_ENV}="$dir/out/${ecosystem}.$gen" ${logFileEnv(ecosystem)} PATH="${SAFE_CHAIN_IMAGE_DIR}/holder:/usr/bin:/bin" "$dir/bin/safe-chain" ${command} < /dev/null ${restart ? ">>" : ">"} "$dir/${ecosystem}.log" 2>&1 &`,
    `echo $! > "$dir/pid/${ecosystem}.$gen"`,
    "tries=0",
    `until [ -s "$dir/out/${ecosystem}.$gen" ]; do`,
    "  tries=$((tries + 1))",
    `  if [ "$tries" -gt ${SAFE_CHAIN_START_SECONDS * 10} ]; then fail "the ${ecosystem} Safe-Chain process did not start its proxy"; fi`,
    "  sleep 0.1",
    "done",
    `port_${ecosystem}=$(sed -n 1p "$dir/out/${ecosystem}.$gen" | sed -n 's|^http://127\\.0\\.0\\.1:\\([0-9][0-9]*\\)$|\\1|p')`,
    `[ -n "$port_${ecosystem}" ] || fail "the ${ecosystem} Safe-Chain process reported no proxy on the loopback"`,
  ];
}

/** The start script's forwarder of one ecosystem: a `socat` on the box network's fixed port. */
function forwardLines(ecosystem: SafeChainEcosystem): string[] {
  return [
    `socat TCP-LISTEN:${SAFE_CHAIN_BOX_PORTS[ecosystem]},fork,reuseaddr TCP:127.0.0.1:"$port_${ecosystem}" &`,
    `echo $! > "$dir/pid/${ecosystem}.socat"`,
  ];
}

/**
 * The restart script's switch of one ecosystem's forwarder (DIPO-625): the old `socat`'s listening
 * parent is stopped, which leaves its forked children (the open tunnels) on the old Safe-Chain
 * process, and a new one is bound to the new process on the same port. A bind that did not take
 * yet (the old listener not gone) is tried again, for about 5 seconds.
 */
function switchLines(ecosystem: SafeChainEcosystem): string[] {
  const forward = SAFE_CHAIN_BOX_PORTS[ecosystem];
  return [
    `if [ -s "$dir/pid/${ecosystem}.socat" ]; then kill "$(cat "$dir/pid/${ecosystem}.socat")" 2>/dev/null || true; fi`,
    "tries=0",
    "while :; do",
    `  socat TCP-LISTEN:${forward},fork,reuseaddr TCP:127.0.0.1:"$port_${ecosystem}" &`,
    "  pid=$!",
    "  sleep 0.2",
    // curl's exit 7 is a refused connection: no listener is bound; a timeout means one is.
    `  rc=0; curl -s -m 1 -o /dev/null telnet://127.0.0.1:${forward} > /dev/null 2>&1 || rc=$?`,
    '  if [ "$rc" -ne 7 ]; then break; fi',
    '  kill "$pid" 2>/dev/null || true',
    "  tries=$((tries + 1))",
    `  if [ "$tries" -gt 25 ]; then fail "the ${ecosystem} forwarder could not bind its port"; fi`,
    "  sleep 0.2",
    "done",
    `echo "$pid" > "$dir/pid/${ecosystem}.socat"`,
  ];
}

/** The ready line: the CA bundle and each process's loopback port (for the daemon's log). */
const READY_LINE =
  'printf \'{"ready":true,"bundle":"%s","npm":%s,"pypi":%s}\\n\' "$bundle" "$port_npm" "$port_pypi"';

/**
 * The start script (`SAFE_CHAIN_START_SCRIPT`), run in the box as the box user with `HTTPS_PROXY`
 * naming dipo's upstream listener: a fresh copy of Safe-Chain, its two processes with the holder,
 * a forwarder per ecosystem on `SAFE_CHAIN_BOX_PORTS`, then one ready line on stdout
 * (`{"ready":true,"bundle":...}`), or `{"ready":false,"reason":...}` and exit 1.
 */
export function safeChainStartScript(): string {
  return [
    "#!/bin/sh",
    "# dipo's Safe-Chain box (DIPO-343): Safe-Chain for npm and PyPI behind dipo's web proxy.",
    "set -eu",
    SAFE_CHAIN_FAIL_FUNCTION,
    '[ -n "${HTTPS_PROXY:-}" ] || fail "no upstream proxy"',
    SAFE_CHAIN_DEADLINE_LINE,
    `dir="${SAFE_CHAIN_RUN_DIR}"`,
    "gen=0",
    'rm -rf "$dir"',
    'mkdir -p "$dir/bin" "$dir/out" "$dir/tmp" "$dir/log" "$dir/pid"',
    `cp ${SAFE_CHAIN_IMAGE_DIR}/bin/safe-chain "$dir/bin/safe-chain"`,
    'export TMPDIR="$dir/tmp"',
    // One after the other: the first makes the CA in the install folder, the second loads it.
    ...SAFE_CHAIN_ECOSYSTEMS.flatMap((ecosystem) => [
      ...startLines(ecosystem, false),
      ...forwardLines(ecosystem),
    ]),
    'bundle=$(sed -n 2p "$dir/out/npm.$gen")',
    'case "$bundle" in "$dir/tmp/"*) ;; *) fail "Safe-Chain named no CA bundle in its temp folder" ;; esac',
    // Each process loads its malware list now, not at the box's first install (DIPO-383).
    ...safeChainLoadLines(),
    READY_LINE,
    "wait",
    "",
  ].join("\n");
}

/**
 * The restart script (`SAFE_CHAIN_RESTART_SCRIPT`, DIPO-625), run in the box as the box user with
 * the same `HTTPS_PROXY` and load deadline as the start script and the generation as its argument.
 * Unlike the start script it keeps the run folder, so the CA in it and the logs survive: Safe-Chain
 * reuses the CA while more than an hour of it is left. It starts the generation's two processes
 * beside the old ones, has each load its malware list, and prints `{"prepared":true,...}`; then it
 * waits for dipo to make `safeChainGoFile`, switches each forwarder to the new process
 * (`switchLines`) and prints the ready line. The old processes serve until dipo stops them.
 */
export function safeChainRestartScript(): string {
  return [
    "#!/bin/sh",
    "# dipo's Safe-Chain box (DIPO-625): new Safe-Chain processes with the same CA, before the leaf certificates of the old ones expire.",
    "set -eu",
    SAFE_CHAIN_FAIL_FUNCTION,
    '[ -n "${HTTPS_PROXY:-}" ] || fail "no upstream proxy"',
    SAFE_CHAIN_DEADLINE_LINE,
    `dir="${SAFE_CHAIN_RUN_DIR}"`,
    'gen="${1:-}"',
    'case "$gen" in ""|*[!0-9]*) fail "no generation" ;; esac',
    '[ -x "$dir/bin/safe-chain" ] || fail "no Safe-Chain to restart"',
    'export TMPDIR="$dir/tmp"',
    ...SAFE_CHAIN_ECOSYSTEMS.flatMap((ecosystem) => startLines(ecosystem, true)),
    'bundle=$(sed -n 2p "$dir/out/npm.$gen")',
    'case "$bundle" in "$dir/tmp/"*) ;; *) fail "Safe-Chain named no CA bundle in its temp folder" ;; esac',
    ...safeChainLoadLines(),
    'printf \'{"prepared":true,"bundle":"%s","npm":%s,"pypi":%s}\\n\' "$bundle" "$port_npm" "$port_pypi"',
    "waited=0",
    'until [ -e "$dir/out/go.$gen" ]; do',
    "  waited=$((waited + 1))",
    `  if [ "$waited" -gt ${SAFE_CHAIN_SWITCH_GO_SECONDS * 10} ]; then fail "dipo did not switch the forwarders in time"; fi`,
    "  sleep 0.1",
    "done",
    ...SAFE_CHAIN_ECOSYSTEMS.flatMap(switchLines),
    READY_LINE,
    "wait",
    "",
  ].join("\n");
}

/**
 * Stops the processes of generation `$1` in the box (DIPO-625): each holder, which ends its
 * Safe-Chain process, and the process itself. Its forwarders are not touched: the switch replaced
 * the listening ones, and the forked ones end with their tunnels. The argument is dipo's own number.
 */
export const SAFE_CHAIN_STOP_GENERATION = [
  `dir="${SAFE_CHAIN_RUN_DIR}"`,
  'for eco in npm pypi; do holder=$(sed -n 3p "$dir/out/$eco.$1" 2>/dev/null || true); pid=$(cat "$dir/pid/$eco.$1" 2>/dev/null || true); for p in "$holder" "$pid"; do case "$p" in ""|*[!0-9]*) ;; *) kill "$p" 2>/dev/null || true ;; esac; done; done',
].join("; ");

/**
 * Prints the ecosystems whose Safe-Chain process of generation `$1` is not running (DIPO-634): its
 * pid file names no live process (a zombie is not live). The argument is dipo's own number.
 */
export const SAFE_CHAIN_DEAD_PROCESSES = [
  `dir="${SAFE_CHAIN_RUN_DIR}"`,
  `for eco in ${SAFE_CHAIN_ECOSYSTEMS.join(" ")}; do pid=$(cat "$dir/pid/$eco.$1" 2>/dev/null || true); case "$pid" in ""|*[!0-9]*) echo "$eco"; continue ;; esac; state=$(sed -n 's/^.*) \\(.\\) .*$/\\1/p' "/proc/$pid/stat" 2>/dev/null || true); case "$state" in ""|Z|X) echo "$eco" ;; esac; done`,
].join("; ");

/** The files of the Safe-Chain image's build folder, besides the three build scripts. */
export const SAFE_CHAIN_BUILD_FILES = {
  start: "start.sh",
  restart: "restart.sh",
  holder: "holder.sh",
} as const;

/** What the Safe-Chain image is built from: the base image and every file of the build folder. */
export interface SafeChainBuildPlan {
  readonly base: string;
  /** The build folder's files by name; the three scripts among them. */
  readonly files: Readonly<Record<string, string>>;
}

/**
 * The Safe-Chain image's build (DIPO-343), pure: the bootstrap of every box image (the box network
 * tools), then as a root step behind the box firewall Debian's CA certificates, curl and socat,
 * the pinned release binary checked against its sha256, the holders, the start script and the box
 * user; then as the box user the version check. No npm install, so no Safe-Chain is needed.
 */
export function safeChainBuildPlan(): SafeChainBuildPlan {
  const { version, arm64Sha256 } = SAFE_CHAIN_RELEASE;
  const url = `https://github.com/AikidoSec/safe-chain/releases/download/${version}/safe-chain-linux-arm64`;
  const bootstrap = script(
    [
      "The first step of dipo's Safe-Chain image build (DIPO-343). It runs before the box firewall,",
      "so it runs only programs of Debian's base image and no package's install script.",
    ],
    bootstrapLines(),
  );
  const system = script(
    [
      "The system steps of dipo's Safe-Chain image build (DIPO-343), as root with dipo's root allow",
      "list behind the box firewall: Debian's signed archive and the pinned Safe-Chain binary only.",
    ],
    [
      "export DEBIAN_FRONTEND=noninteractive",
      `${apt(false)} update`,
      `${apt(false)} install -y --no-install-recommends ca-certificates`,
      `${apt(true)} update`,
      `${apt(true)} install -y --no-install-recommends curl socat`,
      "rm -rf /var/lib/apt/lists/*",
      `case "$(dpkg --print-architecture)" in arm64) sum=${arm64Sha256} ;; *) echo "no pinned Safe-Chain binary for this architecture" >&2; exit 1 ;; esac`,
      "cd /tmp",
      `curl --proxy "$proxy" -fsSL -o safe-chain "${url}"`,
      'echo "$sum  safe-chain" | sha256sum -c -',
      `install -d -o 0 -g 0 -m 0755 ${SAFE_CHAIN_IMAGE_DIR} ${SAFE_CHAIN_IMAGE_DIR}/bin ${SAFE_CHAIN_IMAGE_DIR}/holder`,
      `install -o 0 -g 0 -m 0755 safe-chain ${SAFE_CHAIN_IMAGE_DIR}/bin/safe-chain`,
      "rm -f safe-chain",
      ...SAFE_CHAIN_ECOSYSTEMS.map(
        (ecosystem) =>
          `install -o 0 -g 0 -m 0755 ${BUILD_DIR_IN_BOX}/${SAFE_CHAIN_BUILD_FILES.holder} ${SAFE_CHAIN_IMAGE_DIR}/holder/${SAFE_CHAIN_HOLDER_COMMANDS[ecosystem][0]}`,
      ),
      `install -o 0 -g 0 -m 0755 ${BUILD_DIR_IN_BOX}/${SAFE_CHAIN_BUILD_FILES.start} ${SAFE_CHAIN_START_SCRIPT}`,
      `install -o 0 -g 0 -m 0755 ${BUILD_DIR_IN_BOX}/${SAFE_CHAIN_BUILD_FILES.restart} ${SAFE_CHAIN_RESTART_SCRIPT}`,
      ...boxUserLines(),
    ],
  );
  const build = script(
    ["The last step of dipo's Safe-Chain image build (DIPO-343), as the box user: the version."],
    [
      // From a copy: Safe-Chain makes its CA folder next to its own binary, which is root's.
      'check="$(mktemp -d)"',
      'mkdir "$check/bin"',
      `cp ${SAFE_CHAIN_IMAGE_DIR}/bin/safe-chain "$check/bin/safe-chain"`,
      `"$check/bin/safe-chain" --version | grep -F "${version}"`,
      'rm -rf "$check"',
      "if command -v git >/dev/null 2>&1; then echo 'git is in the Safe-Chain image' >&2; exit 1; fi",
    ],
  );
  return {
    base: debianBase(BOX_DEFAULTS.debian, BOX_DEFAULTS.debianSha256),
    files: {
      [BUILD_BOOTSTRAP_SCRIPT]: bootstrap,
      [BUILD_SYSTEM_SCRIPT]: system,
      [BUILD_STEPS_SCRIPT]: build,
      [SAFE_CHAIN_BUILD_FILES.start]: safeChainStartScript(),
      [SAFE_CHAIN_BUILD_FILES.restart]: safeChainRestartScript(),
      [SAFE_CHAIN_BUILD_FILES.holder]: holderScript(),
    },
  };
}

/** `dipo-box:<sha256 of the Safe-Chain build plan>`: the one Safe-Chain image of this dipo. */
export function safeChainImageTag(plan: SafeChainBuildPlan = safeChainBuildPlan()): string {
  const hash = createHash("sha256").update("dipo Safe-Chain image (DIPO-343)\n").update(plan.base);
  for (const name of Object.keys(plan.files).toSorted()) {
    hash.update(`\n${name}\n${plan.files[name] ?? ""}`);
  }
  return `${BOX_IMAGE_REPOSITORY}:${hash.digest("hex")}`;
}

/**
 * The two lines Safe-Chain 1.5.30 writes to its log file for a refusal, as read from its release binary
 * (DIPO-376), one JSON object per line with the line in `message`:
 *
 *   Safe-chain: Package safe-chain-test@0.0.1-security is marked as malware: MALWARE
 *   Safe-chain: Blocking request to https://registry.npmjs.org/safe-chain-test/-/safe-chain-test-0.0.1-security.tgz
 *
 * A malware refusal writes both; a refusal by its minimum package age check writes only the
 * second (its package check wrote `... is clean` before). Its 403 reaches the installer with
 * `Forbidden - blocked by safe-chain`, which no log line holds. A Safe-Chain release that words
 * them otherwise fails the real-box test (safe-chain-refusals.box.test.ts).
 */
export const SAFE_CHAIN_REFUSAL_LINES = {
  blocking: "Safe-chain: Blocking request to ",
  malware: " is marked as malware: ",
} as const;

const BLOCKING_LINE = /^Safe-chain: Blocking request to (\S+)$/;
const MALWARE_LINE = /^Safe-chain: Package (\S+) is marked as malware: (\S.*)$/;

/**
 * The Safe-Chain box's clock against the Mac's (DIPO-396): the box's time minus the Mac's, in
 * milliseconds, as the range one command in the box bounds it to.
 */
export interface ClockOffset {
  readonly low: number;
  readonly high: number;
}

/**
 * Where a session started in each Safe-Chain log (DIPO-376): the box whose logs they are and the
 * complete lines each held then; null for a log that could not be read then, and a null box when
 * no Safe-Chain box ran. With the box's clock against the Mac's then and the Mac's time the mark
 * began, in ms (DIPO-396); null when either could not be read.
 */
export interface SafeChainMark {
  readonly box: string | null;
  readonly lines: Readonly<Record<SafeChainEcosystem, number | null>>;
  readonly clock: ClockOffset | null;
  readonly markedAt: number | null;
}

/**
 * A run's Safe-Chain record (DIPO-376, `runs.safe_chain`): every refusal its sessions met and every
 * session log that could not be read, kept when each session ended, so the worker's next turn and
 * the reviewer have them after the Safe-Chain box is gone; and the mark of the session in progress,
 * null between sessions.
 */
export interface SafeChainRecord extends SafeChainFound {
  readonly mark: SafeChainMark | null;
}

/** The record of a run no session marked yet. */
export const EMPTY_SAFE_CHAIN_RECORD: SafeChainRecord = { refusals: [], unknown: [], mark: null };

/** The most refusals a run's record keeps; past it, only their count (`omitted`). */
export const SAFE_CHAIN_RECORD_MAX = 100;
/** The longest package name or reason kept from Safe-Chain's log, in characters. */
export const SAFE_CHAIN_TEXT_MAX = 200;

/**
 * Pure: log text as one safe line (DIPO-376): each control character, newline and line separator
 * (as a decoded URL can hold them) as `?`, cut to `SAFE_CHAIN_TEXT_MAX`. So no text from the log
 * can start a line of its own where it is quoted.
 */
export function cleanLogText(text: string): string {
  return Array.from(text, (char) => (isControl(char.codePointAt(0) ?? 0) ? "?" : char))
    .join("")
    .slice(0, SAFE_CHAIN_TEXT_MAX);
}

/** A C0 or C1 control character, DEL, or a Unicode line or paragraph separator. */
function isControl(code: number): boolean {
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
}

/**
 * Pure: the run's record with one session's read added (DIPO-376), each package once per ecosystem
 * and each unknown log once, at most `SAFE_CHAIN_RECORD_MAX` refusals; the rest are counted in
 * `omitted`. The mark is cleared: the session was read.
 */
export function addSafeChainFound(stored: SafeChainRecord, found: SafeChainFound): SafeChainRecord {
  const all = uniqueBy([...stored.refusals, ...found.refusals], refusalKey);
  const omitted =
    (stored.omitted ?? 0) + (found.omitted ?? 0) + Math.max(0, all.length - SAFE_CHAIN_RECORD_MAX);
  return {
    refusals: all.slice(0, SAFE_CHAIN_RECORD_MAX),
    unknown: uniqueBy([...stored.unknown, ...found.unknown], unknownKey),
    ...(omitted === 0 ? {} : { omitted }),
    mark: null,
  };
}

/** The reason of a refusal Safe-Chain's malware list names, from its status (`MALWARE`). */
function malwareReason(status: string): string {
  return `Aikido's malware list marks it ${status}`;
}

/** The reason of a refusal with no malware line: in 1.5.30 the minimum package age check. */
export const MINIMUM_AGE_REASON =
  "the version is newer than Safe-Chain's minimum package age, so it was released too recently";

/** Lower case with each run of `-`, `_` and `.` as one `-`, as npm and PyPI file names compare. */
function normalName(text: string): string {
  return text.toLowerCase().replaceAll(/[-_.]+/g, "-");
}

/** A package as its registry names it, from a refused URL or a malware line (DIPO-396). */
interface PackageId {
  readonly name: string;
  readonly version: string;
}

/** The wheel suffix and the source distribution suffixes of a PyPI file. */
const PYPI_SDIST = [".tar.gz", ".tar.bz2", ".tar.xz", ".tgz", ".zip"] as const;

/**
 * Pure: the package a refused `url` asks for (DIPO-396), by its whole path: for npm the full name,
 * its scope included, from `/<name>/-/<base>-<version>.tgz`; for PyPI the name and version of the
 * whole file name, a wheel's or a source distribution's. Null for a path of another shape.
 */
function packageOfUrl(ecosystem: SafeChainEcosystem, url: string): PackageId | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (ecosystem === "npm") {
    const match = /^\/((?:@[^/@]+\/)?[^/@]+)\/-\/([^/]+)\.tgz$/.exec(path);
    const name = match?.[1];
    const file = match?.[2];
    if (name === undefined || file === undefined) return null;
    const base = name.slice(name.lastIndexOf("/") + 1);
    const version = file.startsWith(`${base}-`) ? file.slice(base.length + 1) : "";
    return version === "" ? null : { name, version };
  }
  const file = path.slice(path.lastIndexOf("/") + 1);
  if (file.endsWith(".whl")) {
    // name-version(-build)?-python-abi-platform.whl
    const parts = file.slice(0, -".whl".length).split("-");
    const [name, version] = parts;
    return parts.length < 5 ||
      name === undefined ||
      version === undefined ||
      name === "" ||
      version === ""
      ? null
      : { name, version };
  }
  const suffix = PYPI_SDIST.find((end) => file.endsWith(end));
  if (suffix === undefined) return null;
  const stem = file.slice(0, -suffix.length);
  const cut = stem.lastIndexOf("-");
  return cut <= 0 || cut === stem.length - 1
    ? null
    : { name: stem.slice(0, cut), version: stem.slice(cut + 1) };
}

/** `name@version` of a malware line as a package; null when it names no version. */
function packageOfLine(pkg: string): PackageId | null {
  const at = pkg.lastIndexOf("@");
  return at <= 0 || at === pkg.length - 1
    ? null
    : { name: pkg.slice(0, at), version: pkg.slice(at + 1) };
}

/**
 * True when both name the same package: npm by its full name and version, PyPI by its normalised
 * name (PEP 503) and version.
 */
function samePackage(ecosystem: SafeChainEcosystem, a: PackageId, b: PackageId | null): boolean {
  if (b === null) return false;
  if (ecosystem === "npm") {
    return a.name.toLowerCase() === b.name.toLowerCase() && a.version === b.version;
  }
  return (
    normalName(a.name) === normalName(b.name) && a.version.toLowerCase() === b.version.toLowerCase()
  );
}

/**
 * True when the file `url` asks for may be `pkg` (`name@version`) by its base name only: its name
 * starts `base-version`. A malware line that may be the package but is not it by its full identity
 * makes the pair ambiguous (DIPO-396).
 */
function fileOf(url: string, pkg: string): boolean {
  const at = pkg.lastIndexOf("@");
  if (at <= 0) return false;
  const name = pkg.slice(0, at);
  const base = name.slice(name.lastIndexOf("/") + 1);
  const want = normalName(`${base}-${pkg.slice(at + 1)}`);
  const file = normalName(fileName(url));
  return file === want || file.startsWith(`${want}-`);
}

/** The last path segment of `url`, decoded; the URL itself when it has none. */
function fileName(url: string): string {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return url;
  }
  const last = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(last) || url;
  } catch {
    return last || url;
  }
}

/**
 * The `message` of one log line and its `timestamp` in milliseconds since the epoch (null when it
 * names none that parses), or null for a line that is not Safe-Chain's JSON.
 */
function messageOfLine(
  line: string,
): { readonly message: string; readonly at: number | null } | null {
  try {
    const value = JSON.parse(line) as { message?: unknown; timestamp?: unknown } | null;
    if (typeof value?.message !== "string") return null;
    const at = typeof value.timestamp === "string" ? Date.parse(value.timestamp) : Number.NaN;
    return { message: value.message, at: Number.isFinite(at) ? at : null };
  } catch {
    return null;
  }
}

/** One refusal in a Safe-Chain log, with when Safe-Chain wrote it (DIPO-396). */
export interface SafeChainLogRefusal {
  readonly refusal: SafeChainRefusal;
  /**
   * True when its Blocking line does not pair with one malware line by the package's full identity
   * while a malware line not paired yet may be its package: its name and reason are not known.
   */
  readonly ambiguous?: true;
  /**
   * The `timestamp` of its `Blocking request` line, by the Safe-Chain box's clock, in milliseconds
   * since the epoch; null when the line names none.
   */
  readonly at: number | null;
}

/**
 * Pure: the refusals in lines of one Safe-Chain log file (`safeChainLogFile`), in log order. Each
 * `Blocking request` line is one refusal, at its own time. Its package and reason come from the
 * latest earlier malware line of the same file not paired yet that names the same package as the
 * requested URL, by its full identity (`packageOfUrl`: the npm scope included, the whole PyPI
 * file name), since requests run side by side and lines interleave. Without one it was the minimum
 * package age check, unless a malware line not paired yet may still be its package by base name:
 * then it is `ambiguous` (DIPO-396). Lines of any other kind are left out.
 */
export function safeChainRefusalsOf(
  ecosystem: SafeChainEcosystem,
  log: string,
): SafeChainLogRefusal[] {
  const malware: { pkg: string; status: string; paired: boolean }[] = [];
  const refusals: SafeChainLogRefusal[] = [];
  for (const line of log.split("\n")) {
    const read = messageOfLine(line.trim());
    if (read === null) continue;
    const { message, at } = read;
    const marked = MALWARE_LINE.exec(message);
    if (marked !== null) {
      malware.push({ pkg: marked[1] ?? "", status: (marked[2] ?? "").trim(), paired: false });
      continue;
    }
    const blocking = BLOCKING_LINE.exec(message);
    if (blocking === null) continue;
    const url = blocking[1] ?? "";
    const asked = packageOfUrl(ecosystem, url);
    const verdict =
      asked === null
        ? undefined
        : malware.findLast(
            (entry) => !entry.paired && samePackage(ecosystem, asked, packageOfLine(entry.pkg)),
          );
    if (verdict === undefined) {
      const ambiguous = malware.some((entry) => !entry.paired && fileOf(url, entry.pkg));
      refusals.push({
        refusal: { ecosystem, package: cleanLogText(fileName(url)), reason: MINIMUM_AGE_REASON },
        at,
        ...(ambiguous ? { ambiguous } : {}),
      });
      continue;
    }
    verdict.paired = true;
    refusals.push({
      refusal: {
        ecosystem,
        package: cleanLogText(verdict.pkg),
        reason: cleanLogText(malwareReason(verdict.status)),
      },
      at,
    });
  }
  return refusals;
}

// ---------------------------------------------------------------------------------------------
// Which box asked (DIPO-396).
//
// One Safe-Chain box serves every box, and its log names no client. dipo's web proxy knows the
// client of each registry tunnel it sends to Safe-Chain: the box whose proxy password the tunnel
// carried (`BoxAdmissions`), kept with the Mac's time it opened and closed (`RegistryTunnels`).
// Safe-Chain writes a refusal while the tunnel that asked is open, so the refusal's time, moved to
// the Mac's clock, names its box when exactly one box had a tunnel of that ecosystem open then.
// Anything else is unknown, never a refusal of one box.

/**
 * Who had a registry tunnel of one ecosystem open in a span of the Mac's time (`RegistryTunnels`):
 * each client box, null for a tunnel that named no box dipo admitted; or `forgotten` when the span
 * reaches back past the tunnels dipo still keeps.
 */
export type RegistryClients =
  | { readonly kind: "seen"; readonly boxes: readonly (string | null)[] }
  | { readonly kind: "forgotten" };

/** How far the Safe-Chain box's clock may move against the Mac's in one session, in ms. */
export const SAFE_CHAIN_CLOCK_DRIFT_MS = 500;
/** Added to each side of a refusal's span on the Mac's clock: timer and log granularity, in ms. */
export const SAFE_CHAIN_TIME_SLACK_MS = 250;

/**
 * Pure: the box's clock against the Mac's from `text`, what `date -u +%s.%N` printed in the box
 * while the Mac's clock read from `before` to `after` (ms). Null when it does not parse.
 */
export function boxClockOffset(text: string, before: number, after: number): ClockOffset | null {
  const match = /^(\d{1,12})\.(\d{1,9})$/.exec(text.trim());
  if (match === null || after < before) return null;
  const digits = match[2] ?? "";
  const ms = Number(match[1]) * 1_000 + Math.floor(Number(digits.padEnd(9, "0")) / 1_000_000);
  // Fewer than three digits of the fraction: the box's time is known only to that resolution.
  const resolution = digits.length >= 3 ? 1 : 10 ** (3 - digits.length);
  return { low: ms - after, high: ms + resolution - before };
}

/**
 * A session's clock (DIPO-396): the box's clock against the Mac's over it, and the Mac's time from
 * its mark to the end of its read, in ms, within which every refusal it read was written.
 */
export interface SessionClock extends ClockOffset {
  readonly from: number;
  readonly to: number;
}

/** The unknown cause of a box clock that moved against the Mac's. */
const CLOCK_MOVED = "while the Safe-Chain box's clock moved against the Mac's";

/**
 * Pure: the session's clock, from its start (`mark`) and its end (`read`, with the Mac's time its
 * read ended): the range of the box's clock both allow, widened by `SAFE_CHAIN_CLOCK_DRIFT_MS`. A
 * string says why there is none: a clock or a mark time that could not be read, or a clock that
 * moved further than that. A jump undone by the end passes here; `refusalsOfBox` catches it when
 * it moves a refusal out of the session.
 */
export function sessionClockOffset(
  mark: Pick<SafeChainMark, "clock" | "markedAt">,
  read: { readonly clock: ClockOffset | null; readonly at: number },
): SessionClock | string {
  if (mark.clock === null || mark.markedAt === null || read.clock === null) {
    return "while the Safe-Chain box's clock could not be read";
  }
  const low = Math.max(mark.clock.low, read.clock.low) - SAFE_CHAIN_CLOCK_DRIFT_MS;
  const high = Math.min(mark.clock.high, read.clock.high) + SAFE_CHAIN_CLOCK_DRIFT_MS;
  return low > high || mark.markedAt > read.at
    ? CLOCK_MOVED
    : { low, high, from: mark.markedAt, to: read.at };
}

/** The unknown of a refusal whose box cannot be told, by why. */
function untied(ecosystem: SafeChainEcosystem, why: string): SafeChainUnknown {
  return {
    ecosystem,
    why: `Safe-Chain refused a package ${why}, so dipo cannot tell which box asked for it`,
  };
}

/** The unknown of its own box's refusal whose package dipo cannot name (`ambiguous`). */
const UNNAMED = (ecosystem: SafeChainEcosystem): SafeChainUnknown => ({
  ecosystem,
  why: "Safe-Chain refused a package whose log lines dipo cannot pair with one package name",
});

/** Why a refusal is tied to none of `boxes`, the clients of the tunnels open then. */
function whyUntied(boxes: readonly (string | null)[]): string {
  if (boxes.length === 0) return "while no box had a registry tunnel open";
  if (boxes.includes(null))
    return "while a registry tunnel that named no box dipo admitted was open";
  return "while more than one box had a registry tunnel open";
}

/**
 * Pure: of the refusals a session read (`logged`), the ones box `client` asked for, and an unknown
 * for each one whose box cannot be told (file section above). A refusal another box asked for, the
 * only one with a registry tunnel of its ecosystem open then, is left out. `offset` is the session's
 * `sessionClockOffset`; `clientsDuring` names who had a tunnel open in a span of the Mac's time.
 * A refusal whose span on the Mac's clock lies outside the session is unknown: the box's clock
 * jumped. One its box asked for whose package is `ambiguous` is unknown too. The unknown names no
 * package, since it may be another box's.
 */
export function refusalsOfBox(
  logged: readonly SafeChainLogRefusal[],
  client: string,
  offset: SessionClock | string,
  clientsDuring: (ecosystem: SafeChainEcosystem, from: number, to: number) => RegistryClients,
): { readonly refusals: SafeChainRefusal[]; readonly unknown: SafeChainUnknown[] } {
  const refusals: SafeChainRefusal[] = [];
  const unknown: SafeChainUnknown[] = [];
  for (const { refusal, at, ambiguous } of logged) {
    const { ecosystem } = refusal;
    if (typeof offset === "string") {
      unknown.push(untied(ecosystem, offset));
      continue;
    }
    if (at === null) {
      unknown.push(untied(ecosystem, "on a log line that names no time"));
      continue;
    }
    const from = at - offset.high - SAFE_CHAIN_TIME_SLACK_MS;
    const to = at - offset.low + SAFE_CHAIN_TIME_SLACK_MS;
    if (to < offset.from || from > offset.to) {
      unknown.push(untied(ecosystem, `at a time outside the session, ${CLOCK_MOVED}`));
      continue;
    }
    const clients = clientsDuring(ecosystem, from, to);
    if (clients.kind === "forgotten") {
      unknown.push(untied(ecosystem, "longer ago than dipo keeps its registry tunnels"));
      continue;
    }
    const boxes = [...new Set(clients.boxes)];
    const only = boxes.length === 1 ? boxes[0] : undefined;
    // One another box asked for, the only one that could have then, is neither its nor unknown.
    if (only === client && ambiguous === true) unknown.push(UNNAMED(ecosystem));
    else if (only === client) refusals.push(refusal);
    else if (typeof only !== "string") unknown.push(untied(ecosystem, whyUntied(boxes)));
  }
  return { refusals, unknown };
}

function isEcosystem(value: unknown): value is SafeChainEcosystem {
  return (SAFE_CHAIN_ECOSYSTEMS as readonly unknown[]).includes(value);
}

function isRefusal(value: unknown): value is SafeChainRefusal {
  const item = value as Partial<Record<keyof SafeChainRefusal, unknown>> | null;
  return (
    isEcosystem(item?.ecosystem) &&
    typeof item?.package === "string" &&
    typeof item.reason === "string"
  );
}

function isUnknown(value: unknown): value is SafeChainUnknown {
  const item = value as Partial<Record<keyof SafeChainUnknown, unknown>> | null;
  return isEcosystem(item?.ecosystem) && typeof item?.why === "string";
}

function clockOf(value: unknown): ClockOffset | null {
  const clock = value as Partial<Record<keyof ClockOffset, unknown>> | null;
  const { low, high } = clock ?? {};
  return typeof low === "number" &&
    typeof high === "number" &&
    Number.isFinite(low) &&
    Number.isFinite(high) &&
    low <= high
    ? { low, high }
    : null;
}

function markOf(value: unknown): SafeChainMark | null {
  const mark = value as {
    box?: unknown;
    lines?: Record<string, unknown>;
    clock?: unknown;
    markedAt?: unknown;
  } | null;
  if (mark === null || typeof mark !== "object") return null;
  const box = typeof mark.box === "string" ? mark.box : null;
  const count = (ecosystem: SafeChainEcosystem): number | null => {
    const lines = mark.lines?.[ecosystem];
    return typeof lines === "number" && Number.isSafeInteger(lines) && lines >= 0 ? lines : null;
  };
  const markedAt =
    typeof mark.markedAt === "number" && Number.isFinite(mark.markedAt) ? mark.markedAt : null;
  return {
    box,
    lines: { npm: count("npm"), pypi: count("pypi") },
    clock: clockOf(mark.clock),
    markedAt,
  };
}

/**
 * Pure: the run's Safe-Chain record from its stored JSON (`runs.safe_chain`). Text that does not
 * parse keeps one unknown log per ecosystem, so a broken record never reads as no refusals.
 */
export function parseSafeChainRecord(text: string): SafeChainRecord {
  const value = ((): Partial<Record<keyof SafeChainRecord, unknown>> | null => {
    try {
      return JSON.parse(text) as Partial<Record<keyof SafeChainRecord, unknown>> | null;
    } catch {
      return null;
    }
  })();
  if (value === null || !Array.isArray(value.refusals) || !Array.isArray(value.unknown)) {
    return {
      refusals: [],
      unknown: SAFE_CHAIN_ECOSYSTEMS.map((ecosystem) => ({
        ecosystem,
        why: "dipo's stored record of its Safe-Chain refusals cannot be read",
      })),
      mark: null,
    };
  }
  const omitted =
    typeof value.omitted === "number" && Number.isSafeInteger(value.omitted) && value.omitted > 0
      ? value.omitted
      : 0;
  return {
    refusals: value.refusals.filter(isRefusal),
    unknown: value.unknown.filter(isUnknown),
    ...(omitted === 0 ? {} : { omitted }),
    mark: value.mark === null || value.mark === undefined ? null : markOf(value.mark),
  };
}
