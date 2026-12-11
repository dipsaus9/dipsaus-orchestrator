// The facts of the place a chat message is written from (DIPO-524, 0024). Code builds them, never a
// model: per room, the item the maintainer focuses and the lists around it, from the rows the rooms
// themselves read. They go to the model session once per change of place (`contextKey`), as a
// `<context>` block before the message, and the schema of the proposals follows the place
// (`proposalSchemaFor`): role proposals only in the Roles room, the others anywhere else.

import type {
  BackgroundItem,
  ChatContext,
  DayUsage,
  DeskItem,
  OfficeSummary,
  RunId,
  StoryView,
  WorkView,
} from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { retro } from "../records/retro";
import { CHECK_KEEP, CHECK_KEEP_MS, type CheckSummary } from "./chat-checks";
import { openQuestions } from "../run-state/questions";
import { shownByCi } from "../records/criteria";
import { storedFeedbackOf } from "../records/open-feedback";
import { runPhase } from "../records/run-records";
import { outputTail, storyFilesOf } from "../records/verify-records";
import { FILING_REVIEWER_ROLE } from "../records/caps";
import { activeStoryViews } from "../views/story";
import { activeWorkViews, workView } from "../views/work";
import { backgroundItems } from "../views/background";
import { originLines } from "../views/origin";
import { waitingFixKeys } from "../records/fix-waits";

/** The most stream lines the Run room's facts hold (spec P3). */
export const CHAT_STREAM_LINES = 200;
/** The most stories a list of the Queue's facts names. */
export const CHAT_LIST_MAX = 30;

/** What the facts read besides the office's own rows. */
export interface ChatFactSources {
  readonly now: number;
  /** The desk of the office now, as `office.desk` returns it. */
  readonly desk?: (office: OfficeHandle, now: number) => readonly DeskItem[];
  /** The roster of the roles with their runs, as text (what the roles kind gets). */
  readonly roles?: () => string;
  /** The base-copy line (`baseCopyLine`) of the session; absent when the base is not known. */
  readonly baseLine?: string;
}

/** Pure: the place as one key; two messages from the same key send the facts once. */
export const contextKey = (context: ChatContext): string =>
  `${context.room}${context.item === undefined ? "" : `:${context.item}`}`;

/** Pure: the proposal kinds the Roles room takes; every other room takes the others. */
const ROLE_KINDS: readonly string[] = ["role", "role-edit", "role-remove"];

/** Pure: whether a message from `context` takes role proposals (and only those). */
export const takesRoleProposals = (context: ChatContext): boolean => context.room === "roles";

/** Pure: the schema of the proposals a message from `context` may carry, from the schema of all. */
export function proposalSchemaFor(
  context: ChatContext,
  schema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const alternatives = schema.oneOf;
  if (!Array.isArray(alternatives)) return schema;
  const roles = takesRoleProposals(context);
  return {
    ...schema,
    oneOf: alternatives.filter((alternative) => {
      const kind = (alternative as { properties?: { kind?: { const?: unknown } } }).properties?.kind
        ?.const;
      return typeof kind === "string" && ROLE_KINDS.includes(kind) === roles;
    }),
  };
}

const list = (lines: readonly string[], none: string): string[] =>
  lines.length === 0 ? [none] : [...lines];

const storyLine = (view: StoryView): string =>
  `- ${view.story}: ${view.title} (${view.lifecycle}${view.tier === undefined ? "" : `, tier ${view.tier}`})`;

/** The dependencies each story waits on (those not Done), by story id, from the office's rows. */
export function dependenciesOf(office: OfficeHandle): ReadonlyMap<string, readonly string[]> {
  const rows = office.all<{ story_id: string; waiting_on: string | null }>(
    `select s.story_id as story_id, m.waiting_on as waiting_on
       from stories s
       join backlog_mirror m on m.office_id = s.office_id and m.key = s.key
      where s.office_id = $office_id and s.removed_at is null`,
  );
  return new Map(
    rows.map((row) => [
      row.story_id,
      row.waiting_on === null ? [] : (JSON.parse(row.waiting_on) as string[]),
    ]),
  );
}

