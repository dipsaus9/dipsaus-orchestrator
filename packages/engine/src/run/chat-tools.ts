// dipo's tools for the chat (0025): the read tools the chat's box calls through `/mcp`
// (`box/mcp.ts`), each bound to the office, run and thread the box-address registry names.
//
// A write is impossible by construction (0025): a handler gets only a `ReadContext`, an office
// handle on the second, read-only connection of the state database (0007), whose SQLite refuses
// any write, and the read views the rooms use. This module imports no command, no Backlog CLI, no
// process runner, no code host and no git writer: an oxlint rule holds that line
// (`.oxlintrc.json`, proven in `test/lint-boundaries/`).
//
// Every result ends in one `emit`: a first line that says what it is and as of when, text from a
// story or a review fenced as data with its source, cut to `CHAT_RESULT_MAX_CHARS` at a line and
// then scrubbed (`scrubResultText`). A limit or a failed read is a tool error the model reads.
//
// The tools built so far: `story`, `gate`, `desk`, `queue`, `office`, `history`, `settings`, `run`, `run_tail`,
// `background`, `backlog_prs`, `drafts`, `retro`, `why`, `pr`, `ci_log`, `memory`, the four of git, which read git's
// objects through the object reader (`git/objects.ts`), and the two of the code map (`code-map.ts`, 0027). Each wave of 0025 adds its own here and to the adapter's list.

import type {
  BackgroundItem,
  Clock,
  DeskItem,
  StoryKey,
  MemoryView,
  OfficeId,
  OfficeSummary,
} from "@dipsaus-orchestrator/contract";

import type { LiveJournalEntry } from "../records/backlog-pr-reads";
import type { CheckPort } from "../box/check-port";
import type { GatePort } from "../gate-decisions/ref-gate";
import { CHECK_NAMES } from "../box/check-port";
import {
  CHECK_WAIT_MAX_SECONDS,
  ChatChecks,
  type CheckSummary,
  type CheckView,
} from "./chat-checks";
import type { McpCallOutcome, McpToolListing, McpTools } from "../box/mcp";
import type { ProxyOwner } from "../box/model-proxy";
import type { OfficeConfig } from "../config/schema";
import { officeSettings, type Setting } from "../config/settings";
import { isSecretPath, scrubResultText } from "../context/secrets";
import type { OfficeHandle } from "../db/office";
import {
  type GitObjectReader,
  OBJECT_FILE_MAX_BYTES,
  type Resolved,
  type StoryBranches,
} from "../git/objects";
import {
  type BuiltMap,
  CARD_EXPORTS_MAX,
  type Card,
  cardsOf,
  CodeMapCache,
  symbolsOf,
} from "./code-map";
import { openQuestions } from "../run-state/questions";
import { retro, retroLines } from "../records/retro";
import { storedFeedbackOf } from "../records/open-feedback";
import { storyFilesOf } from "../records/verify-records";

import { backlogPrFacts } from "../views/backlog-prs";
import { draftFacts } from "../views/drafts";
import { actionsJobOf, type GithubReads, type HostPr, type PrCheck } from "../platform/host";
import { GITHUB_CALL_TIMEOUT_MS, GithubFailure, GithubLive } from "./chat-github";
import {
  officeRepo,
  repoOfPullUrl,
  storedCiLog,
  storedPrOf,
  storyPrNumber,
  type StoredPr,
} from "./chat-stored-prs";
import { storyHistory } from "../views/history";
import { latestRunOf, runRecord } from "../views/run-record";
import { resolveStoryRef } from "../records/story-keys";
import { memoryRuleLine, memoryWatchLine } from "../views/memory";
import { whyOf } from "../views/why";
import { fixWhyOf } from "../records/fix-waits";

import {
  ageText,
  backgroundLog,
  checkRetroLines,
  CHAT_LIST_MAX,
  deskItemLine,
  officeFacts,
  queueFacts,
  runTailFacts,
  storyFactsOf,
} from "./chat-facts";

/** The most characters of one result, counted before the scrub (0025). */
export const CHAT_RESULT_MAX_CHARS = 8000;
/** The most calls of one session in a minute (0025). */
export const CHAT_CALLS_PER_MINUTE = 30;
/** The most calls of one answer-turn of the session (0025). */
export const CHAT_CALLS_PER_TURN = 12;
/** The most calls of one session that run at once (0025). */
export const CHAT_CALLS_IN_FLIGHT = 2;
/** How long one call may take before it returns `timed out` (0025). */
export const CHAT_CALL_TIMEOUT_MS = 5000;
/** The window `CHAT_CALLS_PER_MINUTE` counts over. */
const MINUTE_MS = 60_000;
/** The findings of a story's latest run the `story` tool shows, newest last. */
export const CHAT_STORY_FINDINGS = 3;

/** What a handler reads through: nothing that writes (0025). */
export interface ReadContext {
  /** The office's handle on the read-only connection; a write through it fails in SQLite. */
  readonly office: OfficeHandle;
  /** When the call is answered, for the result's first line. */
  readonly now: number;
  /** The desk of the office now, as `office.desk` returns it; absent where the engine gives none. */
  readonly desk?: (office: OfficeHandle, now: number) => readonly DeskItem[];
  /** The office's summary now, as the Offices view derives it; absent where the engine gives none. */
  readonly summary?: () => OfficeSummary | undefined;
  /** GitHub's four read calls for this call, behind the cache and the limiter; absent without `gh`. */
  readonly github?: GithubReads;
  /** The office's git objects (0025): a read, never a worktree; absent where the office has no git. */
  readonly git?: GitObjectReader;
  /** The daemon's version, for the `office` tool; absent where the engine gives none. */
  readonly version?: string;
  /**
   * The lane's journal entries that wait or failed, of `key` when given; the journal is read only
   * inside `backlog/` (0010), so the composition root gives the reader. Absent where the engine
   * gives none.
   */
  readonly journal?: (office: OfficeHandle, key?: StoryKey) => readonly LiveJournalEntry[];
  /**
   * The background items now, from the office's own handle: the board lives in memory there, so
   * the read-only connection cannot see it; absent where the engine gives none.
   */
  readonly background?: (now: number) => readonly BackgroundItem[] | undefined;
  /** The code map of the base commit, built once for each base sha (0027); absent where the office has no git. */
  readonly codeMap?: () => Promise<BuiltMap | null>;
  /** The chat's memory now: the rules of the base copy and the watch list (0028); absent where the engine gives none. */
  readonly memory?: () => MemoryView | undefined;
  /** The check box (0025): one test file or the verify at a resolved ref; absent where the engine gives none. */
  readonly check?: CheckPort;
  /** The book of the chat's checks and the thread asking (0025); absent where the engine gives none. */
  readonly checks?: ChatChecks;
  /** The Ready gate at a ref, evaluated and never stored (0025); absent where the office has no git or configuration. */
  readonly gate?: GatePort;
  /** The office's effective configuration now (0025), for the `settings` tool; absent where it has none. */
  readonly config?: () => OfficeConfig | undefined;
  readonly officeId?: string;
  readonly thread?: string;
}

/** A handler's answer before `emit`: its first line and its other lines. */
export interface ToolText {
  readonly first: string;
  readonly lines: readonly string[];
  /** Which end a cut keeps: the head of a list (the default), or the tail of a log. */
  readonly keep?: "head" | "tail";
}

/** One property of a tool's strict input: a string that matches `pattern`. */
interface StringInput {
  readonly type: "string";
  readonly pattern: string;
  readonly description: string;
}

/** A whole number from `minimum` to `maximum`; a handler reads it as its decimal string. */
interface IntegerInput {
  readonly type: "integer";
  readonly minimum: number;
  readonly maximum: number;
  readonly description: string;
}

/** A boolean; a handler reads it as `"true"` or `"false"`. */
interface BooleanInput {
  readonly type: "boolean";
  readonly description: string;
}

type InputProperty = StringInput | IntegerInput | BooleanInput;

/** One of dipo's tools: its listing, its strict input and its handler. */
export interface ChatTool {
  readonly name: string;
  /** At most 200 characters (0025). */
  readonly description: string;
  readonly properties: Readonly<Record<string, InputProperty>>;
  readonly required: readonly string[];
  /** How long a call may take; `CHAT_CALL_TIMEOUT_MS` unless the tool reads GitHub. */
  readonly timeoutMs?: number;
  readonly run: (
    context: ReadContext,
    input: Readonly<Record<string, string>>,
  ) => ToolText | Promise<ToolText>;
}

/** Pure: when a result is as of, for its first line. */
export const asOf = (now: number): string => `as of ${new Date(now).toISOString()}`;

/**
 * Pure: `text` quoted as data from `source` (0025): in a fence longer than any run of backticks in
 * it, so the text cannot close the fence, with the source named on the line before.
 */
export function fenced(source: string, text: string): string[] {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return [`data from ${source}, quoted:`, fence, ...text.split("\n"), fence];
}

/** Pure: a path as a result lists it; one `isSecretPath` names is marked, never shown (0025). */
export const pathLine = (path: string): string =>
  isSecretPath(path) ? `- ${path} (secret path: content not shown)` : `- ${path}`;

/** The line that says how many lines a cut left out. */
const cutMarker = (n: number): string => `[cut: ${n} more lines]`;

