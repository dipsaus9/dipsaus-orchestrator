// The office summary (0005, 0009): the stories in each queue column,
// the active runs and what waits on the maintainer, derived from the office's rows. `engine.hello`
// and the software stream's `office.summary` take it from `officeSummarySource`. Open questions
// count as waiting on the maintainer; test sessions do not.

import {
  GateId,
  OfficeId,
  type GateView,
  type OfficeSummary,
  type PrivacySetting,
  type QueueColumn,
  RunId,
} from "@dipsaus-orchestrator/contract";

import { type OfficeConfig, PRIVACY_KEYS, privacyOptIns } from "../config";
import type { StateDatabase } from "../db/database";
import type { OfficeHandle } from "../db/office";
import { openQuestions } from "../run-state/questions";
import { activeRuns } from "../records/run-records";
import { slotHolders } from "../run-state/places";
import { openInReview } from "../run/review-rounds";
import { activeStoryViews } from "../views/story";
import type { SummaryUsage } from "../views/usage";
import { workRefOf } from "../views/work";

/** How many stories that are not removed show in each column; columns with none are absent. */
export function columnCounts(office: OfficeHandle): Partial<Record<QueueColumn, number>> {
  const counts: Partial<Record<QueueColumn, number>> = {};
  for (const view of activeStoryViews(office)) {
    counts[view.column] = (counts[view.column] ?? 0) + 1;
  }
  return counts;
}

/**
 * The stories holding a run slot (0002, DIPO-446): the open story runs `slotHolders` counts, the
 * runs open at In Review included, so `dipo daemon status` and the watch header count the same set
 * the run slots use. A story that waits for CI, the maintainer or a park holds none.
 */
export function runningStoryCount(office: OfficeHandle): number {
  return slotHolders(office, openInReview(office)).length;
}

/**
 * The session runs of the office that have not ended (scan sessions). They hold no run slot, so
 * they are shown apart from the running stories (DIPO-446). `leaving` are runs left out: the update
 * does not count an idle chat thread (DIPO-576).
 */
export function sessionRunCount(
  office: OfficeHandle,
  leaving: ReadonlySet<RunId> = new Set(),
): number {
  return activeRuns(office).filter((run) => run.kind === "session" && !leaving.has(run.runId))
    .length;
}

interface OpenGateRow {
  gate_id: string;
  kind: string;
  run_id: string;
  waiting_on: "maintainer" | "rule";
  summary: string;
}

/**
 * Gates of a run that wait for a decision (no `gate_decisions` row), oldest first. The Ready gate
 * and its pickup re-check are decided as they open and have no run, so they never show here.
 */
export function openGateViews(office: OfficeHandle): GateView[] {
  const rows = office.all<OpenGateRow>(
    `select g.gate_id, g.kind, g.run_id, g.waiting_on, g.summary from gates g
      where g.office_id = $office_id and g.run_id is not null and g.waiting_on is not null
        and not exists (select 1 from gate_decisions d
                         where d.office_id = g.office_id and d.gate_id = g.gate_id)
      order by g.opened_at, g.gate_id`,
  );
  return rows.flatMap((row) => {
    const work = workRefOf(office, RunId.parse(row.run_id));
    if (work === null) return [];
    return [
      {
        gate: GateId.parse(row.gate_id),
        work,
        kind: row.kind,
        waitingOn: row.waiting_on,
        summary: row.summary,
      },
    ];
  });
}

export interface OfficeIdentity {
  readonly office: OfficeId;
  readonly name: string;
  readonly path: string;
}

/**
 * What the summary takes from an office's configuration: the privacy opt-ins that are on and the
 * stored-output retention period in days, absent without a valid configuration.
 */
export interface SummarySettings {
  readonly optIns: readonly string[];
  readonly outputRetentionDays?: number;
  /** `caps.parallelRuns`, absent without a valid configuration (DIPO-460). */
  readonly slots?: number;
  /** Each privacy setting with its value and source, absent without a valid configuration. */
  readonly privacy?: readonly PrivacySetting[];
  /** Today's and this month's tokens with the all-office limits (`UsageMeter.of`, DIPO-311). */
  readonly usage?: SummaryUsage;
}

/** The summary settings of an office, from its configuration in force (`summarySettings`). */
export type SummarySettingsOf = (office: OfficeId) => SummarySettings;

const noSettings: SummarySettingsOf = () => ({ optIns: [] });

/**
 * The summary settings of a configuration: `privacyOptIns`, `retention.days` and each privacy
 * setting with its source, `office.local.yaml` when `localOverrideKeys` names it, else `default`.
 */
export function summarySettings(
  config: OfficeConfig | undefined,
  localOverrideKeys: readonly string[] = [],
): SummarySettings {
  return {
    optIns: privacyOptIns(config),
    ...(config === undefined
      ? {}
      : {
          outputRetentionDays: config.retention.days,
          slots: config.caps.parallelRuns,
          privacy: PRIVACY_KEYS.map((name) => ({
            key: `privacy.${name}`,
            value: config.privacy[name],
            source: localOverrideKeys.includes(`privacy.${name}`)
              ? ("office.local.yaml" as const)
              : ("default" as const),
          })),
        }),
  };
}