/** Pure: one story as lines: its state, the Ready gate's result, its chain, its park and its PR. */
export function storyLines(
  view: StoryView,
  chain: ReadonlyMap<string, readonly string[]>,
): string[] {
  return [`${view.story}: ${view.title}`, ...storyStateLines(view, chain)];
}

/** Pure: `storyLines` without the title line, for a reader that quotes the title as data. */
export function storyStateLines(
  view: StoryView,
  chain: ReadonlyMap<string, readonly string[]>,
): string[] {
  const lines = [
    `state: ${view.lifecycle}${view.tier === undefined ? "" : `, tier ${view.tier}`}, column ${view.column}`,
  ];
  if (view.lifecycle === "Refined") {
    lines.push(
      view.gatePasses === true
        ? "Ready gate: passes"
        : (view.gateFailures?.length ?? 0) > 0
          ? `Ready gate: fails: ${view.gateFailures
              ?.map((failure) => `${failure.rule}: ${failure.message}`)
              .join("; ")}`
          : (view.gateMessages?.length ?? 0) > 0
            ? `Ready gate: fails: ${view.gateMessages?.join("; ")}`
            : "Ready gate: has not decided it",
    );
  }
  const waiting = chain.get(view.story) ?? [];
  const unblocks = [...chain]
    .filter(([, dependencies]) => dependencies.includes(view.story))
    .map(([story]) => story);
  lines.push(
    `chain: waits on ${waiting.length === 0 ? "nothing" : waiting.join(", ")}; unblocks ${unblocks.length === 0 ? "nothing" : unblocks.join(", ")}`,
  );
  if (view.parked !== undefined) {
    lines.push(`parked: ${view.parked.reason}: ${view.parked.detail}`);
  }
  if (view.pr !== undefined) lines.push(`PR #${view.pr.number}: ${view.pr.state}`);
  return lines;
}

function workLines(work: WorkView): string[] {
  const { progress, usage } = work;
  return [
    `run ${work.work.run} of ${work.work.story}: phase ${work.phase}, health ${work.health}, role ${work.work.role}`,
    `criteria: ${progress.criteriaMet} of ${progress.criteriaTotal} met${shownByCi(progress.criteriaCi)}; loop ${progress.loop} of ${progress.loopCap}; review round ${progress.reviewRound}${progress.reviewRoundCap === undefined ? "" : ` of ${progress.reviewRoundCap}`}`,
    `budget: ${usage.budget.used} of ${usage.budget.limit} ${usage.budget.unit}`,
  ];
}

export function deskLine(item: Pick<DeskItem, "kind" | "story" | "detail">): string {
  return `- ${item.kind}${item.story === undefined ? "" : ` ${item.story}`}: ${item.detail}`;
}

function streamTail(office: OfficeHandle, run: string): string {
  return outputTail(office, run as never, CHAT_STREAM_LINES);
}

/** What the office's health reads besides the summary and the office's own rows (0025). */
export interface OfficeFactSources {
  readonly now: number;
  /** The daemon's version; absent where the engine gives none. */
  readonly version?: string;
  /** The chat's checks the memory holds (0025); absent where the engine gives none. */
  readonly checks?: readonly CheckSummary[];
}

const checkName = (check: CheckSummary): string =>
  `${check.check}${check.file === undefined ? "" : ` ${check.file}`} at ${check.sha.slice(0, 8)}`;

/** The checks that wait or run, one line each: a check is never a run and holds no slot (0025). */
export function runningCheckLines(checks: readonly CheckSummary[], now: number): string[] {
  return checks
    .filter((check) => check.state === "queued" || check.state === "running")
    .map(
      (check) =>
        `- ${check.id} (${checkName(check)}), ${check.state} ${ageOf(check.startedAt ?? check.queuedAt, now)}`,
    );
}

/** The retro's lines of the checks the memory holds: what is kept, or that none is (0025). */
export function checkRetroLines(
  checks: readonly CheckSummary[] | undefined,
  now: number,
): string[] {
  const kept = checks ?? [];
  if (kept.length === 0) {
    return [
      `Checks: none kept in memory (the last ${CHECK_KEEP} for ${CHECK_KEEP_MS / 3_600_000} hour); a check is never a run.`,
    ];
  }
  return [
    `Checks kept in memory (the last ${CHECK_KEEP} for ${CHECK_KEEP_MS / 3_600_000} hour; never counted as runs):`,
    ...kept.map((check) => {
      const end = check.endedAt === null ? "" : `, ended ${ageOf(check.endedAt, now)} ago`;
      return `- ${check.id} (${checkName(check)}): ${check.state}${end}`;
    }),
  ];
}