/** The fence a line opens or closes, or null. */
const fenceOf = (line: string): string | null => /^`{3,}$/.exec(line)?.[0] ?? null;

/** Pure: `lines` kept from one end until `budget` characters, with what is left out. */
function within(lines: readonly string[], budget: number, keep: "head" | "tail"): string[] {
  const ordered = keep === "head" ? lines : lines.toReversed();
  const kept: string[] = [];
  let used = 0;
  for (const line of ordered) {
    if (used + line.length + 1 > budget) break;
    kept.push(line);
    used += line.length + 1;
  }
  return keep === "head" ? kept : kept.toReversed();
}

/**
 * Pure: `text` cut to `CHAT_RESULT_MAX_CHARS` at a line (0025): the first line always stays, a list
 * keeps its head and a log its tail, with `[cut: N more lines]` where lines were left out, and a
 * fence the cut opened is closed again.
 */
export function cutResult(text: ToolText): string {
  const whole = [text.first, ...text.lines].join("\n");
  if (whole.length <= CHAT_RESULT_MAX_CHARS) return whole;
  const keep = text.keep ?? "head";
  // Room for the first line, the marker and a closing fence.
  const budget =
    CHAT_RESULT_MAX_CHARS - text.first.length - cutMarker(text.lines.length).length - 16;
  let kept = within(text.lines, Math.max(0, budget), keep);
  if (kept.length === 0 && text.lines.length > 0) {
    // One line longer than the result: its own characters are cut.
    const line = (keep === "head" ? text.lines[0] : text.lines.at(-1)) ?? "";
    kept = [keep === "head" ? line.slice(0, budget) : line.slice(-budget)];
  }
  let open: string | null = null;
  for (const line of keep === "head" ? kept : []) {
    const fence = fenceOf(line);
    if (fence !== null) open = open === fence ? null : (open ?? fence);
  }
  const left = text.lines.length - kept.length;
  const body =
    keep === "head"
      ? [...kept, ...(open === null ? [] : [open]), cutMarker(left)]
      : [cutMarker(left), ...kept];
  return [text.first, ...body].join("\n");
}

const listOrNone = (lines: readonly string[]): string[] =>
  lines.length === 0 ? ["none"] : [...lines];

/** A result that left `emit`, with the kinds of secret its scrub found. */
export interface Emitted {
  readonly text: string;
  readonly kinds: readonly string[];
}

/** The one end of every handler (0025): cut, then scrub. */
export function emit(text: ToolText): Emitted {
  const scrubbed = scrubResultText(cutResult(text));
  return { text: scrubbed.text, kinds: scrubbed.kinds };
}

/** The pattern of a story id in a tool input: the contract's `StoryId`, as a JSON schema names it. */
const STORY_PATTERN = "^[A-Za-z][A-Za-z0-9]*-[0-9]+(\\.[0-9]+)*$";

/** The `story` tool (0025): one story's facts, as the Story room's. */
export const STORY_TOOL: ChatTool = {
  name: "story",
  description:
    "One story of this office as dipo holds it: state, tier, the Ready gate's last result, its chain, its park, its PR, review rounds and the latest findings.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
  },
  required: ["story"],
  run: (context, input) => {
    const story = input["story"] ?? "";
    const first = `story ${story} ${asOf(context.now)}`;
    const facts = storyFactsOf(context.office, story);
    if (facts === null) return { first, lines: ["no such story in this office"] };
    const findings =
      facts.latestRun === null
        ? []
        : storedFeedbackOf(context.office, facts.latestRun).slice(-CHAT_STORY_FINDINGS);
    return {
      first,
      lines: [
        ...fenced(`the title of ${facts.view.story} in the backlog`, facts.view.title),
        ...facts.lines,
        "files the story's runs recorded:",
        ...listOrNone(storyFilesOf(context.office, facts.view.key).map(pathLine)),
        `latest findings: ${findings.length === 0 ? "none" : findings.length}`,
        ...findings.flatMap((item) =>
          fenced(`a ${item.source} finding of run ${facts.latestRun}`, item.text),
        ),
      ],
    };
  },
};

/** The `desk` tool (0025): the desk's items as the Desk room shows them, cut with their count. */
export const DESK_TOOL: ChatTool = {
  name: "desk",
  description:
    "What waits on the maintainer now, as the Desk shows it: each item with its reason, the stories it blocks and the actions it offers.",
  properties: {},
  required: [],
  run: (context) => {
    const items = context.desk?.(context.office, context.now);
    const first = `desk ${asOf(context.now)}`;
    if (items === undefined) return { first, lines: ["the desk cannot be read now"] };
    const lines = items.slice(0, CHAT_LIST_MAX).map(deskItemLine);
    const left = items.length - lines.length;
    return {
      first,
      lines: [
        `items: ${items.length}`,
        ...(lines.length === 0
          ? ["Nothing waits on the maintainer."]
          : fenced("the desk's items, with text from stories and runs", lines.join("\n"))),
        ...(left > 0 ? [`[cut: ${left} more items]`] : []),
      ],
    };
  },
};

/** The `queue` tool (0025): the Queue room's lists, cut with their counts. */
export const QUEUE_TOOL: ChatTool = {
  name: "queue",
  description:
    "The queue as the Queue room shows it: the Ready and waiting stories with their counts and chains, and the files of the stories that run.",
  properties: {},
  required: [],
  run: (context) => ({
    first: `queue ${asOf(context.now)}`,
    lines: fenced(
      "story titles in the queue",
      queueFacts(context.office, { room: "queue" }).join("\n"),
    ),
  }),
};

/** The `office` tool (0025): the office's health from the same counts the Offices view shows. */
export const OFFICE_TOOL: ChatTool = {
  name: "office",
  description:
    "The office's health: slots used and free, parked and Ready stories, what waits on the maintainer, running sessions with their age (a filing review too), open questions and the last activity.",
  properties: {},
  required: [],
  run: (context) => ({
    first: `office ${asOf(context.now)}`,
    lines: officeFacts(context.office, context.summary?.(), {
      now: context.now,
      ...(context.version === undefined ? {} : { version: context.version }),
      ...(context.checks === undefined
        ? {}
        : { checks: context.checks.summaries(context.officeId ?? "") }),
    }),
  }),
};

/** The largest PR number a `number` input takes. */
const PR_NUMBER_MAX = 100_000_000;
/** The most lines of a job's log `ci_log` shows, and its default (0025). */
export const CHAT_LOG_LINES = 60;
/** The pattern of a check's name in `ci_log`: no `/` or `:`, so no URL or path fits. */
const CHECK_PATTERN = "^[A-Za-z0-9][A-Za-z0-9 ._(),+-]{0,99}$";
/** The longest line of a log `ci_log` keeps; a longer one is cut at its end. */
const LOG_LINE_MAX = 400;

const GITHUB_UNAVAILABLE = "github: not available here";

/** Pure: how long ago `at` was, as `4m`, `2h` or `3d`. */
export function ageOf(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 90) return `${seconds}s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)}m`;
  if (seconds < 129_600) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86_400)}d`;
}

/** Pure: the stored view's time, as `as of T (age ago)`. */
const storedAt = (at: number, now: number): string =>
  `as of ${new Date(at).toISOString()} (${ageOf(at, now)} ago)`;

/** The line a failed live read shows, with the stored view named when one follows. */
function failedLine(error: unknown, stored: { readonly at: number } | null, now: number): string {
  const line = error instanceof GithubFailure ? error.line : "github: the read failed";
  return stored === null ? line : `${line}; stored view ${storedAt(stored.at, now)} follows`;
}

/** Pure: failing checks first, then cancelled ones. */
const checkRank = (check: PrCheck): number =>
  check.bucket === "fail" ? 0 : check.bucket === "cancel" ? 1 : 2;

/** Pure: a PR's checks, the failing ones first, quoted as data. */
function checkLines(checks: readonly PrCheck[]): string[] {
  const sorted = checks.toSorted((a, b) => checkRank(a) - checkRank(b));
  const body = sorted.map(
    (check) =>
      `${check.bucket} ${check.name}${check.workflow === "" ? "" : ` (workflow ${check.workflow})`}${check.link === "" ? "" : ` ${check.link}`}`,
  );
  return [
    `checks: ${checks.length}`,
    ...(body.length === 0
      ? []
      : fenced("the checks of the PR, names from GitHub", body.join("\n"))),
  ];
}

/** Pure: the live view of a PR from GitHub's answer. */
function liveLines(pr: HostPr, checks: readonly PrCheck[]): string[] {
  return [
    `live from GitHub: ${pr.state}, base ${pr.base}, head ${pr.head} at ${pr.headSha.slice(0, 12)}`,
    ...(pr.mergeable === undefined ? [] : [`merge state: ${pr.mergeable}`]),
    ...(pr.autoMerge === undefined ? [] : [`auto-merge: ${pr.autoMerge ? "on" : "off"}`]),
    ...fenced(`the title of PR #${pr.number}, from GitHub`, pr.title),
    ...checkLines(checks),
  ];
}

/** Pure: the stored view of a PR with its age. */
function storedLines(stored: StoredPr, now: number): string[] {
  return [
    `stored view ${storedAt(stored.at, now)}`,
    ...stored.lines,
    ...fenced(`the title of PR #${stored.number}, as dipo stored it`, stored.title),
  ];
}

/** The repository of the PR: the stored PR's own, else the office's newest PR's. */
const repoFor = (office: OfficeHandle, stored: StoredPr | null): string | null =>
  (stored === null ? null : repoOfPullUrl(stored.url)) ?? officeRepo(office);

/** The `pr` tool (0025): a PR and its checks, from what dipo stored, or live with `fresh`. */
export const PR_TOOL: ChatTool = {
  name: "pr",
  description:
    "A pull request of this office: title, state, head and its checks, failing first. From what dipo stored, with its age; with fresh true, live from GitHub.",
  properties: {
    number: {
      type: "integer",
      minimum: 1,
      maximum: PR_NUMBER_MAX,
      description: "The pull request's number.",
    },
    fresh: { type: "boolean", description: "Read GitHub now instead of dipo's stored view." },
  },
  required: ["number"],
  timeoutMs: GITHUB_CALL_TIMEOUT_MS,
  run: async (context, input) => {
    const number = Number(input["number"]);
    const first = `pr #${number} ${asOf(context.now)}`;
    const stored = storedPrOf(context.office, number);
    const storedView =
      stored === null
        ? ["no stored view: dipo kept nothing of this PR"]
        : storedLines(stored, context.now);
    if (input["fresh"] !== "true") {
      return { first, lines: [...storedView, "ask with fresh: true to read GitHub now"] };
    }
    const repo = repoFor(context.office, stored);
    if (context.github === undefined || repo === null) {
      const why = context.github === undefined ? GITHUB_UNAVAILABLE : "github: no repository known";
      return { first, lines: [why, ...storedView] };
    }
    try {
      const [pr, checks] = await Promise.all([
        context.github.viewPr(repo, number),
        context.github.prChecks(repo, number),
      ]);
      return { first, lines: [...liveLines(pr, checks), ...(stored === null ? [] : storedView)] };
    } catch (error) {
      return { first, lines: [failedLine(error, stored, context.now), ...storedView] };
    }
  },
};

/** Pure: why a check has no log to read, or null when its log can be read. */
export function noLogReason(check: PrCheck, repo: string): string | null {
  if (check.bucket === "pending") return "no log: the job is still running";
  if (check.bucket === "cancel") return "no log: the check was cancelled before a step failed";
  if (check.bucket === "skipping") return "no log: the check was skipped";
  if (check.bucket === "pass") return "no log: the check passed";
  if (actionsJobOf(repo, check.link) === null)
    return "no log: the link is not a GitHub Actions job";
  return null;
}

/** Pure: the last `count` lines of `log`, each cut at `LOG_LINE_MAX`, from the front until it fits. */
export function logTail(log: string, count: number): string[] {
  const lines = log
    .split("\n")
    .map((line) => (line.length > LOG_LINE_MAX ? `${line.slice(0, LOG_LINE_MAX)}…` : line))
    .slice(-count);
  const room = CHAT_RESULT_MAX_CHARS - 1500;
  let used = 0;
  let from = lines.length;
  while (from > 0 && used + (lines[from - 1]?.length ?? 0) + 1 <= room) {
    from -= 1;
    used += (lines[from]?.length ?? 0) + 1;
  }
  return lines.slice(from);
}

