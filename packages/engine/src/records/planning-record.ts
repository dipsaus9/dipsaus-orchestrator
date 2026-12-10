// The record of a planning session (0007, DIPO-448): one `planning_records` row per entry, in
// order, written by code. The goal, each confirmed choice (question and answer), each filed or
// edited story and each open question are the maintainer's decisions; `started` and `ended` mark
// the model sessions the planning session ran in. Each maintainer message and the last answer of
// each model session are kept too (DIPO-489), so a fresh session can say where the talk stopped. A planning session is named by the run id of
// its first model session. A fresh model session's first message is built from the record
// (`planningRecordText`), so no decision lives only in a model context.
//
// A planning session is a thread of the office chat (DIPO-523, 0024), and its record is the
// thread's record: its goal is the thread's title, and an `ended` entry of `maintainer` (`/end`)
// or `idle` closes it for good (`openThreads`, `closeThread`).
//
// Every function here runs inside the caller's transaction.

import { PlanningStoredQuestion, type PlanningQuestionBlock } from "@dipsaus-orchestrator/contract";
import { z } from "zod";

import type { OfficeHandle } from "../db/office";

export type PlanningEntryKind =
  | "goal"
  | "choice"
  | "story"
  | "question"
  | "started"
  | "ended"
  | "message"
  | "answer"
  | "rewound"
  | "settings"
  | "failed"
  | "declined"
  | "fix-start";

/** One entry as stored. */
export interface PlanningEntry {
  readonly seq: number;
  readonly kind: PlanningEntryKind;
  /** The model session's run, for `started`, `ended` and `story` (DIPO-480). */
  readonly run: string | null;
  /**
   * `goal`: the planning kind; `choice`: the question; `story`: the story id; `started`: why it
   * started (`start` or the reason the one before ended); `rewound`: the number of the message
   * the thread went back before (DIPO-549).
   */
  readonly subject: string | null;
  /** The number of the proposal a `story` entry came from; of a `choice`, the `seq` of the question block it answered (DIPO-559). */
  readonly proposal: number | null;
  /** `message` and `answer`: the end of the model session's stored output when it was made. */
  readonly outputOffset: number | null;
  /** `message`: the maintainer's text; `answer`: the model's last answer of its session; `goal`: the goal; `choice`: the answer; `story`: `filed` or `edited`; `question`: the question; `ended`: the reason; `rewound`: the message's text. */
  readonly text: string;
  readonly at: number;
}

/** What a caller adds; the sequence number is the next one of the session. */
export type NewPlanningEntry = Omit<
  PlanningEntry,
  "seq" | "run" | "subject" | "proposal" | "outputOffset"
> & {
  readonly run?: string;
  readonly subject?: string;
  readonly proposal?: number;
  readonly outputOffset?: number;
};

interface Row {
  seq: number;
  kind: PlanningEntryKind;
  run_id: string | null;
  subject: string | null;
  proposal: number | null;
  output_offset: number | null;
  text: string;
  at: number;
}

/** Appends `entry` to the record of `session`; returns its sequence number. */
export function addPlanningEntry(
  office: OfficeHandle,
  session: string,
  entry: NewPlanningEntry,
): number {
  const next = office.get<{ seq: number }>(
    `select coalesce(max(seq), 0) + 1 as seq from planning_records
      where office_id = $office_id and session_id = $session`,
    { session },
  );
  const seq = next?.seq ?? 1;
  office.run(
    `insert into planning_records (office_id, session_id, seq, kind, run_id, subject, proposal, output_offset, text, at)
     values ($office_id, $session, $seq, $kind, $run, $subject, $proposal, $offset, $text, $at)`,
    {
      session,
      seq,
      kind: entry.kind,
      run: entry.run ?? null,
      subject: entry.subject ?? null,
      proposal: entry.proposal ?? null,
      offset: entry.outputOffset ?? null,
      text: entry.text,
      at: entry.at,
    },
  );
  return seq;
}

/** The record of `session`, in order. */
export function readPlanningRecord(office: OfficeHandle, session: string): PlanningEntry[] {
  return office
    .all<Row>(
      `select seq, kind, run_id, subject, proposal, output_offset, text, at from planning_records
        where office_id = $office_id and session_id = $session order by seq`,
      { session },
    )
    .map((row) => ({
      seq: row.seq,
      kind: row.kind,
      run: row.run_id,
      subject: row.subject,
      proposal: row.proposal,
      outputOffset: row.output_offset,
      text: row.text,
      at: row.at,
    }));
}

