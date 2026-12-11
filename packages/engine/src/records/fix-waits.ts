// The chat's confirmed fixes that wait for a slot, from stored facts alone (0026, DIPO-598). A fix is
// a story whose origin is `fix` (the start of a fix marks it once its filing landed, `run/fix-starts.ts`);
// it waits while it reads Ready on the base and `fix_starts` has no row for it. Next up, the chain
// and the places read it here, so none of them reads the lane's journal.

import { StoryId, StoryKey } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";

/** A confirmed fix that waits for a slot. */
export interface WaitingFix {
  readonly key: StoryKey;
  readonly story: StoryId;
  /** When the base first showed the story. */
  readonly since: number;
}

interface Row {
  key: string;
  story_id: string;
  first_seen_at: number;
}

/** The fixes waiting for a slot, oldest first. */
export function waitingFixKeys(office: OfficeHandle): WaitingFix[] {
  return office
    .all<Row>(
      `select s.key, s.story_id, s.first_seen_at
         from stories s join backlog_mirror m on m.office_id = s.office_id and m.key = s.key
        where s.office_id = $office_id and s.origin = 'fix' and s.removed_at is null
          and m.kind = 'task' and m.status = 'Ready'
          and not exists (select 1 from fix_starts f
                           where f.office_id = s.office_id and f.story_key = s.key)
        order by s.first_seen_at, s.story_id`,
    )
    .map((row) => ({
      key: StoryKey.parse(row.key),
      story: StoryId.parse(row.story_id),
      since: row.first_seen_at,
    }));
}

/**
 * The keys of the fixes next up never offers: the ones waiting for a slot, and the ones whose start
 * the pickup check refused, which stay Ready for the maintainer's own `dipo run`.
 */
export function unstartedFixKeys(office: OfficeHandle): Set<string> {
  const keys = new Set(waitingFixKeys(office).map((fix) => fix.key as string));
  for (const row of office.all<{ story_key: string }>(
    "select story_key from fix_starts where office_id = $office_id and state = 'refused'",
  )) {
    keys.add(row.story_key);
  }
  return keys;
}

/**
 * What the chat's `why` tool says of a story that is a confirmed fix still waiting for a slot, or
 * that was refused or cancelled; undefined for any other story and for one that started.
 */
export function fixWhyOf(office: OfficeHandle, key: string): string | undefined {
  if (waitingFixKeys(office).some((fix) => fix.key === key)) {
    return "a fix the chat proposed waits for a free slot, and starts first after the maintainer's resumes";
  }
  const row = office.get<{ state: string; why: string | null }>(
    `select f.state, f.why from fix_starts f join stories s
        on s.office_id = f.office_id and s.key = f.story_key
      where f.office_id = $office_id and f.story_key = $key and s.origin = 'fix'
        and f.state in ('refused', 'cancelled')`,
    { key },
  );
  if (row === null) return undefined;
  return `a fix the chat proposed was ${row.state}${row.why === null ? "" : `: ${row.why}`}`;
}