/** The check `ci_log` reads: the one named, else the first failing, or why there is none. */
function chosenCheck(checks: readonly PrCheck[], name: string | undefined): PrCheck | string {
  if (name !== undefined) {
    return checks.find((check) => check.name === name) ?? `no check of this PR is named ${name}`;
  }
  return (
    checks.find((check) => check.bucket === "fail") ??
    checks.find((check) => check.bucket === "cancel") ??
    "no check of this PR failed or was cancelled"
  );
}

/** The live part of `ci_log`: the check, then its failed-step log or the reason there is none. */
async function liveLog(
  github: GithubReads,
  repo: string,
  number: number,
  name: string | undefined,
  count: number,
): Promise<string[]> {
  const checks = await github.prChecks(repo, number);
  const check = chosenCheck(checks, name);
  if (typeof check === "string") return [check];
  const shown = `check ${check.name}, ${check.bucket}${check.link === "" ? "" : `, ${check.link}`}`;
  const reason = noLogReason(check, repo);
  if (reason !== null) return [shown, reason];
  try {
    const log = await github.failedJobLog(repo, check.link);
    if (log === null) return [shown, "no log: the link is not a GitHub Actions job"];
    if (log.trim() === "") return [shown, "no log: GitHub has no log for it (expired or not kept)"];
    return [
      shown,
      ...fenced(`the failed-step log of ${check.name}, last lines`, logTail(log, count).join("\n")),
    ];
  } catch (error) {
    if (error instanceof GithubFailure && error.line === "github: not found") {
      return [shown, "no log: GitHub has no log for it (expired or not kept)"];
    }
    throw error;
  }
}

/** The `ci_log` tool (0025): the failing step's log tail of one job, stored, or live with `fresh`. */
export const CI_LOG_TOOL: ChatTool = {
  name: "ci_log",
  description:
    "The failed-step log tail of one CI job of a pull request, by number or story: from the log dipo stored, or with fresh true, live from GitHub. A job with no log says why.",
  properties: {
    number: {
      type: "integer",
      minimum: 1,
      maximum: PR_NUMBER_MAX,
      description: "The pull request's number.",
    },
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
    check: {
      type: "string",
      pattern: CHECK_PATTERN,
      description: "A check's name; the first failing one by default.",
    },
    lines: {
      type: "integer",
      minimum: 1,
      maximum: CHAT_LOG_LINES,
      description: `How many last lines of the log, up to ${CHAT_LOG_LINES}.`,
    },
    fresh: { type: "boolean", description: "Read GitHub now instead of dipo's stored log." },
  },
  required: [],
  timeoutMs: GITHUB_CALL_TIMEOUT_MS,
  run: async (context, input) => {
    const first = `ci_log ${asOf(context.now)}`;
    const given = input["number"] !== undefined;
    if (given === (input["story"] !== undefined)) {
      return { first, lines: ["give either a number or a story, not both and not neither"] };
    }
    const number = given
      ? Number(input["number"])
      : storyPrNumber(context.office, input["story"] ?? "");
    if (number === null) return { first, lines: ["no PR is stored for that story"] };
    const stored = storedPrOf(context.office, number);
    const name = input["check"];
    const log = stored?.run == null ? null : storedCiLog(context.office, stored.run, name);
    const storedView =
      log === null
        ? ["no stored log of this PR's run"]
        : [
            `stored log ${storedAt(log.at, context.now)}`,
            ...fenced("the stored CI item of the run", log.text),
          ];
    if (input["fresh"] !== "true") {
      return {
        first,
        lines: [`PR #${number}`, ...storedView, "ask with fresh: true to read GitHub now"],
      };
    }
    const repo = repoFor(context.office, stored);
    if (context.github === undefined || repo === null) {
      const why = context.github === undefined ? GITHUB_UNAVAILABLE : "github: no repository known";
      return { first, lines: [why, ...storedView] };
    }
    try {
      const count = Number(input["lines"] ?? CHAT_LOG_LINES);
      const live = await liveLog(context.github, repo, number, name, count);
      return { first, lines: [`PR #${number}, live from GitHub`, ...live] };
    } catch (error) {
      return { first, lines: [failedLine(error, log, context.now), ...storedView] };
    }
  },
};

// The git tools (0025, DIPO-588): the repository as the engine has it now, read from
// git's objects through `context.git`. A ref is resolved to one sha first, and only that sha
// reaches git; a path is checked before it does.

/** The pattern of a `ref` input: `main`, `story:<id>`, a branch of the remote or a 40-hex sha. No
 * option, range, pattern, `HEAD`, `@{`, space or chained command can match. */
export const REF_PATTERN =
  "^(?!(.*/)?HEAD$)(?!.*\\.\\.)(?!.*//)(main|story:[A-Za-z][A-Za-z0-9]*-[0-9]+(\\.[0-9]+)*|[0-9a-f]{40}|[A-Za-z0-9][A-Za-z0-9._/-]{0,199})$";
/** The pattern of a `path` input: repository-relative, at most 300 characters, no `..` segment, no
 * leading `-`, `/` or `:`, no NUL, newline or carriage return. */
export const PATH_PATTERN = "^(?![-/:])(?!(.*/)?\\.\\.(/|$))[^\\u0000\\n\\r]{1,300}$";

/** The most files a `git_diff` lists, and the characters of diff text it shows (0025). */
export const CHAT_DIFF_FILES = 40;
export const CHAT_DIFF_CHARS = 6000;
/** The `lines` of `git_log` and `git_show` (0025). */
const LOG_LINES_MAX = 60;
const LOG_LINES_DEFAULT = 30;
const SHOW_LINES_MAX = 200;

const REF_INPUT: StringInput = {
  type: "string",
  pattern: REF_PATTERN,
  description:
    "main, story:<id>, the name of a branch of the remote, or the 40-hex sha of a commit in one of those branches.",
};
const PATH_INPUT: StringInput = {
  type: "string",
  pattern: PATH_PATTERN,
  description: "A path in the repository, relative to its root.",
};

/** Pure: why `path` is no path of the repository the tools read, or null. */
export function pathProblem(path: string): string | null {
  return new RegExp(PATH_PATTERN).test(path) ? null : "refused: path";
}

/** The story branches the runs of the office recorded, newest run first. */
export function storyBranchesOf(office: OfficeHandle): StoryBranches {
  const rows = office.all<{ story_id: string; branch: string }>(
    `select story_id, branch from runs
      where office_id = $office_id and kind = 'story' and branch is not null
      order by started_at desc, rowid desc`,
  );
  return {
    of: (story) => rows.find((row) => row.story_id === story)?.branch ?? null,
    all: () => [...new Set(rows.map((row) => row.branch))],
  };
}

/** The first line of a git result: what it is, as of the engine's last fetch, and now. */
function gitFirst(label: string, context: ReadContext): string {
  const at = context.git?.fetchedAt() ?? null;
  const fetched =
    at === null
      ? "the engine has not fetched since it started"
      : `as of the engine's last fetch at ${new Date(at).toISOString()}`;
  return `${label}, ${fetched} (${asOf(context.now)})`;
}

const NO_GIT = ["the repository cannot be read now"];

/** `resolve` for the tool's `ref` input. */
const resolved = (context: ReadContext, ref: string): Promise<Resolved> | Resolved =>
  context.git === undefined
    ? { ok: false, reason: NO_GIT[0] ?? "" }
    : context.git.resolve(ref, storyBranchesOf(context.office));