/**
 * The numbers of the messages and answers a rewind of the thread went back before (DIPO-549): each
 * `rewound` entry covers the entries from the message it names up to itself. They stay in the
 * record, and out of the thread's history.
 */
export function rewoundSeqs(entries: readonly PlanningEntry[]): ReadonlySet<number> {
  const seqs = new Set<number>();
  for (const rewind of entries.filter((entry) => entry.kind === "rewound")) {
    const from = Number(rewind.subject);
    for (const entry of entries) {
      if (
        (entry.kind === "message" || entry.kind === "answer" || entry.kind === "question") &&
        entry.seq >= from &&
        entry.seq < rewind.seq
      )
        seqs.add(entry.seq);
    }
  }
  return seqs;
}

/**
 * A message entry's `subject` (DIPO-558): JSON with the place it was written from (room and
 * item) and the id `chat.message` replied with.
 */
export function messageSubject(
  context: { readonly room: string; readonly item?: string | undefined } | undefined,
  id?: string,
): string {
  return JSON.stringify({ ...context, ...(id === undefined || id === "" ? {} : { id }) });
}

/** The id a message entry's `subject` holds; null for a message from before ids. */
export function messageIdOf(subject: string | null): string | null {
  if (subject === null) return null;
  try {
    const { id } = JSON.parse(subject) as { id?: unknown };
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

/** A held message whose model session did not start (DIPO-558), from a `failed` entry. */
export interface FailedMessage {
  readonly id: string;
  readonly text: string;
  readonly at: number;
  readonly reason: string;
}

/** `failed` entry: `subject` is the message's id, text and time as JSON, `text` the reason. */
export function failedSubject(message: { id: string; text: string; at: number }): string {
  return JSON.stringify({ id: message.id, text: message.text, at: message.at });
}

/** The messages of the thread's record marked failed, oldest first. */
export function failedMessages(entries: readonly PlanningEntry[]): FailedMessage[] {
  return entries.flatMap((entry): FailedMessage[] => {
    if (entry.kind !== "failed" || entry.subject === null) return [];
    try {
      const parsed = JSON.parse(entry.subject) as { id?: unknown; text?: unknown; at?: unknown };
      return typeof parsed.id === "string" &&
        typeof parsed.text === "string" &&
        typeof parsed.at === "number"
        ? [{ id: parsed.id, text: parsed.text, at: parsed.at, reason: entry.text }]
        : [];
    } catch {
      return [];
    }
  });
}

/**
 * The entries of a thread's record without the messages and answers a rewind went back before,
 * and without the messages marked failed: no first message of a later session lists them.
 */
export function liveEntries(entries: readonly PlanningEntry[]): PlanningEntry[] {
  const rewound = rewoundSeqs(entries);
  const failed = new Set(failedMessages(entries).map((message) => message.id));
  return entries.filter(
    (entry) =>
      !rewound.has(entry.seq) &&
      !(entry.kind === "message" && failed.has(messageIdOf(entry.subject) ?? "")),
  );
}

/** A card the maintainer declined (DIPO-579): its number, kind and target as the engine showed them. */
export interface CardDecline {
  readonly seq: number;
  readonly n: number;
  readonly kind: string;
  readonly target: string;
  readonly at: number;
}

/** Pure: the declines in the record, in order. A `declined` entry holds the kind as subject and the target as text. */
export function cardDeclines(entries: readonly PlanningEntry[]): CardDecline[] {
  return entries
    .filter((entry) => entry.kind === "declined")
    .map((entry) => ({
      seq: entry.seq,
      n: entry.proposal ?? 0,
      kind: entry.subject ?? "",
      target: entry.text,
      at: entry.at,
    }));
}

/** Pure: the line a decline gives the model (DIPO-579). */
export function declineLine(decline: CardDecline): string {
  return `[dipo] The maintainer declined card ${decline.n} (${decline.kind}: ${decline.target}) at ${new Date(decline.at).toISOString()}; nothing was sent. Do not offer it again unless they ask.`;
}

/**
 * Pure: the declines no message carried yet: those after the last message of the thread. A message
 * is recorded once it was sent, so each decline goes with exactly one.
 */
export function pendingDeclines(entries: readonly PlanningEntry[]): CardDecline[] {
  const last = liveEntries(entries).findLast((entry) => entry.kind === "message");
  return cardDeclines(entries).filter((decline) => decline.seq > (last?.seq ?? 0));
}

/**
 * Pure: the lines of the fixes dipo did not start, which no message carried yet: each `fix-start`
 * entry after the last message of the thread holds the story as subject and why as text (0026).
 */
export function pendingFixStartLines(entries: readonly PlanningEntry[], after?: number): string[] {
  const last = liveEntries(entries).findLast((entry) => entry.kind === "message");
  return entries
    .filter((entry) => entry.kind === "fix-start" && entry.seq > (after ?? last?.seq ?? 0))
    .map(
      (entry) =>
        `[dipo] The fix ${entry.subject ?? ""} you proposed was filed Ready, but dipo did not start it: ${entry.text}. It stays Ready; the maintainer starts it with dipo run ${entry.subject ?? ""}.`,
    );
}

/** One maintainer message of the office's chat, from any thread (DIPO-545). */
export interface HistoryEntry {
  readonly session: string;
  readonly seq: number;
  /** A rewind went back before it (DIPO-549). */
  readonly rewound: boolean;
  readonly kind: "goal" | "message";
  readonly subject: string | null;
  readonly text: string;
  readonly at: number;
}

/**
 * The office's earlier maintainer messages, the opening goals of its threads and the messages
 * after them, newest first, across threads and daemon restarts (DIPO-545).
 */
export function readMessageHistory(office: OfficeHandle, limit: number): HistoryEntry[] {
  return office
    .all<{
      session_id: string;
      seq: number;
      rewound: number;
      kind: "goal" | "message";
      subject: string | null;
      text: string;
      at: number;
    }>(
      `select p.session_id, p.seq, p.kind, p.subject, p.text, p.at,
              exists (select 1 from planning_records r
                       where r.office_id = p.office_id and r.session_id = p.session_id
                         and r.kind = 'rewound' and r.seq > p.seq
                         and cast(r.subject as integer) <= p.seq) as rewound
         from planning_records p
        where p.office_id = $office_id and p.kind in ('goal', 'message')
        order by p.at desc, p.seq desc, p.session_id desc limit $limit`,
      { limit },
    )
    .map((row) => ({
      session: row.session_id,
      seq: row.seq,
      rewound: row.rewound === 1,
      kind: row.kind,
      subject: row.subject,
      text: row.text,
      at: row.at,
    }));
}

/**
 * Keeps `answer` as the last answer of the model session `run`: an older answer entry of that
 * run is dropped, so the record holds one answer per model session.
 */
export function recordLastAnswer(
  office: OfficeHandle,
  session: string,
  entry: {
    readonly run: string;
    readonly text: string;
    readonly outputOffset: number;
    readonly at: number;
  },
): void {
  office.run(
    `delete from planning_records
      where office_id = $office_id and session_id = $session and kind = 'answer' and run_id = $run`,
    { session, run: entry.run },
  );
  addPlanningEntry(office, session, { kind: "answer", ...entry });
}

/** The end of the stored worker output of `run`; 0 before any. */
export function outputEndOf(office: OfficeHandle, run: string): number {
  return (
    office.get<{ end: number | null }>(
      `select max(to_offset) as end from output_chunks
        where office_id = $office_id and run_id = $run and source = 'worker'`,
      { run },
    )?.end ?? 0
  );
}

/** The session a model session `run` belongs to; null for a run no record names. */
export function planningSessionOfRun(office: OfficeHandle, run: string): string | null {
  return (
    office.get<{ session_id: string }>(
      `select session_id from planning_records
        where office_id = $office_id and kind = 'started' and run_id = $run`,
      { run },
    )?.session_id ?? null
  );
}

/** The record's `ended` reasons that close a thread for good (DIPO-523): `/end` and a day idle. */
export const CLOSING_REASONS: readonly string[] = ["maintainer", "idle"];

/** An open thread of the office chat (DIPO-523): a planning session that was not closed. */
export interface OpenThread {
  readonly session: string;
  readonly kind: string;
  readonly goal: string;
  /** The model session that ended last, and why; null while a model session of it runs. */
  readonly previous: string | null;
  readonly reason: string | null;
  /** The time of its newest entry, from which it counts as idle. */
  readonly lastAt: number;
  /** When the thread's goal was written: threads are numbered by it, oldest first. */
  readonly startedAt: number;
}

/**
 * The open threads of the office, the newest first: each planning session with a goal that no
 * `ended` entry of a closing reason closed, leaving out one whose only model session failed to
 * start. A planning session open before the chat (DIPO-523) is an open thread titled by its goal.
 */
export function openThreads(office: OfficeHandle): OpenThread[] {
  const rows = office.all<{ session_id: string; last_at: number }>(
    `select p.session_id, max(p.at) as last_at from planning_records p
      where p.office_id = $office_id
        and exists (select 1 from planning_records g
                     where g.office_id = p.office_id and g.session_id = p.session_id
                       and g.kind = 'goal')
        and not exists (select 1 from planning_records c
                         where c.office_id = p.office_id and c.session_id = p.session_id
                           and c.kind = 'ended' and c.text in ('maintainer', 'idle'))
      group by p.session_id
      order by last_at desc, max(p.rowid) desc`,
  );
  return rows.flatMap((row): OpenThread[] => {
    const entries = readPlanningRecord(office, row.session_id);
    const goal = entries.find((entry) => entry.kind === "goal");
    if (goal === undefined) return [];
    const last = entries.findLast((entry) => entry.kind === "ended");
    const running =
      last === undefined ||
      entries.some((entry) => entry.kind === "started" && entry.seq > last.seq);
    const started = entries.filter((entry) => entry.kind === "started").length;
    if (!running && last?.text === "start-failed" && started <= 1) return [];
    return [
      {
        session: row.session_id,
        kind: goal.subject ?? "plan",
        goal: goal.text,
        previous: running ? null : (last?.run ?? null),
        reason: running ? null : (last?.text ?? null),
        lastAt: row.last_at,
        startedAt: goal.at,
      },
    ];
  });
}

/** A planning session that can continue in a fresh model session. */
export interface ContinuableSession {
  readonly session: string;
  readonly kind: string;
  readonly goal: string;
  /** The model session that ended last, and why. */
  readonly previous: string;
  readonly reason: string;
}

/**
 * The newest open thread of the office whose model session ended: by a daemon stop, its exit, a
 * full context or a switch to another thread, or the start of a fresh one failed after an earlier
 * model session ran. Null when the newest open thread runs, or none is open.
 */
export function continuableSession(office: OfficeHandle): ContinuableSession | null {
  const newest = openThreads(office)[0];
  if (newest === undefined || newest.previous === null || newest.reason === null) return null;
  return {
    session: newest.session,
    kind: newest.kind,
    goal: newest.goal,
    previous: newest.previous,
    reason: newest.reason,
  };
}

/** Closes the thread `session` whose model session `run` ended last, for `reason` (DIPO-523). */
export function closeThread(
  office: OfficeHandle,
  session: string,
  entry: { readonly run: string; readonly reason: string; readonly at: number },
): void {
  addPlanningEntry(office, session, {
    kind: "ended",
    run: entry.run,
    text: entry.reason,
    at: entry.at,
  });
}

/** The id of the question block a `question` entry holds: its place in the thread's record (DIPO-559). */
export const blockIdOf = (seq: number): string => `q${seq}`;

/** The number in the record a block id names, or null for an id that is none. */
export function blockSeqOf(id: string): number | null {
  const seq = /^q([1-9]\d*)$/.exec(id)?.[1];
  return seq === undefined ? null : Number(seq);
}

/** `question` entry's `subject` for a block of `questions`. */
export const blockSubject = (questions: readonly PlanningStoredQuestion[]): string =>
  JSON.stringify(questions);

const oneLine = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1)}…`;
};

/** The one free question a text-only question entry stands for. */
export const freeQuestion = (text: string): PlanningStoredQuestion => ({
  header: "Question",
  question: oneLine(text, 300),
  purpose: "Recorded as open for the maintainer.",
  options: [],
});

const StoredQuestions = z.array(PlanningStoredQuestion).min(1);

/** An open question block with its place in the record. */
export type OpenBlock = PlanningQuestionBlock & { readonly seq: number };

/**
 * The thread's question blocks no choice answered yet (DIPO-559), in the order they were asked,
 * those a rewind went back before left out. A block is a `question` entry: its id comes from its
 * place in the record. A block is closed by a `choice` that names it, or by later choices with the
 * text of each of its questions; an entry with no stored questions, a text-only question, is one
 * free question.
 */
export function openBlocks(entries: readonly PlanningEntry[]): OpenBlock[] {
  return liveEntries(entries)
    .filter((entry) => entry.kind === "question")
    .flatMap((entry) => {
      const stored = (() => {
        if (entry.subject === null) return null;
        try {
          const parsed = StoredQuestions.safeParse(JSON.parse(entry.subject));
          return parsed.success ? parsed.data : null;
        } catch {
          return null;
        }
      })();
      const texts = (stored ?? [freeQuestion(entry.text)]).map((question) => question.question);
      const closed =
        entries.some(
          (other) =>
            other.kind === "choice" && other.seq > entry.seq && other.proposal === entry.seq,
        ) ||
        texts.every((text) =>
          entries.some(
            (other) => other.kind === "choice" && other.seq > entry.seq && other.subject === text,
          ),
        );
      return closed
        ? []
        : [
            {
              id: blockIdOf(entry.seq),
              questions: stored ?? [freeQuestion(entry.text)],
              at: new Date(entry.at).toISOString(),
              seq: entry.seq,
            },
          ];
    });
}

const section = (title: string, lines: readonly string[], none: string): string =>
  `${title}:\n${lines.length === 0 ? none : lines.join("\n")}`;

/** A story a planning session filed or edited, as its next message lists it (DIPO-480). */
export interface FiledStory {
  readonly story: string;
  readonly kind: "filed" | "edited";
  /** The story as filed: the title and, for an edit, the fields it changed; null when the lane no longer has it. */
  readonly title: string | null;
  readonly dependencies: readonly string[];
  /** The full text as filed, or the changed fields of an edit; null when the lane no longer has it. */
  readonly text: string | null;
  /** `open`: filed, its backlog PR open; `merged`: on the base since `since`; `closed`: given up; `unknown`: the lane has no journal of it and it is not on the base. */
  readonly state: "open" | "merged" | "closed" | "unknown";
  readonly since: string | null;
  readonly notice: string | null;
}

/** Pure: how a story's state reads in the list. */
function filedState(filed: FiledStory): string {
  const what = filed.kind === "filed" ? "filed" : "edited";
  if (filed.state === "merged")
    return `${what}, on the base since commit ${filed.since ?? "unknown"}`;
  if (filed.state === "closed") {
    return `${what}, but its backlog change was closed and is not on any branch${filed.notice === null ? "" : ` (${filed.notice})`}`;
  }
  return `${what}, backlog PR open`;
}

/** Pure: the stories of the session as a list: each with id, title, dependencies, state and text. */
export function filedStoriesText(stories: readonly FiledStory[]): string {
  return stories
    .map((filed) =>
      filed.state === "unknown"
        ? `- ${filed.story}: ${filed.kind}`
        : [
            `- ${filed.story}${filed.title === null ? "" : `: ${filed.title}`}`,
            `  state: ${filedState(filed)}`,
            ...(filed.kind === "filed"
              ? [
                  `  dependencies: ${filed.dependencies.length === 0 ? "none" : filed.dependencies.join(", ")}`,
                ]
              : []),
            ...(filed.text === null
              ? []
              : [
                  `  text as ${filed.kind}:`,
                  ...filed.text.split("\n").map((line) => `    ${line}`),
                ]),
          ].join("\n"),
    )
    .join("\n");
}

/**
 * Pure: the record as text for a fresh model session's first message: the decisions, the filed
 * and edited stories (with `filed`, each with its state and text) and the open questions, in the
 * order they were recorded. A fresh model session of a session that ran one before also gets a
 * line that it continues it, with the maintainer's last message and the last answer (DIPO-489).
 */
export function planningRecordText(
  all: readonly PlanningEntry[],
  filed?: readonly FiledStory[],
): string {
  // What a rewind went back before is no part of the thread's history (DIPO-549).
  const entries = liveEntries(all);
  const decisions = entries
    .filter((entry) => entry.kind === "choice")
    .map((entry) => `- ${entry.subject ?? ""}: ${entry.text}`);
  const stories =
    filed === undefined
      ? entries
          .filter((entry) => entry.kind === "story")
          .map((entry) => `- ${entry.subject ?? ""}: ${entry.text}`)
      : filed.length === 0
        ? []
        : [filedStoriesText(filed)];
  const questions = openBlocks(entries).flatMap((block) =>
    block.questions.map((question) => `- ${question.question}`),
  );
  const continued = entries.filter((entry) => entry.kind === "started").length > 1;
  const message = entries.findLast((entry) => entry.kind === "message");
  const answer = entries.findLast((entry) => entry.kind === "answer");
  // The messages the chat sent after the last answer, which no model session read yet (DIPO-523):
  // they follow the answer, and the fresh model session answers them.
  const unread =
    answer === undefined
      ? []
      : entries.filter((entry) => entry.kind === "message" && entry.seq > answer.seq);
  const last = unread.length > 0 ? unread : message === undefined ? [] : [message];
  // The declines no model session read: those after the last message before the last answer.
  const read = entries.findLast(
    (entry) => entry.kind === "message" && answer !== undefined && entry.seq < answer.seq,
  );
  const declines = [
    ...cardDeclines(entries)
      .filter((decline) => decline.seq > (read?.seq ?? 0))
      .map(declineLine),
    ...pendingFixStartLines(entries, read?.seq ?? 0),
  ];
  const messages = last.map(
    (entry) =>
      `The maintainer's ${last.length === 1 ? "last message" : "message"} (${new Date(entry.at).toISOString()}):\n${entry.text}`,
  );
  const answered =
    answer === undefined
      ? []
      : [
          `The previous model session's last answer (${new Date(answer.at).toISOString()}):\n${answer.text}`,
        ];
  return [
    section("Decisions the maintainer confirmed", decisions, "None yet."),
    section("Stories filed or edited", stories, "None yet."),
    section("Open questions", questions, "None."),
    ...(continued
      ? [
          [
            "This continues the planning session: the model session before this one ended, and you do not remember it. Pick up the conversation where it stopped.",
            ...(unread.length > 0
              ? [...answered, ...declines, ...messages]
              : [...messages, ...answered]),
          ].join("\n\n"),
        ]
      : []),
  ].join("\n\n");
}