const usageLine = (name: string, usage: DayUsage | undefined): string =>
  usage === undefined
    ? `${name}: not read`
    : `${name}: ${usage.tokens.toLocaleString("en-US")} tokens${usage.limit === undefined ? ", no limit set" : ` of ${usage.limit.toLocaleString("en-US")}${usage.share === undefined ? "" : ` (${Math.round(usage.share * 100)}%)`}`}${usage.estimatedCost === undefined ? "" : `, about ${usage.estimatedCost.toFixed(2)} spent`}; alert ${usage.alert ? "on" : "off"}`;

/** Pure: how long ago `at` was at `now`, in minutes, hours or days. */
export function ageOf(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}

/** The runs and sessions that run now with their age: story runs, scans, planning, audits, filing reviews. */
function sessionLines(office: OfficeHandle, now: number): string[] {
  return office
    .all<{
      run_id: string;
      kind: string;
      role: string;
      story_id: string | null;
      started_at: number;
    }>(
      `select r.run_id, r.kind, r.role, r.story_id, r.started_at from runs r
        where r.office_id = $office_id and r.ended_at is null
          and (r.kind = 'session' or exists (select 1 from claims c
                where c.office_id = r.office_id and c.run_id = r.run_id and c.released_at is null))
        order by r.started_at, r.run_id`,
    )
    .map(
      (run) =>
        `- ${run.run_id} (${run.kind === "story" ? `story ${run.story_id ?? "?"}` : run.role === FILING_REVIEWER_ROLE ? "filing review" : "session"}, role ${run.role}), running ${ageOf(run.started_at, now)}`,
    );
}

/** The chat's confirmed fixes waiting for a slot, with the waiting resumes' place in the order (0026). */
function fixLines(office: OfficeHandle): string[] {
  const fixes = waitingFixKeys(office);
  if (fixes.length === 0) return [];
  return [
    `fixes waiting for a slot (${fixes.length}; they start after the maintainer's resumes, before next up):`,
    ...cutList(fixes.map((fix) => `- ${fix.story} starts when a slot frees`)),
  ];
}

/** The notices the office recorded, newest first: the code each carries and when it was shown. */
function noticeLines(office: OfficeHandle): string[] {
  return office
    .all<{ code: string; shown_at: number }>(
      `select code, shown_at from once_notices where office_id = $office_id
        order by shown_at desc, code limit 10`,
    )
    .map((notice) => `- ${notice.code} (${new Date(notice.shown_at).toISOString()})`);
}

/** The office's health as the Offices view's counts say it: slots, runs, what waits, the questions. */
export function officeFacts(
  office: OfficeHandle,
  summary: OfficeSummary | undefined,
  sources?: OfficeFactSources,
): string[] {
  const questions = openQuestions(office);
  const sessions = sources === undefined ? [] : sessionLines(office, sources.now);
  return [
    ...(sources?.version === undefined ? [] : [`daemon version: ${sources.version}`]),
    ...(summary === undefined
      ? ["the office's counts cannot be read now"]
      : [
          `run slots: ${summary.running} used${summary.slots === undefined ? "" : `, ${Math.max(0, summary.slots - summary.running)} free of ${summary.slots}`}`,
          `running sessions besides stories (they hold no slot): ${summary.sessions ?? 0}`,
          `stories: ${summary.ready ?? 0} Ready, ${summary.parked} parked`,
          `waiting on the maintainer: ${summary.waitingOnMaintainer}`,
          `starts paused: ${summary.startsPaused === true ? "yes" : "no"}`,
          `last activity: ${summary.lastActivityAt ?? "none yet"}`,
          usageLine("usage today (UTC)", summary.dayUsage),
          usageLine("usage this month (UTC)", summary.monthUsage),
        ]),
    ...(sources === undefined
      ? []
      : [
          `running sessions (${sessions.length}):`,
          ...list(cutList(sessions), "none"),
          ...(sources.checks === undefined
            ? []
            : (() => {
                const checks = runningCheckLines(sources.checks, sources.now);
                return [
                  `running checks (${checks.length}; they hold no run slot and are no run):`,
                  ...list(cutList(checks), "none"),
                ];
              })()),
          "notices:",
          ...list(noticeLines(office), "none"),
          ...fixLines(office),
        ]),
    `open questions (${questions.length}):`,
    ...list(
      cutList(
        questions.map(
          (question) => `- ${question.questionId} (${question.kind}) of run ${question.runId}`,
        ),
      ),
      "none",
    ),
  ];
}