const shortSha = (sha: string): string => sha.slice(0, 8);
const dateOf = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 10);
/** The number of a squash-merged PR in a subject, `... (#875)`. */
const prOf = (subject: string): string => /\(#(\d+)\)\s*$/.exec(subject)?.[1] ?? "";

/** The `git_refs` tool (0025): the base, the story branches and the remote's other branches. */
export const GIT_REFS_TOOL: ChatTool = {
  name: "git_refs",
  description:
    "The repository's branches as the engine last fetched them: the base, each story branch and the other branches of the remote, each with its tip, subject, age and distance from the base.",
  properties: {},
  required: [],
  run: async (context) => {
    const first = gitFirst("git_refs", context);
    const git = context.git;
    if (git === undefined) return { first, lines: NO_GIT };
    const base = await git.base();
    const branches = await git.branches();
    const stories = storyBranchesOf(context.office);
    const rows: { name: string; sha: string; time: number; subject: string }[] = [];
    const seen = new Set<string>();
    if (base !== null) {
      const tip = branches.find((branch) => branch.name === base.name);
      rows.push({ name: `main (${base.name})`, sha: base.sha, time: tip?.time ?? 0, subject: "" });
      seen.add(base.name);
    }
    for (const branch of stories.all()) {
      const sha = await git.tipOf(branch);
      if (sha !== null) rows.push({ name: `story branch ${branch}`, sha, time: 0, subject: "" });
      seen.add(branch);
    }
    for (const branch of branches.toSorted((a, b) => b.time - a.time)) {
      if (!seen.has(branch.name)) rows.push(branch);
    }
    const shown = rows.slice(0, CHAT_LIST_MAX);
    const lines: string[] = [];
    for (const row of shown) {
      const subject = (await git.log(row.sha, undefined, 1))[0];
      const time = subject?.time ?? row.time;
      const away =
        base === null || row.sha === base.sha
          ? ""
          : `, ahead ${await git.count(base.sha, row.sha, 1000)} behind ${await git.count(row.sha, base.sha, 1000)} of main`;
      lines.push(
        `- ${row.name}: ${shortSha(row.sha)}, ${ageText(context.now - time * 1000)} old${away}, ${JSON.stringify(subject?.subject ?? row.subject)}`,
      );
    }
    return {
      first,
      lines: [
        `branches: ${rows.length}`,
        ...(lines.length === 0
          ? ["no branch is known"]
          : fenced("branch names and subjects from the repository", lines.join("\n"))),
        ...(rows.length > shown.length
          ? [`[cut: ${rows.length - shown.length} more branches]`]
          : []),
      ],
    };
  },
};

/** The `git_log` tool (0025): one line per commit of a ref, newest first. */
export const GIT_LOG_TOOL: ChatTool = {
  name: "git_log",
  description:
    "The commits of a ref, newest first: short sha, date, author, subject and the PR number of a squash title. A path limits it to the commits that touched it.",
  properties: {
    ref: REF_INPUT,
    path: PATH_INPUT,
    lines: {
      type: "integer",
      minimum: 1,
      maximum: LOG_LINES_MAX,
      description: "How many commits, up to 60; 30 when absent.",
    },
  },
  required: ["ref"],
  run: async (context, input) => {
    const ref = input["ref"] ?? "";
    const first = gitFirst(`git_log ${ref}`, context);
    const path = input["path"];
    if (path !== undefined && pathProblem(path) !== null)
      return { first, lines: ["refused: path"] };
    const at = await resolved(context, ref);
    if (!at.ok || context.git === undefined)
      return { first, lines: [at.ok ? (NO_GIT[0] ?? "") : at.reason] };
    const commits = await context.git.log(
      at.sha,
      path,
      Number(input["lines"] ?? LOG_LINES_DEFAULT),
    );
    return {
      first,
      lines: [
        `${ref} is ${shortSha(at.sha)}${path === undefined ? "" : `; commits that touched ${path}`}`,
        ...(commits.length === 0
          ? ["no commit"]
          : fenced(
              `the log of ${ref}`,
              commits
                .map((commit) => {
                  const pr = prOf(commit.subject);
                  return `${shortSha(commit.sha)} ${dateOf(commit.time)} ${commit.author}: ${commit.subject}${pr === "" ? "" : ` (PR #${pr})`}`;
                })
                .join("\n"),
            )),
      ],
    };
  },
};

/** The `history` tool (0025): a story's runs, parks, gate decisions and review rounds in time order. */
export const HISTORY_TOOL: ChatTool = {
  name: "history",
  description:
    "One story's history in time order: runs and how each ended, setup stops and runs without the package cache with the reason, parks and resumes with notes, Ready gate decisions, review rounds.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
  },
  required: ["story"],
  run: (context, input) => {
    const story = input["story"] ?? "";
    const first = `history of ${story} ${asOf(context.now)}`;
    const history = storyHistory(context.office, story);
    if (history === null) return { first, lines: ["no such story in this office"] };
    return {
      first,
      lines: [
        `events: ${history.total}`,
        ...(history.lines.length === 0
          ? ["none"]
          : fenced(
              `the history of ${history.story}, with notes and details from workers and the maintainer`,
              history.lines.join("\n"),
            )),
      ],
    };
  },
};

/** The most characters of one setting's value in the list. */
const SETTING_VALUE_MAX = 200;
/** The most characters of one setting's description in the list of every setting. */
const SETTING_BRIEF_MAX = 90;

/** Pure: `text` cut at its first sentence, and at `max` characters. */
function brief(text: string, max: number): string {
  const sentence = text.split(/(?<=\.)\s/)[0] ?? text;
  return sentence.length > max ? `${sentence.slice(0, max - 3)}...` : sentence;
}

/** Pure: one setting as a line of the list. */
function settingLine(setting: Setting, full: boolean): string {
  const raw = JSON.stringify(setting.value) ?? "unset";
  const value = raw.length > SETTING_VALUE_MAX ? `${raw.slice(0, SETTING_VALUE_MAX - 3)}...` : raw;
  const described = setting.description === "" ? "no description" : setting.description;
  const why = full ? described : brief(described, SETTING_BRIEF_MAX);
  return `${setting.key} = ${value} | ${why} | changed in: ${setting.changedIn}`;
}

/**
 * The `settings` tool (0025, DIPO-631): the office's settings, built from the configuration
 * schemas. It only reads; a setting is changed by the maintainer where each line says, and a
 * change of `.dipo/office.yaml` goes through a story.
 */
export const SETTINGS_TOOL: ChatTool = {
  name: "settings",
  description:
    "The office's settings: each key with its value, what it is for and where it is changed (palette entry, office.local.yaml, or office.yaml by a story). key narrows to a key or section.",
  properties: {
    key: {
      type: "string",
      pattern: "^[A-Za-z][A-Za-z0-9_.]{0,59}$",
      description:
        "A key or a section, such as privacy or caps.parallelRuns; with it each description is whole.",
    },
  },
  required: [],
  run: (context, input) => {
    const key = input["key"];
    const first = `settings${key === undefined ? "" : ` of ${key}`} ${asOf(context.now)}`;
    const config = context.config?.();
    if (config === undefined) return { first, lines: ["the office has no valid configuration"] };
    const all = officeSettings(config);
    const shown =
      key === undefined
        ? all
        : all.filter((setting) => setting.key === key || setting.key.startsWith(`${key}.`));
    if (shown.length === 0) return { first, lines: [`no setting named ${key}`] };
    return {
      first,
      lines: [
        `settings: ${shown.length} of ${all.length}`,
        "The chat never changes a setting: name where it is changed, and for .dipo/office.yaml propose a story.",
        ...fenced(
          "the office's settings; values from .dipo/office.yaml and .dipo/office.local.yaml",
          shown.map((setting) => settingLine(setting, key !== undefined)).join("\n"),
        ),
      ],
    };
  },
};

/** The text a file shows: lines `from` to `from + lines - 1`, with the count of the file's lines. */
function fileWindow(text: string, from: number, lines: number): { shown: string; total: number } {
  const all = text.split("\n");
  if (all.at(-1) === "") all.pop();
  return { shown: all.slice(from - 1, from - 1 + lines).join("\n"), total: all.length };
}

/** The `git_show` tool (0025): a file at a ref, a directory, or a commit's message and files. */
export const GIT_SHOW_TOOL: ChatTool = {
  name: "git_show",
  description:
    "A file of the repository at a ref, read from git's objects; a directory lists its entries; without a path, the ref's commit message and changed files.",
  properties: {
    ref: REF_INPUT,
    path: PATH_INPUT,
    from: {
      type: "integer",
      minimum: 1,
      maximum: 1_000_000,
      description: "The first line to show; 1 when absent.",
    },
    lines: {
      type: "integer",
      minimum: 1,
      maximum: SHOW_LINES_MAX,
      description: "How many lines, up to 200; 200 when absent.",
    },
  },
  required: ["ref"],
  run: async (context, input) => {
    const ref = input["ref"] ?? "";
    const first = gitFirst(`git_show ${ref}`, context);
    const path = input["path"];
    if (path !== undefined && pathProblem(path) !== null)
      return { first, lines: ["refused: path"] };
    const at = await resolved(context, ref);
    const git = context.git;
    if (!at.ok || git === undefined)
      return { first, lines: [at.ok ? (NO_GIT[0] ?? "") : at.reason] };
    const lines =
      path === undefined
        ? await showCommit(git, at.sha, ref)
        : await showPath(git, at.sha, ref, path, {
            from: Number(input["from"] ?? 1),
            lines: Number(input["lines"] ?? SHOW_LINES_MAX),
          });
    return { first, lines };
  },
};

/** The lines of `git_show` without a path: a commit's message and changed files. */
async function showCommit(git: GitObjectReader, sha: string, ref: string): Promise<string[]> {
  const commit = await git.commit(sha);
  if (commit === null) return ["no such commit in this office"];
  return [
    `${ref} is ${shortSha(sha)}, ${dateOf(commit.line.time)}, ${commit.line.author}`,
    ...fenced(`the message of commit ${shortSha(sha)}`, commit.message),
    `changed files: ${commit.changes.length}`,
    ...commit.changes
      .slice(0, CHAT_DIFF_FILES)
      .map((change) => `${pathLine(change.path)} (${change.status})`),
    ...(commit.changes.length > CHAT_DIFF_FILES
      ? [`[cut: ${commit.changes.length - CHAT_DIFF_FILES} more files]`]
      : []),
  ];
}

/**
 * The lines of `git_show` of a path: a secret path is listed and never read; a link, a submodule,
 * a directory, a large or a binary file is one line or a list; any other file is a window of it.
 */
async function showPath(
  git: GitObjectReader,
  sha: string,
  ref: string,
  path: string,
  window: { readonly from: number; readonly lines: number },
): Promise<string[]> {
  if (isSecretPath(path)) return [pathLine(path)];
  const missing = [`no such path in this office at ${ref}: ${path}`];
  const entry = await git.entry(sha, path);
  if (entry === null) return missing;
  if (entry.type === "commit") return [`- ${path} is a submodule (not read)`];
  if (entry.type === "tree") {
    const entries = (await git.list(sha, path)) ?? [];
    return [
      `${path} is a directory of ${entries.length} entries`,
      ...entries
        .slice(0, CHAT_LIST_MAX * 4)
        .map(
          (child) =>
            `${pathLine(`${path}/${child.name}`)}${child.type === "tree" ? " (directory)" : ""}`,
        ),
    ];
  }
  if (entry.mode === "120000") {
    const target = ((await git.blob(sha, path)) ?? "").slice(0, 300);
    return [`- ${path} is a symbolic link to ${JSON.stringify(target)} (not followed)`];
  }
  const size = await git.size(sha, path);
  if (size === null) return missing;
  if (size > OBJECT_FILE_MAX_BYTES)
    return [`- ${path} is a file of ${size} bytes: too large to show`];
  const text = (await git.blob(sha, path)) ?? "";
  if (text.slice(0, 8000).includes("\u0000"))
    return [`- ${path} is a binary file of ${size} bytes`];
  const shown = fileWindow(text, window.from, window.lines);
  const last = Math.min(shown.total, window.from - 1 + window.lines);
  return [
    `${path} at ${ref} (${shortSha(sha)}): lines ${window.from} to ${Math.max(window.from - 1, last)} of ${shown.total}`,
    ...fenced(`the file ${path} at ${ref}`, shown.shown),
  ];
}

/** The `git_diff` tool (0025): the changed files between two refs, then each file's diff. */
export const GIT_DIFF_TOOL: ChatTool = {
  name: "git_diff",
  description:
    "What changed from one ref to another: the changed files with their status and counts (at most 40), then the diff of each, within the size. A secret path is listed and its diff left out.",
  properties: { base: REF_INPUT, head: REF_INPUT, path: PATH_INPUT },
  required: ["base", "head"],
  run: async (context, input) => {
    const base = input["base"] ?? "";
    const head = input["head"] ?? "";
    const first = gitFirst(`git_diff ${base} ${head}`, context);
    const path = input["path"];
    if (path !== undefined && pathProblem(path) !== null)
      return { first, lines: ["refused: path"] };
    const from = await resolved(context, base);
    if (!from.ok) return { first, lines: [from.reason] };
    const to = await resolved(context, head);
    const git = context.git;
    if (!to.ok || git === undefined)
      return { first, lines: [to.ok ? (NO_GIT[0] ?? "") : to.reason] };
    const files = await git.changes(from.sha, to.sha, path);
    const listed = files.slice(0, CHAT_DIFF_FILES);
    const lines = [
      `${base} (${shortSha(from.sha)}) to ${head} (${shortSha(to.sha)}): ${files.length} changed files`,
      ...listed.map((file) =>
        isSecretPath(file.path)
          ? `- ${file.path} (${file.status}, secret path: diff left out)`
          : `- ${file.path} (${file.status}${file.added === null ? ", binary" : `, +${file.added} -${file.deleted}`})`,
      ),
      ...(files.length > listed.length
        ? [`[cut: ${files.length - listed.length} more files]`]
        : []),
    ];
    let budget = CHAT_DIFF_CHARS;
    for (const file of listed) {
      if (budget <= 0) {
        lines.push("[the diffs of the other files are not shown: the size is used]");
        break;
      }
      if (isSecretPath(file.path) || file.added === null) continue;
      const patch = (await git.patch(from.sha, to.sha, file.path)).slice(0, budget);
      budget -= patch.length;
      if (patch !== "") lines.push(...fenced(`the diff of ${file.path}`, patch.trimEnd()));
    }
    return { first, lines };
  },
};

/** The pattern of a run id in a tool input: the contract's `RunId`. */
const RUN_PATTERN = "^run_[0-7][0-9A-HJKMNP-TV-Z]{25}$";

/** The `run` tool (0025): one run's record, by id or as the latest run of a story. */
export const RUN_TOOL: ChatTool = {
  name: "run",
  description:
    "One run's record: its steps, agents and hosts with their exit records, box parts by name, files and verdicts (never content), usage and end. Give run, or story for its latest run.",
  properties: {
    run: { type: "string", pattern: RUN_PATTERN, description: "A run id, such as run_01J9...." },
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
  },
  required: [],
  run: (context, input) => {
    const given = input["run"] ?? input["story"] ?? "";
    const first = `run ${given} ${asOf(context.now)}`;
    if (input["run"] !== undefined && input["story"] !== undefined) {
      return { first, lines: ["give run or story, not both"] };
    }
    if (given === "") return { first, lines: ["give run or story"] };
    const runId = input["run"] ?? latestRunOf(context.office, given);
    const record = runId === null ? null : runRecord(context.office, runId);
    if (record === null) {
      return {
        first,
        lines: [
          input["run"] === undefined && resolveStoryRef(context.office, given).ok
            ? "the story has no run yet"
            : input["run"] === undefined
              ? "no such story in this office"
              : "no such run in this office",
        ],
      };
    }
    return {
      first: `run ${record.run} ${asOf(context.now)}`,
      lines: [
        ...fenced(
          `the record of run ${record.run}, with text from workers`,
          record.lines.join("\n"),
        ),
        "files the story's runs recorded:",
        ...listOrNone(record.files.map(pathLine)),
      ],
    };
  },
};

/** The most lines `run_tail` takes; the contract's `CHAT_STREAM_LINES`. */
const TAIL_LINES_PATTERN = "^([1-9]|[1-9][0-9]|1[0-9][0-9]|200)$";
/** The lines `run_tail` shows when none are asked for. */
export const CHAT_TAIL_DEFAULT = 60;

/** The `run_tail` tool (0025): the tail of a story's latest run's stream, with its phase and health. */
export const RUN_TAIL_TOOL: ChatTool = {
  name: "run_tail",
  description:
    "The last lines of a story's latest run's stored stream, with its phase, health, budget and the last verify output. lines is 1 to 200, 60 when left out.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
    lines: {
      type: "string",
      pattern: TAIL_LINES_PATTERN,
      description: "How many lines, 1 to 200 (default 60).",
    },
  },
  required: ["story"],
  run: (context, input) => {
    const story = input["story"] ?? "";
    const lines = Number(input["lines"] ?? CHAT_TAIL_DEFAULT);
    const first = `run_tail of ${story} ${asOf(context.now)}`;
    if (!resolveStoryRef(context.office, story).ok) {
      return { first, lines: ["no such story in this office"] };
    }
    const runId = latestRunOf(context.office, story);
    if (runId === null) return { first, lines: ["the story has no run yet"] };
    const facts = runTailFacts(context.office, runId, lines);
    return {
      first,
      keep: "tail",
      lines: [
        ...facts.header,
        `last verify output (${facts.verify.length} lines):`,
        ...(facts.verify.length === 0
          ? ["none"]
          : fenced(`the verify output of run ${runId}`, facts.verify.join("\n"))),
        `the last ${lines} stream lines of run ${runId}:`,
        ...fenced(`the stored stream of run ${runId}`, facts.stream.join("\n")),
      ],
    };
  },
};

