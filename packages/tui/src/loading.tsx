// The loading screen (0009, DIPO-555): drawn alone, with no header, rooms, body or footer, from the
// connect until the daemon runs and the chosen office is open, and again while the daemon is held
// for its database. The first line says dipo is starting; the line under it names the step it
// waits on, or the database problem with the two keys that work there (`l` the log, `c` the backup
// path). `run.tsx` draws it while it connects; the App draws it in place of the whole frame.

import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { DatabaseUnavailableDetails, OfficeId } from "@dipsaus-orchestrator/contract";
import { Box, Text } from "ink";
import { useEffect, useRef, useState } from "react";

import { Colored } from "./colour";
import type { ModeAction } from "./mode";
import type { Display } from "./options";
import { DAEMON_LOGS_COMMAND, databaseHeld } from "./states";
import { glyphs } from "./views";

/** What the loading screen waits on. */
export type LoadingStep =
  | { readonly kind: "connecting" }
  | { readonly kind: "starting" }
  | { readonly kind: "recovering" }
  | { readonly kind: "opening"; readonly office: string };

/** The step line, as it stands under `dipo · starting…`. */
export function stepText(step: LoadingStep, ellipsis: string): string {
  switch (step.kind) {
    case "connecting":
      return `connecting to the daemon${ellipsis}`;
    case "starting":
      return `starting the daemon${ellipsis}`;
    case "recovering":
      return `the daemon is recovering its offices${ellipsis}`;
    default:
      return `opening ${step.office}${ellipsis}`;
  }
}

/**
 * The step of a connected store: the daemon is starting or recovering, or it runs and the office is
 * opening, `office` being the name of the one chosen or about to be (null: none known yet).
 */
export function connectedStep(state: OfficeStoreState, office: string | null): LoadingStep {
  if (state.connection !== "open") return { kind: "connecting" };
  if (state.daemon === "running" && office !== null) return { kind: "opening", office };
  return { kind: "recovering" };
}

/** S8 recovering because of the database: the reason, the backup, what is safe, the two keys. */
export function DatabaseBody(props: {
  readonly database: DatabaseUnavailableDetails;
  readonly display: Display;
}) {
  const { database, display } = props;
  return (
    <Box flexDirection="column">
      <Text>
        {"  "}
        <Colored display={display} role="acc">
          !
        </Colored>{" "}
        <Colored display={display} role="hi">
          Database unavailable
        </Colored>
      </Text>
      <Text> </Text>
      <Text>
        <Colored display={display} role="dim">
          {"    reason  "}
        </Colored>
        {database.reason}
      </Text>
      {database.backup === undefined ? null : (
        <Text wrap="truncate-end">
          <Colored display={display} role="dim">
            {"    backup  "}
          </Colored>
          {database.backup}
        </Text>
      )}
      <Text> </Text>
      <Colored display={display} role="dim">
        {"    Stories and code are safe: they live in git."}
      </Colored>
      <Colored display={display} role="dim">
        {"    Only run history is at stake."}
      </Colored>
      <Text> </Text>
      <Text>
        {"    "}
        <Colored display={display} role="acc">
          l
        </Colored>
        {" open daemon log"}
        {database.backup === undefined ? null : (
          <>
            {"   "}
            <Colored display={display} role="acc">
              c
            </Colored>
            {" copy the backup path"}
          </>
        )}
      </Text>
      <Colored display={display} role="dim">
        {`    $ ${DAEMON_LOGS_COMMAND}`}
      </Colored>
    </Box>
  );
}

/** What the loading screen shows under its first line. */
export type LoadingBody =
  | { readonly step: LoadingStep }
  | { readonly database: DatabaseUnavailableDetails };

/** The loading screen: the first line, then the step or the database problem, then `message`. */
export function Loading(props: {
  readonly display: Display;
  readonly body: LoadingBody;
  /** A line under the body, such as the quit hint or what a key did; none when null. */
  readonly message: string | null;
}) {
  const { display, body, message } = props;
  const { dot, ellipsis } = glyphs(display.ascii);
  return (
    <Box flexDirection="column">
      <Text>{` dipo ${dot} starting${ellipsis}`}</Text>
      {"database" in body ? (
        <>
          <Text> </Text>
          <DatabaseBody database={body.database} display={display} />
        </>
      ) : (
        <Colored display={display} role="dim">
          {` ${stepText(body.step, ellipsis)}`}
        </Colored>
      )}
      {message === null ? null : <Text>{` ${message}`}</Text>}
    </Box>
  );
}

/** Errors a read of the office gets while the daemon recovers: the store reads again on its own. */
const RETRIED_CODES: readonly string[] = ["engine.recovering", "database.unavailable"];

/**
 * What the App waits on before its frame shows (DIPO-555): the connection open, the daemon
 * running, and the office open with its snapshot applied and its stream live; with no office
 * registered, or none that opens, the daemon running is enough and Offices opens. Once reached it
 * stays reached. A held database shows the loading screen whenever it is reported.
 */
/** The office the loading screen opens, and whether it is open, or none was found. */
type Chosen = OfficeId | "none" | null;

/** True when the daemon runs and, when the App opens the office itself, the office is open and live. */
function isReady(state: OfficeStoreState, open: Open | undefined, chosen: Chosen): boolean {
  if (state.connection !== "open" || state.daemon !== "running") return false;
  const live = state.live && !state.loading;
  if (open === undefined) return state.office === null || live;
  return chosen === "none" || (chosen !== null && state.office === chosen && live);
}

/** The office the App opens: the one asked for, else the first registered; null when none is. */
function officeToOpen(state: OfficeStoreState, open: Open | undefined) {
  if (open === undefined) return null;
  return state.offices.find((entry) => entry.office === open.office) ?? state.offices[0] ?? null;
}

/** The office the App opens on its own once the daemon runs (`AppProps.open`). */
export interface Open {
  readonly office: OfficeId | null;
}

export function useLoading(
  store: OfficeStore,
  state: OfficeStoreState,
  open: Open | undefined,
  dispatch: (action: ModeAction) => void,
): { readonly loading: boolean; readonly body: LoadingBody } {
  const [chosen, setChosen] = useState<Chosen>(null);
  const [reached, setReached] = useState(false);
  const started = useRef(false);
  const target = officeToOpen(state, open);
  // The store is live on the software stream while no office is open.
  useEffect(() => {
    const running = state.connection === "open" && state.daemon === "running";
    if (open === undefined || started.current || !running || !state.live) return;
    started.current = true;
    const none = () => {
      setChosen("none");
      dispatch({ type: "switcher", index: 0 });
    };
    if (target === null) return none();
    setChosen(target.office);
    void store.open(target.office).then((outcome) => {
      if (!outcome.ok && !RETRIED_CODES.includes(outcome.error.code)) none();
    });
  });
  const there = isReady(state, open, chosen);
  useEffect(() => {
    if (there) setReached(true);
  }, [there]);
  const held = databaseHeld(state);
  const name = (chosen !== null && chosen !== "none" ? chosen : target?.office) ?? null;
  const office = state.offices.find((entry) => entry.office === name)?.name ?? name;
  const body: LoadingBody =
    held && state.database !== null
      ? { database: state.database }
      : { step: connectedStep(state, office) };
  return { loading: held || !(there || reached), body };
}
