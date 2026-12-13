// The maintainer's planning session (DIPO-447, 0008, 0002): a model session in a read-only box that the
// maintainer talks to turn by turn, until they end it. It implements `planning.start`,
// `planning.message` and `planning.end` through the worker port only, so nothing here names the model:
//
// - `planning.start { kind, goal }` opens it: a `runs` row of kind `session`, role `assistant`, with
//   no story, branch or key, then a box made as a reviewer's (`BoxWorkers.planning`): a read-only
//   copy of the base branch's tip with the backlog, nothing mounted, the box firewall and web
//   proxy, and the model proxy. The worker port plans kind `planning`, which has only the reading,
//   search and web tools, the office `planning` block's model and effort, and no structured
//   output. Its first message is the kind and goal with the facts code knows: the open drafts, the
//   desk and the recent story runs (`planningFirstMessage`). The reply comes once its host started.
// - An office has at most one open planning session (`planning.open` while one is open or
//   starting), and it holds no run slot: it is a session run, which the places never count (0002).
// - `planning.message { text }` sends the maintainer's text to the open session's stdin: its next
//   turn. Ingestion streams each answer as `planning.output` events and the spend as
//   `planning.updated` (usage at most once a second, and at each turn end), with the planning view,
//   since the session has no story and so no `WorkRef`. The model proxy counts the box's requests
//   against the run, with no cap (`proxied-usage.ts`), so the spend counts in the office's usage.
// - Waiting for the maintainer is no stall: at each turn end the watchdog's quiet and stuck waits
//   stop (`Watchdog.waiting`) until the next message starts them again (`Watchdog.working`), and the
//   session has no minute or token cap. A session that waits `planning.idleHours` for a message ends
//   by itself (`idle`).
// - `planning.end` ends it (`maintainer`): a waiting session gets its stdin closed, a working one
//   the stop, and the run ends once its exit is read, or two minutes later without one. Its box is
//   deleted then, and `planning.ended` and `run.ended` follow. At daemon stop every open session
//   gets the stop and ends `daemon-stopped`; at daemon start a planning run a stopped daemon left
//   open is ended (`recover`).
// - An aside (DIPO-452): an idea the session noticed outside its goal, sent as a `dipo-aside` block
//   in its answer. Each valid block is held as an idea and audited when it arrives (`onIdea`); an
//   invalid one is refused with an `engine.notice` that says why (`asides.ts`).
// - The record (DIPO-448, 0007): `planning_records` keeps the session's goal, each confirmed choice,
//   each filed or edited story and each open question (`record`), the maintainer's messages and
//   each model session's last answer (DIPO-489), and when each model session started and ended. A planning session is named by the run of its first model session. When a
//   turn ends and the context nears full (the last main-agent message's `contextSize` reaches the
//   limit, or the session compacted; read from the stream's usage events, DIPO-489), dipo ends that model session
//   (`context-full`) and starts a fresh one, with a new run, whose first message code builds from
//   the record and the facts of the first message; `planning.continued` says so. A session whose
//   model session ended by idle, a daemon stop or its exit continues the same way on
//   `planning.continue`, unless the maintainer ended it.
// - `chat.rewind` (DIPO-549) goes back before one of the maintainer's messages: the model session
//   ends `rewound`, the record gets a `rewound` entry that takes the messages and answers from
//   that message on out of the thread's history (they stay in the record), and the next message
//   continues the thread in a fresh model session by the same handover. Decisions, filed stories
//   and every command the maintainer confirmed stay as they were.
//
// Proposals (DIPO-450, 0022): the first message gives the session the proposal schema, and at
// each turn end the answer's proposal blocks are read (`planning-proposals.ts`). A valid one joins
// the planning view as an open proposal with its number, tier and why; an invalid one is refused,
// shown in the view, and its problems go to the session at once as its next message, at most
// `AUTO_TURNS_MAX` answers in a row, after which they wait for the maintainer's next message.
// Automatic turns (DIPO-622, 0022): once every proposal and question of the last answer is decided,
// no card was shown and every filing it caused landed, the held `[dipo]` lines and the filing note
// go to the session as its next turn (`#autoTurn`), as do the filing review's findings; the same
// counter as the refusals stops a chain, and any input of the maintainer starts it again.
// The maintainer decides each proposal with a command:
//
// - `planning.confirm` journals it in the office's planning lane (0010): a new story as a `file`
//   change, an edit as a `revise` change, a split as both, a refined draft as a `refine` change
//   (promoted to a story with a new id and a branch named for it) and a dropped draft as a
//   `drop` of the draft (DIPO-454, triage), then flushes the lane, which opens or updates dipo's
//   backlog PR. The confirm is the Ready choice (DIPO-495): the lane gates each story it files or
//   refines as filed and files it Ready when it passes, Refined otherwise, and gates an edited
//   Ready story again; the view shows the gate's answer per story (`PlanningProposalView.gate`) and
//   the session's next message says it. Each filed or edited story's id goes into the session's record once
//   the lane applied its change (`planning_record`). A new story whose title an active story or
//   another confirmed proposal has, a dependency the office does not know, an edit of a task that
//   is not Refined, Ready or Parked, or a refine or drop of anything but an open draft is refused
//   before anything is journaled.
// - `planning.edit` replaces an open proposal with the maintainer's version, checked the same way.
// - `planning.decline` closes it; nothing is filed.
//
// What the maintainer decided reaches the session with their next message, as `[dipo]` lines
// before it, so it never proposes a filed or declined story again.
//
// The office chat (DIPO-523, 0024): each office has one standing chat, held in threads, and a
// planning session is a thread, its record the thread's record. `chat.message` never refuses a
// message because a thread is open:
//
// - It goes to the thread it names, or else the current one: the thread a held message waits for,
//   the one whose model session runs, or the newest open thread of the record. With none, or after
//   a bare `/new`, it opens a thread titled by it (its goal), of kind `roles` from the Roles room
//   and `plan` from any other. `/new <text>` opens one titled by the text.
// - One model session answers per office. A message goes to it at once only while it waits for
//   the maintainer; while it answers or starts, the message is held (`queued` in the view) and sent
//   at the turn end, the held ones of a thread together as one message, each kept in the record.
//   A message to another thread waits for the answer too; then the model session ends `switched`
//   and a fresh one continues the other thread from its record, whose first message carries the
//   held messages. `#pump` is the one place that decides what is sent and what starts.
// - The reply comes as soon as the message is held (DIPO-558), with its id: reading its `@` paths,
//   starting or continuing a session and sending run after, in the order the messages were held. A
//   session that starts has its view at once, in state `starting`, when no `@` file is to be read
//   first. When the start fails, each held message it carried is marked failed in the record, and
//   in the view's `queued` with its reason; no later first message lists it.
// - `/end` closes the thread with its Ready step (`refined`: each story it filed or edited that
//   stayed Refined, with the gate's first message) and stops its model session; a thread that
//   waits `planning.idleHours` closes by itself, whether its model session waits (the idle end) or
//   none runs (closed when the chat next looks for the current thread). A closed thread keeps its
//   record and never continues. A thread whose model session ended otherwise stays open, and the
//   next message to it continues it.
// - `planning.start`, `planning.continue`, `planning.message` and `planning.end` stay one release
//   as aliases: `/new` with a kind and a goal, the newest open thread continued, a message to the
//   running thread, and `/end`.

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  AgentId,
  type ChatActivity,
  type ChatContext,
  chatHistory,
  chatCompact,
  chatInterrupt,
  chatResume,
  chatCardDecline,
  chatRewind,
  chatSettings,
  chatThreads,
  chatMessage,
  type Clock,
  ideaOriginWords,
  type DeskItem,
  type IdSource,
  type OfficeId,
  type PlanningEndReason,
  type PlanningKind,
  planningAnswer,
  planningContinue,
  planningRecord,
  PLANNING_QUESTIONS_FENCE,
  PLANNING_PROPOSAL_FENCE,
  planningConfirm,
  planningDecline,
  planningEdit,
  planningEnd,
  planningMessage,
  type PlanningProposal,
  type ChatCardView,
  type FilingFinding,
  type PlanningStoredQuestion,
  type PlanningProposalView,
  planningStart,
  type PlanningState,
  type PlanningMessageView,
  type PlanningQueuedMessage,
  type ChatModelUsage,
  type MemoryView,
  type PlanningModelSession,
  type PlanningView,
  type WaitsFor,
  RunId,
  type StayedRefined,
  type StoryKey,
  type UsageTotals,
} from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import { cycleThrough } from "../gate/rules";
import {
  baseCopyLine,
  chatFacts,
  type ChatFactSources,
  contextKey,
  proposalSchemaFor,
  takesRoleProposals,
} from "./chat-facts";
import { baseCommit } from "../box/image";
import { mentionedFiles } from "../context/mentions";
import { INPUTS_BUDGETS, sizeClassOfWorkspace } from "../context/size";
import { commitWorkspace } from "../context/workspace";
import { retro, type RoleRunCounts, roleRunCounts, roleRunLines } from "../records/retro";
import { loadRoleFiles } from "../roles/base";
import { REVIEW_CODE_DIR } from "../box/review-box";
import type { BoxSession, BoxWorkers } from "../box/workers";
import { appendEntries, type NewEntry } from "../changelog/log";
import { CommandError } from "../commands/errors";
import type { AsyncCommandContext, CommandOutcome, FeatureModule } from "../commands/registry";
import type { OfficeConfig } from "../config";
import { configHash } from "../config/merge";
import type { OfficeHandle } from "../db/office";
import type { OfficeGit } from "../git/office";
import { Ingestor, type IngestAdapter, type IngestedExit } from "../ingest/ingestor";
import type { StorylessEvents } from "../ingest/pending";
import { ensurePrivateDir } from "../platform/paths";
import { promptParts, recordPromptParts, recordPromptTexts } from "../prompts/parts";
import { renderSystemFile } from "../prompts/system";
import {
  type Rendered,
  rendered,
  renderTemplate,
  ROLE_TEMPLATES,
  TASK_TEMPLATES,
} from "../prompts/templates";
import { recordAgent } from "../records/agents";
import {
  addPlanningEntry,
  blockIdOf,
  CLOSING_REASONS,
  closeThread,
  type OpenThread,
  openThreads,
  type NewPlanningEntry,
  type FiledStory,
  failedMessages,
  blockSubject,
  failedSubject,
  filedStoriesText,
  freeQuestion,
  messageIdOf,
  messageSubject,
  openBlocks,
  outputEndOf,
  pendingDeclines,
  pendingFixStartLines,
  declineLine,
  planningRecordText,
  liveEntries,
  liveMessageCount,
  planningSessionOfRun,
  readMessageHistory,
  readPlanningRecord,
  rewoundSeqs,
  threadSettings,
  recordLastAnswer,
} from "../records/planning-record";
import { ASSISTANT_ROLE, FILING_REVIEWER_ROLE } from "../records/caps";
import type { RunEnd } from "../records/lifecycle";
import { currentProfileId, endRun, insertRun, recordConfigSnapshot } from "../records/run-records";
import { activeSignals } from "../records/signals";
import { contextSize, readUsage } from "../records/usage";
import { type LaunchedHost, PendingHostError } from "../records/worker-hosts";
import { draftOrigins } from "../records/ideas";
import { isProvisionalId, resolveStoryRef, type StoryIdentity } from "../records/story-keys";
import { PlanningRefusedError } from "../story-store/errors";
import {
  type PlannedChange,
  type PlannedFiling,
  type PlanningLane,
  REVISE_KIND,
} from "../story-store/planning";
import { activeStoryViews, storyView } from "../views/story";
import type { RunLaunchPaths, WorkerPort } from "../workers/port";
import { PlanError, type HostOp, type WorkerEvent, type WorkerSpec } from "../workers/types";

import { ASIDE_FENCE, holdAsides } from "./asides";
import {
  answersMessage,
  PLANNING_QUESTIONS_JSON_SCHEMA,
  questionsRefusalMessage,
  readAnswers,
  readQuestionBlocks,
} from "./planning-questions";
import type { RunSteering } from "./control-types";
import {
  AUTO_TURNS_MAX,
  checkProposal,
  editFieldsOf,
  fileTargetOf,
  type FixBase,
  type ProposalChecks,
  type FixFacts,
  fixProblems,
  fixStoryOf,
  PLANNING_REFUSALS_SHOWN,
  readProposals,
  roleAddTargetOf,
  memoryTargetOf,
  roleEditTargetOf,
  type RoleFacts,
  rosterProblems,
  refineFieldsOf,
  refineTargetOf,
  refusalMessage,
  reviseTargetOf,
  storyFieldsOf,
} from "./planning-proposals";
import { fixStartOf } from "./fix-starts";
import { memorySectionText } from "./planning-memory-section";
import { openStoriesOfRole } from "../records/role-stories";
import { claimHost, connectWhenBound, unclaimedSessionWhy } from "./hosts";
import {
  answerCountOf,
  asksTierMilestone,
  type FilingOutcome,
  type AskedProposal,
  FILING_REVIEW_JSON_SCHEMA,
  FILING_REVIEW_ROUNDS,
  filingReviewSystemFile,
  filingReviewTaskMessage,
  findingsMessage,
  isReviewed,
  MILESTONE_HEADER,
  type OpenMilestone,
  outcomeOf,
  reviewView,
  settableOf,
  type Settable,
  settleAnswers,
  settledLine,
  tierMilestoneBlocks,
  withTierMilestone,
} from "./filing-review";
import type { AuditSessionRunner } from "./idea-audits";
import {
  type CardFacts,
  type CardPrechecks,
  cardRefusalMessage,
  cardView,
  readCards,
} from "./chat-cards";
import { type HostStarter, runLaunchPaths } from "./launch";
import { sessionUuid } from "./prompts";
import { prepareRunTempDirs } from "./temp-dirs";
import { Watchdog, type WatchdogTimeouts } from "./watchdog";

type StartArgs = z.output<typeof planningStart.args>;
type StartResult = z.input<typeof planningStart.result>;
type MessageArgs = z.output<typeof planningMessage.args>;
type AnswerArgs = z.output<typeof planningAnswer.args>;
type AnswerResult = z.input<typeof planningAnswer.result>;
type RecordArgs = z.output<typeof planningRecord.args>;
type RecordResult = z.input<typeof planningRecord.result>;
type MessageResult = z.input<typeof planningMessage.result>;
type EndResult = z.input<typeof planningEnd.result>;
type ConfirmArgs = z.output<typeof planningConfirm.args>;
type ConfirmResult = z.input<typeof planningConfirm.result>;
type EditArgs = z.output<typeof planningEdit.args>;
type EditResult = z.input<typeof planningEdit.result>;
type DeclineArgs = z.output<typeof planningDecline.args>;
type DeclineResult = z.input<typeof planningDecline.result>;
type ChatArgs = z.output<typeof chatMessage.args>;
type ChatResult = z.input<typeof chatMessage.result>;
type InterruptArgs = z.output<typeof chatInterrupt.args>;
type InterruptResult = z.input<typeof chatInterrupt.result>;
type CardDeclineArgs = z.output<typeof chatCardDecline.args>;
type CardDeclineResult = z.input<typeof chatCardDecline.result>;
type RewindArgs = z.output<typeof chatRewind.args>;
type RewindResult = z.input<typeof chatRewind.result>;
type SettingsArgs = z.output<typeof chatSettings.args>;
type SettingsResult = z.input<typeof chatSettings.result>;
type CompactArgs = z.output<typeof chatCompact.args>;
type CompactResult = z.input<typeof chatCompact.result>;
type ResumeArgs = z.output<typeof chatResume.args>;
type ResumeResult = z.input<typeof chatResume.result>;
type ChatThreadRow = z.input<typeof chatThreads.result>["threads"][number];
type ChatHistoryMessage = z.input<typeof chatHistory.result>["messages"][number];

/** The session's system file in its run directory. */
export const PLANNING_SYSTEM_FILE = "system-planning.md";
/** How long after the end dipo waits for the session's exit before it ends the run anyway. */
export const PLANNING_EXIT_GRACE_MS = 2 * 60_000;
/** Milliseconds from an end to SIGTERM and to SIGKILL, when closing stdin did not end it. */
export const PLANNING_SIGTERM_AFTER_MS = 10_000;
export const PLANNING_SIGKILL_AFTER_MS = 30_000;
/** The daemon's recovery step that ends the planning runs a stopped daemon left open. */
export const PLANNING_RECOVERY_STEP = "planning-recover";
/** The most story runs the first message lists. */
export const PLANNING_RECENT_RUNS = 10;
/** How many earlier messages `chat.history` returns when it is not given a limit (DIPO-545). */
export const HISTORY_DEFAULT = 100;
/** The least time between two `progress` activities of the chat (DIPO-545). */
export const PROGRESS_EVERY_MS = 1_000;
/** The size of a model session's last main-agent message from which its context counts as nearly full. */
export const PLANNING_CONTEXT_TOKENS = 150_000;
/** Code's estimate of the tokens in `text`: a quarter of its characters (DIPO-547). */
const tokensOf = (text: string): number => Math.ceil(text.length / 4);
/** The window a model session's context counts against, as `/context` says it (DIPO-547). */
export const PLANNING_CONTEXT_WINDOW = 200_000;

const HOUR_MS = 60 * 60_000;

/** One story run as the first message lists it. */
export interface RecentRun {
  readonly story: string;
  readonly tier: string | null;
  /** How it ended (done, parked, dropped), or null while it runs. */
  readonly ending: string | null;
  readonly startedAt: number;
  /** Input plus output plus cache-creation tokens (0008). */
  readonly tokens: number;
}

/** An open draft as the first message lists it, with where it came from (DIPO-454). */
export interface PlanningDraft {
  readonly story: string;
  readonly title: string;
  /** In words: the idea it was filed from and its source story, or that none is recorded. */
  readonly origin: string;
}

/** The facts the first message gives the session (DIPO-447). */
export interface PlanningFacts {
  readonly kind: PlanningKind;
  readonly goal: string;
  /** The session's record as text (`planningRecordText`). */
  readonly record: string;
  readonly drafts: readonly PlanningDraft[];
  readonly desk: readonly Pick<DeskItem, "kind" | "story" | "detail">[];
  readonly runs: readonly RecentRun[];
  /** The roster of the base's role files, each with its purpose (DIPO-476). */
  readonly roles: readonly {
    readonly name: string;
    readonly purpose: string;
    readonly model?: string;
    readonly effort?: string;
    readonly instructions?: string;
  }[];
  /** A roles session (DIPO-475): each role file that failed to load, with its problem. */
  readonly invalidRoles?: readonly string[];
  /** A roles session: the recent runs of each role, counted by code (`roleRunCounts`). */
  readonly roleRuns?: readonly RoleRunCounts[];
  /** The retro numbers as text (DIPO-453): counted by code, to explain and never to compute. */
  readonly retro: string;
  /** The base branch's commit the read-only copy holds. */
  readonly commit: string;
  /** The JSON Schema of a proposal block (DIPO-450), as the worker port hands it out. */
  readonly proposalSchema: Readonly<Record<string, unknown>>;
  /** The office's `.dipo/planning.md` at the base commit; null when it has none (DIPO-455). */
  readonly preferences: string | null;
  /** The chat's memory (0028): its rules and watch list, as `office.memory` answers; none: no section. */
  readonly memory?: MemoryView | undefined;
}

/** The office file with the maintainer's standing planning preferences (DIPO-455). */
export const PLANNING_PREFERENCES_FILE = ".dipo/planning.md";
/** The most characters of the office planning file the first message holds. */
export const PLANNING_PREFERENCES_MAX_CHARS = 20_000;

const listOr = (lines: readonly string[], none: string): string =>
  lines.length === 0 ? none : lines.join("\n");

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The most characters of a thread's title (DIPO-523). */
export const THREAD_TITLE_MAX = 72;

/** Pure: the title of a thread from its goal: its first line, cut at `THREAD_TITLE_MAX`. */
export function threadTitle(goal: string): string {
  const first = goal.trim().split("\n")[0]?.trim() ?? "";
  return first.length <= THREAD_TITLE_MAX ? first : `${first.slice(0, THREAD_TITLE_MAX - 1)}…`;
}

/** Pure: the chat command a message is (`/new`, `/end`) and the text after it; none for any other. */
export function chatCommandOf(text: string): {
  readonly name: "new" | "end" | "general" | "here" | null;
  readonly rest: string;
} {
  const found = /^\/(new|end|general|here)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (found === null) return { name: null, rest: text.trim() };
  return { name: found[1] as "new" | "end" | "general" | "here", rest: (found[2] ?? "").trim() };
}

/** Pure: the kind the record keeps for a thread opened from `context` (0024): `roles` or `plan`. */
export const threadKindOf = (context: ChatContext): PlanningKind =>
  context.room === "roles" ? "roles" : "plan";

/** The marker of a gate line whose story stayed Refined: `<ID> is Refined: <messages>`. */
const STAYED_REFINED = " is Refined: ";