/**
 * The summary of one office: `running` counts the stories holding a run slot, `sessions` the session
 * runs (DIPO-446), `parked` the stories in the `desk`
 * column, and `waitingOnMaintainer` the parked stories, the open gates waiting on the maintainer and
 * the open questions (no test sessions), `ready` the stories in the `ready` column
 * (DIPO-81), `optIns` the privacy opt-ins that are on (0007, DIPO-83) and
 * `outputRetentionDays` the stored-output retention period (0007, DIPO-97).
 */
export function deriveOfficeSummary(
  identity: OfficeIdentity,
  office: OfficeHandle,
  settings: SummarySettings = { optIns: [] },
): OfficeSummary {
  const { optIns, outputRetentionDays, slots, privacy, usage } = settings;
  const counts = columnCounts(office);
  const desk = counts.desk ?? 0;
  const gates = openGateViews(office).filter((gate) => gate.waitingOn === "maintainer").length;
  const lastActivity = lastActivityAt(office);
  return {
    office: identity.office,
    name: identity.name,
    path: identity.path,
    running: runningStoryCount(office),
    sessions: sessionRunCount(office),
    parked: desk,
    waitingOnMaintainer: desk + gates + openQuestions(office).length,
    ready: counts.ready ?? 0,
    ...(optIns.length === 0 ? {} : { optIns: [...optIns] }),
    ...(outputRetentionDays === undefined ? {} : { outputRetentionDays }),
    ...(slots === undefined ? {} : { slots }),
    ...(privacy === undefined ? {} : { privacy: [...privacy] }),
    ...(usage === undefined
      ? {}
      : { dayUsage: usage.dayUsage, monthUsage: usage.monthUsage, evidence: usage.evidence }),
    ...(lastActivity === undefined ? {} : { lastActivityAt: lastActivity }),
    ...(startsPaused(office) ? { startsPaused: true as const } : {}),
  };
}

/** True while the office starts paused, for any reason (0020, DIPO-458). */
function startsPaused(office: OfficeHandle): boolean {
  return (
    office.get("select 1 as paused from starts_paused where office_id = $office_id limit 1") !==
    null
  );
}

/**
 * When the office's change log last moved, as an ISO time (DIPO-458): the Offices view's
 * `idle N days`. Undefined while the log is empty.
 */
export function lastActivityAt(office: OfficeHandle): string | undefined {
  const row = office.get<{ at: number | null }>(
    "select max(at) as at from change_log where office_id = $office_id",
  );
  return row === null || row.at === null ? undefined : new Date(row.at).toISOString();
}

interface OfficeListRow {
  office_id: string;
  path: string;
  display_name: string;
}

function officeRows(database: StateDatabase): OfficeListRow[] {
  return database.connection.all<OfficeListRow>(
    "select office_id, path, display_name from offices where forgotten_at is null order by added_at, office_id",
  );
}

/** The summary of every office in the office list, in the order offices were added. */
export function officeSummaries(
  database: StateDatabase,
  settingsOf: SummarySettingsOf = noSettings,
): OfficeSummary[] {
  return officeRows(database).map((row) => {
    const office = OfficeId.parse(row.office_id);
    return deriveOfficeSummary(
      { office, name: row.display_name, path: row.path },
      database.office(office),
      settingsOf(office),
    );
  });
}

/** The summary of one listed office, or undefined when it is not listed (forgotten or unknown). */
export function officeSummaryOf(
  database: StateDatabase,
  office: OfficeId,
  settingsOf: SummarySettingsOf = noSettings,
): OfficeSummary | undefined {
  const row = database.connection.get<OfficeListRow>(
    "select office_id, path, display_name from offices where office_id = $office and forgotten_at is null",
    { office },
  );
  if (row === null) return undefined;
  return database.connection.deferred(() =>
    deriveOfficeSummary(
      { office, name: row.display_name, path: row.path },
      database.office(office),
      settingsOf(office),
    ),
  );
}

/**
 * The summary of one office for the debounced `office.summary` (DIPO-52): only the office that
 * changed is derived. Undefined before the state database is open.
 */
export function officeSummaryOfSource(
  database: () => StateDatabase | null,
  settingsOf: SummarySettingsOf = noSettings,
): (office: OfficeId) => OfficeSummary | undefined {
  return (office) => {
    const db = database();
    return db === null ? undefined : officeSummaryOf(db, office, settingsOf);
  };
}

/**
 * The office summary source `engine.hello` and the software stream use (`OfficeSummarySource` in
 * `reads/hello.ts`): every listed office's summary, or none before the state database is open.
 */
export function officeSummarySource(
  database: () => StateDatabase | null,
  settingsOf: SummarySettingsOf = noSettings,
): () => OfficeSummary[] {
  return () => {
    const db = database();
    return db === null ? [] : db.connection.deferred(() => officeSummaries(db, settingsOf));
  };
}