function deskFacts(office: OfficeHandle, context: ChatContext, sources: ChatFactSources): string[] {
  const items = sources.desk?.(office, sources.now) ?? [];
  const focused =
    context.item === undefined ? [] : items.filter((item) => item.story === context.item);
  const view =
    context.item === undefined
      ? undefined
      : activeStoryViews(office).find((candidate) => candidate.story === context.item);
  return [
    ...(context.item === undefined ? [] : [`focus: ${context.item}`]),
    ...focused.map(deskLine),
    ...(view === undefined ? [] : storyLines(view, dependenciesOf(office))),
    "on the desk:",
    ...list(items.map(deskLine), "Nothing waits on the maintainer."),
  ];
}

function floorFacts(office: OfficeHandle): string[] {
  const works = activeWorkViews(office);
  return list(
    works.map((work) => `- ${work.work.story}: phase ${work.phase}, health ${work.health}`),
    "No story runs.",
  );
}

/** The lines of a list cut at `CHAT_LIST_MAX`: its head, and how many were left out. */
function cutList(lines: readonly string[]): string[] {
  const left = lines.length - CHAT_LIST_MAX;
  return left > 0 ? [...lines.slice(0, CHAT_LIST_MAX), `[cut: ${left} more]`] : [...lines];
}

/** Pure: one desk item as the Desk room shows it: its reason, what it blocks and the actions it offers. */
export function deskItemLine(item: DeskItem): string {
  const blocks = item.blocks.length === 0 ? "" : `; blocks ${item.blocks.join(", ")}`;
  const actions =
    item.actions.length === 0
      ? ""
      : `; offers ${item.actions.map((action) => action.cli).join(" | ")}`;
  return `${deskLine(item)}${blocks}${actions}`;
}

/** The queue's lines, from the rows the Queue room reads; each list is cut with its count. */
export function queueFacts(office: OfficeHandle, context: ChatContext): string[] {
  const views = activeStoryViews(office);
  const focused =
    context.item === undefined ? undefined : views.find((view) => view.story === context.item);
  const ready = views.filter((view) => view.lifecycle === "Ready");
  const waiting = views.filter((view) => view.column === "waiting");
  const running = activeWorkViews(office);
  return [
    ...(context.item === undefined
      ? []
      : focused === undefined
        ? [`focus: ${context.item} (not in the backlog)`]
        : storyLines(focused, dependenciesOf(office))),
    `Ready (${ready.length}):`,
    ...list(cutList(ready.map(storyLine)), "No story is Ready."),
    `waiting (${waiting.length}):`,
    ...list(
      cutList(
        waiting.map((view) => `${storyLine(view)}, waits on ${(view.waitingOn ?? []).join(", ")}`),
      ),
      "No story waits.",
    ),
    "files of the stories that run:",
    ...list(
      running.map((work) => {
        const files = storyFilesOf(office, work.work.key);
        return `- ${work.work.story}: ${files.length === 0 ? "none recorded yet" : files.join(", ")}`;
      }),
      "No story runs.",
    ),
  ];
}

function runFacts(office: OfficeHandle, context: ChatContext): string[] {
  const work = activeWorkViews(office).find((view) => view.work.story === context.item);
  if (context.item === undefined || work === undefined) {
    return [`No story run${context.item === undefined ? "" : ` of ${context.item}`} is active.`];
  }
  const feedback = storedFeedbackOf(office, work.work.run);
  const last = feedback.at(-1);
  return [
    ...workLines(work),
    `last findings (${feedback.length} items kept${last === undefined ? "" : `; the last is ${last.source}`}):`,
    ...list(
      feedback.slice(-3).map((item) => `[${item.source}] ${item.text}`),
      "none",
    ),
    `the last ${CHAT_STREAM_LINES} stream lines, with the verify and CI output:`,
    streamTail(office, work.work.run),
  ];
}

