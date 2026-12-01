// The daemon state screens (0009, DIPO-458; spec.md, States; screens/12-states.txt): the daemon
// stopped body and the lines under the frozen offline body. Each reassures first, then gives the
// cause and one fix. A plain reconcile shows only the header chip. The database problem that holds
// the daemon in `recovering` (DIPO-111, DIPO-120) is on the loading screen (`loading.tsx`, DIPO-555).

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import { Box, Text } from "ink";

import { Colored } from "./colour";
import type { Hint } from "./footer";
import type { Display } from "./options";
import { clockTime, daemonStopped, glyphs, isOffline } from "./views";

/** The daemon screen that replaces the body, or null when the mode's body shows. */
export type DaemonScreen = "stopped" | null;

export function daemonScreen(state: OfficeStoreState): DaemonScreen {
  return daemonStopped(state) ? "stopped" : null;
}

/** True while the daemon is held for its database with the connection open: the loading screen shows. */
export function databaseHeld(state: OfficeStoreState): boolean {
  return !isOffline(state) && state.database !== null;
}

/** The command line that shows the daemon's log. */
export const DAEMON_LOGS_COMMAND = "dipo daemon logs";

/** The footer keys of the daemon stopped screen; only these keys work there (keymap.json). */
export function daemonScreenKeys(): Hint[] {
  return [
    { key: "r", label: "restart daemon", priority: 90 },
    { key: "l", label: "open its log", priority: 80 },
    { key: "q q", label: "quit", priority: 100, side: "right" },
  ];
}

/** S6 daemon stopped: no work is lost, when it was last seen, and the two keys. */
export function DaemonStoppedBody(props: {
  readonly state: OfficeStoreState;
  readonly display: Display;
}) {
  const { state, display } = props;
  const g = glyphs(display.ascii);
  const seen = state.offlineSince === null ? null : `Last seen ${clockTime(state.offlineSince)}`;
  return (
    <Box flexDirection="column">
      <Text> </Text>
      <Text>
        {"    "}
        <Colored display={display} role="err">
          {g.failed}
        </Colored>{" "}
        <Colored display={display} role="hi">
          The office manager isn't running.
        </Colored>
      </Text>
      <Text> </Text>
      <Text>{"      No work is lost. Boxes pause until it's back."}</Text>
      {seen === null ? null : (
        <Colored display={display} role="dim">
          {`      ${seen}`}
        </Colored>
      )}
      <Text> </Text>
      <Text>
        {"      "}
        <Colored display={display} role="acc">
          r
        </Colored>
        {" restart daemon    "}
        <Colored display={display} role="acc">
          l
        </Colored>
        {" open its log"}
      </Text>
    </Box>
  );
}

/** S8 offline: under the frozen body, what happened and that the daemon may still work. */
export function OfflineLines(props: {
  readonly state: OfficeStoreState;
  readonly display: Display;
}) {
  const { state, display } = props;
  const g = glyphs(display.ascii);
  const since = state.offlineSince === null ? "" : ` from ${clockTime(state.offlineSince)}`;
  return (
    <Box flexDirection="column">
      <Text> </Text>
      <Text>
        {"  "}
        <Colored display={display} role="err">
          {g.failed}
        </Colored>{" "}
        <Colored display={display} role="hi">
          {`Lost the daemon. Reconnecting${g.ellipsis}`}
        </Colored>
      </Text>
      <Colored display={display} role="dim">
        {`    What you see is${since}. Actions are off.`}
      </Colored>
      <Colored display={display} role="dim">
        {"    The daemon keeps working if it's still up."}
      </Colored>
    </Box>
  );
}

/** The rows `OfflineLines` takes under the frozen body. */
export const OFFLINE_LINES = 4;