/** Pure: the schema of the role proposals only, from the schema of every proposal (DIPO-475). */
export function roleProposalSchema(
  schema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const alternatives = schema.oneOf;
  if (!Array.isArray(alternatives)) return schema;
  const kinds = ["role", "role-edit", "role-remove"];
  return {
    ...schema,
    oneOf: alternatives.filter((alternative) => {
      const kind = (alternative as { properties?: { kind?: { const?: unknown } } }).properties?.kind
        ?.const;
      return typeof kind === "string" && kinds.includes(kind);
    }),
  };
}

/** Pure: each role as text, with its purpose, its model and effort, its instructions and its recent runs. */
function rosterOf(roles: PlanningFacts["roles"], roleRuns: readonly RoleRunCounts[]): string[] {
  const runs = new Map(roleRuns.map((counts) => [counts.role, counts]));
  return roles.map((role) =>
    [
      `## ${role.name}`,
      `purpose: ${role.purpose}`,
      `model: ${role.model ?? "the tier's model"}`,
      `effort: ${role.effort ?? "the tier's effort"}`,
      `recent runs: ${roleRunLines(runs.get(role.name)).join("; ")}`,
      "instructions:",
      role.instructions ?? "",
    ].join("\n"),
  );
}

/** Pure: the first message of a roles session: the roster, its runs and the role proposal schema. */
function rolesFirstMessage(facts: PlanningFacts): string {
  const roster = rosterOf(facts.roles, facts.roleRuns ?? []);
  return renderTemplate(TASK_TEMPLATES.planningRoles, {
    kind: facts.kind,
    goal: facts.goal,
    record: facts.record,
    roles: roster.length === 0 ? "The office has no roles." : roster.join("\n\n"),
    invalid: listOr(facts.invalidRoles ?? [], "Every role file loaded."),
    commit: rendered(facts.commit),
    dir: rendered(REVIEW_CODE_DIR),
    fence: rendered(PLANNING_PROPOSAL_FENCE),
    schema: rendered(JSON.stringify(roleProposalSchema(facts.proposalSchema))),
    questions_fence: rendered(PLANNING_QUESTIONS_FENCE),
    questions_schema: rendered(JSON.stringify(PLANNING_QUESTIONS_JSON_SCHEMA)),
    preferences: preferencesSection(facts.preferences),
    memory: memorySection(facts.memory),
  });
}

function memorySection(memory: MemoryView | undefined): string | Rendered {
  const text = memorySectionText(memory);
  return text === ""
    ? ""
    : rendered(`${renderTemplate(TASK_TEMPLATES.planningMemory, { text })}\n`);
}

function preferencesSection(preferences: string | null): string | Rendered {
  return preferences === null || preferences.trim() === ""
    ? ""
    : rendered(
        `${renderTemplate(TASK_TEMPLATES.planningPreferences, {
          text: preferences.trim().slice(0, PLANNING_PREFERENCES_MAX_CHARS),
        })}\n`,
      );
}

/** Pure: the session's first message, as text, from the facts code knows. */
export function planningFirstMessage(facts: PlanningFacts): string {
  if (facts.kind === "roles") return rolesFirstMessage(facts);
  return renderTemplate(TASK_TEMPLATES.planning, {
    kind: facts.kind,
    goal: facts.goal,
    record: facts.record,
    drafts: listOr(
      facts.drafts.map((draft) => `- ${draft.story}: ${draft.title} (origin: ${draft.origin})`),
      "No open drafts.",
    ),
    desk: listOr(
      facts.desk.map(
        (item) =>
          `- ${item.kind}${item.story === undefined ? "" : ` ${item.story}`}: ${item.detail}`,
      ),
      "Nothing waits on the maintainer.",
    ),
    runs: listOr(
      facts.runs.map(
        (run) =>
          `- ${run.story}${run.tier === null ? "" : ` (${run.tier})`}: ${run.ending ?? "running"}, ${run.tokens.toLocaleString("en-US")} tokens, started ${day(run.startedAt)}`,
      ),
      "No story runs yet.",
    ),
    roles: listOr(
      facts.roles.map((role) => `- ${role.name}: ${role.purpose}`),
      "The office has no roles.",
    ),
    retro: facts.retro,
    commit: rendered(facts.commit),
    dir: rendered(REVIEW_CODE_DIR),
    fence: rendered(PLANNING_PROPOSAL_FENCE),
    schema: rendered(JSON.stringify(facts.proposalSchema)),
    questions_fence: rendered(PLANNING_QUESTIONS_FENCE),
    questions_schema: rendered(JSON.stringify(PLANNING_QUESTIONS_JSON_SCHEMA)),
    preferences: preferencesSection(facts.preferences),
    memory: memorySection(facts.memory),
  });
}

/**
 * The open drafts of `office`, each with its origin (DIPO-454): the idea the maintainer accepted it
 * from, with that idea's source story, when the office recorded one under its id and title.
 */
export function planningDrafts(office: OfficeHandle): PlanningDraft[] {
  const origins = draftOrigins(office);
  return activeStoryViews(office)
    .filter((view) => view.lifecycle === "Draft")
    .map((view) => {
      const origin = origins.get(String(view.story).toUpperCase());
      const from =
        origin === undefined || titleKey(origin.title) !== titleKey(view.title)
          ? "not recorded; filed by hand or before dipo kept it"
          : `${ideaOriginWords(origin.origin)}, source story ${origin.story ?? "none"}`;
      return { story: view.story, title: view.title, origin: from };
    });
}

/** The latest story runs of `office`, newest first, with their spend. */
export function recentStoryRuns(office: OfficeHandle, limit = PLANNING_RECENT_RUNS): RecentRun[] {
  return office
    .all<{
      story_id: string;
      tier: string | null;
      end_kind: string | null;
      started_at: number;
      tokens: number;
    }>(
      `select r.story_id, r.tier, r.end_kind, r.started_at,
         coalesce((select sum(u.input + u.output + u.cache_create) from usage_totals u
                    where u.office_id = r.office_id and u.run_id = r.run_id), 0) as tokens
       from runs r
       where r.office_id = $office_id and r.kind = 'story' and r.story_id is not null
       order by r.started_at desc, r.rowid desc limit $limit`,
      { limit },
    )
    .map((row) => ({
      story: row.story_id,
      tier: row.tier,
      ending: row.end_kind,
      startedAt: row.started_at,
      tokens: row.tokens,
    }));
}

export interface PlanningSessionsDeps {
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly offices: {
    get(office: OfficeId): OfficeHandle | undefined;
    config(office: OfficeId): OfficeConfig | undefined;
  };
  readonly worker: WorkerPort;
  readonly git: (office: OfficeId) => OfficeGit | undefined;
  /** The planning boxes (`BoxWorkers`); without them no planning session starts. */
  readonly boxes?: Pick<BoxWorkers, "planning" | "endPlanning">;
  readonly hosts: HostStarter;
  /** Sends host ops to the running session: each message, the end. */
  readonly steering: RunSteering;
  /** The desk of the office now (`office.desk`), for the first message; none without it. */
  readonly desk?: (office: OfficeHandle, now: number) => readonly DeskItem[];
  /** The text of `.dipo/planning.md` at `commit`, or null; read through git by default. */
  readonly planningFile?: (git: OfficeGit, commit: string) => Promise<string | null>;
  /** The base branch's tip the copy holds; `baseCommit` by default. */
  readonly baseCommit?: (git: OfficeGit) => Promise<string>;
  /** The context size from which a model session's context nears full; `PLANNING_CONTEXT_TOKENS`. */
  readonly contextTokens?: number;
  readonly runtimeDir: string;
  /** dipo's temp root: the run temp directories. */
  readonly tmpRoot: string;
  readonly tempOwner?: () => string | undefined;
  /** The office's planning lane (0010), which files the proposals the maintainer confirms. */
  readonly lane?: (office: OfficeId) => PlanningLane | undefined;
  /** The role files on the base of the office (0017), for the role proposals' checks (DIPO-474). */
  readonly roleFiles?: (office: OfficeId) => ReadonlyMap<string, string | undefined> | undefined;
  /** The chat's memory of the office now, as `office.memory` answers it (0028); none without it. */
  readonly memory?: (office: OfficeId, handle: OfficeHandle, now: number) => MemoryView | undefined;
  /** The decision files on the base of the office, for the ADR quotes' check (DIPO-505). */
  readonly decisionFiles?: (
    office: OfficeId,
  ) => ReadonlyMap<string, string | undefined> | undefined;
  /** What a fix's limits are read from on the base of the office (0026); none passes without it. */
  readonly fixBase?: (office: OfficeId) => FixBase | undefined;
  /** The office's open milestones now, for the tier and milestone question (0026, DIPO-596). */
  readonly milestones?: (office: OfficeHandle) => readonly OpenMilestone[];
  /** The runner of the filing review, a session of the audit kind (0026); without one no review runs. */
  readonly reviewer?: () => AuditSessionRunner | undefined;
  /** The prechecks of the commands a card sends, bound to the office (0026); none without them. */
  readonly prechecks?: (office: OfficeHandle) => CardPrechecks | undefined;
  readonly onChanged?: (office: OfficeId) => void;
  /** The session held an idea from an aside block (DIPO-452): the audit takes it now. */
  readonly onIdea?: (office: OfficeId) => void;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
  /** Each handover to a fresh model session is logged here (DIPO-489). */
  readonly info?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

/** The model session a fresh one continues, and why that one ended. */
interface Continued {
  readonly previous: RunId;
  readonly reason: PlanningEndReason;
  /** The context size that ended `previous` as full, when it was measured (DIPO-489). */
  readonly size?: number;
}

/** One open planning session of this daemon. */
interface Open {
  /** The held messages this model session started for: marked failed when its start is refused. */
  readonly carried: readonly Held[];
  readonly office: OfficeId;
  readonly handle: OfficeHandle;
  readonly run: RunId;
  /** The planning session: the run of its first model session. */
  readonly session: RunId;
  /** Set for a fresh model session that continues a planning session. */
  readonly continued: Continued | null;
  readonly agent: AgentId;
  readonly kind: PlanningKind;
  /** The place of the last message sent to this model session (DIPO-524); null before any. */
  context: ChatContext | null;
  /** The place the model session got the facts of last (`contextKey`); null before any. */
  factsKey: string | null;
  /** Whether the schema the model session got last is the role proposals' (the Roles room's). */
  rolesSchema: boolean;
  readonly goal: string;
  readonly model: string;
  readonly effort: string;
  readonly startedAt: number;
  /** The `<context>` block of the last message that carried one, as sent, and when (DIPO-547). */
  lastBlock: string | null;
  lastBlockAt: number | null;
  /** The base copy the model session reads, as the short commit and the base branch (DIPO-547). */
  base: string | null;
  /** The base copy's full commit (null before it is made) and the base-copy line of the facts. */
  copy: { commit: string | null; line: string | undefined };
  /** The base copy's tracked paths, read at the start for the chat's `@` menu (DIPO-548). */
  files: readonly string[];
  state: PlanningState;
  turns: number;
  lastOutputAt: number | null;
  /**
   * The context size of the last main-agent message (`contextSize`), from the stream's usage
   * events whether or not they are stored (DIPO-489); null before the first. Not kept across a
   * daemon restart: the model session continues as a fresh one then.
   */
  contextTokens: number | null;
  /** True once the model session compacted its context; it then counts as full. */
  compacted: boolean;
  /** When the answer in progress was asked for, and the output tokens the run had before it (DIPO-545). */
  answerAt: number;
  outputBase: number;
  /** When the last `progress` activity went out; at most one a second. */
  progressAt: number;
  /** Why it ends, once its end was asked for or decided. */
  ending: { readonly reason: PlanningEndReason; readonly detail?: string } | null;
  idle: ReturnType<Clock["setTimeout"]> | null;
  grace: ReturnType<Clock["setTimeout"]> | null;
  ingestor: Ingestor | null;
  settled: boolean;
  /** The texts of the answer in progress, read for proposal blocks at its turn end (DIPO-450). */
  answer: string[];
  proposals: OpenProposal[];
  /** The action cards of the session's answers (DIPO-525). */
  cards: ChatCardView[];
  /** The refused proposal blocks, newest last. */
  refusals: { readonly at: number; readonly problems: readonly string[] }[];
  /** How many turns in a row dipo sent by itself, until the maintainer's next input (`AUTO_TURNS_MAX`). */
  autoTurns: number;
  /** True while an automatic turn is being built or sent, so no other send overtakes it. */
  sending: boolean;
  /** True when the last answer showed an action card: it waits for the maintainer (DIPO-622). */
  cardTurn: boolean;
  /** The findings of the filing review that wait for a turn to be sent by itself. */
  findings: { readonly item: OpenProposal; readonly text: string }[];
  /** The question blocks code built for proposals (0026): block id to the proposals it asks about. */
  readonly asks: Map<string, number[]>;
  /** The `[dipo]` lines the next maintainer message carries before it. */
  notes: string[];
  /** The list of filed stories the session last got (`filedSignature`); null before any (DIPO-480). */
  filedSeen: string | null;
  /** The base commit dipo first saw each story on the base at, by story id (DIPO-480). */
  readonly mergedSince: Map<string, string>;
}

/**
 * A message the chat holds until the office's one model session takes it (DIPO-523): for
 * `thread`, or opening it (`opens`, its first run named ahead). `state` says what became of it.
 */
interface Held {
  /** The id `chat.message` replied with (DIPO-558); the delivered message keeps it. */
  readonly id: string;
  readonly thread: RunId;
  readonly opens?: { readonly kind: PlanningKind };
  /** The text; once `read` settled it holds the message's `@` files too. */
  text: string;
  /** Settles when the `@` paths were read into `text`; none without paths (DIPO-558). */
  read?: Promise<void>;
  /** The place it was written from (DIPO-524); none for an alias, which keeps the place. */
  readonly context?: ChatContext;
  readonly at: number;
  state: "held" | "sent" | "opened" | "failed";
  error?: unknown;
  /** Settles once it was sent or opened its thread, or failed. */
  readonly done: PromiseWithResolvers<void>;
}

/** A story of the session's record with the filing the lane journaled for it (DIPO-480). */
interface SessionStory {
  readonly story: string;
  readonly key: StoryKey | null;
  readonly kind: "filed" | "edited";
  readonly filing: PlannedFiling | undefined;
}

/** Pure: what a list of filed stories says, to tell when a filing changed. */
const filedSignature = (filed: readonly FiledStory[]): string =>
  JSON.stringify(filed.map((f) => [f.story, f.state, f.since, f.notice]));

/** Pure: the text of the filing's target as the story was filed, or the fields an edit changed. */
function filingText(filing: PlannedFiling): string {
  if (filing.kind === REVISE_KIND) {
    const edit = filing.target;
    return [
      ...(edit.title === undefined ? [] : [`Title: ${edit.title}`]),
      ...(edit.storyLine === undefined ? [] : [`Story: ${edit.storyLine}`]),
      ...(edit.context === undefined ? [] : [edit.context]),
      ...(edit.criteria === undefined
        ? []
        : ["Acceptance criteria:", ...edit.criteria.map((text, i) => `${i + 1}. ${text}`)]),
      ...(edit.references === undefined ? [] : [`References: ${edit.references.join(", ")}`]),
      ...(edit.dependencies === undefined
        ? []
        : [
            `Dependencies: ${edit.dependencies.length === 0 ? "none" : edit.dependencies.join(", ")}`,
          ]),
    ].join("\n");
  }
  const story = filing.target;
  const plan = story.testPlan;
  return [
    `Title: ${story.title}`,
    `Type ${story.type}, milestone ${story.milestone}, tier ${story.tier}`,
    story.description,
    "Acceptance criteria:",
    ...story.criteria.map((text, i) => `${i + 1}. ${text}`),
    `References: ${story.references.length === 0 ? "none" : story.references.join(", ")}`,
    ...(plan === undefined
      ? []
      : plan.entries !== undefined
        ? [
            "Test plan:",
            ...plan.entries.map(
              (entry) =>
                `- (${entry.kind}) ${entry.check}${entry.expect === undefined ? "" : ` Expected: ${entry.expect}`}`,
            ),
          ]
        : [`Test plan: not applicable: ${plan.not_applicable}`]),
  ].join("\n");
}

/** Where a proposal is before its card asks. */
type ProposalStage = "ask" | "review" | "revising" | "superseded" | "card";

/** A proposal of an open session (DIPO-450). */
interface OpenProposal {
  readonly n: number;
  proposal: PlanningProposal;
  /** `confirmed` once its lane changes are journaled; the lane says how far they got. */
  state: "open" | "confirmed" | "declined";
  edited: boolean;
  changes: readonly PlannedChange[];
  readonly at: number;
  /**
   * Where it is before its card asks (0026, DIPO-596): `ask` while code asks its tier and milestone,
   * `review` while a separate session checks it, `revising` while the chat revises what the review
   * found, `superseded` once a revision replaced it, and `card` once the maintainer sees it.
   */
  stage: ProposalStage;
  /** How many reviews of it, and of what it replaced, ended in findings. */
  round: number;
  /** The findings its card shows: those of the last review. */
  findings: readonly FilingFinding[];
  /** Why the review was not done, when it was not. */
  notDone: string | null;
  /** Set once the findings reached the chat: the next answer that does not revise it ends the wait. */
  awaitingTurn: boolean;
  /** The answer it came from: the count of answers the model session had ended (DIPO-622). */
  readonly turn: number;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const ZERO_TOTALS: UsageTotals = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreateTokens: 0,
  cacheReadTokens: 0,
  turns: 0,
  elapsedMs: 0,
};

const iso = (ms: number) => new Date(ms).toISOString();

function notOpen(why: string): CommandError {
  return new CommandError("planning.notOpen", `There is no open planning session: ${why}.`);
}

function threadUnknown(thread: string): CommandError {
  return new CommandError(
    "chat.threadUnknown",
    `The chat has no open thread ${thread}: it was ended or idle a day, or never opened.`,
    { thread },
  );
}

/** True when the model session ends for a reason that closes its thread (DIPO-523). */
const closing = (open: Open): boolean =>
  open.ending !== null && CLOSING_REASONS.includes(open.ending.reason);

function proposalClosed(item: { readonly n: number }, why: string): CommandError {
  return new CommandError("planning.proposalClosed", `Proposal ${item.n} is closed: ${why}.`, {
    proposal: item.n,
  });
}

/** The lifecycles a confirmed edit applies from (0012). */
const REVISABLE_LIFECYCLES: readonly string[] = ["Refined", "Ready", "Parked"];

/** A title as two titles compare: trimmed, NFC, one space, lower case. */
const titleKey = (title: string): string =>
  title.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** The role a proposal adds, edits or removes, and which; null for any other proposal (DIPO-474). */
function roleChangeOf(
  proposal: PlanningProposal,
): { readonly name: string; readonly change: "added" | "edited" | "removed" } | null {
  switch (proposal.kind) {
    case "role":
      return { name: proposal.name, change: "added" };
    case "role-edit":
      return { name: proposal.name, change: "edited" };
    case "role-remove":
      return { name: proposal.name, change: "removed" };
    default:
      return null;
  }
}

/** The title of the new story a proposal files, or null for an edit or a drop. */
function newStoryTitle(proposal: PlanningProposal): string | null {
  if (proposal.kind === "story" || proposal.kind === "refine" || proposal.kind === "fix") {
    return proposal.title;
  }
  return proposal.kind === "split" ? proposal.story.title : null;
}

/** What makes a revision the same proposal as the one the review sent back: its story or its title. */
const revisionKey = (proposal: PlanningProposal): string =>
  proposal.kind === "edit" ? proposal.id.toUpperCase() : titleKey(newStoryTitle(proposal) ?? "");

/** The chat of every office, in threads: at most one model session runs per office. */
export class PlanningSessions {
  readonly #deps: PlanningSessionsDeps;
  /** The model session of each office, from its start until it ended. */
  readonly #open = new Map<OfficeId, Open>();
  /** The offices whose fresh model session of a full context starts, with its thread. */
  readonly #starting = new Map<OfficeId, RunId>();
  /** The messages each office's chat holds, in the order they came (DIPO-523). */
  readonly #held = new Map<OfficeId, Held[]>();
  /** The offices whose next message opens a thread: a bare `/new` was sent. */
  readonly #fresh = new Set<OfficeId>();
  /** The thread `/resume` made the one the next message goes to, per office (DIPO-547). */
  readonly #resumed = new Map<OfficeId, RunId>();
  /** The offices whose chat asks `/general`: the focused item is dropped until `/here` (DIPO-524). */
  readonly #general = new Set<OfficeId>();
  /** The `#pump` running for each office, and the offices it goes round again for. */
  readonly #pumps = new Map<OfficeId, Promise<void>>();
  /** What each thread last showed of its filings (`refreshFilings`), by thread. */
  readonly #landedSeen = new Map<RunId, string>();
  /** The fix lines each thread last showed (`refreshFixes`), by thread. */
  readonly #fixSeen = new Map<string, string>();
  /** The filing reviews of each office, one after the other (0026). */
  readonly #reviews = new Map<OfficeId, Promise<void>>();
  readonly #pumpAgain = new Set<OfficeId>();
  /** True once the daemon stops: nothing more starts. */
  #stopped = false;
  readonly #watchdog: Watchdog;

