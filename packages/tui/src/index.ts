export const packageName = "@dipsaus-orchestrator/tui";

export { checkInk } from "./self-check";
export { isRawModeSupported, NO_TTY_MESSAGE, runTui } from "./run";
export type { TuiDeps, TuiSession, TuiStreams } from "./run";
export { queryBackground } from "./theme";
export { fileViewerStore } from "./viewer";
export { fileQueueView } from "./queue-view";