/** The `background` tool (0025): the background items, or one item's log tail. */
export const BACKGROUND_TOOL: ChatTool = {
  name: "background",
  description:
    "What the office runs or waits on outside story runs, each with its state; with item, that item's log tail (the last 60 lines).",
  properties: {
    item: {
      type: "string",
      pattern: "^[A-Za-z0-9 #_.:/-]{1,80}$",
      description: "An item's ref from the list, such as PR #12.",
    },
  },
  required: [],
  run: (context, input) => {
    const items = context.background?.(context.now);
    const asked = input["item"];
    const first = `background${asked === undefined ? "" : ` ${asked}`} ${asOf(context.now)}`;
    if (items === undefined) return { first, lines: ["the background cannot be read now"] };
    if (asked === undefined) {
      const shown = items
        .slice(0, CHAT_LIST_MAX)
        .map(
          (item) =>
            `- ${item.ref} (${item.kind}) ${item.subject}: ${item.state}${item.next === undefined ? "" : `; next: ${item.next}`}${item.ci === undefined ? "" : `; checks: ${item.ci}`}`,
        );
      const left = items.length - shown.length;
      return {
        first,
        lines: [
          `items: ${items.length}`,
          ...(shown.length === 0
            ? ["Nothing runs or waits in the background."]
            : fenced("the background items, with text from stories", shown.join("\n"))),
          ...(left > 0 ? [`[cut: ${left} more items]`] : []),
        ],
      };
    }
    const item = items.find((candidate) => candidate.ref === asked);
    if (item === undefined) return { first, lines: ["no such background item"] };
    const log = backgroundLog(item);
    return {
      first,
      keep: "tail",
      lines: [
        `${item.ref} (${item.kind}): ${item.state}; since ${item.since}`,
        ...(item.url === undefined ? [] : [`url: ${item.url}`]),
        `log (${log.length} lines):`,
        ...(log.length === 0
          ? ["no log is kept for this item"]
          : fenced(`the log of ${item.ref}`, log.join("\n"))),
      ],
    };
  },
};

/** The `backlog_prs` tool (0025): the backlog PRs, the blocks their checks left and the lane's journal. */
export const BACKLOG_PRS_TOOL: ChatTool = {
  name: "backlog_prs",
  description:
    "The backlog PRs the office recorded: check state, the stories a failed check blocks (a ready-decision block among them) with the structural check's failures, and the lane's journal. pr: one PR.",
  properties: {
    pr: {
      type: "string",
      pattern: "^[1-9][0-9]{0,8}$",
      description: "A PR number the office recorded.",
    },
  },
  required: [],
  run: (context, input) => {
    const number = input["pr"] === undefined ? undefined : Number(input["pr"]);
    const first = `backlog_prs${number === undefined ? "" : ` #${number}`} ${asOf(context.now)}`;
    const { journal } = context;
    const facts = backlogPrFacts(
      context.office,
      number,
      CHAT_LIST_MAX,
      (key) => journal?.(context.office, key) ?? [],
    );
    if (facts.missing) return { first, lines: ["no such backlog PR in this office"] };
    return {
      first,
      lines: fenced(
        "the backlog PRs, with titles and task text from the backlog",
        facts.lines.join("\n"),
      ),
    };
  },
};

/** The `drafts` tool (0025): the drafts and the ideas with their audit result and their thread. */
export const DRAFTS_TOOL: ChatTool = {
  name: "drafts",
  description:
    "The drafts and the ideas of this office, each with its audit result and the place in the thread that filed it. item: one draft id or the start of one idea id.",
  properties: {
    item: {
      type: "string",
      pattern: "^[A-Za-z0-9-]{1,64}$",
      description: "A draft id such as DRAFT-3, or the start of an idea id.",
    },
  },
  required: [],
  run: (context, input) => {
    const item = input["item"];
    const first = `drafts${item === undefined ? "" : ` ${item}`} ${asOf(context.now)}`;
    const facts = draftFacts(context.office, item, CHAT_LIST_MAX);
    if (facts.missing) return { first, lines: ["no such draft or idea in this office"] };
    return {
      first,
      lines: fenced(
        "the drafts and ideas, with titles from the maintainer, workers and the audit",
        facts.lines.join("\n"),
      ),
    };
  },
};

/** The days each period of the `retro` tool counts, and the contract's period its window sits in. */
const RETRO_WINDOWS = {
  day: { days: 1, period: "7d" },
  week: { days: 7, period: "7d" },
  month: { days: 30, period: "30d" },
} as const;

/** The `retro` tool (0025): 0022's retro figures for a period, counted by code. */
export const RETRO_TOOL: ChatTool = {
  name: "retro",
  description:
    "The retro's figures for a period, counted by code: why stories parked, rounds and loops, cost, Ready to merged, rework and rejected ideas. period is day, week or month (default week).",
  properties: {
    period: {
      type: "string",
      pattern: "^(day|week|month)$",
      description: "day, week or month (default week).",
    },
  },
  required: [],
  run: (context, input) => {
    const word = (input["period"] ?? "week") as keyof typeof RETRO_WINDOWS;
    const window = RETRO_WINDOWS[word];
    const figures = retro(context.office, {
      period: window.period,
      days: window.days,
      now: context.now,
    });
    return {
      first: `retro of the last ${word} ${asOf(context.now)}`,
      lines: [
        ...retroLines({ ...figures, period: undefined }),
        ...checkRetroLines(context.checks?.summaries(context.officeId ?? ""), context.now),
      ],
    };
  },
};

/** The `why` tool (0025): one digest of why a story waits, in the Desk's order. */
export const WHY_TOOL: ChatTool = {
  name: "why",
  description:
    "Why a story is not running, in one call and the Desk's order: the verdict with the Desk's reason, the Ready gate, the chain, backlog PR blocks, claims, run slots, the run and the PR's checks.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
  },
  required: ["story"],
  run: (context, input) => {
    const story = input["story"] ?? "";
    const first = `why ${story} ${asOf(context.now)}`;
    const why = whyOf(context.office, story, {
      now: context.now,
      ...(context.desk === undefined
        ? {}
        : { desk: () => context.desk?.(context.office, context.now) ?? [] }),
      ...(context.summary === undefined ? {} : { summary: context.summary }),
      questions: (run: string) => openQuestions(context.office, run),
      fixStart: (key: StoryKey) => fixWhyOf(context.office, key),
      ...(context.journal === undefined
        ? {}
        : { journal: (key: StoryKey) => context.journal?.(context.office, key) ?? [] }),
      ...(context.background === undefined
        ? {}
        : { background: () => context.background?.(context.now) }),
    });
    if (why === null) return { first, lines: ["no such story in this office"] };
    return { first, lines: why.lines };
  },
};

