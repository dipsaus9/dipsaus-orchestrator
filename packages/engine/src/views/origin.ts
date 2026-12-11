// Where a story came from, in the retro's words (0022, 0026): the lines the chat's `story`, `history`
// and `run` tools show, so a fix the chat proposed reads as "chat fix". Nothing for a story whose
// origin was not kept.

import { RETRO_ORIGIN_WORDS, RETRO_ORIGINS } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";

/** `origin: <words>` of the story `key`, or no line. */
export function originLines(office: OfficeHandle, key: string | null): string[] {
  if (key === null) return [];
  const row = office.get<{ origin: string | null }>(
    "select origin from stories where office_id = $office_id and key = $key",
    { key },
  );
  const origin = RETRO_ORIGINS.find((candidate) => candidate === row?.origin);
  return origin === undefined ? [] : [`origin: ${RETRO_ORIGIN_WORDS[origin]}`];
}
