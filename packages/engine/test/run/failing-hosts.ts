// Test helpers (DIPO-564): the daemon's host starter with the settlement, whose spawn starts
// nothing and whose start probe finds no process, so every start fails after its pending row was
// written; and a re-attach on which nothing is alive and no socket answers, which settles such a
// row at its launch deadline.

import type { Clock } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../../src/db/office";
import { type PendingSettler, settlingHosts, systemHostStarter } from "../../src/run/hosts";
import type { HostStarter } from "../../src/run/launch";
import { RunReattacher, type RunReattacherDeps } from "../../src/run/reattach";

/** A starter whose every start throws `PendingHostError`, its row handed to `settler`. */
export function failingHosts(
  clock: Clock,
  runtimeDir: string,
  settler: () => PendingSettler | null,
): HostStarter {
  return settlingHosts(
    systemHostStarter({
      clock,
      runtimeDir,
      dipoCommand: ["/opt/dipo"],
      env: {},
      probe: async () => null,
      spawnDetached: () => ({ pid: 999_999 }),
    }),
    settler,
  );
}

/**
 * Re-attach of `office` with no live host and no socket that answers. Without `control` it settles
 * session runs only: run control and ingestion are never reached for them.
 */
export function quietReattacher(
  clock: Clock,
  office: OfficeHandle,
  parts: Partial<Pick<RunReattacherDeps, "control" | "ingest">> = {},
): RunReattacher {
  return new RunReattacher({
    clock,
    offices: { get: () => office },
    probe: async () => null,
    signal: () => false,
    connect: async () => ({ ok: false, reason: "unreachable" }),
    ingest: parts.ingest ?? (unreached as unknown as RunReattacherDeps["ingest"]),
    control: parts.control ?? (unreached as unknown as RunReattacherDeps["control"]),
    adapter: () => null,
    initialState: () => ({}),
    caps: () => null,
  });
}

const unreached = new Proxy(
  {},
  {
    get: (_target, name) => () => {
      throw new Error(`a session run's settlement reached ${String(name)}`);
    },
  },
);