  constructor(deps: PlanningSessionsDeps) {
    this.#deps = deps;
    this.#watchdog = new Watchdog({
      clock: deps.clock,
      timeouts: (office): WatchdogTimeouts | undefined => deps.offices.config(office)?.timeouts,
      onAppended: (office) => deps.onChanged?.(office),
      // Quiet and stuck while it works on an answer: the planning view's health says so.
      storyless: (handle, run) => {
        const open = [...this.#open.values()].find((candidate) => candidate.run === run);
        return open === undefined || open.handle !== handle ? [] : [this.#updated(open)];
      },
    });
  }

  /**
   * The runs of the office's chat that wait for the maintainer and whose thread is not closing
   * (DIPO-576): a restart loses nothing of them, the thread continues by handover.
   */
  idleRuns(office: OfficeId): ReadonlySet<RunId> {
    const open = this.#open.get(office);
    const idle =
      open !== undefined &&
      !open.settled &&
      open.ending === null &&
      open.state === "waiting" &&
      !closing(open);
    return new Set(idle ? [open.run] : []);
  }

  /** `chat.message` and the planning commands on the waiting command path. */
  get feature(): FeatureModule {
    return {
      name: "run",
      register: (registry) => {
        registry.addAsyncOfficeCommand({
          definition: chatMessage,
          handle: (ctx, args) => this.chat(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: chatInterrupt,
          handle: (ctx, args) => this.interrupt(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: chatRewind,
          handle: (ctx, args) => this.rewind(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: chatCardDecline,
          handle: (ctx, args) => Promise.resolve(this.cardDecline(ctx, args)),
        });
        registry.addAsyncOfficeCommand({
          definition: chatSettings,
          handle: (ctx, args) => Promise.resolve(this.settings(ctx, args)),
        });
        registry.addAsyncOfficeCommand({
          definition: chatCompact,
          handle: (ctx, args) => this.compact(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: chatResume,
          handle: (ctx, args) => this.resume(ctx, args),
        });
        registry.addRead({
          definition: chatThreads,
          handle: (ctx) => {
            if (ctx.office === undefined) throw new Error("chat.threads runs with its office");
            return { threads: this.threads(ctx.office.officeId as OfficeId, ctx.office) };
          },
        });
        registry.addRead({
          definition: chatHistory,
          handle: (ctx, args) => {
            if (ctx.office === undefined) throw new Error("chat.history runs with its office");
            return { messages: this.history(ctx.office, args.limit ?? HISTORY_DEFAULT) };
          },
        });
        registry.addAsyncOfficeCommand({
          definition: planningStart,
          handle: (ctx, args) => this.start(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: planningMessage,
          handle: (ctx, args) => this.message(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: planningAnswer,
          handle: (ctx, args) => this.answer(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: planningRecord,
          handle: (ctx, args) => Promise.resolve(this.recordCommand(ctx, args)),
        });
        registry.addAsyncOfficeCommand({
          definition: planningEnd,
          handle: (ctx) => this.end(ctx),
        });
        registry.addAsyncOfficeCommand({
          definition: planningContinue,
          handle: (ctx) => this.continue(ctx),
        });
        registry.addAsyncOfficeCommand({
          definition: planningConfirm,
          handle: (ctx, args) => this.confirm(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: planningEdit,
          handle: (ctx, args) => this.edit(ctx, args),
        });
        registry.addAsyncOfficeCommand({
          definition: planningDecline,
          handle: (ctx, args) => this.decline(ctx, args),
        });
      },
    };
  }

  /** The view of the open planning session of `office`; null without one. */
  view(office: OfficeId): PlanningView | null {
    const open = this.#open.get(office);
    return open === undefined ? null : open.handle.deferred(() => this.#viewOf(open));
  }

  /** The run ids of the planning sessions this daemon follows now. */
  liveRuns(): string[] {
    return [...this.#open.values()].map((open) => open.run);
  }

  /**
   * The text of the `@` paths of a message (DIPO-548): read from the base copy's commit, within the
   * `inputs` budget of its size (0014). Empty without paths.
   */
  async #mentioned(office: OfficeId, paths: readonly string[]): Promise<string> {
    if (paths.length === 0) return "";
    const git = this.#deps.git(office);
    if (git === undefined) return mentionedFiles(null, paths, 0);
    const commit = await (this.#deps.baseCommit ?? defaultBaseCommit)(git);
    const ws = commitWorkspace({ git, commit });
    return mentionedFiles(ws, paths, INPUTS_BUDGETS[await sizeClassOfWorkspace(ws)]);
  }

  /** The base copy's tracked paths for the `@` menu (DIPO-548); none when they cannot be read. */
  async #baseFiles(git: OfficeGit): Promise<readonly string[]> {
    try {
      const commit = await (this.#deps.baseCommit ?? defaultBaseCommit)(git);
      return await commitWorkspace({ git, commit }).trackedFiles();
    } catch {
      return [];
    }
  }

  /** Resolves when what the chat holds for `office` was sent as far as it can be now. */
  settled(office: OfficeId): Promise<void> {
    return this.#pumps.get(office) ?? Promise.resolve();
  }

  /** `chat.message`: see the file comment. */
  async chat(ctx: AsyncCommandContext, args: ChatArgs): Promise<CommandOutcome<ChatResult>> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const command = chatCommandOf(args.text);
    if (command.name === "general") this.#general.add(office);
    if (command.name === "here") this.#general.delete(office);
    const context = this.#placeOf(office, args.context);
    if ((command.name === "general" || command.name === "here") && command.rest === "") {
      return { result: { outcome: "noted", context }, changed: false };
    }
    if (command.name === "end") {
      const ended = await this.#endThread(office, handle, args.thread ?? null);
      return {
        result: {
          thread: ended.thread,
          outcome: "closed",
          ...(ended.refined.length === 0 ? {} : { refined: ended.refined }),
        },
        changed: true,
      };
    }
    if (command.name === "new" && command.rest === "") {
      this.#fresh.add(office);
      return { result: { outcome: "new" }, changed: true };
    }
    const thread =
      command.name === "new"
        ? null
        : args.thread !== undefined
          ? this.#openThread(office, handle, args.thread)
          : this.#current(office, handle, { fresh: true });
    // The reply comes once the message is held (DIPO-558): reading its `@` paths, starting or
    // continuing a session and sending it run after, in the order the messages were held.
    const held =
      thread === null
        ? this.#hold(
            office,
            {
              thread: RunId.parse(this.#deps.ids.next("run")),
              opens: { kind: threadKindOf(context) },
              text: command.rest,
              context,
            },
            args.mentions,
          )
        : this.#hold(office, { thread, text: command.rest, context }, args.mentions);
    if (thread === null) this.#fresh.delete(office);
    void this.#post(office, held);
    return {
      result: {
        thread: held.thread,
        message: held.id,
        outcome: held.opens === undefined ? "queued" : "opened",
      },
      changed: true,
    };
  }

  /**
   * `chat.interrupt` (DIPO-545): stops the answer in progress at once. The answer so far is kept
   * in the record and in the stored output, the model session ends `interrupted` and its thread
   * stays open; the messages held for the answer are not sent and come back to the caller.
   */
  async interrupt(
    ctx: AsyncCommandContext,
    args: InterruptArgs,
  ): Promise<CommandOutcome<InterruptResult>> {
    const office = ctx.office.officeId as OfficeId;
    const open = this.#open.get(office);
    const answering =
      open !== undefined &&
      !open.settled &&
      open.ending === null &&
      open.state === "working" &&
      (args.thread === undefined || args.thread === open.session);
    if (!answering) return { result: { interrupted: false, returned: [] }, changed: false };
    const list = this.#held.get(office) ?? [];
    this.#held.set(office, []);
    this.#settle(list, {
      error: new CommandError(
        "chat.interrupted",
        "The answer was interrupted: the message was not sent.",
      ),
    });
    this.#keepAnswer(open);
    this.#append(open, () => [
      {
        type: "chat.activity",
        run: open.run,
        delta: {
          run: open.run,
          thread: open.session,
          activity: { kind: "interrupted" } satisfies ChatActivity,
        },
      },
    ]);
    await this.#stop(open, { reason: "interrupted" });
    return {
      result: { interrupted: true, thread: open.session, returned: list.map((item) => item.text) },
      changed: true,
    };
  }

  /**
   * `chat.rewind` (DIPO-549): the thread goes back to before one of the maintainer's messages. Its
   * model session, if one waits, ends `rewound`; the record gets a `rewound` entry, so the
   * messages and answers from that message on stay in it but out of the thread's history, and the
   * next message continues the thread in a fresh model session built from what is left, by the
   * handover. Nothing is undone: decisions, filed stories and the commands the maintainer confirmed
   * stay as they are.
   */
  async rewind(ctx: AsyncCommandContext, args: RewindArgs): Promise<CommandOutcome<RewindResult>> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const thread =
      args.thread === undefined
        ? this.#current(office, handle, { fresh: false })
        : this.#openThread(office, handle, args.thread);
    if (thread === null) throw notOpen("none was started");
    const entries = handle.deferred(() => readPlanningRecord(handle, thread));
    const rewound = rewoundSeqs(entries);
    const picked = entries.find((entry) => entry.seq === args.message && entry.kind === "message");
    if (picked === undefined || rewound.has(picked.seq)) {
      throw new CommandError(
        "chat.messageUnknown",
        `The thread ${thread} has no message ${args.message} to go back before: the one that opened it, or one an earlier rewind went back before, cannot be picked.`,
        { thread, message: args.message },
      );
    }
    const open = this.#open.get(office);
    if (open !== undefined && !open.settled && open.session === thread && open.ending === null) {
      if (open.state !== "waiting") {
        throw new CommandError(
          "chat.answering",
          "An answer is in progress: interrupt it first, then rewind.",
          { thread },
        );
      }
      await this.#stop(open, { reason: "rewound" });
    }
    const at = this.#deps.clock.now();
    handle.immediate(() =>
      addPlanningEntry(handle, thread, {
        kind: "rewound",
        subject: String(picked.seq),
        text: picked.text,
        at,
      }),
    );
    this.#deps.info?.("a chat thread went back before one of its messages", {
      office,
      thread,
      message: picked.seq,
    });
    this.#deps.onChanged?.(office);
    return { result: { thread, text: picked.text }, changed: true };
  }

  /**
   * `chat.cardDecline` (DIPO-579): the maintainer said No to a card. Kept as a `declined` entry of
   * the thread's record, with the card's number, kind and target, and carried by the thread's next
   * message as one line (`#deliver`, or the handover's first message). The same decline again, with
   * no message between, is the same entry.
   */
  cardDecline(ctx: AsyncCommandContext, args: CardDeclineArgs): CommandOutcome<CardDeclineResult> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const thread = this.#threadOf(office, handle, args.thread);
    const result: CardDeclineResult = { thread, card: args.card };
    this.#inputOf(office);
    const seen = pendingDeclines(handle.deferred(() => readPlanningRecord(handle, thread))).some(
      (decline) =>
        decline.n === args.card && decline.kind === args.kind && decline.target === args.target,
    );
    if (seen) return { result, changed: false };
    const at = this.#deps.clock.now();
    handle.immediate(() =>
      addPlanningEntry(handle, thread, {
        kind: "declined",
        subject: args.kind,
        proposal: args.card,
        text: args.target,
        at,
      }),
    );
    this.#deps.onChanged?.(office);
    return { result, changed: true };
  }

  /** The maintainer's input of any kind: the chain of automatic turns starts over (DIPO-622). */
  #inputOf(office: OfficeId): void {
    const open = this.#open.get(office);
    if (open !== undefined) open.autoTurns = 0;
  }

  /** The open thread a command of the chat names, else the current one; `planning.notOpen` for none. */
  #threadOf(office: OfficeId, handle: OfficeHandle, thread: RunId | undefined): RunId {
    const found =
      thread === undefined
        ? this.#current(office, handle, { fresh: false })
        : this.#openThread(office, handle, thread);
    if (found === null) throw notOpen("none was started");
    return found;
  }