/** The `memory` tool (0028): the standing rules and the watch list, each entry with its mark. */
export const MEMORY_TOOL: ChatTool = {
  name: "memory",
  description:
    "The maintainer's standing rules and the watch list, each with its mark: check, stale or due. kind: rules, watch or all (default all); state filters the watch list.",
  properties: {
    kind: {
      type: "string",
      pattern: "^(rules|watch|all)$",
      description: "rules, watch or all (default all).",
    },
    state: {
      type: "string",
      pattern: "^(watching|stale|filed)$",
      description: "Only watch items in this state: watching, stale or filed.",
    },
  },
  required: [],
  run: (context, input) => {
    const kind = input["kind"] ?? "all";
    const state = input["state"];
    const first = `memory ${kind}${state === undefined ? "" : ` ${state}`} ${asOf(context.now)}`;
    const view = context.memory?.();
    if (view === undefined) return { first, lines: ["the office's memory is not loaded"] };
    const lines: string[] = [];
    if (kind !== "watch") {
      lines.push(
        `rules: ${view.rules.length}${view.rules.some((rule) => rule.check !== undefined) ? ", marked check need a second look, never an order to drop" : ""}`,
      );
      lines.push(
        ...(view.rules.length === 0
          ? ["none"]
          : fenced(
              "the maintainer's rules in .dipo/memory.md on the base",
              view.rules.map(memoryRuleLine).join("\n"),
            )),
      );
      lines.push(...view.problems.map((problem) => `left out: ${problem}`));
    }
    if (kind !== "rules") {
      const items = view.watch.filter((item) => state === undefined || item.state === state);
      lines.push(`watch list: ${items.length}`);
      lines.push(
        ...(items.length === 0
          ? ["none"]
          : fenced(
              "the watch list, with titles and evidence from the chat and the maintainer",
              items.map((item) => memoryWatchLine(item)).join("\n"),
            )),
      );
    }
    return { first, lines };
  },
};

/** The first line of a check result. */
const checkFirst = (label: string, context: ReadContext): string => `${label} ${asOf(context.now)}`;

/** The `check_start` tool (0025): starts a test or verify check in dipo's check box, within limits. */
export const CHECK_START_TOOL: ChatTool = {
  name: "check_start",
  description:
    "Starts a check in a box of dipo's, at a ref: test (one tracked test file) or verify. Returns the check id and queued or running at once; read it with check_result. Limits apply.",
  properties: {
    check: {
      type: "string",
      pattern: `^(${CHECK_NAMES.join("|")})$`,
      description: "test or verify.",
    },
    ref: REF_INPUT,
    file: {
      ...PATH_INPUT,
      description: "For test: the tracked test file, *.test.ts or *.test.tsx.",
    },
  },
  required: ["check", "ref"],
  run: async (context, input) => {
    const check = input["check"] ?? "";
    const first = checkFirst(`check_start ${check} ${input["ref"] ?? ""}`, context);
    const port = context.check;
    const checks = context.checks;
    if (port === undefined || checks === undefined)
      return { first, lines: ["checks cannot run now"] };
    const file = input["file"];
    if (file !== undefined && pathProblem(file) !== null)
      return { first, lines: ["refused: path"] };
    const at = await resolved(context, input["ref"] ?? "");
    if (!at.ok) return { first, lines: [at.reason] };
    const answer = await checks.start(context.officeId ?? "", context.thread ?? "", port, {
      check,
      ref: at.sha,
      ...(file === undefined ? {} : { file }),
    });
    if (!answer.ok) return { first, lines: [answer.reason] };
    return {
      first,
      lines: [
        `check: ${answer.id}`,
        `state: ${answer.state}${answer.repeat ? " (the same check was already on)" : ""}`,
        `sha: ${at.sha}`,
        "read it with check_result.",
      ],
    };
  },
};

/** The `gate` tool (0025): the Ready gate for a story as a ref's tree has it, with nothing recorded. */
export const GATE_TOOL: ChatTool = {
  name: "gate",
  description:
    "Runs the Ready gate on a story as a ref has it (main when absent), for example a story branch: the failures and warnings, with the ref's sha. Records nothing.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
    ref: REF_INPUT,
  },
  required: ["story"],
  run: async (context, input) => {
    const story = input["story"] ?? "";
    const ref = input["ref"] ?? "main";
    const first = `gate ${story} at ${ref} ${asOf(context.now)}`;
    const port = context.gate;
    if (port === undefined) return { first, lines: ["the gate cannot run now"] };
    const at = await resolved(context, ref);
    if (!at.ok) return { first, lines: [at.reason] };
    let result;
    try {
      result = await port.evaluate(at.sha, story);
    } catch (error) {
      if (error instanceof Error && error.name === "GateRefError") {
        return { first, lines: [error.message] };
      }
      throw error;
    }
    return {
      first,
      lines: [
        `ref: ${ref}`,
        `sha: ${at.sha}`,
        `mode: ${result.mode}`,
        `result: ${result.passed ? "passed" : "failed"} (nothing recorded)`,
        ...result.failures.map((failure) => failure.message),
        ...(result.warnings ?? []).map((warning) => warning.message),
        ...(result.waitingOn ?? []).map(
          (dependency) =>
            `waiting on ${dependency.id}${dependency.status === undefined ? "" : ` (${dependency.status})`}`,
        ),
      ],
    };
  },
};

// The code map tools (0027, DIPO-592): where something is built, which decision it follows and who
// imports it, from the map `code-map.ts` builds in memory for the base commit.

/** The pattern of a `package` input: a package's directory name under `packages/`. */
const PACKAGE_PATTERN = "^[a-z][a-z0-9-]{0,40}$";
/** The pattern of a `query` word: letters, digits and the characters of a name or a path. */
const QUERY_PATTERN = "^[A-Za-z0-9_$./-]{1,60}$";
/** The pattern of a `name` input: an identifier. */
const NAME_PATTERN = "^[A-Za-z_$][A-Za-z0-9_$]{0,100}$";
/** The most definitions of one name `code_symbol` lists. */
const SYMBOLS_MAX = 5;
/** The most ADRs and exposures a line lists before `+N`. */
const LINE_LIST_MAX = 3;
/** Up to this many cards a list shows each card's exports too. */
const CARDS_WITH_EXPORTS = 10;

const NO_MAP = ["the code map cannot be built now"];

/** Pure: the first line of a map result. */
const mapFirst = (built: BuiltMap, now: number): string =>
  `as of ${shortSha(built.map.sha)} (${ageText(now - built.time * 1000)})`;

/** Pure: `a, b, c +N` of the first `max` of `items`. */
function listMax(items: readonly string[], max: number): string {
  const rest = items.length - max;
  return `${items.slice(0, max).join(", ")}${rest > 0 ? ` +${rest}` : ""}`;
}

/** Pure: a card as one line of a list. */
function cardLine(card: Card, withExports: boolean): string {
  const adrs =
    card.adrs.length === 0
      ? ""
      : ` (follows ${listMax(
          card.adrs.map((adr) => `${adr.number}${adr.title === "" ? "" : ` ${adr.title}`}`),
          LINE_LIST_MAX,
        )})`;
  const names =
    !withExports || card.exports.length === 0
      ? ""
      : ` exports: ${listMax(card.exports, CARD_EXPORTS_MAX)}`;
  return `- ${card.path}: ${card.purpose === "" ? "no header comment" : card.purpose.replace(/\.$/, "")}${adrs}${names}`;
}

/** The `code_map` tool (0027): the packages, or the cards of a package, a path or a query. */
export const CODE_MAP_TOOL: ChatTool = {
  name: "code_map",
  description:
    "dipo's code at the base commit: the packages, or the files of a package, a path prefix or a word, each with its purpose, the ADRs it cites and its exports. Ask first for where and whether.",
  properties: {
    package: {
      type: "string",
      pattern: PACKAGE_PATTERN,
      description: "A package's directory name under packages/, such as engine.",
    },
    path: { ...PATH_INPUT, description: "A path prefix, such as packages/engine/src/git." },
    query: {
      type: "string",
      pattern: QUERY_PATTERN,
      description: "A word, matched in a file's path, its exported names and its purpose.",
    },
  },
  required: [],
  run: async (context, input) => {
    const built = await context.codeMap?.();
    if (built === undefined || built === null) {
      return { first: `code map ${asOf(context.now)}`, lines: NO_MAP };
    }
    const first = mapFirst(built, context.now);
    const { package: pack, path, query } = input;
    if (path !== undefined && pathProblem(path) !== null)
      return { first, lines: ["refused: path"] };
    if (pack === undefined && path === undefined && query === undefined) {
      return {
        first,
        lines: [
          `packages: ${built.map.packages.length}`,
          ...fenced(
            "the packages of the repository",
            built.map.packages
              .map(
                (item) =>
                  `- ${item.name}: ${item.files} files${item.role === "" ? "" : `, ${item.role}`}`,
              )
              .join("\n"),
          ),
        ],
      };
    }
    const cards = cardsOf(built.map, {
      ...(pack === undefined ? {} : { package: pack }),
      ...(path === undefined ? {} : { path }),
      ...(query === undefined ? {} : { query }),
    });
    const shown = cards.slice(0, CHAT_LIST_MAX);
    const left = cards.length - shown.length;
    return {
      first,
      lines: [
        `files: ${cards.length}`,
        ...(shown.length === 0
          ? ["no file matches"]
          : fenced(
              "file cards from the repository's comments and names",
              shown.map((card) => cardLine(card, cards.length <= CARDS_WITH_EXPORTS)).join("\n"),
            )),
        ...(left > 0
          ? [`[cut: ${left} more cards]`, `${left} more match: narrow with a package or a path.`]
          : []),
      ],
    };
  },
};

/** The lines of a check's view. */
function checkViewLines(view: CheckView): string[] {
  const running = view.state === "running" || view.state === "queued";
  return [
    `check: ${view.id} (${view.check}${view.file === undefined ? "" : ` ${view.file}`})`,
    `state: ${view.state}`,
    `sha: ${view.sha}`,
    ...(view.exit === undefined ? [] : [`exit: ${view.exit}`]),
    ...(view.durationMs === undefined ? [] : [`duration: ${Math.round(view.durationMs / 1000)}s`]),
    ...(view.detail === undefined ? [] : [`detail: ${view.detail}`]),
    ...(view.output.length === 0
      ? [running ? "no output yet: the runner gives it when the check ends" : "no output"]
      : [
          `output, the last ${view.output.length} lines:`,
          ...fenced("the check's output", view.output.join("\n")),
        ]),
  ];
}

/** The `check_result` tool (0025): a check's state and, once it ended, its exit, duration, sha and output. */
export const CHECK_RESULT_TOOL: ChatTool = {
  name: "check_result",
  description:
    "The state of a check started with check_start: running, or its exit, duration, sha and the last lines of its output. wait holds up to that many seconds for its end.",
  properties: {
    check: { type: "string", pattern: "^chk_[a-z0-9]{1,40}$", description: "The check id." },
    wait: {
      type: "integer",
      minimum: 0,
      maximum: CHECK_WAIT_MAX_SECONDS,
      description: "Seconds to wait for its end, 0 to 20; 0 when absent.",
    },
  },
  required: ["check"],
  timeoutMs: CHAT_CALL_TIMEOUT_MS + CHECK_WAIT_MAX_SECONDS * 1000,
  run: async (context, input) => {
    const id = input["check"] ?? "";
    const first = checkFirst(`check_result ${id}`, context);
    const view = await context.checks?.result(
      context.officeId ?? "",
      id,
      Number(input["wait"] ?? 0),
    );
    if (view === undefined) return { first, lines: ["checks cannot run now"] };
    if (view === null)
      return {
        first,
        lines: ["no such check in this office (it may have been dropped)"],
        keep: "tail",
      };
    return { first, lines: checkViewLines(view), keep: "tail" };
  },
};

