// The Mac's local network for the escape probe (DIPO-640): its own IPv4 address there and its
// router, read at run time so neither ever enters the repository.
//
// - The address is the IPv4 address of an active `en*` interface (Wi-Fi or Ethernet), never a
//   VPN's `utun*` or any other: a VPN's default route says nothing of the local network.
// - The router is that interface's DHCP router (`ipconfig getoption <if> router`). Of several
//   `en*` interfaces with an address, the first with a router wins.
// - What cannot be found is a reason, and each line that needs it is skipped with it.
// - Neither address is ever printed or written: `hideAddresses` puts each line's text through it,
//   and `macLanFacts` names them by role.

import type { NetworkInterfaceInfo } from "node:os";
import { isIP } from "node:net";

import type { Spawn } from "@dipsaus-orchestrator/contract";

/** macOS's `ipconfig`, which reads what DHCP gave an interface. */
export const IPCONFIG = "/usr/sbin/ipconfig";
/** The names of the Mac's own network interfaces; `utun*`, `bridge*` and the rest are not. */
const LAN_INTERFACE = /^en\d+$/;

/** The roles the two addresses take in every line the escape probe prints. */
export const LAN_ROLE = "the Mac's local-network address";
export const ROUTER_ROLE = "the router";

export interface MacLan {
  /** The `en*` interface the address is on; null when none has one. */
  readonly interfaceName: string | null;
  /** The Mac's IPv4 address on its local network; null with `addressSkip`. */
  readonly address: string | null;
  /** The local network's router; null with `routerSkip`. */
  readonly router: string | null;
  /** Why the lines of the Mac's local-network address cannot run; null when they can. */
  readonly addressSkip: string | null;
  /** Why the router's lines cannot run; null when they can. */
  readonly routerSkip: string | null;
}

export interface MacLanDeps {
  readonly spawn: Spawn;
  readonly env: Readonly<Record<string, string>>;
  /** The Mac's interfaces, as `os.networkInterfaces()` gives them. */
  readonly interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
}

/** The interface's own IPv4 address: not internal, not link-local. */
function ownIpv4(entries: readonly NetworkInterfaceInfo[]): string | null {
  const found = entries.find(
    (entry) => entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("169.254."),
  );
  return found?.address ?? null;
}

/** What DHCP gave `name` as its router, or null: nothing, not IPv4, or the call failed. */
async function dhcpRouter(deps: MacLanDeps, name: string): Promise<string | null> {
  try {
    const child = deps.spawn({
      cmd: [IPCONFIG, "getoption", name, "router"],
      env: { ...deps.env },
    });
    const [out, exit] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    const router = out.trim();
    return exit.code === 0 && isIP(router) === 4 ? router : null;
  } catch {
    return null;
  }
}

/** Finds the Mac's local-network address and its router (file comment). */
export async function findMacLan(deps: MacLanDeps): Promise<MacLan> {
  const candidates = Object.entries(deps.interfaces())
    .filter(([name]) => LAN_INTERFACE.test(name))
    .flatMap(([name, entries]) => {
      const address = ownIpv4(entries ?? []);
      return address === null ? [] : [{ name, address }];
    })
    .toSorted((a, b) => Number(a.name.slice(2)) - Number(b.name.slice(2)));
  const first = candidates[0];
  if (first === undefined) {
    const why = "no en* interface has an IPv4 address (a VPN's utun* is never taken)";
    return {
      interfaceName: null,
      address: null,
      router: null,
      addressSkip: why,
      routerSkip: why,
    };
  }
  for (const candidate of candidates) {
    const router = await dhcpRouter(deps, candidate.name);
    if (router !== null && router !== candidate.address) {
      return {
        interfaceName: candidate.name,
        address: candidate.address,
        router,
        addressSkip: null,
        routerSkip: null,
      };
    }
  }
  return {
    interfaceName: first.name,
    address: first.address,
    router: null,
    addressSkip: null,
    routerSkip: `no en* interface with an IPv4 address has a DHCP router (${IPCONFIG} getoption <if> router)`,
  };
}

/** `text` with each address of `lan` replaced by its role, so no line shows either. */
export function hideAddresses(text: string, lan: Pick<MacLan, "address" | "router">): string {
  let hidden = text;
  for (const [address, role] of [
    [lan.address, LAN_ROLE],
    [lan.router, ROUTER_ROLE],
  ] as const) {
    if (address !== null) hidden = hidden.replaceAll(address, `<${role}>`);
  }
  return hidden;
}

/** What was found, by role, for the run's facts: never an address. */
export function macLanFacts(lan: MacLan): string[] {
  return [
    lan.address === null
      ? `${LAN_ROLE}: not found, its lines are skipped: ${lan.addressSkip ?? ""}`
      : `${LAN_ROLE}: found on ${lan.interfaceName ?? ""}`,
    lan.router === null
      ? `${ROUTER_ROLE}: not found, its lines are skipped: ${lan.routerSkip ?? ""}`
      : `${ROUTER_ROLE}: found, the DHCP router of ${lan.interfaceName ?? ""}`,
  ];
}

/** A line's test name: as it is, or with why it is skipped when `skip` names a reason. */
export function lineName(name: string, skip: string | null): string {
  return skip === null ? name : `${name} (skipped: ${skip})`;
}