  /** The model session of `thread` when it runs and waits; throws `chat.answering` while it works. */
  #waitingSession(office: OfficeId, thread: RunId, then: string): Open | null {
    const open = this.#open.get(office);
    if (open === undefined || open.settled || open.session !== thread || open.ending !== null) {
      return null;
    }
    if (open.state !== "waiting") {
      throw new CommandError(
        "chat.answering",
        `An answer is in progress: interrupt it first, then ${then}.`,
        {
          thread,
        },
      );
    }
    return open;
  }

  /**
   * `chat.settings` (DIPO-547): the thread's own model and effort, kept as a `settings` entry of its
   * record. Nothing restarts now: the thread's next answer starts a fresh model session when they
   * differ from the running one's (`#pumpTo`), and a continued thread starts with them.
   */
  settings(ctx: AsyncCommandContext, args: SettingsArgs): CommandOutcome<SettingsResult> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const thread = this.#threadOf(office, handle, args.thread);
    const own: Record<string, string> = {
      ...threadSettings(handle.deferred(() => readPlanningRecord(handle, thread))),
    };
    for (const key of ["model", "effort"] as const) {
      const value = args[key];
      if (value === null) delete own[key];
      else if (value !== undefined) own[key] = value;
    }
    const at = this.#deps.clock.now();
    handle.immediate(() =>
      addPlanningEntry(handle, thread, {
        kind: "settings",
        subject: JSON.stringify(own),
        text: "settings",
        at,
      }),
    );
    const open = this.#open.get(office);
    if (open !== undefined && !open.settled && open.session === thread) {
      this.#append(open, () => [this.#updated(open)]);
    }
    this.#deps.onChanged?.(office);
    return { result: { thread, ...own }, changed: true };
  }

  /**
   * `chat.compact` (DIPO-547): the thread's model session, if one waits, ends `compacted`, and the
   * next message continues the thread in a fresh one whose first message is the handover, the
   * thread's record (`planningRecordText`). The thread and its record stay as they are.
   */
  async compact(
    ctx: AsyncCommandContext,
    args: CompactArgs,
  ): Promise<CommandOutcome<CompactResult>> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const thread = this.#threadOf(office, handle, args.thread);
    const open = this.#waitingSession(office, thread, "compact");
    if (open !== null) await this.#stop(open, { reason: "compacted" });
    const messages = liveMessageCount(handle.deferred(() => readPlanningRecord(handle, thread)));
    this.#deps.info?.("a chat thread was compacted", { office, thread, messages });
    this.#deps.onChanged?.(office);
    return { result: { thread, messages }, changed: true };
  }

  /**
   * `chat.resume` (DIPO-547): `thread` is the one the next message goes to. The model session of
   * the thread that runs now ends `switched` when it waits, and a bare `/new` before it is undone.
   */
  async resume(ctx: AsyncCommandContext, args: ResumeArgs): Promise<CommandOutcome<ResumeResult>> {
    const office = ctx.office.officeId as OfficeId;
    const handle = ctx.office;
    const thread = this.#openThread(office, handle, args.thread);
    const open = this.#open.get(office);
    if (open !== undefined && !open.settled && open.session !== thread && open.ending === null) {
      if (open.state !== "waiting") {
        throw new CommandError(
          "chat.answering",
          "An answer is in progress: interrupt it first, then resume.",
          {
            thread: open.session,
          },
        );
      }
      await this.#stop(open, { reason: "switched" });
    }
    this.#fresh.delete(office);
    this.#resumed.set(office, thread);
    const goal = handle
      .deferred(() => readPlanningRecord(handle, thread))
      .find((entry) => entry.kind === "goal");
    this.#deps.onChanged?.(office);
    return { result: { thread, title: threadTitle(goal?.text ?? "") }, changed: true };
  }

  /** `chat.threads`: the office's open threads for `/resume`, the newest first (DIPO-547). */
  threads(office: OfficeId, handle: OfficeHandle): ChatThreadRow[] {
    const idleMs = (this.#deps.offices.config(office)?.planning.idleHours ?? 24) * HOUR_MS;
    const now = this.#deps.clock.now();
    const live = this.#open.get(office)?.session;
    const open = openThreads(handle).filter(
      (thread) => thread.session === live || now - thread.lastAt < idleMs,
    );
    const numbered = open.toSorted((a, b) => a.startedAt - b.startedAt);
    const running = this.#open.get(office);
    const current =
      this.#held.get(office)?.at(-1)?.thread ??
      this.#resumed.get(office) ??
      (running !== undefined && !running.settled && !closing(running)
        ? running.session
        : undefined) ??
      this.#starting.get(office) ??
      open[0]?.session;
    return open.map((thread) => ({
      thread: RunId.parse(thread.session),
      title: threadTitle(thread.goal),
      n: numbered.findIndex((candidate) => candidate.session === thread.session) + 1,
      messages: liveMessageCount(readPlanningRecord(handle, thread.session)),
      at: iso(thread.lastAt),
      current: thread.session === current,
    }));
  }

  /** `chat.history`: the office's earlier maintainer messages, newest first (DIPO-545). */
  history(handle: OfficeHandle, limit: number): ChatHistoryMessage[] {
    return readMessageHistory(handle, limit).map((entry) => {
      const context = entry.kind === "message" ? contextOfSubject(entry.subject) : undefined;
      return {
        text: entry.text,
        at: iso(entry.at),
        thread: RunId.parse(entry.session),
        seq: entry.seq,
        kind: entry.kind,
        rewound: entry.rewound,
        ...(context === undefined ? {} : { context }),
      };
    });
  }

  /**
   * The `chat.activity` events of a batch of worker events: each tool call as it starts and ends,
   * a thinking marker (its length only, the adapter never reads its text), and, at most once a
   * second, the answer's output tokens and elapsed time (DIPO-545). A failure is logged.
   */
  #activity(open: Open, events: readonly WorkerEvent[]): void {
    const activities: ChatActivity[] = [];
    for (const event of events) {
      if (event.t === "toolStart") {
        activities.push({
          kind: "tool-start",
          id: event.id,
          tool: event.tool,
          ...(event.input === undefined ? {} : { input: event.input }),
        });
      } else if (event.t === "toolEnd") {
        activities.push({
          kind: "tool-end",
          id: event.id,
          tool: event.tool,
          summary: event.summary,
          ok: event.ok,
        });
      } else if (
        event.t === "activity" &&
        event.kind === "thinking" &&
        event.agentId === undefined
      ) {
        activities.push({
          kind: "thinking",
          ...(event.ms === undefined ? {} : { ms: event.ms }),
          ...(event.tokens === undefined ? {} : { tokens: event.tokens }),
        });
      }
    }
    if (activities.length === 0 || open.settled) return;
    const now = this.#deps.clock.now();
    try {
      if (now - open.progressAt >= PROGRESS_EVERY_MS) {
        open.progressAt = now;
        const live = events.findLast((event) => event.t === "liveUsage");
        const spent = this.#outputSpent(open);
        activities.push({
          kind: "progress",
          outputTokens: Math.max(spent - open.outputBase, live?.output ?? 0),
          elapsedMs: Math.max(0, now - open.answerAt),
        });
      }
      this.#append(open, () =>
        activities.map((activity) => ({
          type: "chat.activity",
          run: open.run,
          delta: { run: open.run, thread: open.session, activity },
        })),
      );
    } catch (error) {
      this.#deps.warn?.("recording the chat's activity failed", {
        run: open.run,
        reason: messageOf(error),
      });
    }
  }

  /** The place a message goes with: `/general` drops the focused item, `/here` brings it back. */
  #placeOf(office: OfficeId, context: ChatContext): ChatContext {
    return this.#general.has(office) ? { room: context.room } : context;
  }

  /** `planning.start`, the alias of `/new` with a kind and a goal: its reply waits for the start. */
  async start(ctx: AsyncCommandContext, args: StartArgs): Promise<CommandOutcome<StartResult>> {
    const office = ctx.office.officeId as OfficeId;
    const held = this.#hold(office, {
      thread: RunId.parse(this.#deps.ids.next("run")),
      opens: { kind: args.kind },
      text: args.goal,
    });
    this.#fresh.delete(office);
    await this.#post(office, held);
    await held.done.promise;
    const view = this.view(office);
    if (view === null) throw notOpen(`${held.thread} ended as it started`);
    return { result: { run: view.run, view }, changed: true };
  }

  /** `planning.continue`, an alias: the newest open thread continues in a fresh model session. */
  async continue(ctx: AsyncCommandContext): Promise<CommandOutcome<StartResult>> {
    const office = ctx.office.officeId as OfficeId;
    this.#refuseWhenOpen(office);
    const found = this.#openThreadsNow(office, ctx.office)[0];
    if (found === undefined || found.previous === null || found.reason === null) {
      throw new CommandError(
        "planning.notContinuable",
        "No planning session can continue: start one with planning.start. A thread the maintainer ended or that was idle a day does not continue.",
      );
    }
    const view = await this.#begin(ctx.office, office, {
      kind: found.kind,
      goal: found.goal,
      session: RunId.parse(found.session),
      continued: { previous: RunId.parse(found.previous), reason: found.reason },
    });
    return { result: { run: view.run, view }, changed: true };
  }

  /**
   * Adds an entry to the record of the open planning session of `office`: a confirmed choice, a
   * filed or edited story, or an open question. Written by code when the maintainer confirms.
   */
  record(office: OfficeId, entry: Omit<NewPlanningEntry, "at">): void {
    const open = this.#open.get(office);
    if (open === undefined) throw notOpen("none was started");
    const at = this.#deps.clock.now();
    open.handle.immediate(() => addPlanningEntry(open.handle, open.session, { ...entry, at }));
  }

  /** `planning.record`: the maintainer's confirmation, stored by `record`. */
  recordCommand(ctx: AsyncCommandContext, args: RecordArgs): CommandOutcome<RecordResult> {
    const office = ctx.office.officeId as OfficeId;
    this.record(office, {
      kind: args.kind,
      ...("subject" in args ? { subject: args.subject } : {}),
      ...(args.kind === "question" ? { subject: blockSubject([freeQuestion(args.text)]) } : {}),
      text: args.text,
    });
    const open = this.#open.get(office);
    if (open !== undefined && args.kind === "question")
      this.#append(open, () => [this.#updated(open)]);
    const run = open?.run;
    return { result: { run: RunId.parse(run), recorded: true }, changed: true };
  }

  #refuseWhenOpen(office: OfficeId): void {
    const open = this.#open.get(office);
    if (open !== undefined || this.#starting.has(office)) {
      throw new CommandError(
        "planning.open",
        `The office has a running planning session${open === undefined ? "" : ` (${open.run})`}: write to it instead.`,
        open === undefined ? {} : { run: open.run },
      );
    }
  }

  /** `planning.message`, an alias: a message to the thread whose model session runs. */
  async message(
    ctx: AsyncCommandContext,
    args: MessageArgs,
  ): Promise<CommandOutcome<MessageResult>> {
    const office = ctx.office.officeId as OfficeId;
    const open = this.#open.get(office);
    const thread =
      open !== undefined && !open.settled && !closing(open)
        ? open.session
        : this.#starting.get(office);
    if (thread === undefined) throw notOpen("start one with planning.start");
    const held = this.#hold(office, { thread, text: args.text });
    await this.#post(office, held);
    if (held.state === "failed") throw held.error;
    const run = this.#open.get(office)?.run ?? open?.run ?? thread;
    return { result: { run, delivered: "next-turn" }, changed: true };
  }

  // ---- the chat's threads (DIPO-523) -----------------------------------------------------------

  /** Holds `item` for the office's chat; `#post` or a turn end sends it. */
  #hold(
    office: OfficeId,
    item: Pick<Held, "thread" | "opens" | "text" | "context">,
    mentions: readonly string[] = [],
  ): Held {
    this.#inputOf(office);
    const done = Promise.withResolvers<void>();
    // A failure is read from `state` and `error`; a caller that waits reads it from `done`.
    done.promise.catch(() => undefined);
    const held: Held = {
      ...item,
      id: this.#deps.ids.next("msg"),
      at: this.#deps.clock.now(),
      state: "held",
      done,
    };
    // The `@` files go with the message, read from the base copy after the reply (DIPO-548, DIPO-558).
    if (mentions.length > 0) {
      held.read = this.#mentioned(office, mentions)
        .catch(() => mentionedFiles(null, mentions, 0))
        .then((files) => {
          if (files !== "") held.text = `${held.text}\n\n${files}`;
        });
    }
    const list = this.#held.get(office) ?? [];
    list.push(held);
    this.#held.set(office, list);
    return held;
  }

  /**
   * Sends what the chat holds as far as it can now, and resolves when that is done; a held message
   * shows in its thread's view at once.
   */
  #post(office: OfficeId, held: Held): Promise<void> {
    const pumped = this.#pump(office);
    const open = this.#open.get(office);
    if ((this.#held.get(office) ?? []).includes(held) && open?.session === held.thread) {
      this.#append(open, () => [this.#updated(open)]);
    }
    return pumped;
  }

  /** Settles the held messages `items` as `state`, or as failed with `error`. */
  #settle(items: readonly Held[], state: "sent" | "opened" | { readonly error: unknown }): void {
    for (const item of items) {
      if (typeof state === "string") {
        item.state = state;
        item.done.resolve();
      } else {
        item.state = "failed";
        item.error = state.error;
        item.done.reject(state.error);
      }
    }
  }

  /** Takes the held messages of `thread` from the front of the office's list. */
  #take(office: OfficeId, thread: RunId): Held[] {
    const list = this.#held.get(office) ?? [];
    const end = list.findIndex((item) => item.thread !== thread || item.opens !== undefined);
    const taken = list.splice(0, end === -1 ? list.length : end);
    return taken;
  }

  /**
   * Runs `#pumpOnce` for the office, once at a time: a call while it runs makes it go round again,
   * and resolves when it is done.
   */
  #pump(office: OfficeId): Promise<void> {
    const running = this.#pumps.get(office);
    if (running !== undefined) {
      this.#pumpAgain.add(office);
      return running;
    }
    const pumping = Promise.withResolvers<void>();
    this.#pumps.set(office, pumping.promise);
    void (async () => {
      try {
        do {
          this.#pumpAgain.delete(office);
          await this.#pumpOnce(office);
        } while (this.#pumpAgain.has(office));
      } catch (error) {
        this.#deps.warn?.("sending the chat's held messages failed", {
          office,
          reason: messageOf(error),
        });
      } finally {
        this.#pumps.delete(office);
        pumping.resolve();
      }
    })();
    return pumping.promise;
  }

  /**
   * The one step that sends what the chat holds (see the file comment): to the model session that
   * waits, by ending it for another thread, or by starting one for the first held message's
   * thread. Nothing while the model session answers, starts or ends: its turn end or its release
   * comes back here.
   */
  async #pumpOnce(office: OfficeId): Promise<void> {
    // The first message is sent in its turn, once its `@` files are read (DIPO-558).
    const reading = this.#held.get(office)?.[0]?.read;
    if (reading !== undefined) await reading;
    const first = this.#held.get(office)?.[0];
    if (first === undefined || this.#starting.has(office) || this.#stopped) return;
    const open = this.#open.get(office);
    if (open !== undefined) {
      await this.#pumpTo(open, first);
      return;
    }
    const handle = this.#deps.offices.get(office);
    if (handle === undefined) {
      this.#settle(this.#held.get(office)?.splice(0) ?? [], {
        error: new CommandError("planning.startFailed", `Office ${office} is not loaded.`),
      });
      return;
    }
    if (first.opens !== undefined) {
      const opening = this.#held.get(office)?.splice(0, 1) ?? [];
      await this.#settleWhen(opening, "opened", () =>
        this.#begin(handle, office, {
          run: first.thread,
          kind: first.opens?.kind ?? "plan",
          goal: first.text,
          session: null,
          continued: null,
          messages: opening,
          ...(first.context === undefined ? {} : { context: first.context }),
        }),
      );
      return;
    }
    await this.#continueFor(office, handle, first.thread);
  }

  /** True when the thread's own model or effort is not the one the model session `open` runs with. */
  #restyled(open: Open): boolean {
    const config = this.#deps.offices.config(open.office);
    if (config === undefined) return false;
    const own = threadSettings(
      open.handle.deferred(() => readPlanningRecord(open.handle, open.session)),
    );
    return (
      (own.model ?? config.chat.model) !== open.model ||
      (own.effort ?? config.chat.effort) !== open.effort
    );
  }

  /** The model session of `open` takes the held messages of its thread, or ends for another's. */
  async #pumpTo(open: Open, first: Held): Promise<void> {
    if (open.settled || open.ending !== null || open.state !== "waiting" || open.sending) {
      return;
    }
    if (first.thread !== open.session) {
      await this.#stop(open, { reason: "switched" });
      return;
    }
    if (this.#restyled(open)) {
      // The thread's model or effort changed: this answer starts a fresh model session (DIPO-547).
      await this.#stop(open, { reason: "settings" });
      return;
    }
    const batch = this.#take(open.office, open.session);
    await this.#settleWhen(batch, "sent", async () => {
      if (batch.some((item) => item.read !== undefined)) await this.#read(batch);
      await this.#deliver(
        open,
        batch.map((item) => item.text),
        batch.map((item) => item.at),
        batch.map((item) => item.context),
        batch.map((item) => item.id),
      );
    });
  }

  /**
   * A fresh model session continues the open thread `session` from its record, with its held
   * messages kept in the record first, so its first message carries them as unread. When it does
   * not start, each of them is marked failed in the record (`#begin`) and no later first message
   * lists it (DIPO-558).
   */
  async #continueFor(office: OfficeId, handle: OfficeHandle, session: RunId): Promise<void> {
    const thread = this.#openThreadsNow(office, handle).find(
      (candidate) => candidate.session === session,
    );
    const batch = this.#take(office, session);
    if (thread === undefined || thread.previous === null || thread.reason === null) {
      this.#settle(batch, { error: threadUnknown(session) });
      return;
    }
    const { previous, reason } = thread;
    const placed = batch.findLast((item) => item.context !== undefined)?.context;
    const run = RunId.parse(this.#deps.ids.next("run"));
    // Their `@` files are read first; the session begins in the same turn, so the view of the
    // thread exists as soon as the files are in (DIPO-558).
    await this.#settleWhen(batch, "sent", async () => {
      if (batch.some((item) => item.read !== undefined)) await this.#read(batch);
      handle.immediate(() => {
        for (const item of batch) {
          addPlanningEntry(handle, session, {
            kind: "message",
            run,
            text: item.text,
            subject: messageSubject(item.context, item.id),
            outputOffset: 0,
            at: item.at,
          });
        }
      });
      await this.#begin(handle, office, {
        run,
        kind: thread.kind,
        goal: thread.goal,
        session,
        continued: { previous: RunId.parse(previous), reason },
        messages: batch,
        ...(placed === undefined ? {} : { context: placed }),
      });
    });
  }

  /**
   * Waits until the `@` files of `items` are read into their texts (DIPO-558). A caller awaits it
   * only when an item has paths, so a message without any starts its session in the same turn.
   */
  async #read(items: readonly Held[]): Promise<void> {
    await Promise.all(items.map((item) => item.read));
  }

  /** Settles `items` as `state` once `work` is done, or as failed with its error. */
  async #settleWhen(
    items: readonly Held[],
    state: "sent" | "opened",
    work: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await work();
      this.#settle(items, state);
    } catch (error) {
      this.#settle(items, { error });
    }
  }

  /**
   * The thread a message without one goes to: the thread the last held message waits for, the
   * one whose model session runs and is not closing, the one a full context continues, or the
   * newest open thread; null when none is open, or (`fresh`) after a bare `/new`.
   */
  #current(
    office: OfficeId,
    handle: OfficeHandle,
    options: { readonly fresh: boolean },
  ): RunId | null {
    if (options.fresh && this.#fresh.has(office)) return null;
    const held = this.#held.get(office)?.at(-1);
    if (held !== undefined) return held.thread;
    const resumed = this.#resumed.get(office);
    if (resumed !== undefined) return resumed;
    const open = this.#open.get(office);
    if (open !== undefined && !open.settled && !closing(open)) return open.session;
    const starting = this.#starting.get(office);
    if (starting !== undefined) return starting;
    // A thread whose model session ends for `/end` or idle is closing, though its record does not
    // say so yet.
    const newest = this.#openThreadsNow(office, handle).find(
      (thread) => open === undefined || !closing(open) || thread.session !== open.session,
    );
    return newest === undefined ? null : RunId.parse(newest.session);
  }

  /** The open thread `thread` names; `chat.threadUnknown` for any other. */
  #openThread(office: OfficeId, handle: OfficeHandle, thread: RunId): RunId {
    const open = this.#open.get(office);
    const live =
      (open !== undefined && !open.settled && !closing(open) && open.session === thread) ||
      this.#starting.get(office) === thread ||
      (this.#held.get(office) ?? []).some((item) => item.thread === thread);
    if (live || this.#openThreadsNow(office, handle).some((found) => found.session === thread)) {
      return thread;
    }
    throw threadUnknown(thread);
  }

  /**
   * The open threads of the record, the newest first. One that waited `planning.idleHours` with
   * no model session of this daemon on it is closed here first (`idle`), keeping its record.
   */
  #openThreadsNow(office: OfficeId, handle: OfficeHandle): OpenThread[] {
    const now = this.#deps.clock.now();
    const idleMs = (this.#deps.offices.config(office)?.planning.idleHours ?? 24) * HOUR_MS;
    const live = new Set<string>([
      ...[this.#open.get(office)?.session, this.#starting.get(office)].filter(
        (session): session is RunId => session !== undefined,
      ),
      ...(this.#held.get(office) ?? []).map((item) => item.thread),
    ]);
    const threads = handle.deferred(() => openThreads(handle));
    const idle = threads.filter(
      (thread) => !live.has(thread.session) && now - thread.lastAt >= idleMs,
    );
    if (idle.length > 0) {
      handle.immediate(() => {
        for (const thread of idle) {
          closeThread(handle, thread.session, {
            run: thread.previous ?? thread.session,
            reason: "idle",
            at: now,
          });
        }
      });
      this.#deps.onChanged?.(office);
    }
    return threads.filter((thread) => !idle.includes(thread));
  }

  /**
   * `/end`: closes `thread`, or the current one, with its Ready step. Its model session stops and
   * ends `maintainer`; a thread with no model session gets its closing entry. The messages held for
   * it go nowhere.
   */
  async #endThread(
    office: OfficeId,
    handle: OfficeHandle,
    thread: RunId | null,
  ): Promise<{
    readonly thread: RunId;
    readonly run: RunId;
    readonly reason: PlanningEndReason;
    readonly refined: StayedRefined[];
  }> {
    const live = this.#open.get(office);
    if (
      thread === null &&
      live !== undefined &&
      live.ending !== null &&
      !live.settled &&
      closing(live)
    ) {
      // An `/end` sent again while the thread closes changes nothing.
      return {
        thread: live.session,
        run: live.run,
        reason: live.ending.reason,
        refined: this.#readyStep(office, handle, live.session),
      };
    }
    const target =
      thread === null
        ? this.#current(office, handle, { fresh: false })
        : this.#openThread(office, handle, thread);
    if (target === null) throw notOpen("none was started");
    const refined = this.#readyStep(office, handle, target);
    const list = this.#held.get(office) ?? [];
    const dropped = list.filter((item) => item.thread === target);
    this.#held.set(
      office,
      list.filter((item) => item.thread !== target),
    );
    this.#settle(dropped, { error: notOpen(`the thread ${target} was ended`) });
    const open = this.#open.get(office);
    const now = this.#deps.clock.now();
    if (open !== undefined && !open.settled && open.session === target) {
      if (open.ending === null) {
        await this.#stop(open, { reason: "maintainer" });
        return { thread: target, run: open.run, reason: "maintainer", refined };
      }
      // Its model session ends already, for another reason: the thread does not continue.
      if (!closing(open)) {
        handle.immediate(() =>
          closeThread(handle, target, { run: open.run, reason: "maintainer", at: now }),
        );
      }
      return { thread: target, run: open.run, reason: open.ending.reason, refined };
    }
    const found = handle.deferred(() => openThreads(handle)).find((t) => t.session === target);
    const run = RunId.parse(found?.previous ?? target);
    handle.immediate(() => closeThread(handle, target, { run, reason: "maintainer", at: now }));
    this.#deps.onChanged?.(office);
    return { thread: target, run, reason: "maintainer", refined };
  }

  /**
   * The Ready step of `thread` (0022): each story it filed or edited that stayed Refined, with the
   * gate's first message, from the gate line the lane wrote when it applied the filing. A story it
   * filed whose filing the lane no longer has is read from the base: Refined, with the stored
   * gate's first message.
   */
  #readyStep(office: OfficeId, handle: OfficeHandle, thread: RunId): StayedRefined[] {
    const listed = new Map<string, string>();
    for (const entry of this.#threadStories(office, handle, thread)) {
      const line = entry.filing?.gate;
      const at = line?.indexOf(STAYED_REFINED) ?? -1;
      if (line !== undefined && at >= 0) {
        const story = line.slice(0, at);
        if (!listed.has(story)) {
          listed.set(story, line.slice(at + STAYED_REFINED.length).split("; ")[0] ?? "");
        }
        continue;
      }
      if (entry.filing !== undefined || entry.key === null || entry.kind !== "filed") continue;
      const key = entry.key;
      const view = handle.deferred(() => storyView(handle, key));
      if (view?.lifecycle === "Refined" && !listed.has(entry.story)) {
        listed.set(entry.story, view.gateMessages?.[0] ?? "the Ready gate has not decided it");
      }
    }
    return [...listed].map(([story, message]) => ({ story, message }));
  }

  /**
   * The maintainer's texts are the next user message, as one: `#pump` sends them once the model
   * session waits. What the maintainer decided since their last message goes first, as `[dipo]`
   * lines. Each text is kept in the record with the time it was written (`ats`).
   */
  async #deliver(
    open: Open,
    texts: readonly string[],
    ats: readonly number[],
    contexts: readonly (ChatContext | undefined)[] = [],
    ids: readonly (string | undefined)[] = [],
  ): Promise<void> {
    if (open.ending !== null || open.settled) throw notOpen(`${open.run} is ending`);
    open.sending = true;
    try {
      await this.#deliverNow(open, texts, ats, contexts, ids);
    } finally {
      open.sending = false;
    }
  }

  /** `#deliver`, with the open session marked as sending. */
  async #deliverNow(
    open: Open,
    texts: readonly string[],
    ats: readonly number[],
    contexts: readonly (ChatContext | undefined)[],
    ids: readonly (string | undefined)[],
  ): Promise<void> {
    const notes = [...open.notes];
    const filing = await this.#filingNote(open);
    const record = open.handle.deferred(() => readPlanningRecord(open.handle, open.session));
    const declines = [...pendingDeclines(record).map(declineLine), ...pendingFixStartLines(record)];
    // The facts of the place go once per change of place (DIPO-524).
    const placed = contexts.findLast((context) => context !== undefined);
    if (placed !== undefined) open.copy.line = await this.#baseLine(open);
    const facts = placed === undefined ? null : this.#placeFacts(open, placed);
    if (
      !(await this.#sendText(
        open,
        [
          ...notes,
          ...declines,
          ...(filing === null ? [] : [filing.note]),
          ...(facts === null ? [] : [facts.text]),
          ...texts,
        ].join("\n\n"),
      ))
    ) {
      throw notOpen(`${open.run} could not be reached`);
    }
    if (placed !== undefined) {
      open.context = placed;
      if (facts?.block != null) this.#keepBlock(open, facts.block);
      open.factsKey = contextKey(placed);
      open.rolesSchema = takesRoleProposals(placed);
    }
    for (const [index, text] of texts.entries()) {
      this.#recordMessage(open, text, ats[index], contexts[index], ids[index]);
    }
    // The view lists the message the moment it was kept (DIPO-490).
    this.#append(open, () => [this.#updated(open)]);
    if (filing !== null) open.filedSeen = filing.signature;
    open.notes = open.notes.slice(notes.length);
  }

  /**
   * The `<context>` block a message written from `context` carries (DIPO-524): the facts code
   * builds for the place, and the proposal schema of the place when its family (the Roles room's
   * role proposals, or the others) is not the one the model session got last. Null when the place
   * is the one the model session got the facts of, or has no facts.
   */
  #placeFacts(
    open: Open,
    context: ChatContext,
  ): { readonly text: string; readonly block: string | null } | null {
    const roles = takesRoleProposals(context);
    const facts =
      open.factsKey === contextKey(context)
        ? null
        : open.handle.deferred(() => chatFacts(open.handle, context, this.#factSources(open)));
    const schema =
      roles === open.rolesSchema
        ? null
        : `<proposal_schema>\nFrom here ${roles ? "only role, role-edit and role-remove proposals are taken" : "story proposals are taken, and no role proposal"}. Each proposal is one \`\`\`${PLANNING_PROPOSAL_FENCE} block holding one JSON object that passes this JSON Schema:\n${JSON.stringify(proposalSchemaFor(context, this.#deps.worker.reportSchema.planning))}\n</proposal_schema>`;
    const parts = [facts, schema].filter((part): part is string => part !== null);
    return parts.length === 0 ? null : { text: parts.join("\n\n"), block: facts };
  }

  /** Keeps the `<context>` block just sent, for `/context` to show exactly (DIPO-547). */
  #keepBlock(open: Open, block: string): void {
    open.lastBlock = block;
    open.lastBlockAt = this.#deps.clock.now();
  }

  /**
   * The base-copy line of the facts (0025): the base branch's tip now against the commit of the
   * copy the session reads, which is made once. Undefined when either is not known.
   */
  async #baseLine(open: Open): Promise<string | undefined> {
    const git = this.#deps.git(open.office);
    if (git === undefined || open.copy.commit === null) return undefined;
    try {
      const reader = git.objects();
      const base = await reader.base();
      if (base === null) return undefined;
      const tip = (await reader.log(base.sha, undefined, 1))[0];
      return baseCopyLine(
        { sha: base.sha, time: (tip?.time ?? 0) * 1000 },
        open.copy.commit,
        this.#deps.clock.now(),
      );
    } catch {
      return undefined;
    }
  }

  /** What the facts of a place read besides the office's rows. */
  #factSources(open: Open): ChatFactSources {
    const deps = this.#deps;
    return {
      now: deps.clock.now(),
      ...(open.copy.line === undefined ? {} : { baseLine: open.copy.line }),
      ...(deps.desk === undefined ? {} : { desk: deps.desk }),
      roles: () => {
        const loaded = loadRoleFiles(this.#roleFacts(open)?.files ?? new Map());
        const roster = rosterOf(loaded.roles, roleRunCounts(open.handle));
        return [
          roster.length === 0 ? "The office has no roles." : roster.join("\n\n"),
          ...(loaded.problems.length === 0
            ? []
            : ["role files that failed to load:", ...loaded.problems]),
        ].join("\n");
      },
    };
  }

  /** The place of the last message in words, for a refusal to name; undefined before any. */
  #placeName(open: Open): string | undefined {
    const context = open.context;
    return context === null
      ? undefined
      : `the ${context.room} room${context.item === undefined ? "" : ` on ${context.item}`}`;
  }

  /** The kind proposals are checked against: the place of the last message, else the thread's kind. */
  #proposalKind(open: Open): PlanningKind {
    return open.context === null ? open.kind : threadKindOf(open.context);
  }

  /** Keeps the maintainer's message in the record, with the model session's output offset (DIPO-489). */
  #recordMessage(
    open: Open,
    text: string,
    written?: number,
    context?: ChatContext,
    id?: string,
  ): void {
    const { handle } = open;
    const at = written ?? this.#deps.clock.now();
    try {
      handle.immediate(() =>
        addPlanningEntry(handle, open.session, {
          kind: "message",
          run: open.run,
          text,
          ...(context === undefined && id === undefined
            ? {}
            : { subject: messageSubject(context, id ?? "") }),
          outputOffset: outputEndOf(handle, open.run),
          at,
        }),
      );
    } catch (error) {
      this.#deps.warn?.("recording a planning message failed", {
        run: open.run,
        reason: messageOf(error),
      });
    }
  }

  /** `planning.answer`: the answers to a block of questions go to the session as one message. */
  async answer(ctx: AsyncCommandContext, args: AnswerArgs): Promise<CommandOutcome<AnswerResult>> {
    const office = ctx.office.officeId as OfficeId;
    const open = this.#open.get(office);
    if (open === undefined) throw notOpen("start one with planning.start");
    const block =
      open.session === args.thread
        ? this.#blocksOf(open).find((b) => b.id === args.block)
        : undefined;
    if (block === undefined) {
      throw new CommandError(
        "planning.questionsUnknown",
        `The planning thread ${args.thread} has no open question block ${args.block}.`,
        { thread: args.thread, block: args.block },
      );
    }
    const read = readAnswers(block.questions, args.answers);
    if (!read.ok) {
      throw new CommandError("planning.answerInvalid", `${read.problem}.`, { block: args.block });
    }
    const asked = open.asks.get(block.id);
    if (asked !== undefined) {
      // Code's own question (0026): its answers settle the proposals and reach the chat as `[dipo]` lines.
      this.#inputOf(office);
      this.#answerAsked(open, block, asked, read.answers);
      void this.#autoTurn(open);
      return { result: { run: open.run, block: block.id, delivered: "next-turn" }, changed: true };
    }
    const held = this.#hold(office, {
      thread: open.session,
      text: answersMessage(block.questions, read.answers),
    });
    await this.#post(office, held);
    if (held.state === "failed") throw held.error;
    const at = this.#deps.clock.now();
    // The choices close the block in the record; the view without it goes out at once.
    open.handle.immediate(() => {
      for (const [index, question] of block.questions.entries()) {
        addPlanningEntry(open.handle, open.session, {
          kind: "choice",
          subject: question.question,
          proposal: block.seq,
          text: read.answers[index] ?? "",
          at,
        });
      }
    });
    this.#append(open, () => [this.#updated(open)]);
    return { result: { run: open.run, block: block.id, delivered: "next-turn" }, changed: true };
  }

  /** Sends `text` to the session as its next user message; false when it did not reach it. */
  async #sendText(open: Open, text: string): Promise<boolean> {
    const turns = open.turns;
    const sent = await this.#send(open, this.#deps.worker.encode({ kind: "answer", text }));
    if (!sent) return false;
    this.#clearIdle(open);
    // An answer that ended while the text was on its way leaves the model session waiting.
    if (open.turns !== turns) return true;
    this.#watchdog.working(open.run);
    open.state = "working";
    open.answerAt = this.#deps.clock.now();
    this.#append(open, () => [this.#updated(open)]);
    return true;
  }

  // ---- proposals (DIPO-450) --------------------------------------------------------------------

  /** `planning.confirm`: files the proposal through the planning lane (see the file comment). */
  async confirm(
    ctx: AsyncCommandContext,
    args: ConfirmArgs,
  ): Promise<CommandOutcome<ConfirmResult>> {
    const { open, item } = this.#proposalOf(ctx, args.proposal);
    if (item.state === "declined") throw proposalClosed(item, "it was declined");
    const before = this.#proposalView(open, item);
    if (item.state === "confirmed" && before.state !== "failed") {
      return {
        result: {
          run: open.run,
          proposal: item.n,
          state: before.state,
          stories: before.stories ?? [],
        },
        changed: false,
      };
    }
    const lane = this.#deps.lane?.(open.office);
    if (lane === undefined) {
      throw new CommandError(
        "planning.notFiled",
        "This office has no backlog lane yet, so nothing can be filed; try again once it loaded.",
        { proposal: item.n },
      );
    }
    let changes: PlannedChange[];
    try {
      changes = await this.#journal(open, item, lane);
    } catch (error) {
      if (!(error instanceof PlanningRefusedError)) throw error;
      throw new CommandError("planning.notFiled", error.message, { proposal: item.n });
    }
    this.#inputOf(open.office);
    item.state = "confirmed";
    item.changes = changes;
    this.#append(open, () => [this.#updated(open)]);
    const last = changes.at(-1);
    const flush = last === undefined ? null : await lane.flush(last);
    const view = this.#proposalView(open, item);
    const stories = view.stories ?? [];
    const role = roleChangeOf(item.proposal);
    if (role !== null && view.state !== "failed") {
      // The role change is a confirmed choice of the record (DIPO-474).
      const at = this.#deps.clock.now();
      open.handle.immediate(() =>
        addPlanningEntry(open.handle, open.session, {
          kind: "choice",
          subject: `Proposal ${item.n}: role ${role.name}`,
          text: role.change,
          at,
        }),
      );
    }
    open.notes.push(
      view.state === "failed"
        ? `[dipo] The maintainer confirmed proposal ${item.n}, but it could not be filed: ${view.detail ?? "the backlog lane closed it"}.`
        : role !== null
          ? `[dipo] The maintainer confirmed proposal ${item.n}: role \`${role.name}\` ${role.change} in dipo's backlog PR. Do not propose it again.`
          : item.proposal.kind === "memory"
            ? `[dipo] The maintainer confirmed proposal ${item.n}: the memory change (${item.proposal.action}) goes in dipo's backlog PR, and the rule applies in threads once that PR has merged. Do not propose it again.`
            : `[dipo] The maintainer confirmed proposal ${item.n}${stories.length === 0 ? "; dipo files it in its backlog PR" : `: ${stories.join(" and ")} in dipo's backlog PR`}.${(view.gate ?? []).map((line) => ` ${line.replace(/\.$/, "")}.`).join("")} Do not propose it again.`,
    );
    this.#append(open, () => [this.#updated(open)]);
    void this.#autoTurn(open);
    return {
      result: {
        run: open.run,
        proposal: item.n,
        state: view.state,
        stories,
        ...(flush === null ? {} : { flush }),
      },
      changed: true,
    };
  }

  /** `planning.edit`: the maintainer's version replaces an open proposal of the same kind. */
  async edit(ctx: AsyncCommandContext, args: EditArgs): Promise<CommandOutcome<EditResult>> {
    const { open, item } = this.#proposalOf(ctx, args.proposal);
    if (item.state === "declined") throw proposalClosed(item, "it was declined");
    if (item.state === "confirmed" && this.#proposalView(open, item).state !== "failed") {
      throw proposalClosed(item, "it was confirmed");
    }
    if (args.edited.kind !== item.proposal.kind) {
      throw new CommandError(
        "planning.kindChanged",
        `Proposal ${item.n} is a ${item.proposal.kind}; an edit keeps its kind, so propose a ${args.edited.kind} anew.`,
        { proposal: item.n },
      );
    }
    const checked = checkProposal(
      args.edited,
      this.#roleFacts(open),
      this.#proposalKind(open),
      this.#deps.decisionFiles?.(open.office),
      this.#checks(open),
    );
    if (!checked.ok) {
      throw new CommandError(
        "planning.invalid",
        `The edited proposal ${item.n} is not valid: ${checked.problems.join("; ")}.`,
        { proposal: item.n, problems: [...checked.problems] },
      );
    }
    this.#inputOf(open.office);
    item.proposal = checked.proposal;
    item.edited = true;
    item.state = "open";
    item.changes = [];
    open.notes.push(
      `[dipo] The maintainer edited proposal ${item.n}; it now reads: ${JSON.stringify(checked.proposal)}`,
    );
    this.#append(open, () => [this.#updated(open)]);
    return { result: { run: open.run, proposal: item.n }, changed: true };
  }

  /** `planning.decline`: nothing is filed for the proposal. */
  async decline(
    ctx: AsyncCommandContext,
    args: DeclineArgs,
  ): Promise<CommandOutcome<DeclineResult>> {
    const { open, item } = this.#proposalOf(ctx, args.proposal);
    const result: DeclineResult = { run: open.run, proposal: item.n, state: "declined" };
    if (item.state === "declined") return { result, changed: false };
    if (item.state === "confirmed" && this.#proposalView(open, item).state !== "failed") {
      throw proposalClosed(item, "it was confirmed and is filed through the backlog lane");
    }
    this.#inputOf(open.office);
    item.state = "declined";
    item.changes = [];
    open.notes.push(
      `[dipo] The maintainer declined proposal ${item.n}; nothing was filed for it. Do not propose it again unless they ask.`,
    );
    this.#append(open, () => [this.#updated(open)]);
    void this.#autoTurn(open);
    return { result, changed: true };
  }

  /** The open session of `ctx`'s office and its proposal `n`; throws the command errors. */
  #proposalOf(ctx: AsyncCommandContext, n: number): { open: Open; item: OpenProposal } {
    const open = this.#open.get(ctx.office.officeId as OfficeId);
    if (open === undefined) throw notOpen("start one with planning.start");
    if (open.ending !== null || open.settled) throw notOpen(`${open.run} is ending`);
    const item = open.proposals.find((candidate) => candidate.n === n);
    if (item !== undefined && item.stage !== "card") {
      throw proposalClosed(item, "it is not checked yet, so its card has not asked");
    }
    if (item === undefined) {
      throw new CommandError(
        "planning.proposalUnknown",
        `The planning session ${open.run} has no proposal ${n}.`,
        { proposal: n },
      );
    }
    return { open, item };
  }

  /**
   * Journals the lane changes of `item` after the checks code can make: a new story's title and
   * dependencies, an edited task's id and status. A split files the new story first and withdraws
   * it when the edit cannot be journaled.
   */
  async #journal(open: Open, item: OpenProposal, lane: PlanningLane): Promise<PlannedChange[]> {
    const { handle, run } = open;
    const proposal = item.proposal;
    switch (proposal.kind) {
      case "story": {
        const story = storyFieldsOf(proposal);
        this.#checkNewStory(open, item, story.title, story.dependencies ?? []);
        return [await lane.fileStory(fileTargetOf(run, item.n, story))];
      }
      case "fix": {
        // The limits again at the Yes (0026): the base and the stories may have moved since the card asked.
        const problems = fixProblems(proposal, this.#roleFacts(open), this.#fixFacts(open));
        if (problems.length > 0) {
          throw new CommandError(
            "planning.notFiled",
            `Proposal ${item.n} is no longer a fix: ${problems.join("; ")}.`,
            { proposal: item.n, problems },
          );
        }
        const story = fixStoryOf(proposal);
        this.#checkNewStory(open, item, story.title, story.dependencies ?? []);
        // The filing carries the start (0026): dipo starts the story once its filing lands Ready.
        const start = { origin: "chat", thread: open.session } as const;
        return [await lane.fileStory({ ...fileTargetOf(run, item.n, story), start })];
      }
      case "edit": {
        const identity = this.#revisable(handle, proposal.id);
        this.#checkEditRole(open, item, proposal.role, "role");
        this.#checkEditDependencies(open, item, identity.story, proposal.dependencies ?? []);
        const change = await lane.reviseStory(
          identity,
          reviseTargetOf(run, item.n, editFieldsOf(proposal)),
        );
        return [change];
      }
      case "split": {
        const identity = this.#revisable(handle, proposal.id);
        this.#checkEditRole(open, item, proposal.edit.role, "edit.role");
        this.#checkNewStory(open, item, proposal.story.title, proposal.story.dependencies ?? []);
        this.#checkEditDependencies(open, item, identity.story, proposal.edit.dependencies ?? []);
        const filed = await lane.fileStory(fileTargetOf(run, item.n, proposal.story));
        let revised: PlannedChange;
        try {
          revised = await lane.reviseStory(identity, reviseTargetOf(run, item.n, proposal.edit));
        } catch (error) {
          lane.withdraw(filed);
          throw error;
        }
        return [filed, revised];
      }
      case "refine": {
        const draft = this.#openDraft(handle, proposal.draft);
        const story = refineFieldsOf(proposal);
        this.#checkNewStory(open, item, story.title, story.dependencies ?? [], draft.key);
        return [
          await lane.refineDraft(
            { key: draft.key, story: draft.story },
            refineTargetOf(run, item.n, story, draft.title),
          ),
        ];
      }
      case "drop": {
        const draft = this.#openDraft(handle, proposal.draft);
        return [await lane.drop({ key: draft.key, story: draft.story }, "draft")];
      }
      case "memory":
        return [
          await lane.changeMemory(
            memoryTargetOf(
              run,
              item.n,
              proposal,
              new Date(this.#deps.clock.now()).toISOString().slice(0, 10),
            ),
          ),
        ];
      case "role":
        return [await lane.addRole(roleAddTargetOf(run, item.n, proposal))];
      case "role-edit":
        return [await lane.editRole(roleEditTargetOf(run, item.n, proposal))];
      case "role-remove":
        return [await lane.removeRole({ run, proposal: item.n, name: proposal.name })];
    }
  }

  /** Refuses an edit's role that is not in the roster of the base's role files now. */
  #checkEditRole(open: Open, item: OpenProposal, role: string | undefined, where: string): void {
    if (role === undefined) return;
    const problems = rosterProblems(role, this.#roleFacts(open), where);
    if (problems.length > 0) {
      throw new CommandError("planning.notFiled", problems.join("; "), { proposal: item.n });
    }
  }

  /** The place and the fix facts the proposal checks also know (0026). */
  #checks(open: Open): ProposalChecks {
    const place = this.#placeName(open);
    const fixes = this.#fixFacts(open);
    return {
      ...(place === undefined ? {} : { place }),
      ...(fixes === undefined ? {} : { fixes }),
    };
  }

  /** What a fix's limits are checked against; none while the base or the config is not loaded (0026). */
  #fixFacts(open: Open): FixFacts | undefined {
    const base = this.#deps.fixBase?.(open.office);
    const config = this.#deps.offices.config(open.office);
    if (base === undefined || config === undefined) return undefined;
    const { handle } = open;
    return {
      ...base,
      securityPhrases: config.story.securityPhrases,
      dependencyDone: (id) =>
        handle.deferred(() => {
          const found = resolveStoryRef(handle, id);
          return found.ok && storyView(handle, found.key)?.lifecycle === "Done";
        }),
    };
  }

  /** What the role proposals are checked against; none while the office's roles are not loaded. */
  #roleFacts(open: Open): RoleFacts | undefined {
    const files = this.#deps.roleFiles?.(open.office);
    if (files === undefined) return undefined;
    return {
      files,
      openStories: (name) => open.handle.deferred(() => openStoriesOfRole(open.handle, name)),
    };
  }

  /** The open draft a refine or drop names, with its title (DIPO-454). */
  #openDraft(handle: OfficeHandle, id: string): StoryIdentity & { readonly title: string } {
    const found = handle.deferred(() => resolveStoryRef(handle, id.toUpperCase()));
    const view = found.ok ? handle.deferred(() => storyView(handle, found.key)) : null;
    if (!found.ok || view === null || view.lifecycle !== "Draft") {
      throw new CommandError(
        "planning.storyUnknown",
        `This office has no open draft ${id} to refine or drop.`,
        { story: id },
      );
    }
    return { key: found.key, story: found.story, title: view.title };
  }

  /**
   * Refuses a new story whose title is taken or whose dependency the office does not know. A
   * refined draft (`self`) may keep its own title.
   */
  #checkNewStory(
    open: Open,
    item: OpenProposal,
    title: string,
    dependencies: readonly string[],
    self?: StoryKey,
  ): void {
    const { handle } = open;
    const wanted = titleKey(title);
    const taken = handle
      .deferred(() => activeStoryViews(handle))
      .find((view) => view.key !== self && titleKey(view.title) === wanted);
    const twin = open.proposals.find(
      (other) =>
        other !== item &&
        other.state === "confirmed" &&
        this.#proposalView(open, other).state !== "failed" &&
        newStoryTitle(other.proposal) !== null &&
        titleKey(newStoryTitle(other.proposal) ?? "") === wanted,
    );
    if (taken !== undefined || twin !== undefined) {
      throw new CommandError(
        "planning.duplicate",
        taken !== undefined
          ? `${taken.story} already has the title "${title}"; edit the proposal to give the new story its own title.`
          : `Proposal ${twin?.n ?? ""} files a story titled "${title}" already.`,
        { proposal: item.n },
      );
    }
    this.#checkDependencies(open, item, dependencies);
  }

  /** Refuses a dependency the office does not know and this session did not file. */
  #checkDependencies(open: Open, item: OpenProposal, dependencies: readonly string[]): void {
    const { handle } = open;
    for (const dependency of dependencies) {
      const id = dependency.toUpperCase();
      const found = handle.deferred(() => resolveStoryRef(handle, id));
      // A story of this session whose change the lane closed is not on any branch: no dependency.
      const filed = found.ok ? null : this.#sessionStory(open, id);
      if (!found.ok && (filed === null || filed.filing?.outcome === "closed")) {
        throw new CommandError(
          "planning.storyUnknown",
          `Proposal ${item.n} depends on ${dependency}, which neither this office nor this planning session has filed.`,
          { proposal: item.n, story: dependency },
        );
      }
    }
  }

  /**
   * Refuses an edit's dependencies the office cannot hold: an unknown one, the edited task itself,
   * or one that closes a dependency cycle with the backlog's other dependencies (DIPO-493).
   */
  #checkEditDependencies(
    open: Open,
    item: OpenProposal,
    story: string,
    dependencies: readonly string[],
  ): void {
    this.#checkDependencies(open, item, dependencies);
    const self = story.toUpperCase();
    const wanted = dependencies.map((dependency) => dependency.toUpperCase());
    if (wanted.includes(self)) {
      throw new CommandError(
        "planning.dependencyInvalid",
        `Proposal ${item.n} makes ${self} depend on itself; a story cannot depend on itself.`,
        { proposal: item.n, story: self },
      );
    }
    const rows = open.handle.deferred(() =>
      open.handle.all<{ story_id: string; deps: string | null }>(
        `select s.story_id as story_id, coalesce(m.gate_dependencies, m.waiting_on) as deps
           from stories s
           join backlog_mirror m on m.office_id = s.office_id and m.key = s.key
          where s.office_id = $office_id and s.removed_at is null`,
      ),
    );
    const edges = new Map<string, readonly string[]>();
    for (const row of rows) {
      const ids = row.deps === null ? [] : (JSON.parse(row.deps) as unknown);
      edges.set(
        row.story_id.toUpperCase(),
        Array.isArray(ids)
          ? ids.filter((id): id is string => typeof id === "string").map((id) => id.toUpperCase())
          : [],
      );
    }
    edges.set(self, wanted);
    const cycle = cycleThrough(self, edges);
    if (cycle !== undefined) {
      throw new CommandError(
        "planning.dependencyInvalid",
        `Proposal ${item.n} would make a dependency cycle (${cycle.join(" -> ")}); drop the dependency ${cycle[1] ?? ""} or change the order.`,
        { proposal: item.n, story: cycle[1] ?? self },
      );
    }
  }

  /**
   * The stories of the session's record, each with the filing the lane journaled for it. A story
   * whose filing PR has not merged has an id but no key yet: it is in the record only (DIPO-451).
   */
  #sessionStories(open: Open): SessionStory[] {
    return this.#threadStories(open.office, open.handle, open.session);
  }

  /** The stories of the record of `thread`, each with its filing, as `#sessionStories` says. */
  #threadStories(office: OfficeId, handle: OfficeHandle, thread: string): SessionStory[] {
    const lane = this.#deps.lane?.(office);
    return handle
      .deferred(() => readPlanningRecord(handle, thread))
      .flatMap((entry): SessionStory[] => {
        if (entry.kind !== "story" || entry.subject === null) return [];
        const subject = entry.subject;
        const kind = entry.text === "edited" ? "edited" : "filed";
        const own = handle.deferred(() => resolveStoryRef(handle, subject));
        const filing =
          lane === undefined || entry.run === null || entry.proposal === null
            ? undefined
            : lane
                .filingsOf(entry.run, entry.proposal)
                .find((candidate) => (kind === "edited") === (candidate.kind === REVISE_KIND));
        return [
          { story: own.ok ? own.story : subject, key: own.ok ? own.key : null, kind, filing },
        ];
      });
  }

  /**
   * The story `ref` names when this planning session filed or edited it, whether or not its filing
   * PR merged; null for anything else (DIPO-480).
   */
  #sessionStory(open: Open, ref: string): SessionStory | null {
    const { handle } = open;
    const id = ref.toUpperCase();
    const found = handle.deferred(() => resolveStoryRef(handle, id));
    return (
      this.#sessionStories(open).find(
        (entry) => entry.story === id || (found.ok && entry.key === found.key),
      ) ?? null
    );
  }

  /**
   * The stories the session filed or edited, with their state; `base` is the commit a story that
   * merged since the last message is first seen on the base at.
   */
  #filedStories(open: Open, base: string): FiledStory[] {
    return this.#sessionStories(open).map((entry): FiledStory => {
      const { filing } = entry;
      const merged = filing === undefined ? entry.key !== null : filing.merged;
      if (merged && !open.mergedSince.has(entry.story)) open.mergedSince.set(entry.story, base);
      return {
        story: entry.story,
        kind: entry.kind,
        title: filing?.target.title ?? null,
        dependencies:
          filing === undefined || filing.kind === REVISE_KIND ? [] : filing.target.dependencies,
        text: filing === undefined ? null : filingText(filing),
        state:
          filing?.outcome === "closed"
            ? "closed"
            : merged
              ? "merged"
              : filing === undefined
                ? "unknown"
                : "open",
        since: open.mergedSince.get(entry.story) ?? null,
        notice: filing?.notice ?? null,
      };
    });
  }

  /**
   * The `[dipo]` message that lists the session's filed stories, when a filing changed since the
   * last list the session got: a story was filed, its backlog PR merged or its change was closed.
   * The box copy is never refreshed; this is how the session knows them (DIPO-480).
   */
  async #filingNote(open: Open): Promise<{ note: string; signature: string } | null> {
    const stories = this.#sessionStories(open);
    if (stories.length === 0) return null;
    const unseen = stories.some(
      (entry) =>
        (entry.filing === undefined ? entry.key !== null : entry.filing.merged) &&
        !open.mergedSince.has(entry.story),
    );
    const git = this.#deps.git(open.office);
    const base =
      unseen && git !== undefined ? await (this.#deps.baseCommit ?? defaultBaseCommit)(git) : "";
    const filed = this.#filedStories(open, base);
    const signature = filedSignature(filed);
    if (signature === open.filedSeen) return null;
    return {
      signature,
      note: [
        "[dipo] The stories this planning session filed or edited, as they stand now. The copy of the base branch is not refreshed: a story filed, or merged, after its commit is in this list and not in the copy, so a story that is listed here is never missing.",
        filedStoriesText(filed),
      ].join("\n"),
    };
  }

  /** The task an edit changes: one the office knows, Refined, Ready or Parked. */
  #revisable(handle: OfficeHandle, id: string): StoryIdentity {
    const found = handle.deferred(() => resolveStoryRef(handle, id));
    const view = found.ok ? handle.deferred(() => storyView(handle, found.key)) : null;
    if (!found.ok || view === null || isProvisionalId(found.story)) {
      throw new CommandError("planning.storyUnknown", `This office has no task ${id} to edit.`, {
        story: id,
      });
    }
    if (!REVISABLE_LIFECYCLES.includes(view.lifecycle)) {
      throw new CommandError(
        "planning.storyUnknown",
        `${found.story} is ${view.lifecycle}; only a Refined, Ready or Parked story is edited in a planning session.`,
        { story: found.story },
      );
    }
    return { key: found.key, story: found.story };
  }

  /** The output tokens the model session's run has spent so far, as the model proxy counted them. */
  #outputSpent(open: Open): number {
    return readUsage(open.handle, {
      run: open.run,
      agent: open.agent,
      role: ASSISTANT_ROLE,
      tier: "",
      budgetLimit: 0,
    }).run.outputTokens;
  }

  /** Keeps the answer so far as the model session's last one in the record; returns its text. */
  #keepAnswer(open: Open): string {
    const text = open.answer.join("\n");
    open.answer = [];
    if (text === "") return text;
    const at = this.#deps.clock.now();
    try {
      open.handle.immediate(() =>
        recordLastAnswer(open.handle, open.session, {
          run: open.run,
          text,
          outputOffset: outputEndOf(open.handle, open.run),
          at,
        }),
      );
    } catch (error) {
      this.#deps.warn?.("recording a planning answer failed", {
        run: open.run,
        reason: messageOf(error),
      });
    }
    return text;
  }

  /**
   * Reads the proposal blocks of the answer that ended; refuses the invalid ones (DIPO-450). True
   * when the refusal went to the session at once, as its next turn.
   */
  #readAnswer(open: Open): boolean {
    const text = this.#keepAnswer(open);
    open.cardTurn = false;
    if (text === "") return false;
    const at = this.#deps.clock.now();
    const refused: (readonly string[])[] = [];
    const refusedQuestions: (readonly string[])[] = [];
    for (const read of readQuestionBlocks(text)) {
      if (read.ok) {
        // The block is stored whole in the record, open until choices answer it (DIPO-448, DIPO-559).
        open.handle.immediate(() =>
          addPlanningEntry(open.handle, open.session, {
            kind: "question",
            run: open.run,
            subject: blockSubject(read.questions),
            text: read.questions[0]?.question ?? "",
            at,
          }),
        );
      } else {
        refusedQuestions.push(read.problems);
        open.refusals.push({ at, problems: read.problems });
      }
    }
    const fresh: OpenProposal[] = [];
    for (const read of readProposals(
      text,
      this.#roleFacts(open),
      this.#proposalKind(open),
      this.#deps.decisionFiles?.(open.office),
      this.#checks(open),
    )) {
      if (read.ok) {
        fresh.push(this.#addProposal(open, read.proposal, at));
      } else {
        refused.push(read.problems);
        open.refusals.push({ at, problems: read.problems });
      }
    }
    this.#beforeCards(open, fresh);
    const refusedCards: (readonly string[])[] = [];
    for (const read of readCards(text, this.#cardFacts(open))) {
      if (read.ok) {
        open.cards.push(cardView(open.cards.length + 1, read, iso(at)));
        open.cardTurn = true;
      } else {
        refusedCards.push(read.problems);
        open.refusals.push({ at, problems: read.problems });
      }
    }
    open.refusals = open.refusals.slice(-PLANNING_REFUSALS_SHOWN);
    if (refused.length === 0 && refusedQuestions.length === 0 && refusedCards.length === 0) {
      return false;
    }
    const message = [
      ...(refused.length === 0 ? [] : [refusalMessage(refused)]),
      ...(refusedCards.length === 0 ? [] : [cardRefusalMessage(refusedCards)]),
      ...(refusedQuestions.length === 0 ? [] : [questionsRefusalMessage(refusedQuestions)]),
    ].join("\n\n");
    // Sent at once while the session refused fewer answers in a row than the cap, so it never loops.
    if (open.autoTurns < AUTO_TURNS_MAX && open.ending === null) {
      open.autoTurns += 1;
      void this.#sendText(open, message).then((sent) => {
        if (sent) return;
        open.notes.push(message);
        // No turn comes of it, so the held messages go now.
        void this.#pump(open.office);
      });
      return true;
    }
    open.notes.push(message);
    return false;
  }
  // ---- before a card asks (0026, DIPO-596) -------------------------------------------------------

  /**
   * Adds the proposal as the session's next. A proposal that revises one the review sent back
   * replaces it and keeps its tier, milestone and round; a new story, split or refine waits for its
   * tier and milestone; an edit that qualifies, for its review; any other shows at once.
   */
  #addProposal(open: Open, proposal: PlanningProposal, at: number): OpenProposal {
    const revised = this.#revised(open, proposal);
    const item: OpenProposal = {
      n: open.proposals.length + 1,
      proposal,
      state: "open",
      edited: false,
      changes: [],
      at,
      stage: "card",
      round: 0,
      findings: [],
      notDone: null,
      awaitingTurn: false,
      turn: open.turns,
    };
    if (revised !== undefined) {
      const was = settableOf(revised.proposal);
      if (was !== null) item.proposal = withTierMilestone(proposal, was.tier, was.milestone);
      item.round = revised.round;
      item.stage = "review";
      revised.stage = "superseded";
      revised.state = "declined";
      revised.awaitingTurn = false;
    } else if (asksTierMilestone(proposal)) {
      item.stage = "ask";
    } else if (isReviewed(proposal)) {
      item.stage = "review";
    }
    open.proposals.push(item);
    return item;
  }

  /** The proposal the review sent back that `proposal` revises: the same story, else the only one of its kind. */
  #revised(open: Open, proposal: PlanningProposal): OpenProposal | undefined {
    const waiting = open.proposals.filter(
      (item) => item.stage === "revising" && item.proposal.kind === proposal.kind,
    );
    return (
      waiting.find((item) => revisionKey(item.proposal) === revisionKey(proposal)) ??
      (waiting.length === 1 ? waiting[0] : undefined)
    );
  }

  /** Asks the tier and milestone of the new `fresh` proposals and starts the reviews of the others. */
  #beforeCards(open: Open, fresh: readonly OpenProposal[]): void {
    const asked = fresh.filter((item) => item.stage === "ask");
    if (asked.length > 0) this.#askTierMilestone(open, asked);
    for (const item of fresh) if (item.stage === "review") this.#startReview(open, item);
    if (fresh.length > 0) this.#append(open, () => [this.#updated(open)]);
  }

  /** Stores one code-built question block for each two of `asked`, open until the maintainer answers. */
  #askTierMilestone(open: Open, asked: readonly OpenProposal[]): void {
    const items = asked.map((item): AskedProposal => {
      const settable = settableOf(item.proposal) as Settable;
      return { n: item.n, title: newStoryTitle(item.proposal) ?? "", settable };
    });
    const milestones = this.#deps.milestones?.(open.handle) ?? [];
    const at = this.#deps.clock.now();
    let from = 0;
    for (const questions of tierMilestoneBlocks(items, milestones)) {
      const count = questions.filter((question) => question.header === MILESTONE_HEADER).length;
      const covered = asked.slice(from, from + count).map((item) => item.n);
      from += covered.length;
      const seq = open.handle.immediate(() =>
        addPlanningEntry(open.handle, open.session, {
          kind: "question",
          run: open.run,
          subject: blockSubject(questions),
          text: questions[0]?.question ?? "",
          at,
        }),
      );
      open.asks.set(blockIdOf(seq), covered);
    }
  }

  /** Answers a code-built block: the values replace the proposals', and their reviews start. */
  #answerAsked(
    open: Open,
    block: {
      readonly id: string;
      readonly seq: number;
      readonly questions: readonly PlanningStoredQuestion[];
    },
    covered: readonly number[],
    answers: readonly string[],
  ): void {
    let at = 0;
    const settled = covered.map((n) => {
      const item = open.proposals.find((candidate) => candidate.n === n);
      const was = item === undefined ? null : settableOf(item.proposal);
      // A fix's one answer is its milestone; its tier is S.
      const own = was === null ? 2 : answerCountOf(was);
      const tier = own === 1 ? "S" : (answers[at] ?? "");
      const now = settleAnswers(tier, answers[at + own - 1] ?? "");
      at += own;
      if (item === undefined || was === null) {
        throw new CommandError("planning.proposalUnknown", `Proposal ${n} is gone.`, {
          proposal: n,
        });
      }
      if (!now.ok) {
        throw new CommandError("planning.answerInvalid", `Proposal ${n}: ${now.problem}.`, {
          block: block.id,
        });
      }
      return { item, was, now };
    });
    const answeredAt = this.#deps.clock.now();
    open.handle.immediate(() => {
      for (const [index, question] of block.questions.entries()) {
        addPlanningEntry(open.handle, open.session, {
          kind: "choice",
          subject: question.question,
          proposal: block.seq,
          text: answers[index] ?? "",
          at: answeredAt,
        });
      }
    });
    open.asks.delete(block.id);
    for (const { item, was, now } of settled) {
      item.proposal = withTierMilestone(item.proposal, now.tier, now.milestone);
      open.notes.push(settledLine(item.n, was, now));
      this.#startReview(open, item);
    }
    this.#append(open, () => [this.#updated(open)]);
  }

  /** Queues the filing review of `item`; the office's reviews run one at a time. */
  #startReview(open: Open, item: OpenProposal): void {
    item.stage = "review";
    const run = () => this.#review(open, item);
    const last = this.#reviews.get(open.office) ?? Promise.resolve();
    this.#reviews.set(open.office, last.then(run, run));
  }

  /** Runs the review session of `item` and settles what it said; never rejects. */
  async #review(open: Open, item: OpenProposal): Promise<void> {
    if (item.stage !== "review" || open.settled) return;
    const config = this.#deps.offices.config(open.office);
    const runner = this.#deps.reviewer?.();
    let outcome: FilingOutcome;
    if (config === undefined || runner === undefined) {
      outcome = { kind: "not-done", reason: "no review session is available" };
    } else {
      const input = {
        proposal: item.proposal,
        filed: this.#sessionStories(open).map(
          (story) =>
            `- ${story.story} (${story.kind}): ${(story.filing === undefined ? "" : filingText(story.filing)).split("\n")[0] ?? ""}`,
        ),
        pending: open.proposals
          .filter(
            (other) => other !== item && other.state !== "declined" && other.stage !== "superseded",
          )
          .map(
            (other) =>
              `- proposal ${other.n} (${other.proposal.kind}, ${other.state}): ${newStoryTitle(other.proposal) ?? JSON.stringify(other.proposal).slice(0, 200)}`,
          ),
      };
      try {
        const result = await runner.run({
          office: open.office,
          handle: open.handle,
          settings: config.audit,
          ideas: [],
          role: FILING_REVIEWER_ROLE,
          schema: FILING_REVIEW_JSON_SCHEMA,
          systemFile: filingReviewSystemFile(),
          taskMessage: (commit) => filingReviewTaskMessage(input, commit),
        });
        outcome =
          result.kind === "answered"
            ? outcomeOf(result.answer)
            : { kind: "not-done", reason: result.reason };
      } catch (error) {
        outcome = { kind: "not-done", reason: messageOf(error) };
      }
    }
    this.#reviewed(open, item, outcome);
  }

  /**
   * Settles a review: a pass or a review not done shows the card; findings go back to the chat once
   * and the card waits for its revision, until `FILING_REVIEW_ROUNDS` reviews ended in findings:
   * then the card asks with the open findings. A review never blocks the card.
   */
  #reviewed(open: Open, item: OpenProposal, outcome: FilingOutcome): void {
    if (item.stage !== "review") return;
    item.findings = [];
    item.notDone = null;
    item.stage = "card";
    if (outcome.kind === "not-done") {
      item.notDone = outcome.reason;
    } else if (outcome.kind === "findings") {
      item.round += 1;
      item.findings = outcome.findings;
      if (item.round < FILING_REVIEW_ROUNDS && open.ending === null && !open.settled) {
        item.stage = "revising";
        open.findings.push({ item, text: findingsMessage(item.n, outcome.findings) });
        void this.#autoTurn(open);
      }
    }
    this.#append(open, () => [this.#updated(open)]);
  }

  /** At a turn end: a proposal sent back whose findings the answer did not revise shows its card. */
  #settleRevisions(open: Open): void {
    let changed = false;
    for (const item of open.proposals) {
      if (item.stage === "revising" && item.awaitingTurn) {
        item.stage = "card";
        item.awaitingTurn = false;
        changed = true;
      }
    }
    if (changed) this.#append(open, () => [this.#updated(open)]);
  }

  /** What the cards of an answer are checked against: the office's stories and open questions. */
  #cardFacts(open: Open): CardFacts {
    const { handle } = open;
    const prechecks = this.#deps.prechecks?.(handle);
    return {
      ...(prechecks === undefined ? {} : { prechecks }),
      story: (id) => {
        const found = handle.deferred(() => resolveStoryRef(handle, id.toUpperCase()));
        const view = found.ok ? handle.deferred(() => storyView(handle, found.key)) : null;
        return !found.ok || view === null ? null : { id: found.story, lifecycle: view.lifecycle };
      },
    };
  }

  /** The view of one proposal: its state from the lane, its stories from the session's record. */
  #proposalView(open: Open, item: OpenProposal): PlanningProposalView {
    const { handle } = open;
    let state: PlanningProposalView["state"] = item.state;
    let detail: string | undefined;
    let gate: string[] = [];
    if (item.state === "confirmed") {
      const lane = this.#deps.lane?.(open.office);
      const outcomes = item.changes.map((change) => lane?.outcomeOf(change));
      // What the Ready gate decided for each story as the lane filed it (DIPO-495).
      gate = outcomes.flatMap((outcome) => (outcome?.gate === undefined ? [] : [outcome.gate]));
      const closed = outcomes.find((outcome) => outcome?.outcome === "closed");
      if (closed !== undefined) {
        state = "failed";
        detail = closed.notice ?? "the backlog lane closed it";
      } else {
        // A change the journal no longer has was applied and pruned.
        state = outcomes.every((outcome) => outcome === undefined || outcome.outcome === "applied")
          ? "filed"
          : "filing";
      }
    }
    const review = reviewView(item.round, item.findings, item.notDone);
    const filed = item.changes.map((change) =>
      this.#deps.lane?.(open.office)?.outcomeOf(change),
    )[0];
    const fixStart =
      item.proposal.kind === "fix" && item.state === "confirmed"
        ? handle.deferred(() =>
            fixStartOf(handle, open.session, item.n, {
              closed: filed?.outcome === "closed",
              notice: filed?.notice ?? null,
            }),
          )
        : undefined;
    const stories = handle
      .deferred(() => readPlanningRecord(handle, open.session))
      .filter((entry) => entry.kind === "story" && entry.proposal === item.n)
      .map((entry) => entry.subject ?? "");
    return {
      n: item.n,
      proposal: item.proposal,
      state,
      ...(item.edited ? { edited: true } : {}),
      ...(stories.length === 0 || state === "open" || state === "declined" ? {} : { stories }),
      ...(gate.length === 0 ? {} : { gate }),
      ...(detail === undefined ? {} : { detail }),
      ...(review === null ? {} : { review }),
      ...(fixStart === undefined ? {} : { fixStart }),
      ...(state === "filed" && stories.length > 0 && stories.every((id) => this.#onBase(open, id))
        ? { onBase: true }
        : {}),
      at: iso(item.at),
    };
  }

  /** True when the session's story `id` is on the base: its filing PR merged (DIPO-622). */
  #onBase(open: Open, id: string): boolean {
    const entry = this.#sessionStories(open).find((candidate) => candidate.story === id);
    return (
      entry === undefined || (entry.filing === undefined ? entry.key !== null : entry.filing.merged)
    );
  }

  /** `planning.end`, the alias of `/end`: the current thread closes with its Ready step. */
  async end(ctx: AsyncCommandContext): Promise<CommandOutcome<EndResult>> {
    const office = ctx.office.officeId as OfficeId;
    const ended = await this.#endThread(office, ctx.office, null);
    return {
      result: {
        run: ended.run,
        ended: ended.reason,
        ...(ended.refined.length === 0 ? {} : { refined: ended.refined }),
      },
      changed: true,
    };
  }

  /**
   * Daemon stop: every open session gets the stop and ends `daemon-stopped` at once, since no
   * daemon reads its exit after the stop. Never rejects.
   */
  async stopAll(): Promise<void> {
    // Nothing starts once the daemon stops: what the chat holds goes with it.
    this.#stopped = true;
    for (const held of this.#held.values()) {
      this.#settle(held.splice(0), { error: notOpen("the daemon stopped") });
    }
    await Promise.all(
      [...this.#open.values()].map(async (open) => {
        await this.#stop(open, { reason: "daemon-stopped" });
        await this.#finish(open, null);
      }),
    );
    this.#watchdog.close();
  }

  /**
   * Daemon start: a planning run of the loaded `offices` that a stopped daemon left open is ended
   * dropped; its box went with that daemon's stop or goes with the start sweep. Returns how many.
   */
  recover(offices: readonly OfficeId[]): number {
    let ended = 0;
    const at = this.#deps.clock.now();
    for (const office of offices) {
      const handle = this.#deps.offices.get(office);
      if (handle === undefined) continue;
      // A run a daemon of before 0026 left open carries the old label `planner`.
      const followed = new Set(this.liveRuns());
      const left = handle
        .all<{ run_id: string }>(
          `select run_id from runs where office_id = $office_id and kind = 'session'
             and role in ($role, 'planner') and ended_at is null`,
          { role: ASSISTANT_ROLE },
        )
        .filter((row) => !followed.has(row.run_id));
      for (const row of left) {
        handle.immediate(() => {
          endRun(handle, RunId.parse(row.run_id), at, "dropped");
          const session = planningSessionOfRun(handle, row.run_id);
          if (session !== null) {
            addPlanningEntry(handle, session, {
              kind: "ended",
              run: row.run_id,
              text: "daemon-stopped",
              at,
            });
          }
        });
        ended += 1;
      }
      if (left.length > 0) this.#deps.onChanged?.(office);
    }
    return ended;
  }

  // ---- start ---------------------------------------------------------------------------------

  async #begin(
    handle: OfficeHandle,
    office: OfficeId,
    args: {
      /** The run of the model session, when the caller named it ahead (a new thread's id). */
      readonly run?: RunId;
      readonly kind: PlanningKind;
      readonly goal: string;
      /** The planning session this model session continues; null for a new one. */
      readonly session: RunId | null;
      readonly continued: Continued | null;
      /** The place the first message was written from, whose facts it carries (DIPO-524). */
      readonly context?: ChatContext;
      /** The held messages this model session starts for: marked failed when it does not start. */
      readonly messages?: readonly Held[];
      /** What a model session that ended on a full context hands on (DIPO-622). */
      readonly carry?: { readonly notes: readonly string[]; readonly autoTurns: number };
    },
  ): Promise<PlanningView> {
    const deps = this.#deps;
    const boxes = deps.boxes;
    const config = deps.offices.config(office);
    const git = deps.git(office);
    if (config === undefined || git === undefined) {
      throw new CommandError("planning.startFailed", `Office ${office} is not loaded.`);
    }
    if (boxes === undefined) {
      throw new CommandError(
        "planning.startFailed",
        "This daemon has no box backend, and a planning session runs only in a read-only box of its own (0008).",
      );
    }
    const run = args.run ?? RunId.parse(deps.ids.next("run"));
    this.#resumed.delete(office);
    const agent = AgentId.parse(deps.ids.next("agt"));
    const own = threadSettings(
      handle.deferred(() => readPlanningRecord(handle, args.session ?? run)),
    );
    const startedAt = deps.clock.now();
    const open: Open = {
      carried: args.messages ?? [],
      office,
      handle,
      run,
      session: args.session ?? run,
      continued: args.continued,
      agent,
      kind: args.kind,
      context: args.context ?? null,
      factsKey: null,
      rolesSchema: args.kind === "roles",
      goal: args.goal,
      model: own.model ?? config.chat.model,
      effort: own.effort ?? config.chat.effort,
      startedAt,
      files: [],
      lastBlock: null,
      lastBlockAt: null,
      base: null,
      copy: { commit: null, line: undefined },
      state: "starting",
      turns: 0,
      lastOutputAt: null,
      contextTokens: null,
      compacted: false,
      answerAt: startedAt,
      outputBase: 0,
      progressAt: 0,
      ending: null,
      idle: null,
      grace: null,
      ingestor: null,
      settled: false,
      answer: [],
      proposals: [],
      cards: [],
      refusals: [],
      autoTurns: args.carry?.autoTurns ?? 0,
      sending: false,
      cardTurn: false,
      findings: [],
      asks: new Map(),
      notes: [...(args.carry?.notes ?? [])],
      filedSeen: null,
      mergedSince: new Map(),
    };
    this.#recordStart(open, config);
    this.#open.set(office, open);
    this.#announceStart(open);
    try {
      // The view exists, in state `starting`, before anything slow runs (DIPO-558).
      open.files = await this.#baseFiles(git);
      await this.#launch(open, config, git, boxes);
    } catch (error) {
      return await this.#startFailed(open, args.messages ?? [], error);
    }
    return handle.deferred(() => this.#viewOf(open));
  }

  /** Ends a session that did not start: its held messages fail, and the error reaches the caller. */
  async #startFailed(open: Open, messages: readonly Held[], error: unknown): Promise<never> {
    const detail = error instanceof CommandError ? error.message : messageOf(error);
    this.#markFailed(open, messages, detail);
    open.ending = { reason: "start-failed", detail };
    await this.#finish(open, null);
    if (error instanceof CommandError) throw error;
    throw new CommandError(
      "planning.startFailed",
      `The planning session did not start: ${detail}`,
      { run: open.run },
    );
  }

  /**
   * Marks the held messages `messages` failed with `reason`: one record entry each, and a
   * `planning.updated` whose view lists them in `queued` with the reason (DIPO-558).
   */
  #markFailed(open: Open, messages: readonly Held[], reason: string): void {
    if (messages.length === 0) return;
    const at = this.#deps.clock.now();
    try {
      this.#append(open, () => {
        for (const item of messages) {
          addPlanningEntry(open.handle, open.session, {
            kind: "failed",
            subject: failedSubject(item),
            text: reason,
            at,
          });
        }
        return [this.#updated(open)];
      });
    } catch (error) {
      this.#deps.warn?.("marking a chat message failed did not work", {
        run: open.run,
        reason: messageOf(error),
      });
    }
  }

  /** The run's row and the record's entries, in one transaction. */
  #recordStart(open: Open, config: OfficeConfig): void {
    const { handle, run, startedAt } = open;
    const settings = config.planning;
    const hash = configHash(config);
    handle.immediate(() => {
      recordConfigSnapshot(handle, hash, config, startedAt);
      insertRun(handle, {
        runId: run,
        kind: "session",
        key: null,
        story: null,
        tier: null,
        role: ASSISTANT_ROLE,
        model: open.model,
        startSha: null,
        branch: null,
        budgetUnit: "tokens",
        // No run cap (DIPO-447): the session ends when the maintainer ends it.
        budgetLimit: 0,
        loopCap: 0,
        maxTurns: settings.maxTurns,
        maxMinutes: null,
        reviewRoundCap: null,
        configHash: hash,
        overrideKeys: null,
        runProfileId: currentProfileId(handle),
        startedAt,
      });
      if (open.session === run) {
        addPlanningEntry(handle, run, {
          kind: "goal",
          subject: open.kind,
          text: open.goal,
          at: startedAt,
        });
      }
      addPlanningEntry(handle, open.session, {
        kind: "started",
        run,
        subject: open.continued?.reason ?? "start",
        text: "",
        at: startedAt,
      });
    });
  }

  /** `planning.started`, and `planning.continued` for a fresh model session of a session. */
  #announceStart(open: Open): void {
    const { run, continued } = open;
    if (continued !== null) {
      this.#deps.info?.("a planning session continues in a fresh model session", {
        office: open.office,
        previous: continued.previous,
        run,
        reason: continued.reason,
        ...(continued.reason === "context-full" && continued.size !== undefined
          ? { contextTokens: continued.size }
          : {}),
      });
    }
    this.#append(open, () => [
      { type: "planning.started", run, delta: { run, view: this.#viewOf(open) } },
      ...(continued === null
        ? []
        : [
            {
              type: "planning.continued",
              run,
              delta: {
                run,
                previous: continued.previous,
                reason: continued.reason,
                view: this.#viewOf(open),
              },
            },
          ]),
    ]);
  }

  /** The session's spec and system file: its first message holds the facts code knows. */
  #spec(
    open: Open,
    config: OfficeConfig,
    paths: RunLaunchPaths,
    commit: string,
    preferences: string | null,
  ): { readonly spec: WorkerSpec; readonly systemFile: string } {
    const deps = this.#deps;
    const { handle, run, agent } = open;
    const settings = config.planning;
    const now = deps.clock.now();
    // The stories the session filed so far (a continuing session): the same list its messages carry.
    const filed = this.#filedStories(open, commit);
    open.filedSeen = filedSignature(filed);
    const firstMessage = planningFirstMessage(
      handle.deferred(() => {
        const loaded = loadRoleFiles(this.#roleFacts(open)?.files ?? new Map());
        return {
          kind: open.kind,
          goal: open.goal,
          record: planningRecordText(readPlanningRecord(handle, open.session), filed),
          drafts: planningDrafts(handle),
          desk: deps.desk?.(handle, now) ?? [],
          runs: recentStoryRuns(handle),
          roles: loaded.roles,
          invalidRoles: loaded.problems,
          roleRuns: open.kind === "roles" ? roleRunCounts(handle) : [],
          retro: retro(handle).lines.join("\n"),
          commit,
          proposalSchema: deps.worker.reportSchema.planning,
          preferences,
          memory: deps.memory?.(open.office, handle, now),
        };
      }),
    );
    // The facts of the place the first message was written from follow it (DIPO-524).
    const placed = open.context === null ? null : this.#placeFacts(open, open.context);
    if (open.context !== null) {
      if (placed?.block != null) this.#keepBlock(open, placed.block);
      open.factsKey = contextKey(open.context);
      open.rolesSchema = takesRoleProposals(open.context);
    }
    const taskMessage = placed === null ? firstMessage : `${firstMessage}\n\n${placed.text}`;
    const systemFile = renderSystemFile("assistant-box", ROLE_TEMPLATES.assistant);
    const spec: WorkerSpec = {
      run,
      agent,
      kind: "planning",
      workdir: paths.runDir,
      model: open.model,
      effort: open.effort,
      // Only the turns of one answer: no token or minute cap holds a planning session (DIPO-447).
      caps: { budgetTokens: 0, maxTurns: settings.maxTurns, maxMinutes: 0 },
      systemFile: join(paths.runDir, PLANNING_SYSTEM_FILE),
      taskMessage,
      web: false,
      session: { id: sessionUuid(agent) },
      // A planning session answers in text: its plan passes no schema.
      reportSchema: {},
    };
    return { spec, systemFile };
  }

  async #launch(
    open: Open,
    config: OfficeConfig,
    git: OfficeGit,
    boxes: NonNullable<PlanningSessionsDeps["boxes"]>,
  ): Promise<void> {
    const deps = this.#deps;
    const { handle, run, agent } = open;
    const paths = runLaunchPaths(git, deps, run);
    const commit = await (deps.baseCommit ?? defaultBaseCommit)(git);
    open.base = `${commit.slice(0, 8)}${config.base === undefined ? "" : ` (${config.base})`}`;
    open.copy.commit = commit;
    open.copy.line = await this.#baseLine(open);
    const preferences = await (deps.planningFile ?? defaultPlanningFile)(git, commit).catch(
      () => null,
    );
    const { spec, systemFile } = this.#spec(open, config, paths, commit, preferences);
    try {
      ensurePrivateDir(paths.runDir);
      prepareRunTempDirs(paths, run, deps.tempOwner?.());
      writeFileSync(spec.systemFile, systemFile, { mode: 0o600 });
    } catch (error) {
      throw new Error(`the run directory could not be prepared: ${messageOf(error)}`, {
        cause: error,
      });
    }
    let place: BoxSession;
    try {
      place = await boxes.planning({
        office: open.office,
        runId: run,
        agent,
        git,
        commit,
        systemFile: spec.systemFile,
        // The chat's box reaches dipo's tools, bound to this thread (0025).
        kind: "planning",
        thread: open.session,
      });
    } catch (error) {
      throw new Error(`its box could not be made: ${messageOf(error)}`, { cause: error });
    }
    let prepared;
    try {
      prepared = await deps.worker.prepare(
        spec,
        paths,
        config,
        sessionUuid(`${agent}:launch-check`),
        place,
      );
    } catch (error) {
      throw new Error(
        error instanceof PlanError
          ? `the launch plan refused it: ${error.message}`
          : messageOf(error),
        { cause: error },
      );
    }
    if (!prepared.ok) {
      throw new Error(
        `a launch check holds the adapter: ${prepared.pause.failures.map((f) => f.detail).join("; ")}`,
      );
    }
    let host: LaunchedHost;
    try {
      host = await deps.hosts.start(handle, {
        runId: run,
        agentId: agent,
        officeDir: paths.officeDir,
        plan: prepared.plan,
        record: () => this.#record(open, spec, systemFile, config),
      });
    } catch (error) {
      if (!(error instanceof PendingHostError)) {
        throw new Error(`its host did not start: ${messageOf(error)}`, { cause: error });
      }
      // Its pending row stays with its agent: at its launch deadline the settlement ends the agent
      // `exited`, and the session ends as exited with it (DIPO-564).
      deps.warn?.("a planning session's host did not start; it is settled at its launch deadline", {
        run,
        reason: error.message,
      });
      open.state = "working";
      this.#append(open, () => [this.#updated(open)]);
      void error.settled.then(() => {
        if (open.settled) return;
        open.ending ??= { reason: "exited", detail: unclaimedSessionWhy(error) };
        return this.#finish(open, null);
      });
      return;
    }
    open.state = "working";
    this.#follow(open, spec, paths, config, host);
    this.#append(open, () => [this.#updated(open)]);
  }

  /** The session's agent and prompt parts, in the transaction that records its host. */
  #record(open: Open, spec: WorkerSpec, systemFile: string, config: OfficeConfig): void {
    const deps = this.#deps;
    const { handle, run, agent } = open;
    const { taskMessage } = spec;
    recordAgent(handle, {
      agentId: agent,
      runId: run,
      role: ASSISTANT_ROLE,
      model: open.model,
      effort: open.effort,
      sessionId: spec.session.id,
      startedAt: deps.clock.now(),
    });
    recordPromptParts(handle, run, agent, promptParts(systemFile, taskMessage, []), deps.clock);
    recordPromptTexts(
      handle,
      run,
      agent,
      [
        { part: "system", text: systemFile },
        { part: "message", text: taskMessage },
      ],
      config,
      deps.clock,
    );
  }

  // ---- following -----------------------------------------------------------------------------

  /** Ingests the session's events until its exit; claims its host (DIPO-386). */
  #follow(
    open: Open,
    spec: WorkerSpec,
    paths: RunLaunchPaths,
    config: OfficeConfig,
    host: LaunchedHost,
  ): void {
    const deps = this.#deps;
    const { handle, run, agent } = open;
    const storyless: StorylessEvents = {
      output: (range) => {
        open.lastOutputAt = deps.clock.now();
        return { type: "planning.output", run, delta: { run, ...range, view: this.#viewOf(open) } };
      },
      usage: () => this.#updated(open),
    };
    const ingestor = new Ingestor({
      office: handle,
      clock: deps.clock,
      hooks: {
        onLines: () => this.#watchdog.lineSeen(run),
        onWorkerEvents: (_run, _agent, events: readonly WorkerEvent[]) => {
          this.#activity(open, events);
          for (const event of events) {
            if (event.t === "initRejected" || event.t === "startRefused") {
              if (open.turns === 0) this.#markFailed(open, open.carried, event.reason);
              void this.#stop(open, {
                reason: open.turns === 0 ? "start-failed" : "exited",
                detail: event.reason,
              });
            }
            // The context size is the last main-agent message's, never a spend: a subagent has a
            // context of its own (DIPO-489).
            if (event.t === "usage" && event.agentId === undefined) {
              open.contextTokens = contextSize(event);
            }
            if (event.t === "compacted") open.compacted = true;
            if (event.t === "output") {
              open.answer.push(event.text);
              this.#asides(open, event.text);
            }
            if (event.t === "turn") this.#turnEnded(open);
          }
        },
        onEnded: (_run, _agent, end) => void this.#finish(open, end),
        onAppended: () => deps.onChanged?.(open.office),
      },
      warn: (message, fields) => deps.warn?.(message, fields),
    });
    open.ingestor = ingestor;
    this.#watchdog.track(handle, run);
    void this.#claim(host, () => open.settled);
    try {
      ingestor.track({
        run,
        agent,
        role: ASSISTANT_ROLE,
        tier: "",
        budgetLimit: 0,
        model: spec.model,
        adapter: deps.worker.adapter(paths, config) as IngestAdapter,
        initialState: deps.worker.initialState(spec),
        storyless,
      });
    } catch (error) {
      deps.warn?.("ingesting a planning session failed", { run, reason: messageOf(error) });
      void this.#stop(open, { reason: "exited", detail: "its events could not be ingested" });
    }
  }

  /**
   * Holds the aside blocks of one output text as ideas, and says so of a refused one (DIPO-452).
   * A failed write is logged; the session goes on.
   */
  #asides(open: Open, text: string): void {
    if (!text.includes(ASIDE_FENCE)) return;
    const { handle } = open;
    try {
      const at = this.#deps.clock.now();
      const held = handle.immediate(() => {
        const asides = holdAsides(handle, { run: open.run, text, at });
        appendEntries(handle, asides.refused, { at });
        return asides;
      });
      if (held.refused.length > 0) this.#deps.onChanged?.(open.office);
      if (held.held > 0) this.#deps.onIdea?.(open.office);
    } catch (error) {
      this.#deps.warn?.("holding a planning session's asides failed", {
        run: open.run,
        reason: messageOf(error),
      });
    }
  }

  /** An answer ended: the session waits for the maintainer, with no watchdog wait running. */
  #turnEnded(open: Open): void {
    if (open.settled) return;
    open.turns += 1;
    open.outputBase = this.#outputSpent(open);
    if (open.ending !== null) return;
    const refusing = this.#readAnswer(open);
    this.#settleRevisions(open);
    if (
      open.compacted ||
      (open.contextTokens ?? 0) >= (this.#deps.contextTokens ?? PLANNING_CONTEXT_TOKENS)
    ) {
      // The context nears full: this model session ends and a fresh one continues from the record.
      open.state = "waiting";
      void this.#stop(open, { reason: "context-full" });
      return;
    }
    open.state = "waiting";
    this.#watchdog.waiting(open.run);
    this.#clearIdle(open);
    const settings = this.#deps.offices.config(open.office)?.planning;
    const hours = settings?.idleHours ?? 24;
    open.idle = this.#deps.clock.setTimeout(() => {
      open.idle = null;
      void this.#stop(open, { reason: "idle" });
    }, hours * HOUR_MS);
    this.#append(open, () => [this.#updated(open)]);
    // The held messages go now, unless a refusal went first: its answer's end sends them.
    if (refusing) return;
    if ((this.#held.get(open.office) ?? []).length > 0) void this.#pump(open.office);
    else void this.#autoTurn(open);
  }

  /**
   * Ends the session's worker: a waiting one by closing its stdin, a working one with the stop,
   * then signals if it does not exit. The run ends once its exit is read, or after
   * `PLANNING_EXIT_GRACE_MS`. Once per session.
   */
  async #stop(
    open: Open,
    ending: { readonly reason: PlanningEndReason; readonly detail?: string },
  ): Promise<void> {
    if (open.settled || open.ending !== null) return;
    open.ending = ending;
    this.#clearIdle(open);
    this.#watchdog.untrack(open.run);
    open.grace = this.#deps.clock.setTimeout(() => {
      open.grace = null;
      void this.#finish(open, null);
    }, PLANNING_EXIT_GRACE_MS);
    const ops: readonly HostOp[] =
      open.state === "waiting"
        ? [
            { closeStdin: true },
            { signal: "SIGTERM", afterMs: PLANNING_SIGTERM_AFTER_MS },
            { signal: "SIGKILL", afterMs: PLANNING_SIGKILL_AFTER_MS },
          ]
        : this.#deps.worker.encode({ kind: "stop" });
    await this.#send(open, ops);
  }

  /** Sends `ops` to the session's host; false when they did not reach it. */
  async #send(open: Open, ops: readonly HostOp[]): Promise<boolean> {
    try {
      const sent = await this.#deps.steering.send(open.handle, open.run, ops);
      if (!sent.ok) {
        this.#deps.warn?.("sending to a planning session failed", {
          run: open.run,
          reason: sent.reason,
        });
      }
      return sent.ok;
    } catch (error) {
      this.#deps.warn?.("sending to a planning session failed", {
        run: open.run,
        reason: messageOf(error),
      });
      return false;
    }
  }

  /**
   * The session is over: its run ends (done when the maintainer, the idle end or a clean exit
   * ended it, else dropped), its box is deleted, and `planning.ended` follows. Once per session.
   */
  async #finish(open: Open, end: IngestedExit | null): Promise<void> {
    if (open.settled) return;
    open.settled = true;
    this.#clearIdle(open);
    if (open.grace !== null) this.#deps.clock.clearTimeout(open.grace);
    open.grace = null;
    this.#watchdog.untrack(open.run);
    const ingestor = open.ingestor;
    // Stopped after the exit's pass committed, outside its hooks.
    if (ingestor !== null) queueMicrotask(() => ingestor.close());
    const clean = end !== null && end.exit.code === 0 && end.exit.signal === null;
    const ending = open.ending ?? {
      reason: "exited" as const,
      ...(end === null ? {} : { detail: `its worker exited with code ${end.exit.code}` }),
    };
    open.ending = ending;
    open.state = "ended";
    const done =
      ending.reason === "maintainer" ||
      ending.reason === "context-full" ||
      ending.reason === "switched" ||
      ending.reason === "interrupted" ||
      ending.reason === "rewound" ||
      ending.reason === "compacted" ||
      ending.reason === "settings" ||
      ending.reason === "idle" ||
      (ending.reason === "exited" && clean);
    this.#endRecords(open, ending.reason, done ? "done" : "dropped");
    await this.#release(open, ending.reason);
  }

  /**
   * Frees the office's open slot and deletes the box. A full context continues in a fresh model
   * session, and the office stays taken meanwhile.
   */
  async #release(open: Open, reason: PlanningEndReason): Promise<void> {
    const continuing = reason === "context-full";
    if (continuing) this.#starting.set(open.office, open.session);
    if (this.#open.get(open.office) === open) this.#open.delete(open.office);
    this.#deps.onChanged?.(open.office);
    try {
      await this.#deps.boxes?.endPlanning(open.agent);
      // A thread the maintainer ended meanwhile does not continue (DIPO-523).
      const stillOpen =
        continuing &&
        open.handle.deferred(() =>
          openThreads(open.handle).some((thread) => thread.session === open.session),
        );
      if (stillOpen) await this.#continueFresh(open, reason);
    } catch (error) {
      this.#deps.warn?.("continuing a planning session failed", {
        run: open.run,
        reason: messageOf(error),
      });
    } finally {
      if (continuing) this.#starting.delete(open.office);
      // What the chat holds goes on: to the fresh model session, or to the thread it waits for.
      void this.#pump(open.office);
      const next = this.#open.get(open.office);
      if (continuing && next !== undefined) void this.#autoTurn(next);
    }
  }

  /** Ends the run, and appends `planning.ended` and the record's end entry, in one transaction. */
  #endRecords(open: Open, reason: PlanningEndReason, runEnd: RunEnd): void {
    const at = this.#deps.clock.now();
    const { handle } = open;
    try {
      handle.immediate(() => {
        endRun(handle, open.run, at, runEnd);
        appendEntries(
          handle,
          [
            {
              type: "planning.ended",
              run: open.run,
              delta: { run: open.run, reason, view: this.#viewOf(open, at) },
            },
          ],
          { at },
        );
        addPlanningEntry(handle, open.session, { kind: "ended", run: open.run, text: reason, at });
      });
    } catch (error) {
      this.#deps.warn?.("ending a planning run failed", {
        run: open.run,
        reason: messageOf(error),
      });
    }
  }

  /** Starts the fresh model session that continues the planning session of `open`. */
  async #continueFresh(open: Open, reason: PlanningEndReason): Promise<void> {
    await this.#begin(open.handle, open.office, {
      kind: open.kind,
      goal: open.goal,
      session: open.session,
      carry: { notes: open.notes, autoTurns: open.autoTurns },
      continued: {
        previous: open.run,
        reason,
        ...(open.contextTokens === null ? {} : { size: open.contextTokens }),
      },
    });
  }

  #clearIdle(open: Open): void {
    if (open.idle !== null) this.#deps.clock.clearTimeout(open.idle);
    open.idle = null;
  }

  /** Connects to the session's new host and claims it; says so when it could not (DIPO-386). */
  async #claim(host: LaunchedHost, settled: () => boolean): Promise<void> {
    const deps = this.#deps;
    const unclaimed = (reason: string) =>
      deps.warn?.("the planning session's host was not claimed; it stops at its launch deadline", {
        run: host.runId,
        reason,
      });
    try {
      const connected = await connectWhenBound(host, deps.clock, settled);
      if (!connected.ok) {
        if (!settled()) unclaimed(connected.reason);
        return;
      }
      try {
        const refused = await claimHost(connected.client, host.pid);
        if (refused !== null) unclaimed(refused);
      } finally {
        connected.client.close();
      }
    } catch (error) {
      unclaimed(messageOf(error));
    }
  }

  // ---- views and entries ---------------------------------------------------------------------

  /** Appends the entries `build` returns in one transaction, and tells the subscribers. */
  #append(open: Open, build: () => readonly NewEntry[]): void {
    const at = this.#deps.clock.now();
    const { handle } = open;
    const appended = handle.immediate(() => {
      const entries = build();
      appendEntries(handle, entries, { at });
      return entries.length;
    });
    if (appended > 0) this.#deps.onChanged?.(open.office);
  }

  /**
   * A filing may have landed (DIPO-622): the session whose decisions have all landed gets its
   * next turn, and the chat shows the stories that merged.
   */
  refreshFilings(office: OfficeId): void {
    for (const open of this.#open.values()) {
      if (open.office !== office) continue;
      void this.#autoTurn(open);
      // Only when what the view shows of the filings changed: the refresh is a change itself.
      const seen = JSON.stringify([
        open.proposals.map((item) => this.#proposalView(open, item).onBase ?? false),
        this.#waitsFor(open) ?? null,
      ]);
      if (this.#landedSeen.get(open.session) === seen) continue;
      this.#landedSeen.set(open.session, seen);
      this.#append(open, () => [this.#updated(open)]);
    }
  }

  /** True when the model session of `open` waits and the maintainer has nothing held for it. */
  #idle(open: Open): boolean {
    return (
      !open.settled &&
      open.ending === null &&
      open.state === "waiting" &&
      !this.#stopped &&
      !this.#starting.has(open.office) &&
      this.#open.get(open.office) === open &&
      (this.#held.get(open.office) ?? []).length === 0
    );
  }

  /**
   * Sends what dipo holds as the session's next turn by itself (DIPO-622): first the filing
   * review's findings, then, once every proposal and question of the last answer is decided, no card
   * waits and every filing it caused landed, the `[dipo]` lines and the filing note. It records no
   * maintainer message and starts no model session; at the cap, or with nothing to say, it waits.
   */
  async #autoTurn(open: Open): Promise<void> {
    if (open.sending || !this.#idle(open)) return;
    if (open.autoTurns >= AUTO_TURNS_MAX) {
      this.#heldFindings(open);
      return;
    }
    const findings = open.findings.splice(0);
    if (findings.length === 0 && this.#waitsFor(open) !== undefined) return;
    if (findings.length === 0 && open.notes.length === 0) return;
    open.sending = true;
    let sent = false;
    let counted = false;
    try {
      const notes = [...open.notes];
      const filing = await this.#filingNote(open);
      // Counted before the text goes: the answer may end, and be refused, before the send returns.
      open.autoTurns += 1;
      counted = true;
      for (const { item } of findings) item.awaitingTurn = item.stage === "revising";
      sent =
        this.#idle(open) &&
        (await this.#sendText(
          open,
          [
            ...notes,
            ...(filing === null ? [] : [filing.note]),
            ...findings.map((f) => f.text),
          ].join("\n\n"),
        ));
      if (sent) {
        if (filing !== null) open.filedSeen = filing.signature;
        open.notes = open.notes.slice(notes.length);
      }
    } catch (error) {
      this.#deps.warn?.("sending an automatic planning turn failed", {
        run: open.run,
        reason: messageOf(error),
      });
    } finally {
      open.sending = false;
      if (sent) {
        // The answer may have ended while this ran: what came meanwhile waits for no other trigger.
        void this.#autoTurn(open);
      } else {
        if (counted) open.autoTurns -= 1;
        for (const { item } of findings) item.awaitingTurn = false;
        open.findings.unshift(...findings);
        // Findings that no turn took go to the card at once, as a refusal's problems wait in the notes.
        this.#heldFindings(open);
        void this.#pump(open.office);
      }
    }
  }

  /** Findings no automatic turn can carry now wait in the notes, and their cards ask (DIPO-622). */
  #heldFindings(open: Open): void {
    if (open.autoTurns < AUTO_TURNS_MAX) return;
    const held = open.findings.splice(0);
    if (held.length === 0) return;
    for (const { item, text } of held) {
      open.notes.push(text);
      if (item.stage === "revising") item.stage = "card";
    }
    this.#append(open, () => [this.#updated(open)]);
  }

  /**
   * What the thread waits for while its model session waits (DIPO-622): the maintainer while a
   * proposal of the last answer, a question or a card is open, or the chain reached its cap with
   * something to say; the filing while a confirmed one has not landed. Undefined when nothing waits.
   */
  #waitsFor(open: Open): WaitsFor | undefined {
    if (open.state !== "waiting" || open.ending !== null || open.settled) return undefined;
    const views = open.proposals.map((item) => ({ item, view: this.#proposalView(open, item) }));
    const undecided = views.some(
      ({ item }) =>
        item.turn === open.turns && item.stage !== "superseded" && item.state === "open",
    );
    if (undecided || open.cardTurn || this.#blocksOf(open).length > 0) return "maintainer";
    const filing =
      views.some(({ view }) => view.state === "filing") ||
      this.#sessionStories(open).some(
        (entry) =>
          entry.filing !== undefined && !entry.filing.merged && entry.filing.outcome !== "closed",
      );
    if (filing) return "filing";
    const pending = open.notes.length > 0 || open.findings.length > 0;
    return pending && open.autoTurns >= AUTO_TURNS_MAX ? "maintainer" : undefined;
  }

  /**
   * The threads of `office` that hold a confirmed fix show it again (0026): its start settled
   * (started, refused or cancelled), so the line under the conversation follows it.
   */
  refreshFixes(office: OfficeId): void {
    for (const open of this.#open.values()) {
      if (open.office !== office) continue;
      if (
        !open.proposals.some((item) => item.proposal.kind === "fix" && item.state === "confirmed")
      ) {
        continue;
      }
      // Only when a fix's line changed: the refresh itself is a change that comes back here.
      const seen = JSON.stringify(
        open.proposals.map((item) => this.#proposalView(open, item).fixStart ?? null),
      );
      if (this.#fixSeen.get(open.session) === seen) continue;
      this.#fixSeen.set(open.session, seen);
      this.#append(open, () => [this.#updated(open)]);
    }
  }

  /** `planning.updated` with the view now; inside the caller's transaction. */
  #updated(open: Open): NewEntry {
    return {
      type: "planning.updated",
      run: open.run,
      delta: { run: open.run, view: this.#viewOf(open) },
    };
  }

  /**
   * The session's model sessions in order and the maintainer's messages, from the record
   * (DIPO-490). The model session of `open` is always listed; its end is not in the record yet
   * while its `planning.ended` is being written, so it comes from `open`.
   */
  #conversationOf(
    open: Open,
    endedAt: number | undefined,
  ): { sessions: PlanningModelSession[]; messages: PlanningMessageView[] } {
    const entries = readPlanningRecord(open.handle, open.session);
    const sessions: PlanningModelSession[] = entries
      .filter((entry) => entry.kind === "started" && entry.run !== null)
      .map((started) => {
        const run = started.run as string;
        const end = entries.find((entry) => entry.kind === "ended" && entry.run === run);
        return {
          run: RunId.parse(run),
          startedAt: iso(started.at),
          ...(end === undefined ? {} : { endedAt: iso(end.at), ended: end.text }),
        };
      });
    const current = sessions.findIndex((item) => item.run === open.run);
    const now: PlanningModelSession = {
      ...(sessions[current] ?? { run: open.run, startedAt: iso(open.startedAt) }),
      ...(endedAt === undefined || open.ending === null || open.state !== "ended"
        ? {}
        : { endedAt: iso(endedAt), ended: open.ending.reason }),
    };
    if (current === -1) sessions.push(now);
    else sessions[current] = now;
    const failed = new Set(failedMessages(entries).map((item) => item.id));
    const messages = entries
      .filter((entry) => !failed.has(messageIdOf(entry.subject) ?? ""))
      .filter((entry) => entry.kind === "message" && entry.run !== null)
      .map((entry) => {
        const context = contextOfSubject(entry.subject);
        const id = messageIdOf(entry.subject);
        return {
          ...(id === null ? {} : { id }),
          run: RunId.parse(entry.run),
          text: entry.text,
          outputOffset: entry.outputOffset ?? 0,
          at: iso(entry.at),
          ...(context === undefined ? {} : { context }),
        };
      });
    return { sessions, messages };
  }

  /** The thread's number among the office's open threads, oldest first, or null. */
  #threadPlace(open: Open): { n: number; of: number } | null {
    const numbered = open.handle
      .deferred(() => openThreads(open.handle))
      .toSorted((a, b) => a.startedAt - b.startedAt);
    const place = numbered.findIndex((thread) => thread.session === open.session);
    return place === -1 ? null : { n: place + 1, of: numbered.length };
  }

  /** The thread's question blocks no choice answered, from its record (DIPO-559). */
  #blocksOf(open: Open) {
    return open.handle.deferred(() => openBlocks(readPlanningRecord(open.handle, open.session)));
  }

  /** The planning view of `open`, from its state and the stored usage and signals. */
  #viewOf(open: Open, endedAt?: number): PlanningView {
    const { handle } = open;
    const usage =
      open.state === "starting"
        ? ZERO_TOTALS
        : readUsage(handle, {
            run: open.run,
            agent: open.agent,
            role: ASSISTANT_ROLE,
            tier: "",
            budgetLimit: 0,
          }).run;
    const noOutput = activeSignals(handle, open.run).find((fact) => fact.signal === "no-output");
    const { sessions, messages } = this.#conversationOf(open, endedAt);
    const queued = [
      ...(this.#held.get(open.office) ?? [])
        .filter((item) => item.thread === open.session)
        .map((item) => ({ id: item.id, text: item.text, at: item.at })),
      ...failedMessages(readPlanningRecord(open.handle, open.session)).map((item) => ({
        id: item.id,
        text: item.text,
        at: item.at,
        failed: item.reason,
      })),
    ];
    const thread = this.#threadPlace(open);
    const blocks = this.#blocksOf(open);
    return {
      run: open.run,
      session: open.session,
      ...(thread === null ? {} : { thread }),
      ...(open.state === "starting" ? {} : { agent: open.agent }),
      kind: open.kind,
      goal: open.goal,
      title: threadTitle(open.goal),
      model: open.model,
      effort: open.effort,
      state: open.state,
      // Quiet or stuck only while it works on an answer, never while it waits (DIPO-447).
      ...(open.state === "working"
        ? {
            health: noOutput === undefined ? "busy" : noOutput.stuckAt === null ? "quiet" : "stuck",
          }
        : {}),
      turns: open.turns,
      usage,
      startedAt: iso(open.startedAt),
      ...(open.lastOutputAt === null ? {} : { lastOutputAt: iso(open.lastOutputAt) }),
      ...(open.continued === null ? {} : { continuedAt: iso(open.startedAt) }),
      sessions,
      ...(messages.length === 0 ? {} : { messages }),
      ...(endedAt === undefined ? {} : { endedAt: iso(endedAt) }),
      ...(open.ending === null || open.state !== "ended" ? {} : { ended: open.ending.reason }),
      ...(open.ending?.detail === undefined || open.state !== "ended"
        ? {}
        : { detail: open.ending.detail }),
      // A proposal shows once code asked its tier and milestone and the review ended (0026).
      ...(open.proposals.every((item) => item.stage !== "card")
        ? {}
        : {
            proposals: open.proposals
              .filter((item) => item.stage === "card")
              .map((item) => this.#proposalView(open, item)),
          }),
      ...this.#waitsField(open),
      ...cardsField(open.cards),
      ...(open.refusals.length === 0
        ? {}
        : {
            refusals: open.refusals.map((refusal) => ({
              at: iso(refusal.at),
              problems: [...refusal.problems],
            })),
          }),
      ...(blocks.length === 0
        ? {}
        : { questions: blocks.map(({ id, questions, at }) => ({ id, questions, at })) }),
      ...queuedField(queued),
      files: [...open.files],
      ...this.#chatFields(open, sessions),
    };
  }

  /** The view's `waitsFor`, when the thread waits for something (DIPO-622). */
  #waitsField(open: Open): { waitsFor?: WaitsFor } {
    const waitsFor = this.#waitsFor(open);
    return waitsFor === undefined ? {} : { waitsFor };
  }

  /** What `/model`, `/effort`, `/context` and `/cost` read of the thread (DIPO-547). */
  #chatFields(
    open: Open,
    sessions: readonly PlanningModelSession[],
  ): Pick<PlanningView, "settings" | "defaults" | "choices" | "context" | "threadUsage"> {
    const choices = this.#deps.worker.chatChoices;
    return {
      ...this.#settingsField(open),
      ...this.#defaultsField(open),
      ...(choices === undefined ? {} : { choices }),
      context: this.#contextView(open),
      threadUsage: this.#threadUsage(open, sessions),
    };
  }

  /** The view's `defaults`: the office's chat model and effort now. */
  #defaultsField(open: Open): { defaults?: { model: string; effort: string } } {
    const chat = this.#deps.offices.config(open.office)?.chat;
    return chat === undefined ? {} : { defaults: { model: chat.model, effort: chat.effort } };
  }

  /** What each model session of the thread spent, added up by the model it ran with (`/cost`). */
  #threadUsage(open: Open, sessions: readonly PlanningModelSession[]): ChatModelUsage[] {
    const byModel = new Map<string, UsageTotals>();
    for (const session of sessions) {
      const model =
        open.handle.get<{ model: string }>(
          `select model from runs where office_id = $office_id and run_id = $run`,
          { run: session.run },
        )?.model ?? open.model;
      const usage =
        session.run === open.run && open.state === "starting"
          ? ZERO_TOTALS
          : readUsage(open.handle, {
              run: session.run,
              agent: open.agent,
              role: ASSISTANT_ROLE,
              tier: "",
              budgetLimit: 0,
            }).run;
      const before = byModel.get(model);
      byModel.set(model, before === undefined ? usage : addTotals(before, usage));
    }
    return [...byModel].map(([model, usage]) => ({ model, usage }));
  }

  /** The view's `settings`: what `/model` and `/effort` set for the thread, none when nothing did. */
  #settingsField(open: Open): { settings?: { model?: string; effort?: string } } {
    const own = open.handle.deferred(() =>
      threadSettings(readPlanningRecord(open.handle, open.session)),
    );
    return own.model === undefined && own.effort === undefined ? {} : { settings: { ...own } };
  }

  /**
   * What `/context` shows (DIPO-547): the last `<context>` block as sent, the model session's own
   * token count, and code's estimate of each part's size, a quarter of its characters: the system
   * file and tools' instructions, the facts, and the messages and answers.
   */
  #contextView(open: Open): PlanningView["context"] {
    const entries = open.handle.deferred(() => readPlanningRecord(open.handle, open.session));
    const talk = liveEntries(entries)
      .filter((entry) => entry.kind === "message" || entry.kind === "answer")
      .reduce((sum, entry) => sum + tokensOf(entry.text), 0);
    return {
      ...(open.base === null ? {} : { base: open.base }),
      ...(open.lastBlock === null ? {} : { block: open.lastBlock }),
      ...(open.lastBlockAt === null ? {} : { sentAt: iso(open.lastBlockAt) }),
      ...(open.contextTokens === null ? {} : { tokens: open.contextTokens }),
      window: PLANNING_CONTEXT_WINDOW,
      parts: {
        instructions: tokensOf(ROLE_TEMPLATES.assistant),
        facts: tokensOf(open.lastBlock ?? ""),
        messages: talk,
      },
    };
  }
}

