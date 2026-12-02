// The evidence of a rejected `system/init` (DIPO-571, 0008): what the adapter saw when the session
// started, as opaque text. The engine stores it as an `init-rejected` run step and never reads it,
// so the Claude specifics stay here. Pure: it reads the parser state before the init line and the
// init line as received.
//
// Not gathered: the box user's settings file and the model environment variables. The settings
// file is inside the box image and dipo does not read it, and the box gets no model variable
// (`boxModelEnvironment`), so neither can be read at the init without a command in the box.

import type { ClaudeParseState } from "./interpret";

export function initEvidence(
  init: unknown,
  state: Pick<ClaudeParseState, "plannedModel" | "acceptedModels" | "lastRateLimit" | "lastRetry">,
): string {
  return [
    `init line: ${JSON.stringify(init)}`,
    `planned model (the argv --model): ${state.plannedModel ?? "none"}`,
    `last rate limit line: ${state.lastRateLimit ?? "none"}`,
    `last retry line: ${state.lastRetry ?? "none"}`,
    `accepted models: ${state.acceptedModels.length > 0 ? state.acceptedModels.join(", ") : "none"}`,
  ].join("\n");
}
