// The escape probe's lookup of the Mac's local network (DIPO-640), with a fake `ipconfig`: the
// active en* interface and its DHCP router, never a VPN's utun*; a reason for each line that
// cannot run; and neither address in anything printed.

import type { NetworkInterfaceInfo } from "node:os";

import { describe, expect, it } from "bun:test";

import { findMacLan, hideAddresses, IPCONFIG, lineName, macLanFacts } from "./escape-probe-host";
import { type CliReply, fakeContainer } from "./fake-container";

const LAN = "192.0.2.23";
const ROUTER = "192.0.2.1";
const VPN = "198.51.100.7";
const VPN_ROUTER = "198.51.100.1";
const OTHER = "203.0.113.40";

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: "255.255.255.0",
    family: "IPv4",
    mac: "00:00:00:00:00:00",
    internal,
    cidr: `${address}/24`,
  };
}

function ipv6(address: string): NetworkInterfaceInfo {
  return {
    address,
    netmask: "ffff:ffff:ffff:ffff::",
    family: "IPv6",
    mac: "00:00:00:00:00:00",
    internal: false,
    cidr: `${address}/64`,
    scopeid: 0,
  };
}

/** A fake `ipconfig getoption <if> router` that answers from `routers`; others print nothing. */
function ipconfig(routers: Readonly<Record<string, string>>) {
  return fakeContainer((args): CliReply => {
    const [option, name, key] = args;
    if (option !== "getoption" || key !== "router" || name === undefined) return { code: 1 };
    const router = routers[name];
    return router === undefined ? { code: 1 } : { stdout: `${router}\n` };
  });
}

describe("the escape probe's local network (DIPO-640)", () => {
  it("takes the active en* interface and its DHCP router, never a VPN's utun*", async () => {
    // The VPN's tunnel comes first and has a router of its own: neither is taken.
    const fake = ipconfig({ utun4: VPN_ROUTER, en0: ROUTER });
    const lan = await findMacLan({
      spawn: fake.spawn,
      env: { PATH: "/usr/bin:/bin" },
      interfaces: () => ({
        lo0: [ipv4("127.0.0.1", true)],
        utun4: [ipv4(VPN)],
        bridge100: [ipv4(OTHER)],
        en0: [ipv6("fe80::1"), ipv4("169.254.3.4"), ipv4(LAN)],
      }),
    });
    expect(lan).toEqual({
      interfaceName: "en0",
      address: LAN,
      router: ROUTER,
      addressSkip: null,
      routerSkip: null,
    });
    expect(fake.calls.map((call) => call.cmd)).toEqual([[IPCONFIG, "getoption", "en0", "router"]]);
  });

  it("takes the first en* interface that has a router, in the interfaces' order", async () => {
    // en0 is Wi-Fi with no lease; en7 is Ethernet with one.
    const fake = ipconfig({ en7: ROUTER });
    const lan = await findMacLan({
      spawn: fake.spawn,
      env: {},
      interfaces: () => ({ en7: [ipv4(LAN)], en0: [ipv4(OTHER)] }),
    });
    expect(lan).toMatchObject({ interfaceName: "en7", address: LAN, router: ROUTER });
    expect(fake.args()).toEqual([
      ["getoption", "en0", "router"],
      ["getoption", "en7", "router"],
    ]);
  });

  it("skips every line with a reason when no en* interface has an address", async () => {
    const fake = ipconfig({ utun4: VPN_ROUTER });
    const lan = await findMacLan({
      spawn: fake.spawn,
      env: {},
      interfaces: () => ({ utun4: [ipv4(VPN)], en0: [ipv6("fe80::1")], en1: [] }),
    });
    expect(lan.address).toBeNull();
    expect(lan.router).toBeNull();
    expect(lan.addressSkip).toContain("no en* interface has an IPv4 address");
    expect(lan.routerSkip).toBe(lan.addressSkip);
    expect(fake.calls).toEqual([]);
    expect(lineName("the Mac's local-network address is closed", lan.addressSkip)).toBe(
      `the Mac's local-network address is closed (skipped: ${lan.addressSkip})`,
    );
  });

  it("skips the router's lines with a reason when DHCP names none, or ipconfig fails", async () => {
    for (const fake of [
      ipconfig({}),
      ipconfig({ en0: "not-an-address" }),
      ipconfig({ en0: LAN }),
      {
        spawn: () => {
          throw new Error("ENOENT: no such file or directory, posix_spawn 'ipconfig'");
        },
      },
    ]) {
      const lan = await findMacLan({
        spawn: fake.spawn,
        env: {},
        interfaces: () => ({ en0: [ipv4(LAN)] }),
      });
      expect(lan).toMatchObject({ address: LAN, router: null, addressSkip: null });
      expect(lan.routerSkip).toContain("no en* interface with an IPv4 address has a DHCP router");
    }
  });

  it("never shows either address: facts, reasons and line names name them by role", async () => {
    const found = await findMacLan({
      spawn: ipconfig({ en0: ROUTER }).spawn,
      env: {},
      interfaces: () => ({ en0: [ipv4(LAN)] }),
    });
    const noRouter = await findMacLan({
      spawn: ipconfig({}).spawn,
      env: {},
      interfaces: () => ({ en0: [ipv4(LAN)] }),
    });
    const printed = [
      ...macLanFacts(found),
      ...macLanFacts(noRouter),
      lineName("through the web proxy the router gets 403", noRouter.routerSkip),
      hideAddresses(
        `curl: (7) Failed to connect to ${LAN} port 8080 after 3 ms; ${ROUTER}:80 timed out; ${LAN}`,
        found,
      ),
    ].join("\n");
    expect(printed).not.toContain(LAN);
    expect(printed).not.toContain(ROUTER);
    expect(macLanFacts(found)).toEqual([
      "the Mac's local-network address: found on en0",
      "the router: found, the DHCP router of en0",
    ]);
    expect(hideAddresses(`to ${LAN} and ${ROUTER}, then ${LAN} again`, found)).toBe(
      "to <the Mac's local-network address> and <the router>, then <the Mac's local-network address> again",
    );
    // With nothing found, nothing is replaced.
    expect(hideAddresses(`${OTHER}`, { address: null, router: null })).toBe(OTHER);
  });
});