/** One story's facts: its view, and its lines after the title, as the Story room's facts hold them. */
export interface StoryFacts {
  readonly view: StoryView;
  /** State, gate, chain, park, PR, criteria and rounds, and its runs. */
  readonly lines: readonly string[];
  /** The newest run of the story, for its findings; null before any. */
  readonly latestRun: string | null;
}

/**
 * The facts of `story` from the office's rows, or null when the office has no such story: the
 * Story room's and the chat's `story` tool's (0025), from the same reads.
 */
export function storyFactsOf(office: OfficeHandle, story: string): StoryFacts | null {
  const views = activeStoryViews(office);
  const view = views.find((candidate) => candidate.story === story);
  if (view === undefined) return null;
  const work = activeWorkViews(office).find((candidate) => candidate.work.story === view.story);
  const runs = office.all<{ run_id: string; end_kind: string | null; tokens: number }>(
    `select r.run_id, r.end_kind,
       coalesce((select sum(u.input + u.output + u.cache_create) from usage_totals u
                  where u.office_id = r.office_id and u.run_id = r.run_id), 0) as tokens
     from runs r
     where r.office_id = $office_id and r.kind = 'story' and r.story_id = $story
     order by r.started_at desc, r.rowid desc limit 20`,
    { story: view.story },
  );
  const lines = [
    ...storyStateLines(view, dependenciesOf(office)),
    ...originLines(office, view.key),
    ...(work === undefined
      ? ["criteria and rounds: no run is active"]
      : [
          `criteria: ${work.progress.criteriaMet} of ${work.progress.criteriaTotal} met${shownByCi(work.progress.criteriaCi)}`,
          `review rounds: ${work.progress.reviewRound}${work.progress.reviewRoundsFailed === undefined ? "" : `, ${work.progress.reviewRoundsFailed} failed`}`,
        ]),
    "runs:",
    ...list(
      runs.map(
        (run) => `- ${run.end_kind ?? "running"}, ${run.tokens.toLocaleString("en-US")} tokens`,
      ),
      "none",
    ),
  ];
  return { view, lines, latestRun: runs[0]?.run_id ?? null };
}

function storyFacts(office: OfficeHandle, context: ChatContext): string[] {
  const facts = context.item === undefined ? null : storyFactsOf(office, context.item);
  if (facts === null) return ["No story is focused."];
  return [`${facts.view.story}: ${facts.view.title}`, ...facts.lines];
}

function backgroundFacts(office: OfficeHandle, context: ChatContext, now: number): string[] {
  const items: readonly BackgroundItem[] = backgroundItems(office, now, null);
  const item = items.find((candidate) => candidate.ref === context.item);
  if (item === undefined) {
    return [
      ...(context.item === undefined ? [] : [`${context.item} is not listed any more.`]),
      ...list(
        items.map((candidate) => `- ${candidate.ref} ${candidate.subject} (${candidate.state})`),
        "Nothing runs or waits in the background.",
      ),
    ];
  }
  return [
    `${item.ref}: ${item.subject}`,
    `state: ${item.state}${item.next === undefined ? "" : `; next: ${item.next}`}`,
    ...(item.ci === undefined ? [] : [`checks: ${item.ci}`]),
    ...(item.url === undefined ? [] : [`url: ${item.url}`]),
  ];
}

/**
 * Pure of the model: the `<context>` block for a message written from `context`, or null where the
 * room has no facts (the chat itself). The text is cut at no length: each list is bounded above.
 */
export function chatFacts(
  office: OfficeHandle,
  context: ChatContext,
  sources: ChatFactSources,
): string | null {
  let lines: string[];
  switch (context.room) {
    case "desk":
      lines = deskFacts(office, context, sources);
      break;
    case "floor":
      lines = floorFacts(office);
      break;
    case "queue":
      lines = queueFacts(office, context);
      break;
    case "run":
      lines = runFacts(office, context);
      break;
    case "story":
      lines = storyFacts(office, context);
      break;
    case "retro":
      lines = retro(office).lines;
      break;
    case "roles":
      lines = [sources.roles?.() ?? "The roles are not loaded yet."];
      break;
    case "background":
      lines = backgroundFacts(office, context, sources.now);
      break;
    default:
      return null;
  }
  return [
    `<context room="${context.room}"${context.item === undefined ? "" : ` item="${context.item}"`}>`,
    `The maintainer writes from the ${context.room} room${context.item === undefined ? "" : `, on ${context.item}`}. dipo counted these facts; answer from them and the repository.`,
    ...(sources.baseLine === undefined ? [] : [sources.baseLine]),
    ...lines,
    "</context>",
  ].join("\n");
}