/** The `code_symbol` tool (0027): where a name is exported, its other names and its importers. */
export const CODE_SYMBOL_TOOL: ChatTool = {
  name: "code_symbol",
  description:
    "Where an exported name is defined, the other names it is exported under, and the files that import it by name (importers, not callers). A name reached through an object or a namespace is not seen.",
  properties: {
    name: { type: "string", pattern: NAME_PATTERN, description: "An exported name." },
    path: {
      ...PATH_INPUT,
      description: "A path prefix of the defining file, to tell apart a name defined twice.",
    },
  },
  required: ["name"],
  run: async (context, input) => {
    const built = await context.codeMap?.();
    if (built === undefined || built === null) {
      return { first: `code map ${asOf(context.now)}`, lines: NO_MAP };
    }
    const first = mapFirst(built, context.now);
    const name = input["name"] ?? "";
    const path = input["path"];
    if (path !== undefined && pathProblem(path) !== null)
      return { first, lines: ["refused: path"] };
    const found = symbolsOf(built.map, name, path);
    if (found.length === 0) {
      return {
        first,
        lines: [
          `no exported name ${name} in the map: Grep for a name that is not exported, or reached through an object or a namespace`,
        ],
      };
    }
    const cards = new Map(built.map.cards.map((card) => [card.path, card]));
    const lines: string[] = [];
    for (const symbol of found.slice(0, SYMBOLS_MAX)) {
      const card = cards.get(symbol.path);
      const also = symbol.exposures.map((item) =>
        item.as === symbol.name
          ? `${item.path}:${item.line}`
          : `as ${item.as} in ${item.path}:${item.line}`,
      );
      const byAlias = (alias: string): number =>
        symbol.importers.filter((item) => item.as === alias).length;
      const aliases = [...new Set(symbol.exposures.map((item) => item.as))].filter(
        (alias) => alias !== symbol.name,
      );
      const shown = symbol.importers.slice(0, CHAT_LIST_MAX);
      lines.push(
        ...fenced(
          `the definition of ${symbol.name} and its importers`,
          [
            `${symbol.name}: ${symbol.kind} in ${symbol.path}:${symbol.line}`,
            ...(card === undefined ? [] : [cardLine(card, false)]),
            ...(also.length === 0 ? [] : [`also exported: ${listMax(also, 10)}`]),
            `importers: ${symbol.importers.length}${aliases.map((alias) => `, ${byAlias(alias)} as ${alias}`).join("")}`,
            ...(shown.length === 0
              ? ["no named importer found"]
              : shown.map(
                  (item) =>
                    `- ${item.path}:${item.line}${item.as === symbol.name ? "" : ` (as ${item.as})`}`,
                )),
          ].join("\n"),
        ),
        ...(symbol.importers.length > shown.length
          ? [`[cut: ${symbol.importers.length - shown.length} more importers]`]
          : []),
      );
    }
    if (found.length > SYMBOLS_MAX) {
      lines.push(`[cut: ${found.length - SYMBOLS_MAX} more definitions]`, "narrow with a path.");
    }
    return { first, lines };
  },
};

/** The most commits `code_built` shows, and how many it reads to count what it cuts (0027). */
export const CODE_BUILT_COMMITS = 30;
const CODE_BUILT_READ = 101;

/** Pure: the story a squash subject names in its scope, `feat(DIPO-571): ...`, or "". */
const storyOfSubject = (subject: string): string =>
  /^[a-z]+\(([A-Za-z][A-Za-z0-9]*-[0-9]+(?:\.[0-9]+)*)\)!?:/.exec(subject)?.[1] ?? "";

/** Pure: a commit as one line: `abc12345 #901 DIPO-571 subject`, with no story where none is named. */
function builtLine(commit: { sha: string; subject: string }): string {
  const pr = prOf(commit.subject);
  const story = storyOfSubject(commit.subject);
  return `${shortSha(commit.sha)}${pr === "" ? "" : ` #${pr}`}${story === "" ? "" : ` ${story}`} ${commit.subject}`;
}

/** Pure: why a `code_built` input is refused, or null. */
function builtInputProblem(story?: string, path?: string, name?: string): string | null {
  if (name !== undefined && path === undefined) return "refused: a name needs a path";
  if (story === undefined && path === undefined)
    return "give a story, a path, or a name with a path";
  if (story !== undefined && path !== undefined) {
    return "give a story, or a path, or a name with a path: not both";
  }
  return path !== undefined && pathProblem(path) !== null ? "refused: path" : null;
}

/** The `[cut: N more commits]` line, when `shown` is fewer than `found`. */
const builtCut = (found: number, shown: number): string[] =>
  found > shown ? [`[cut: ${found - shown} more commits]`] : [];

/** The lines of `code_built` by story: its commits with the files each changed. */
async function builtByStory(
  git: GitObjectReader,
  base: { readonly sha: string; readonly name: string },
  story: string,
): Promise<string[]> {
  const found = await git.byStory(base.sha, story, CODE_BUILT_READ);
  const shown = found.slice(0, CODE_BUILT_COMMITS);
  return [
    `commits naming (${story}): ${found.length}`,
    ...(shown.length === 0
      ? [`no commit on ${base.name} names (${story}) in its subject`]
      : fenced(
          `the subjects and changed files of the commits of ${story}`,
          shown
            .map((commit) =>
              [
                builtLine(commit.line),
                ...commit.files.map(
                  (file) =>
                    `  ${file.status} ${file.path}${isSecretPath(file.path) ? " (secret path: content not shown)" : ""}`,
                ),
              ].join("\n"),
            )
            .join("\n"),
        )),
    ...builtCut(found.length, shown.length),
  ];
}

/** The lines of `code_built` by path, or by name in a path: the commits and their stories. */
async function builtByPath(
  git: GitObjectReader,
  sha: string,
  path: string,
  name: string | undefined,
): Promise<string[]> {
  if (name !== undefined && isSecretPath(path)) return ["secret path: not searched"];
  const found =
    name === undefined
      ? await git.log(sha, path, CODE_BUILT_READ)
      : await git.byName(sha, name, path, CODE_BUILT_READ);
  const shown = found.slice(0, CODE_BUILT_COMMITS);
  return [
    name === undefined
      ? `commits that touched ${path}: ${found.length}`
      : `commits that added or removed ${name} in ${path}: ${found.length}`,
    ...(shown.length === 0
      ? ["no commit"]
      : fenced(
          `the subjects of the commits of ${path}`,
          shown.map((commit) => builtLine(commit)).join("\n"),
        )),
    ...builtCut(found.length, shown.length),
  ];
}

/** The `code_built` tool (0027): which story built a file or a name, or what a story changed. */
export const CODE_BUILT_TOOL: ChatTool = {
  name: "code_built",
  description:
    "Which story built something, read from git's history on main: by story, its commits and changed files; by path, its commits with their story; by name with a path, the commits that added or removed it.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
    path: { ...PATH_INPUT, description: "A path in the repository; required with a name." },
    name: { type: "string", pattern: NAME_PATTERN, description: "An identifier; needs a path." },
  },
  required: [],
  run: async (context, input) => {
    const git = context.git;
    const { story, path, name } = input;
    const base = git === undefined ? null : await git.base();
    const tip =
      base === null || git === undefined ? undefined : (await git.log(base.sha, undefined, 1))[0];
    const first =
      base === null || tip === undefined
        ? `code_built ${asOf(context.now)}`
        : `as of ${shortSha(base.sha)} (${ageText(context.now - tip.time * 1000)})`;
    if (git === undefined || base === null) return { first, lines: NO_GIT };
    const problem = builtInputProblem(story, path, name);
    if (problem !== null) return { first, lines: [problem] };
    if (story !== undefined) {
      return {
        first,
        lines:
          storyFactsOf(context.office, story) === null
            ? ["no such story in this office"]
            : await builtByStory(git, base, story),
      };
    }
    return { first, lines: await builtByPath(git, base.sha, path ?? "", name) };
  },
};

/** The tools built so far (0025), in the order `tools/list` names them. */
export const CHAT_TOOLS: readonly ChatTool[] = [
  STORY_TOOL,
  DESK_TOOL,
  QUEUE_TOOL,
  OFFICE_TOOL,
  GIT_REFS_TOOL,
  GIT_LOG_TOOL,
  GIT_SHOW_TOOL,
  GIT_DIFF_TOOL,
  HISTORY_TOOL,
  SETTINGS_TOOL,
  RUN_TOOL,
  RUN_TAIL_TOOL,
  BACKGROUND_TOOL,
  BACKLOG_PRS_TOOL,
  DRAFTS_TOOL,
  RETRO_TOOL,
  WHY_TOOL,
  PR_TOOL,
  CI_LOG_TOOL,
  MEMORY_TOOL,
  GATE_TOOL,
  CHECK_START_TOOL,
  CHECK_RESULT_TOOL,
  CODE_MAP_TOOL,
  CODE_SYMBOL_TOOL,
  CODE_BUILT_TOOL,
];

/** Pure: a tool as `tools/list` names it, with its strict schema. */
export const listingOf = (tool: ChatTool): McpToolListing => ({
  name: tool.name,
  description: tool.description,
  inputSchema: {
    type: "object",
    properties: tool.properties,
    required: [...tool.required],
    additionalProperties: false,
  },
});

/** Pure: `value` as the string a handler reads, or null when `property` does not take it. */
function takeProperty(property: InputProperty, value: unknown): string | null {
  switch (property.type) {
    case "string":
      return typeof value === "string" && new RegExp(property.pattern).test(value) ? value : null;
    case "integer":
      return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= property.minimum &&
        value <= property.maximum
        ? String(value)
        : null;
    case "boolean":
      return typeof value === "boolean" ? String(value) : null;
  }
}

/** Pure: what a property takes, for the refusal that names it. */
const describeProperty = (property: InputProperty): string =>
  property.type === "string"
    ? `match ${property.pattern}`
    : property.type === "integer"
      ? `be a whole number from ${property.minimum} to ${property.maximum}`
      : "be true or false";