/** Two usage totals added up; the cost is known when either knows it. */
function addTotals(a: UsageTotals, b: UsageTotals): UsageTotals {
  const cost =
    a.estimatedCost === undefined && b.estimatedCost === undefined
      ? {}
      : { estimatedCost: (a.estimatedCost ?? 0) + (b.estimatedCost ?? 0) };
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreateTokens: a.cacheCreateTokens + b.cacheCreateTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    turns: a.turns + b.turns,
    elapsedMs: a.elapsedMs + b.elapsedMs,
    ...cost,
  };
}

/** The place a message's record subject holds (a `ChatContext` as JSON), or none. */
function contextOfSubject(subject: string | null): PlanningMessageView["context"] {
  if (subject === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(subject);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const { room, item } = parsed as { room?: unknown; item?: unknown };
    if (typeof room !== "string" || room === "") return undefined;
    return typeof item === "string" && item !== "" ? { room, item } : { room };
  } catch {
    return undefined;
  }
}

/** The view's `queued`: the messages held for the thread, none while it holds none. */
function queuedField(
  queued: readonly {
    readonly id: string;
    readonly text: string;
    readonly at: number;
    readonly failed?: string;
  }[],
): { queued?: PlanningQueuedMessage[] } {
  return queued.length === 0
    ? {}
    : {
        queued: queued.map((item) => ({
          id: item.id,
          text: item.text,
          at: iso(item.at),
          ...(item.failed === undefined ? {} : { failed: item.failed }),
        })),
      };
}

/** The view's `cards`: the thread's action cards (DIPO-525), none while it has none. */
function cardsField(cards: readonly ChatCardView[]): { cards?: ChatCardView[] } {
  return cards.length === 0 ? {} : { cards: cards.map((card) => ({ ...card })) };
}

/** The office planning file at `commit`; null when the commit has none. */
async function defaultPlanningFile(git: OfficeGit, commit: string): Promise<string | null> {
  return git.run(async (session) => {
    const shown = await session.step(session.repository, [
      "show",
      `${commit}:${PLANNING_PREFERENCES_FILE}`,
    ]);
    return shown.code === 0 ? shown.stdout : null;
  });
}

/** The tip of `<remote>/<base>`, the commit the planning copy holds. */
async function defaultBaseCommit(git: OfficeGit): Promise<string> {
  const { commit } = await git.run((session) => baseCommit(git, session));
  return commit;
}