/** Pure: an age in milliseconds as the facts and the git tools say it: `5m`, `3h`, `2d`. */
export function ageText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 48) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}

/**
 * Pure: the one line of every message's facts about the session's copy of the base branch (0025):
 * the copy is made once and not refreshed (0022), so the chat knows when to read the base with
 * `git_show` instead of Read. `base` is the base branch's tip now and its commit time in ms.
 */
export function baseCopyLine(
  base: { readonly sha: string; readonly time: number },
  copy: string,
  now: number,
): string {
  return `base is ${base.sha.slice(0, 8)} (${ageText(now - base.time)}), your copy is ${copy.slice(0, 8)}`;
}

/** The most lines of a background item's log the `background` tool shows (0025). */
export const CHAT_BACKGROUND_LOG_LINES = 60;
/** The lines of the last verify output the `run_tail` tool shows. */
export const CHAT_VERIFY_LINES = 40;

/** The last `lines` lines of the output of one `source` of the run, in the order stored. */
function sourceTail(office: OfficeHandle, run: string, source: string, lines: number): string[] {
  const chunks = office.all<{ text: string }>(
    `select text from output_chunks where office_id = $office_id and run_id = $run
        and source = $source order by at desc, rowid desc limit 200`,
    { run, source },
  );
  const kept: string[] = [];
  for (const chunk of chunks) {
    const split = chunk.text.replace(/\n$/, "").split("\n");
    for (let i = split.length - 1; i >= 0 && kept.length < lines; i--) kept.push(split[i] ?? "");
    if (kept.length >= lines) break;
  }
  return kept.toReversed();
}

/** The header of a run with no work view, which has ended: its phase, end and budget as stored. */
function endedRunLines(office: OfficeHandle, runId: string): string[] {
  const run = office.get<{ end_kind: string | null }>(
    "select end_kind from runs where office_id = $office_id and run_id = $run",
    { run: runId },
  );
  const budget = office.get<{ used: number | null; cap: number | null; unit: string | null }>(
    `select sum(budget_used) as used, sum(budget_limit) as cap, max(budget_unit) as unit
       from usage_totals where office_id = $office_id and run_id = $run`,
    { run: runId },
  );
  return [
    `run ${runId}: phase ${runPhase(office, runId) ?? "unknown"}, health not derived (the run ended: ${run?.end_kind ?? "no end kind"})`,
    `budget: ${budget?.used ?? 0} of ${budget?.cap ?? 0} ${budget?.unit ?? "tokens"}`,
  ];
}

/** What `run_tail` shows of a run: its phase, health and budget, the stream's tail, the verify's. */
export interface RunTailFacts {
  readonly header: readonly string[];
  readonly stream: readonly string[];
  readonly verify: readonly string[];
}

/** The facts of `run_tail` for run `runId` (the tail is `lines` long), as the Run room reads them. */
export function runTailFacts(office: OfficeHandle, runId: string, lines: number): RunTailFacts {
  const work = workView(office, runId as RunId);
  return {
    header: work === null ? endedRunLines(office, runId) : workLines(work),
    stream: outputTail(office, runId as RunId, lines).split("\n"),
    verify: sourceTail(office, runId, "verify", CHAT_VERIFY_LINES),
  };
}

/** The log lines of a background item's detail, as text; the last `CHAT_BACKGROUND_LOG_LINES`. */
export function backgroundLog(item: BackgroundItem): string[] {
  const lines = (item.detail?.checks ?? []).flatMap((check) => [
    `check ${check.name}: ${check.state}`,
    ...check.log.map((line) => line.spans.map((span) => span.text).join("")),
  ]);
  return lines.slice(-CHAT_BACKGROUND_LOG_LINES);
}