/** Pure: the input as the tool's strict schema takes it, or why not. */
export function checkInput(
  tool: ChatTool,
  input: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> | string {
  const extra = Object.keys(input).filter((key) => !Object.hasOwn(tool.properties, key));
  if (extra.length > 0)
    return `unknown input ${extra.map((key) => JSON.stringify(key.slice(0, 40))).join(", ")}`;
  const taken: Record<string, string> = {};
  for (const [key, property] of Object.entries(tool.properties)) {
    const value = input[key];
    if (value === undefined) {
      if (tool.required.includes(key)) return `${key} is required`;
      continue;
    }
    const text = takeProperty(property, value);
    if (text === null) return `${key} must ${describeProperty(property)}`;
    taken[key] = text;
  }
  return taken;
}

/**
 * The calls of each session against the limits (0025): `CHAT_CALLS_PER_MINUTE` over the last
 * minute, `CHAT_CALLS_PER_TURN` in one answer-turn and `CHAT_CALLS_IN_FLIGHT` at once. Only an
 * admitted call counts. In memory: a daemon restart starts each count again.
 */
export class ChatCallLimits {
  readonly #calls = new Map<
    string,
    { times: number[]; turn: number; inTurn: number; inFlight: number }
  >();

  /** Admits one call of `run` in answer-turn `turn` at `now`, or says which limit refused it. */
  admit(run: string, turn: number, now: number): string | null {
    const entry = this.#calls.get(run) ?? { times: [], turn, inTurn: 0, inFlight: 0 };
    this.#calls.set(run, entry);
    entry.times = entry.times.filter((at) => at > now - MINUTE_MS);
    if (entry.turn !== turn) {
      entry.turn = turn;
      entry.inTurn = 0;
    }
    if (entry.inFlight >= CHAT_CALLS_IN_FLIGHT) {
      return `in flight: ${CHAT_CALLS_IN_FLIGHT} calls already run; wait for their results`;
    }
    if (entry.times.length >= CHAT_CALLS_PER_MINUTE) {
      return `rate limit: ${CHAT_CALLS_PER_MINUTE} calls per minute`;
    }
    if (entry.inTurn >= CHAT_CALLS_PER_TURN) {
      return `rate limit: ${CHAT_CALLS_PER_TURN} calls per answer`;
    }
    entry.times.push(now);
    entry.inTurn += 1;
    entry.inFlight += 1;
    return null;
  }

  /** One admitted call of `run` ended. */
  done(run: string): void {
    const entry = this.#calls.get(run);
    if (entry !== undefined) entry.inFlight = Math.max(0, entry.inFlight - 1);
  }
}

/**
 * The answer-turn a chat session is in: the maintainer's messages its thread's record holds, so a
 * new message starts a new turn (0024). Read through the read-only handle.
 */
export function answerTurn(office: OfficeHandle, thread: string | undefined): number {
  if (thread === undefined) return 0;
  return (
    office.get<{ n: number }>(
      `select count(*) as n from planning_records
        where office_id = $office_id and session_id = $thread and kind in ('goal', 'message')`,
      { thread },
    )?.n ?? 0
  );
}

/** The result of `work`, or `timed out` once `ms` passed; its work is dropped. */
function withinTime<T>(work: Promise<T>, clock: Clock, ms: number): Promise<T | "timed out"> {
  return new Promise((resolve, reject) => {
    const timer = clock.setTimeout(() => resolve("timed out"), ms);
    work.then(
      (value) => {
        clock.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clock.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** One call as it is recorded on the run (0025): never the result's text. */
export interface ChatCallRecord {
  readonly office: OfficeId;
  readonly run: string;
  readonly thread: string;
  readonly tool: string;
  readonly input: string;
  readonly size: number;
  readonly ms: number;
  readonly outcome: "ok" | "error" | "refused";
  readonly kinds: readonly string[];
  readonly error?: string;
}

/** Pure: the input a call carried as one line, `story: "DIPO-12"`; empty for a tool with none. */
export const inputLine = (input: Readonly<Record<string, string>>): string =>
  Object.entries(input)
    .map(([key, value]) => `${key}: "${value}"`)
    .join(", ");

export interface ChatToolsDeps {
  /** The office's handle on the read-only connection; null while the database is not open. */
  readonly read: (office: OfficeId) => OfficeHandle | null;
  readonly clock: Clock;
  /** `CHAT_TOOLS` unless a test names its own. */
  readonly tools?: readonly ChatTool[];
  /** The desk of an office, for the `desk` tool. */
  readonly desk?: ReadContext["desk"];
  /** GitHub's read calls, for the `pr` and `ci_log` tools; the tools say so when it is absent. */
  readonly github?: GithubReads;
  /** An office's summary from its handle, for the `office` tool. */
  readonly summary?: (office: OfficeHandle, id: OfficeId) => OfficeSummary | undefined;
  /** The object reader of an office's repository, for the git tools; none where it has no git. */
  readonly git?: (office: OfficeId) => GitObjectReader | undefined;
  /** The daemon's version, for the `office` tool. */
  readonly version?: string;
  /** The lane's journal entries that wait or failed, for the `backlog_prs` and `why` tools. */
  readonly journal?: ReadContext["journal"];
  /** The background items of an office now, for the `background` tool. */
  readonly background?: (office: OfficeId, now: number) => readonly BackgroundItem[] | undefined;
  /** The office's memory as `office.memory` answers it, for the `memory` tool (0028). */
  readonly memory?: (office: OfficeId, handle: OfficeHandle, now: number) => MemoryView | undefined;
  /** The check port of an office, for the check tools; none where it has no box. */
  readonly check?: (office: OfficeId) => CheckPort | undefined;
  /** The effective configuration of an office, for the `settings` tool. */
  readonly config?: (office: OfficeId) => OfficeConfig | undefined;
  /** The gate port of an office, for the `gate` tool; none where it has no git or configuration. */
  readonly gate?: (office: OfficeId) => GatePort | undefined;
  /** Called with an office's kept checks whenever they change, for its background items. */
  readonly checksChanged?: (office: OfficeId, checks: readonly CheckSummary[]) => void;
  /** The daemon-owned folder of the checks' output files (0025); none keeps them in memory only. */
  readonly checksRoot?: string;
  /** Records each call on the run (0025); a failure to record never fails the call. */
  readonly record?: (call: ChatCallRecord) => void;
  /** One line per failed handler, without its input. */
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

/** The book of the chat's checks, which tells the views when a check changes. */
function checkBook(deps: ChatToolsDeps): ChatChecks {
  const book: ChatChecks = new ChatChecks({
    clock: deps.clock,
    ...(deps.checksRoot === undefined ? {} : { root: deps.checksRoot }),
    ...(deps.warn === undefined ? {} : { warn: deps.warn }),
    ...(deps.checksChanged === undefined
      ? {}
      : {
          changed: (office: string) =>
            deps.checksChanged?.(office as OfficeId, book.summaries(office)),
        }),
  });
  return book;
}

const toolError = (text: string): McpCallOutcome => ({ kind: "result", text, isError: true });

/** What one call's handler reads through: nothing that writes (0025). */
function readContext(
  deps: ChatToolsDeps,
  live: GithubLive | undefined,
  owner: ProxyOwner,
  office: OfficeHandle,
  extra: {
    readonly checks: ChatChecks;
    readonly thread: string;
    readonly officeId: string;
    readonly maps: CodeMapCache;
  },
): ReadContext {
  const { maps, ...rest } = extra;
  const now = deps.clock.now();
  const id = owner.office as OfficeId;
  const git = deps.git?.(id);
  const check = deps.check?.(id);
  const gate = deps.gate?.(id);
  return {
    office,
    now,
    ...(deps.desk === undefined ? {} : { desk: deps.desk }),
    ...(live === undefined ? {} : { github: live.forCall(owner.office) }),
    ...(deps.journal === undefined ? {} : { journal: deps.journal }),
    ...(deps.version === undefined ? {} : { version: deps.version }),
    ...(deps.background === undefined
      ? {}
      : { background: (at: number) => deps.background?.(id, at) }),
    ...(deps.memory === undefined ? {} : { memory: () => deps.memory?.(id, office, now) }),
    ...(deps.summary === undefined ? {} : { summary: () => deps.summary?.(office, id) }),
    ...(git === undefined ? {} : { git, codeMap: () => maps.get(id, git) }),
    ...(check === undefined ? {} : { check }),
    ...(gate === undefined ? {} : { gate }),
    ...(deps.config === undefined ? {} : { config: () => deps.config?.(id) }),
    ...rest,
  };
}

/** dipo's tools behind `/mcp`, with their limits, for every chat session of the daemon. */
export function createChatTools(deps: ChatToolsDeps): McpTools {
  const tools = deps.tools ?? CHAT_TOOLS;
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const limits = new ChatCallLimits();
  const checks = checkBook(deps);
  const maps = new CodeMapCache();
  const live = deps.github === undefined ? undefined : new GithubLive(deps.github, deps.clock);
  const listing = Object.freeze(tools.map(listingOf));
  return {
    list: () => listing,
    call: async (owner: ProxyOwner, name, input) => {
      const began = deps.clock.now();
      const thread = owner.thread ?? owner.run;
      const record = (
        fields: Pick<ChatCallRecord, "tool" | "input" | "size" | "outcome"> &
          Partial<Pick<ChatCallRecord, "kinds" | "error">>,
      ): void => {
        try {
          deps.record?.({
            office: owner.office as OfficeId,
            run: owner.run,
            thread,
            ms: Math.max(0, deps.clock.now() - began),
            kinds: [],
            ...fields,
          });
        } catch (error) {
          deps.warn?.("recording a chat tool call failed", {
            tool: fields.tool,
            run: owner.run,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      };
      const tool = byName.get(name);
      if (tool === undefined) {
        record({
          tool: name.slice(0, 60),
          input: "",
          size: 0,
          outcome: "refused",
          error: "unknown tool",
        });
        return { kind: "unknown-tool" };
      }
      const taken = checkInput(tool, input);
      if (typeof taken === "string") {
        record({ tool: name, input: "", size: 0, outcome: "refused", error: taken });
        return { kind: "bad-input", message: taken };
      }
      const shown = inputLine(taken);
      const fail = (text: string, outcome: "error" | "refused"): McpCallOutcome => {
        record({ tool: name, input: shown, size: text.length, outcome, error: text });
        return toolError(text);
      };
      const office = deps.read(owner.office as OfficeId);
      if (office === null) return fail("dipo's state cannot be read now", "error");
      const refused = limits.admit(owner.run, answerTurn(office, owner.thread), deps.clock.now());
      if (refused !== null) return fail(refused, "refused");
      try {
        const context = readContext(deps, live, owner, office, {
          maps,
          checks,
          thread,
          officeId: owner.office,
        });
        const answered = await withinTime(
          Promise.resolve().then(() => tool.run(context, taken)),
          deps.clock,
          tool.timeoutMs ?? CHAT_CALL_TIMEOUT_MS,
        );
        if (answered === "timed out") return fail("timed out", "error");
        const emitted = emit(answered);
        record({
          tool: name,
          input: shown,
          size: emitted.text.length,
          outcome: "ok",
          kinds: emitted.kinds,
        });
        return { kind: "result", text: emitted.text, isError: false };
      } catch (error) {
        deps.warn?.("a chat tool failed", {
          tool: name,
          run: owner.run,
          reason: error instanceof Error ? error.message : String(error),
        });
        return fail(`${name}: the read failed`, "error");
      } finally {
        limits.done(owner.run);
      }
    },
  };
}