/**
 * Records a story a confirmed proposal filed or edited (DIPO-450) in the record of the session the
 * model session `run` belongs to. A story already recorded with the same kind is not added again.
 * Does nothing for a run no record names.
 */
export function recordStoryEntry(
  office: OfficeHandle,
  run: string,
  entry: {
    readonly proposal: number;
    readonly story: string;
    readonly kind: "filed" | "edited";
    readonly at: number;
  },
): void {
  const session = planningSessionOfRun(office, run);
  if (session === null) return;
  const seen = office.get<{ seq: number }>(
    `select seq from planning_records
      where office_id = $office_id and session_id = $session and kind = 'story'
        and subject = $story and text = $text`,
    { session, story: entry.story, text: entry.kind },
  );
  if (seen !== null) return;
  addPlanningEntry(office, session, {
    kind: "story",
    run,
    subject: entry.story,
    proposal: entry.proposal,
    text: entry.kind,
    at: entry.at,
  });
}

/** What `/model` and `/effort` set for a thread (DIPO-547); a key not set is the office's default. */
export interface ThreadSettings {
  readonly model?: string;
  readonly effort?: string;
}

/** The thread's own choices: the newest `settings` entry of its record, none when it has none. */
export function threadSettings(entries: readonly PlanningEntry[]): ThreadSettings {
  const entry = entries.findLast((candidate) => candidate.kind === "settings");
  if (entry?.subject == null) return {};
  try {
    const parsed = JSON.parse(entry.subject) as { model?: unknown; effort?: unknown };
    return {
      ...(typeof parsed.model === "string" && parsed.model !== "" ? { model: parsed.model } : {}),
      ...(typeof parsed.effort === "string" && parsed.effort !== ""
        ? { effort: parsed.effort }
        : {}),
    };
  } catch {
    return {};
  }
}

/** The maintainer's messages a thread holds now: its goal and each message a rewind left in. */
export function liveMessageCount(entries: readonly PlanningEntry[]): number {
  return liveEntries(entries).filter((entry) => entry.kind === "goal" || entry.kind === "message")
    .length;
}
