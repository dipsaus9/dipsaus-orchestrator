// The chat's full-screen view (DIPO-449, DIPO-526, 0009, 0024): its own mode, opened with `5`. The office has one standing chat, so there is nothing to start: a message goes to
// `chat.message` with the place it is written from, and opens a thread when none is open. The view
// is one conversation column (DIPO-487): the thread's head, the answers as they stream in (`planning.output`), the proposals that still need
// a decision as compact cards, one line for each proposal that was confirmed, and one input at the
// foot for the next message. The thread is the engine's view
// (`OfficeStoreState.planning`, from the snapshot and the office stream), so a TUI that opens later
// shows the open session again, with its stored answers read with `work.outputRange` and the
// maintainer's messages the engine's view lists. The conversation is the whole planning session's,
// across its model sessions (DIPO-490): a fresh model session adds to it, one dim line marks the
// handover (DIPO-448), and between the end of a full context and the fresh session the view stays.
//
// The input (DIPO-479): Enter sends; Shift+Enter, Option+Enter or a backslash before Enter adds a
// line; Backspace erases, a paste keeps its line breaks. Esc goes back to home and leaves the
// session running. `Tab` opens and closes the stories fold-out (IN THIS PLAN, ON END).
//
// Cards (DIPO-450, DIPO-487): a proposal that is open, or failed with the lane's reason, shows as a
// card with its title, proposed tier and first story line. With an empty input, Up moves focus
// into the cards; Up and Down move between them; `c` confirms the focused card
// (`planning.confirm`), `x` declines it (`planning.decline`) and `e` puts it into the input as a
// form (`proposal-form.ts`) that Enter sends as `planning.edit` and Esc leaves unsent. Esc, or any
// other printable key, returns focus to the input and types there. A confirmed proposal leaves the
// cards at once and shows as one line, `filing…` and then `filed as DIPO-n`; a declined one leaves.
//
// Ending (DIPO-487, DIPO-497): `/end` then Enter asks to end; `Y` sends `planning.end`, and when
// the session filed or edited stories that stayed Refined, the view lists each one with the gate's
// first message and how to set it Ready later (the Queue's `space` and `Y`, or `dipo ready <ID>`)
// until a key is pressed. Any other key keeps the session open. Stories are set Ready only by the
// confirm and by `story.ready`, never by ending.

import { type OfficeStore, type OfficeStoreState } from "@dipsaus-orchestrator/client";
import {
  type ChatActivity,
  type ChatContext,
  type EngineError,
  type Clock,
  type LaneProgress,
  type PlanningProposalView,
  type PlanningQuestionBlock,
  type PlanningSummary,
  type PlanningTestPlan,
  type OfficeId,
  type PlanningView,
  type RunId,
} from "@dipsaus-orchestrator/contract";
import { Box, type Key } from "ink";
import { useEffect, useMemo, useRef, useState } from "react";

import type { TuiActions } from "./app";
import { type ActivityState, applyActivity, NO_ACTIVITY } from "./chat-activity";
import { type ChatCards, useChatCards } from "./chat-card-state";
import { cardChoices, dropTarget, sendLine } from "./chat-cards";
import { useSlash } from "./chat-slash-state";
import {
  type ChoicePicker,
  type LocalOutput,
  localRows,
  modelWord,
  pickerSpans,
  type ThreadRow,
} from "./chat-slash";
import {
  askSpans,
  answerSeconds,
  inputSpans,
  rewindSpans,
  waitsSpans,
  workingSpans,
} from "./chat-talk";
import {
  MENTION_ROWS,
  type MentionMenu,
  completeMention,
  mentionMatches,
  mentionQuery,
  mentionedPaths,
} from "./mentions";
import { batchedAppend } from "./batch";
import { type ChatArea, inChatArea } from "./chat-layout";
import type { Role } from "./colour";
import { composerKey } from "./composer";
import { truncate } from "./format";
import { waitsOn } from "./lane";
import type { Link } from "./links";
import { type MouseEvent, WHEEL_ROWS } from "./mouse";
import type { Display } from "./options";
import { proposalForm, readProposalForm } from "./proposal-form";
import {
  dialogAnswers,
  dialogKey,
  dialogRows,
  type DialogState,
  freshDialog,
} from "./question-dialog";
import { type Span, SpanLine } from "./spans";
import { DraftSaver, type ViewerStore } from "./viewer";
import {
  ConversationCache,
  conversationParts,
  latestLinks,
  type Transcript,
  type PendingMessage,
  type TranscriptPart,
  type TranscriptOptions,
  type TranscriptRow,
  transcriptRows,
} from "./transcript";
import { clockTime, glyphs } from "./views";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The lines of the input while it holds a proposal's form (DIPO-450). */
const FORM_ROWS = 16;

/** `chat.history` for the office, as the chat's Up reads it (DIPO-546). */
export type HistoryOutcome =
  | {
      readonly ok: true;
      readonly result: {
        readonly messages: readonly {
          readonly text: string;
          readonly at: string;
          readonly thread: string;
          readonly seq: number;
          readonly kind: "goal" | "message";
          readonly rewound: boolean;
        }[];
      };
    }
  | { readonly ok: false; readonly error: EngineError };

export type ReadHistory = (office: OfficeId) => Promise<HistoryOutcome>;

/** `chat.threads` for the office, as `/resume` lists them (DIPO-547). */
export type ThreadsOutcome =
  | { readonly ok: true; readonly result: { readonly threads: readonly ThreadRow[] } }
  | { readonly ok: false; readonly error: EngineError };

export type ReadThreads = (office: OfficeId) => Promise<ThreadsOutcome>;

/** What the planning view needs from the app around it. */
export interface PlanningArgs {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly state: OfficeStoreState;
  readonly setMessage: (message: string | null) => void;
  /** True, with the footer saying so, while offline: the caller sends nothing. */
  readonly refusedOffline: () => boolean;
  /** The place a message is written from: the room and the focused item (DIPO-526). */
  readonly context: () => ChatContext;
  /** What the viewer keeps between runs: the draft of each office. */
  readonly viewer: ViewerStore;
  /** The clock the cards' result lines read the time from (DIPO-525). */
  readonly clock: Clock;
  /** True in Chat full screen, the one surface that draws a question dialog (DIPO-557). */
  readonly drawsDialog: boolean;
  /** Opens the existing drop or discard prompt for a story, leaving the view (DIPO-525). */
  readonly startPrompt: (action: "drop" | "discard", story: string) => boolean;
  /** Enter on a link of the latest answer: opens it at its level (DIPO-529). */
  readonly openLink: (link: Link) => void;
}

/** The rewind picker (DIPO-549, chat-cli 04): the thread's messages, newest first, and the cursor. */
export interface RewindPicker {
  readonly rows: readonly { readonly seq: number; readonly text: string; readonly at: string }[];
  /** The cursor: 0 is `(current)`, which changes nothing; n is the nth message. */
  readonly at: number;
}

/** Two Esc within this many milliseconds are a double tap. */
const DOUBLE_ESC_MS = 1_000;

/** A story the session filed or edited that stayed Refined, with the gate's first message (DIPO-497). */
export interface StayedRefined {
  readonly story: string;
  readonly message: string;
}

/**
 * The end question (DIPO-487, DIPO-497): null `stayed` while it asks; once the session ended, the
 * stories that stayed Refined, listed until a key is pressed.
 */
export interface EndStep {
  readonly stayed: readonly StayedRefined[] | null;
}

export interface Planning {
  readonly view: PlanningView | null;
  readonly draft: string;
  readonly transcript: Transcript;
  /** What is under way: a start, a message or an end; null otherwise. */
  readonly sending: Sending | null;
  /** The end question, or null while the conversation has the keys. */
  readonly ending: EndStep | null;
  /** What the chat does while it answers: tool calls, thinking, progress and interrupts (DIPO-546). */
  readonly activity: ActivityState;
  /** An answer is in progress: Esc stops it (DIPO-546). */
  readonly answering: boolean;
  /** The card or proposal that asks now, in the place of the input (DIPO-546). */
  readonly asking: Asking | null;
  /** The rewind picker, in the place of the input, or null (DIPO-549). */
  readonly rewinding: RewindPicker | null;
  /** The `@` or `/` list under the input, or null while the draft asks for neither (DIPO-548, DIPO-547). */
  readonly menu: MentionMenu | null;
  /** The picker of `/model`, `/effort` or `/resume`, in the place of the input, or null (DIPO-547). */
  readonly choosing: ChoicePicker | null;
  /** What the last slash command left in the conversation, or null (DIPO-547). */
  readonly local: LocalOutput | null;
  /** `?` on an empty input listed the shortcuts in the place of the hint row (DIPO-547). */
  readonly shortcuts: boolean;
  /** The input holds an earlier message that Up recalled (DIPO-546). */
  readonly recalling: boolean;
  /** An Esc on a typed draft waits for a second one to clear it. */
  readonly clearing: boolean;
  /** The chat's action cards and what became of the ones sent (DIPO-525). */
  readonly chatCards: ChatCards;
  /** The number of the proposal whose form the input holds, or null. */
  readonly editing: number | null;
  /** The stories fold-out is open. */
  readonly rail: boolean;
  /**
   * The row after the last the conversation shows while scrolled up (DIPO-536), counted in the
   * thread's rows, or null while it follows the newest; one position for the panel, the dock and Chat
   * full screen.
   */
  readonly scroll: number | null;
  /** What the last drawn window held, and where the chat is on the screen (DIPO-536). */
  readonly window: ChatWindow;
  /** Scrolls the conversation `rows` up, or down when negative; down to the end follows again. */
  scrollBy(rows: number): void;
  /** Scrolls by a wheel report over the chat; false when the report is not over it. */
  wheel(event: MouseEvent): boolean;
  /** The links of the latest answer, and the one `tab` is on, or null (DIPO-529). */
  readonly links: readonly Link[];
  readonly link: number | null;
  /** The block of questions the maintainer answers now, and the dialog's state (DIPO-455), on the
   * surface that draws it only: Chat full screen (DIPO-557). Null elsewhere, so no other surface
   * takes a key for it. */
  readonly dialog: { readonly block: PlanningQuestionBlock; readonly state: DialogState } | null;
  /** The questions of the open block on any surface, for the line that says so; null without one. */
  readonly waiting: number | null;
  /** Whether this view takes the keys in the mode `mode`: the full-screen chat. */
  keysIn(mode: string): boolean;
  /** True when `input` leaves the full-screen chat for its room: the room digits, on an empty input. */
  leaveKey(input: string): boolean;
  /** Puts `text` in the input, as the retro's `d` does (DIPO-479, DIPO-526). */
  discuss(text: string): void;
  /** Sends `text` as a message of the chat, from the place the context names. */
  ask(text: string): void;
  onKey(input: string, key: Key): void;
}

/** What the chat last drew and where, written by the draw and read by PgUp, PgDn and the wheel. */
export interface ChatWindow {
  /** The conversation rows the window shows. */
  room: number;
  /** The rows of the thread. */
  total: number;
  area: ChatArea | null;
}

/** The scroll position of the thread: PgUp, PgDn and the wheel move it, a new thread resets it. */
function useScroll(session: string | null, office: string | null) {
  const [scroll, setScroll] = useState<number | null>(null);
  const window = useRef<ChatWindow>({ room: 0, total: 0, area: null }).current;
  useEffect(() => setScroll(null), [session, office]);
  const by = (rows: number) => {
    const { room, total } = window;
    const end = scroll === null || scroll >= total ? total : scroll;
    const next = Math.min(total, Math.max(Math.min(Math.max(1, room - 1), total), end - rows));
    setScroll(next >= total ? null : next);
  };
  const wheel = (event: MouseEvent): boolean => {
    const up = event.kind === "wheelUp";
    if (!up && event.kind !== "wheelDown") return false;
    if (!inChatArea(window.area, event.x, event.y)) return false;
    by(up ? WHEEL_ROWS : -WHEEL_ROWS);
    return true;
  };
  return {
    state: { scroll, window, scrollBy: by, wheel },
    /** PgUp and PgDn scroll a page; true when the key was one. */
    page: (key: Key): boolean => {
      if (!key.pageUp && !key.pageDown) return false;
      by(key.pageUp ? window.room : -window.room);
      return true;
    },
  };
}

/** The proposals a decision applies to: open ones, and those the lane could not file. */
const decidable = (proposal: PlanningProposalView) =>
  proposal.state === "open" || proposal.state === "failed";

/** Appends `chunk` to what is shown when it continues it; true when it did. */
function continues(have: number, from: number, to: number): boolean {
  return from <= have && to > have;
}

type Sending = "message" | "end" | "proposal" | "answer";

/** Sends one command; an error stays in the footer and the draft stays. */
function sendCommand(
  args: PlanningArgs,
  setSending: (sending: Sending | null) => void,
  which: Sending,
  request: { readonly command: string; readonly args: Record<string, unknown> },
  done: (result: unknown) => void,
): void {
  const { actions, state } = args;
  if (state.office === null) return;
  setSending(which);
  args.setMessage(null);
  void actions
    .sendCommand({
      office: state.office,
      ...request,
      requestId: actions.newRequestId(),
      confirmed: false,
    })
    .then((outcome) => {
      setSending(null);
      if (outcome.ok) done(outcome.result);
      else args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
    });
}

/**
 * The planning session's conversation (DIPO-490): every model session's stored output, read from
 * the start, then every `planning.output` that continues it (a gap is read again), with the
 * maintainer's messages and the handovers from the engine's view (`conversationParts`). It is
 * keyed by the session, so a fresh model session adds to it; it starts over for another session or
 * office.
 */
function useTranscript(
  args: PlanningArgs,
  pending: readonly OutgoingPart[],
  endNote: string | null,
): TranscriptPart[] {
  const { store, actions, state } = args;
  const view = state.planning;
  const session = view === null ? null : (view.session ?? view.run);
  const runs = view === null ? [] : (view.sessions?.map((model) => model.run) ?? [view.run]);
  const runKey = runs.join(",");
  const office = state.office;
  const [outputs, setOutputs] = useState<Readonly<Record<string, string>>>({});
  /** The byte offset of each run's stored output the transcript holds up to. */
  const have = useRef(new Map<string, number>());
  const syncing = useRef(new Set<string>());
  const again = useRef(new Set<string>());
  const known = useRef<readonly string[]>(runs);
  const syncer = useRef<(run: string) => Promise<void>>(async () => {});
  known.current = runs;

  useEffect(() => {
    have.current = new Map();
    syncing.current = new Set();
    again.current = new Set();
    setOutputs({});
    if (session === null || office === null) {
      syncer.current = async () => {};
      return;
    }
    const live = { cancelled: false };
    const { append, batcher } = batchedAppend(args.clock, setOutputs);
    const sync = async (run: string): Promise<void> => {
      if (syncing.current.has(run)) {
        again.current.add(run);
        return;
      }
      syncing.current.add(run);
      try {
        do {
          again.current.delete(run);
          for (;;) {
            const from = have.current.get(run) ?? 0;
            const outcome = await actions.readOutput({
              office,
              run: run as RunId,
              source: "worker",
              from,
            });
            if (live.cancelled || !outcome.ok || outcome.result.to <= from) break;
            have.current.set(run, outcome.result.to);
            append(run, outcome.result.text);
          }
        } while (again.current.has(run) && !live.cancelled);
      } finally {
        syncing.current.delete(run);
      }
    };
    syncer.current = sync;
    const stop = store.onPlanningOutput((chunk) => {
      const held = have.current.get(chunk.run) ?? 0;
      if (!known.current.includes(chunk.run) || live.cancelled || chunk.to <= held) return;
      if (!syncing.current.has(chunk.run) && continues(held, chunk.from, chunk.to)) {
        // Whole characters only: bytes already shown are cut off the front.
        const skip = held - chunk.from;
        have.current.set(chunk.run, chunk.to);
        append(
          chunk.run,
          skip === 0 ? chunk.text : decoder.decode(encoder.encode(chunk.text).subarray(skip)),
        );
        return;
      }
      void sync(chunk.run);
    });
    return () => {
      live.cancelled = true;
      batcher.stop();
      stop();
    };
  }, [session, office, store, actions, state.snapshots, args.clock]);

  // Each model session of the session is read once it is listed: a fresh one starts mid-session.
  useEffect(() => {
    for (const run of runKey === "" ? [] : runKey.split(",")) void syncer.current(run);
  }, [runKey, session, office, state.snapshots]);

  const cache = useRef(new ConversationCache());
  return useMemo(() => {
    const parts = conversationParts(view, outputs, pending, cache.current);
    return endNote === null ? parts : [...parts, { kind: "note", text: endNote }];
  }, [view, outputs, pending, endNote]);
}

/**
 * The one line for a thread that did not start or whose model session exited (DIPO-626), from the
 * ending the store keeps; null for any other ending, while a view is open, or when a failed message
 * already shows the same reason.
 */
export function endLine(
  state: Pick<OfficeStoreState, "planning" | "planningEnd">,
  parts: readonly OutgoingPart[],
): string | null {
  const end = state.planningEnd;
  if (end === null || state.planning !== null) return null;
  if (end.reason !== "start-failed" && end.reason !== "exited") return null;
  const why = end.detail ?? end.reason;
  if (parts.some((part) => part.pending?.state === "failed" && part.pending.reason === why)) {
    return null;
  }
  return end.reason === "start-failed"
    ? `the session did not start: ${why}`
    : `the session ended: ${why}`;
}

/** Sends one command of the planning view; `done` gets its result. */
type Send = (
  which: Sending,
  command: string,
  commandArgs: Record<string, unknown>,
  done: (result: unknown) => void,
) => void;

interface CardKeys {
  /** The card or proposal that asks now, with the choice the cursor is on, or null (DIPO-546). */
  readonly asking: Asking | null;
  /** The number of the proposal whose form the input holds, or null. */
  readonly editing: number | null;
  /** Handles a key of the asking card; false when it is not one of theirs. */
  onKey(input: string, key: Key): boolean;
  /** Sends the form in the input as `planning.edit`. */
  saveEdit(): void;
}

/**
 * What asks the maintainer now (DIPO-546, chat-cli): a proposal that needs a decision or one of the
 * chat's action cards, one at a time in the order they came, as the CLI asks before a tool runs.
 * The three choices are 1 Yes, 2 Edit or Copy, 3 No.
 */
export interface Asking {
  readonly kind: "proposal" | "card";
  readonly n: number;
  /** The choice the cursor is on, 0 to 2. */
  readonly choice: number;
  /** The folded part of a proposal's card is open (DIPO-621). */
  readonly more: boolean;
}

/** The key that opens and closes the rest of a proposal's card (DIPO-621). */
export const FOLD_KEY = "d";

/** True for the fold key on a proposal's card; a command card has nothing folded. */
function foldsCard(text: string, kind: Asking["kind"]): boolean {
  return text === FOLD_KEY && kind === "proposal";
}

/** What the card keys need of the input. */
interface CardInput {
  readonly draft: string;
  readonly setDraft: (draft: string) => void;
  readonly send: Send;
  readonly sending: boolean;
}

/** The stories a confirm's result names, as words. */
function filedWords(result: unknown): string {
  const stories = (result as { stories?: unknown } | null)?.stories;
  return Array.isArray(stories) && stories.length > 0 ? `: ${stories.join(", ")}` : "";
}

/**
 * Pure: the stories the session filed or edited that stayed Refined, each with the gate's first
 * message (DIPO-497). The lane's gate line of a story that stayed Refined reads `<ID> is Refined:
 * <messages>`, and its messages are joined with `; `.
 */
export function stayedRefined(view: PlanningView): StayedRefined[] {
  const marker = " is Refined: ";
  return (view.proposals ?? []).flatMap((item) =>
    (item.gate ?? []).flatMap((line): StayedRefined[] => {
      const at = line.indexOf(marker);
      if (at < 0) return [];
      const message = line.slice(at + marker.length).split("; ")[0] ?? "";
      return [{ story: line.slice(0, at), message }];
    }),
  );
}

/** What the cursor of an ask can be on. */
const CHOICES = 3;

/** A card or proposal that asks. */
type Ask = Pick<Asking, "kind" | "n">;

/** The proposal's form in the input (DIPO-450): Enter sends it as `planning.edit`, Esc leaves it unsent. */
function useProposalEdits(args: PlanningArgs, input: CardInput) {
  const [editing, setEditing] = useState<number | null>(null);
  const [kept, setKept] = useState("");
  const stop = () => {
    setEditing(null);
    input.setDraft(kept);
  };
  return {
    editing,
    start: (proposal: PlanningProposalView) => {
      setKept(input.draft);
      setEditing(proposal.n);
      input.setDraft(proposalForm(proposal.proposal));
    },
    save: () => {
      const original = (args.state.planning?.proposals ?? []).find((p) => p.n === editing);
      if (original === undefined) {
        stop();
        return;
      }
      const read = readProposalForm(original.proposal, input.draft);
      if (!read.ok) {
        args.setMessage(read.error);
        return;
      }
      if (args.refusedOffline()) return;
      input.send(
        "proposal",
        "planning.edit",
        { proposal: original.n, edited: read.proposal },
        () => {
          args.setMessage(`proposal ${original.n} edited`);
          stop();
        },
      );
    },
    cancel: () => {
      args.setMessage("the edit was not sent");
      stop();
    },
  };
}

/**
 * The keys of the ask (DIPO-546): the first proposal that needs a decision, then each of the chat's
 * action cards, takes the place of the input and asks as numbered choices. Up and Down move the
 * cursor, a digit picks and Enter confirms the cursor's choice, Esc is the third. 1 files a proposal
 * or sends a card's command as the maintainer's own; a command card that names a drop or a discard
 * opens the existing prompt, which asks first. 2 edits a proposal or copies a card's text. 3 declines.
 * Ctrl-R sends a failed card again.
 */
function useCards(
  args: PlanningArgs,
  input: CardInput,
  dialogOpen: () => boolean,
  chat: ChatCards,
): CardKeys {
  const proposals = (args.state.planning?.proposals ?? []).filter(decidable);
  const order: Ask[] = [
    ...proposals.map((card): Ask => ({ kind: "proposal", n: card.n })),
    ...chat.open.map((card): Ask => ({ kind: "card", n: card.n })),
  ];
  const edits = useProposalEdits(args, input);
  const first = order[0] ?? null;
  const name = first === null ? null : `${first.kind}:${first.n}`;
  const [moved, setMoved] = useState<{ readonly name: string | null; readonly choice: number }>({
    name: null,
    choice: 0,
  });
  const choice = moved.name === name ? moved.choice : 0;
  const [folded, setFolded] = useState<{ readonly name: string | null; readonly open: boolean }>({
    name: null,
    open: false,
  });
  const more = folded.name === name && folded.open;
  const asking: Asking | null =
    first === null || edits.editing !== null ? null : { ...first, choice, more };

  const decide = (proposal: number, command: "planning.confirm" | "planning.decline") => {
    if (input.sending || args.refusedOffline()) return;
    input.send("proposal", command, { proposal }, (result) =>
      args.setMessage(
        command === "planning.confirm"
          ? `proposal ${proposal} confirmed${filedWords(result)}`
          : `proposal ${proposal} declined`,
      ),
    );
  };
  const pickProposal = (pick: number, n: number) => {
    const proposal = proposals.find((item) => item.n === n);
    if (pick === 0) decide(n, "planning.confirm");
    else if (pick === 1 && proposal !== undefined) edits.start(proposal);
    else if (pick === 2) decide(n, "planning.decline");
  };
  const pickCard = (pick: number, n: number) => {
    const card = chat.views.find((item) => item.n === n);
    if (card === undefined) return;
    const prompt = dropTarget(card.card);
    if (cardChoices(card) === 2) {
      // A copy-only command card: 1 copies its line, 2 declines.
      if (pick === 1) chat.decline(n);
      else if (chat.copy(n)) chat.hide(n);
    } else if (pick === 2) chat.decline(n);
    else if (pick === 1) {
      if (chat.copy(n)) chat.hide(n);
    } else if (card.card.kind === "command" && card.run === undefined && prompt !== null) {
      // A drop or a discard line asks again at its own prompt.
      chat.startPrompt(n, prompt.action);
      chat.hide(n);
    } else chat.send(n);
  };
  const onKey = (text: string, key: Key): boolean => {
    if (dialogOpen()) return false;
    if (key.ctrl && text === "r" && chat.retry()) return true;
    if (edits.editing !== null) {
      if (!key.escape) return false;
      edits.cancel();
      return true;
    }
    if (asking === null) return false;
    const shown =
      asking.kind === "card" ? chat.views.find((item) => item.n === asking.n) : undefined;
    const choices = shown === undefined ? CHOICES : cardChoices(shown);
    const move = (to: number) => setMoved({ name, choice: Math.max(0, Math.min(choices - 1, to)) });
    const pick = (at: number) =>
      asking.kind === "proposal" ? pickProposal(at, asking.n) : pickCard(at, asking.n);
    // Tab and the page keys are the view's; the other keys do nothing while the ask has the input.
    if (key.tab || key.pageUp || key.pageDown) return false;
    if (key.upArrow) move(choice - 1);
    else if (key.downArrow) move(choice + 1);
    else if (key.return) pick(choice);
    else if (key.escape) pick(choices - 1);
    else if (foldsCard(text, asking.kind)) setFolded({ name, open: !more });
    else if (/^[1-3]$/.test(text) && Number(text) <= choices) pick(Number(text) - 1);
    return true;
  };
  return { asking, editing: edits.editing, onKey, saveEdit: edits.save };
}

/** The chat's action cards and the keys of every card, the proposals' too (DIPO-525). */
function useCardDeck(args: PlanningArgs, input: CardInput, dialogOpen: () => boolean) {
  const chat = useChatCards(args);
  return { chat, cards: useCards(args, input, dialogOpen, chat) };
}

/**
 * The dialog of the oldest unanswered question block (DIPO-455): its state is the maintainer's
 * choices so far, kept until the block is answered or left with Esc. Its keys come before the
 * input's; a key the dialog does not own goes on to the rest of the view. The dialog is open only
 * where it is drawn (DIPO-557): elsewhere the block only counts as `waiting`.
 */
function useQuestions(
  args: PlanningArgs,
  send: Send,
  sending: boolean,
  editing: number | null,
): {
  dialog: Planning["dialog"];
  waiting: number | null;
  onKey(input: string, key: Key): boolean;
} {
  const view = args.state.planning;
  const blocks = view?.questions ?? [];
  // A block is named by its thread and its id (DIPO-559); a dismissed one is hidden on this screen
  // only and stays answerable.
  const thread = view === null || view === undefined ? "" : (view.session ?? view.run);
  const [left, setLeft] = useState<string[]>([]);
  const keyOf = (id: string): string => `${thread}/${id}`;
  const block = blocks.find((candidate) => !left.includes(keyOf(candidate.id))) ?? null;
  const [state, setState] = useState<DialogState | null>(null);
  const blockKey = block === null ? null : keyOf(block.id);

  // A new block starts a new dialog.
  useEffect(() => {
    setState(block === null ? null : freshDialog(block));
  }, [blockKey]);

  const waiting = block !== null && state !== null && editing === null;
  const open = waiting && args.drawsDialog;
  const onKey = (input: string, key: Key): boolean => {
    if (!open || block === null || state === null) return false;
    const step = dialogKey(block, state, input, key);
    if (step === null) return false;
    setState(step.state);
    if (step.message !== undefined) args.setMessage(step.message);
    if (step.action === "dismiss") {
      setLeft((keys) => [...keys, keyOf(block.id)]);
      args.setMessage("the questions stay unanswered; write a message instead");
    } else if (step.action === "send" && !sending && !args.refusedOffline()) {
      send(
        "answer",
        "planning.answer",
        { thread, block: block.id, answers: dialogAnswers(step.state) },
        () => args.setMessage("answers sent"),
      );
    }
    return true;
  };
  return {
    dialog: open && block !== null && state !== null ? { block, state } : null,
    waiting: waiting && block !== null ? block.questions.length : null,
    onKey,
  };
}

/** A new office or session closes the end prompt of the old one. */
function useResets(
  run: string | null,
  office: string | null,
  setEnding: (ending: EndStep | null) => void,
): void {
  useEffect(() => setEnding(null), [run, office]);
}

/**
 * The input's text of each office, kept by the viewer between runs (DIPO-526): it survives every
 * mode and a restart, and an office has its own.
 */
function useDraft(
  viewer: ViewerStore,
  clock: Clock,
  office: string | null,
): readonly [string, (draft: string) => void] {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>(
    () => viewer.load().drafts,
  );
  // Written 250 ms after the last key and when the TUI closes (a write per key would lag the input).
  const saver = useMemo(() => new DraftSaver(viewer, clock), [viewer, clock]);
  useEffect(() => () => saver.flush(), [saver]);
  const draft = office === null ? "" : (drafts[office] ?? "");
  const setDraft = (text: string) => {
    if (office === null) return;
    const next = { ...drafts, [office]: text };
    if (text === "") delete next[office];
    setDrafts(next);
    saver.save(next);
  };
  return [draft, setDraft];
}

/**
 * The keys of the end question (DIPO-487, DIPO-497): it takes every key while it is open. `Y`
 * ends the session, and when stories stayed Refined the list stays up until a key is pressed;
 * any other key keeps the session open.
 */
function useEnd(
  args: PlanningArgs,
  send: Send,
  sending: boolean,
  ending: EndStep | null,
  setEnding: (ending: EndStep | null) => void,
): (input: string, key: Key) => void {
  const end = () => {
    if (sending || args.refusedOffline()) return;
    const stayed = args.state.planning === null ? [] : stayedRefined(args.state.planning);
    send("end", "planning.end", {}, () => {
      args.setMessage("planning session ended");
      setEnding(stayed.length === 0 ? null : { stayed });
    });
  };
  return (input) => {
    if (ending === null) return;
    if (ending.stayed !== null) setEnding(null);
    else if (input === "y" || input === "Y") end();
    else {
      args.setMessage("the session stays open");
      setEnding(null);
    }
  };
}

/**
 * What the chat does while it answers (DIPO-546): the `chat.activity` events of this thread, kept
 * from the TUI's start; another thread or office starts over.
 */
function useActivity(args: PlanningArgs, session: string | null): ActivityState {
  const { store, state } = args;
  const [activity, setActivity] = useState<ActivityState>(NO_ACTIVITY);
  const messages = useRef(0);
  messages.current = state.planning?.messages?.length ?? 0;
  useEffect(() => {
    setActivity(NO_ACTIVITY);
    if (session === null) return;
    return store.onOfficeEvent((event) => {
      if (event.type !== "chat.activity") return;
      const { thread, activity: next } = event.data as {
        thread: string;
        activity: ChatActivity;
      };
      if (thread !== session) return;
      setActivity((held) => applyActivity(held, next, messages.current));
    });
  }, [store, session, state.office]);
  return activity;
}

/**
 * The links of the latest answer and the one `tab` is on (DIPO-529): `tab` steps to the next and,
 * past the last, off; a new answer, session or office starts with none.
 */
function useLinks(
  transcript: Transcript,
  session: string | null,
  office: string | null,
  open: (link: Link) => void,
) {
  const links = useMemo(() => latestLinks(transcript), [transcript]);
  const [link, setLink] = useState<number | null>(null);
  useEffect(() => setLink(null), [links.length, session, office]);
  const picked = link === null ? undefined : links[link];
  return {
    links,
    link,
    clear: () => setLink(null),
    step: () => setLink((at) => (at === null ? 0 : at + 1 >= links.length ? null : at + 1)),
    /** Esc lets go of the link, the thread and the draft staying; Enter opens it. True when taken. */
    key(event: string): boolean {
      if (picked === undefined || (event !== "cancel" && event !== "send")) return false;
      setLink(null);
      if (event === "send") open(picked);
      return true;
    },
  };
}

/**
 * Sends `text` to the chat from the place the context names, with the `@` paths it names (DIPO-548);
 * the draft goes when it is the draft.
 */
function sendChat(
  args: PlanningArgs,
  outbox: Outbox,
  forget: () => void,
  text: string,
  then: () => void,
): void {
  if (args.refusedOffline()) return;
  const mentions = mentionedPaths(text);
  const paths = mentions.length === 0 ? {} : { mentions };
  // The input is clear and the message is drawn at once (DIPO-558); the engine's reply and its view
  // say what became of it.
  then();
  outbox.post(text, { text, context: args.context(), ...paths }, forget);
}

/** A message the maintainer sent that the engine's view does not list yet (DIPO-558). */
interface Outgoing {
  readonly key: number;
  readonly office: string;
  readonly text: string;
  /** The id `chat.message` replied with; none while the message is sending. */
  readonly id?: string;
  /** The thread the reply named, and whether the message opens it. */
  readonly thread?: string;
  readonly opens?: boolean;
  /** The view is the thread the message opened: its first message, which the view keeps apart. */
  readonly landed?: boolean;
  /** Why the command was refused. */
  readonly error?: string;
}

/** What the transcript draws of an outgoing message. */
export type OutgoingPart = {
  readonly text: string;
  readonly pending?: PendingMessage;
};

/** The store's failed messages the outbox does not hold and the maintainer did not clear (DIPO-626). */
function recovered(
  state: Pick<OfficeStoreState, "office" | "chatFailed">,
  held: readonly Outgoing[],
  dismissed: ReadonlySet<string>,
  nextKey: () => number,
): Outgoing[] {
  const { office } = state;
  if (office === null) return [];
  const known = new Set(held.map((item) => item.id));
  return Object.entries(state.chatFailed)
    .filter(([id]) => !known.has(id) && !dismissed.has(id))
    .map(([id, message]) => ({
      key: nextKey(),
      office,
      text: message.text,
      id,
      thread: message.thread,
    }));
}

/** The messages on their way, and how a new one is sent. */
interface Outbox {
  /** The messages not delivered yet, as parts the transcript draws. */
  readonly parts: readonly OutgoingPart[];
  /** The texts of the failed ones, newest first, which Up recalls. */
  readonly failed: readonly string[];
  /** Sends `request` as `chat.message`, behind the messages sent before it. */
  post(text: string, request: Record<string, unknown>, sent: () => void): void;
}

/**
 * The maintainer's messages on their way (DIPO-558): each is drawn as `sending` when Enter sends
 * it, as `queued` once the engine replied with its id and until the view lists it (matched by id),
 * and as `failed` with the reason when the command was refused or its session did not start. A
 * failed one stays until its text is sent again. The message that opens a thread is not in the
 * view's messages: it stays as the thread's first line while the view is that thread. Messages go
 * one after the other, so a second Enter while one is sending is sent behind it.
 */
function useOutbox(args: PlanningArgs): Outbox {
  const { actions, state } = args;
  const view = state.planning;
  const [items, setItems] = useState<readonly Outgoing[]>([]);
  const seq = useRef(0);
  const tail = useRef<Promise<void>>(Promise.resolve());
  const patch = (key: number, change: Partial<Outgoing>) =>
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  /** Failed messages the maintainer sent again or cleared: not rebuilt from the store (DIPO-626). */
  const dismissed = useRef(new Set<string>());
  const failure = (item: Outgoing): string | undefined =>
    item.error ?? (item.id === undefined ? undefined : state.chatFailed[item.id]?.reason);
  const listed = (item: Outgoing): boolean =>
    item.id !== undefined && view?.messages?.some((message) => message.id === item.id) === true;
  const opened = (item: Outgoing): boolean =>
    item.opens === true && item.thread !== undefined && view?.session === item.thread;
  // What the view lists leaves the outbox; a message that opened a thread stays while it is shown.
  // A failed message stays whether or not it landed and whether or not its view exists, and the
  // store's failed messages come back into the outbox after a remount (DIPO-626).
  useEffect(() => {
    const next: Outgoing[] = items
      .filter((item) => failure(item) !== undefined || !listed(item))
      .filter((item) => !(item.landed === true && !opened(item) && failure(item) === undefined))
      .map((item) =>
        opened(item) && failure(item) === undefined && item.landed !== true
          ? { ...item, landed: true }
          : item,
      );
    next.push(...recovered(state, next, dismissed.current, () => (seq.current += 1)));
    if (next.length !== items.length || next.some((item, i) => item !== items[i])) setItems(next);
  });
  const here = items.filter((item) => item.office === state.office);
  const parts = useMemo(
    (): OutgoingPart[] => [
      ...here
        .filter((item) => item.landed === true && failure(item) === undefined)
        .map((item) => ({ text: item.text })),
      ...here
        .filter((item) => item.landed !== true || failure(item) !== undefined)
        .map((item): OutgoingPart => {
          const reason = failure(item);
          const pending: PendingMessage =
            reason !== undefined
              ? { state: "failed", reason }
              : { state: item.id === undefined ? "sending" : "queued" };
          return { text: item.text, pending };
        }),
    ],
    [items, state.chatFailed, state.office],
  );
  const failed = here.filter((item) => failure(item) !== undefined).map((item) => item.text);
  return {
    parts,
    failed: failed.toReversed(),
    post(text, request, sent) {
      const office = state.office;
      if (office === null) return;
      const key = (seq.current += 1);
      // A failed message sent again is the same message: the old one goes.
      const again = items.filter((item) => item.text === text && failure(item) !== undefined);
      for (const item of again) if (item.id !== undefined) dismissed.current.add(item.id);
      for (const [id, message] of Object.entries(state.chatFailed)) {
        if (message.text === text) dismissed.current.add(id);
      }
      setItems((list) => [
        ...list.filter((item) => !(item.text === text && failure(item) !== undefined)),
        { key, office, text },
      ]);
      tail.current = tail.current
        .then(() =>
          actions.sendCommand({
            office,
            command: "chat.message",
            args: request,
            requestId: actions.newRequestId(),
            confirmed: false,
          }),
        )
        .then((outcome) => {
          if (!outcome.ok) return patch(key, { error: outcome.error.message });
          const result = outcome.result as { message?: string; thread?: string; outcome?: string };
          sent();
          if (result.message === undefined) {
            setItems((list) => list.filter((item) => item.key !== key));
          } else {
            patch(key, {
              id: result.message,
              ...(result.thread === undefined ? {} : { thread: result.thread }),
              opens: result.outcome === "opened",
            });
          }
        })
        .catch((error: unknown) => patch(key, { error: String(error) }));
    },
  };
}

/**
 * The `@` menu (DIPO-548): open while the draft ends with an `@` word that matches a path of the
 * base copy. Up and Down move its cursor, Tab completes the cursor's path, and Esc closes it until
 * the draft changes.
 */
function useMention(files: readonly string[], draft: string, setDraft: (draft: string) => void) {
  const [closed, setClosed] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ query: "", focus: 0 });
  const query = mentionQuery(draft);
  const rows =
    query === null || closed === draft ? [] : mentionMatches(files, query).slice(0, MENTION_ROWS);
  const focus = cursor.query === query ? Math.min(cursor.focus, rows.length - 1) : 0;
  const menu: MentionMenu | null = rows.length === 0 ? null : { rows, focus };
  return {
    menu,
    /** A key for the menu; true when it took it. */
    key(key: Key): boolean {
      if (menu === null || query === null) return false;
      if (key.upArrow || key.downArrow) {
        const step = key.upArrow ? -1 : 1;
        setCursor({ query, focus: (focus + step + rows.length) % rows.length });
        return true;
      }
      if (key.tab) {
        setDraft(completeMention(draft, rows[focus] ?? ""));
        return true;
      }
      if (key.escape) {
        setClosed(draft);
        return true;
      }
      return false;
    },
  };
}

/**
 * The maintainer's earlier messages for Up (DIPO-546): `chat.history` is read on the first Up and
 * again after a message was sent; Up goes back one message, Down forward, and past the newest the
 * draft that was there comes back. Typing leaves the recall; Esc clears the input.
 */
function useHistory(
  args: PlanningArgs,
  draft: string,
  setDraft: (draft: string) => void,
  failed: readonly string[],
) {
  const { actions, state } = args;
  const office = state.office;
  const [recall, setRecall] = useState<{ readonly at: number; readonly kept: string } | null>(null);
  const loaded = useRef<{
    readonly office: string | null;
    readonly texts: readonly string[];
  } | null>(null);
  /** A message that failed is recalled first, as the newest (DIPO-558). */
  const before = (texts: readonly string[]) => [
    ...failed,
    ...texts.filter((text) => !failed.includes(text)),
  ];
  /** The messages, read once and kept until `forget`. */
  const read = async (): Promise<readonly string[]> => {
    if (loaded.current?.office === office) return before(loaded.current.texts);
    if (office === null) return before([]);
    const outcome = await actions.readHistory(office);
    const texts = outcome.ok ? outcome.result.messages.map((message) => message.text) : [];
    loaded.current = { office, texts };
    return before(texts);
  };
  const show = (at: number, kept: string, texts: readonly string[]) => {
    setRecall({ at, kept });
    setDraft(texts[at] ?? "");
  };
  return {
    recalling: recall !== null,
    /** Up and Down while the input is empty or holds a recalled message; true when taken. */
    key(key: Key): boolean {
      if (!key.upArrow && !key.downArrow) return false;
      if (recall === null && (draft !== "" || key.downArrow)) return false;
      void read().then((texts) => {
        if (texts.length === 0) return;
        if (key.upArrow) {
          const at = recall === null ? 0 : Math.min(texts.length - 1, recall.at + 1);
          if (at >= 0) show(at, recall?.kept ?? draft, texts);
        } else if (recall !== null) {
          if (recall.at === 0) {
            setRecall(null);
            setDraft(recall.kept);
          } else show(recall.at - 1, recall.kept, texts);
        }
      });
      return true;
    },
    /** Esc clears the recalled message; true when there was one. */
    clear(): boolean {
      if (recall === null) return false;
      setRecall(null);
      setDraft(recall.kept);
      return true;
    },
    leave: () => setRecall(null),
    /** A message was sent: the next Up reads the history again. */
    forget: () => {
      loaded.current = null;
      setRecall(null);
    },
  };
}

/**
 * Esc twice rewinds (DIPO-549, chat-cli 04): the second Esc of a double tap, on an empty input with
 * nothing running, reads the thread's messages and opens the picker; Up and Down move its cursor,
 * Enter sends `chat.rewind` for the message and puts its text in the input to edit, Esc closes it.
 */
function useRewind(
  args: PlanningArgs,
  thread: string | null,
  setDraft: (draft: string) => void,
  forgetHistory: () => void,
) {
  const { actions, state } = args;
  const [picker, setPicker] = useState<RewindPicker | null>(null);
  const lastEsc = useRef<number | null>(null);
  const [armed, setArmed] = useState(false);
  const open = async () => {
    if (state.office === null || thread === null) return;
    const outcome = await actions.readHistory(state.office);
    const rows = !outcome.ok
      ? []
      : outcome.result.messages
          .filter((m) => m.thread === thread && m.kind === "message" && !m.rewound)
          .map((m) => ({ seq: m.seq, text: m.text, at: m.at }));
    if (rows.length === 0) return args.setMessage("no message of this thread to rewind to yet");
    setPicker({ rows, at: 1 });
  };
  const rewind = (message: number) => {
    if (state.office === null || thread === null || args.refusedOffline()) return;
    setPicker(null);
    void actions
      .sendCommand({
        office: state.office,
        command: "chat.rewind",
        args: { thread, message },
        requestId: actions.newRequestId(),
        confirmed: false,
      })
      .then((outcome) => {
        if (!outcome.ok) return args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
        forgetHistory();
        setDraft((outcome.result as { text?: string } | null)?.text ?? "");
      });
  };
  return {
    picker,
    /** The first Esc of a double tap on a typed draft was pressed: the hint offers the clear. */
    armed,
    /**
     * An Esc that did nothing else; true when it was the second of a double tap. On a typed draft
     * the second Esc empties the input, on an empty one it opens the picker.
     */
    tap(typed = false): boolean {
      const now = args.clock.now();
      const second = lastEsc.current !== null && now - lastEsc.current <= DOUBLE_ESC_MS;
      lastEsc.current = second ? null : now;
      setArmed(typed && !second);
      if (second) {
        if (typed) setDraft("");
        else void open();
      }
      return second;
    },
    /** The keys of the picker while it is open, true when taken; any key but Esc ends a double tap. */
    key(key: Key): boolean {
      if (!key.escape) {
        lastEsc.current = null;
        if (armed) setArmed(false);
      }
      if (picker === null) return false;
      if (key.escape) setPicker(null);
      else if (key.upArrow) setPicker({ ...picker, at: Math.max(0, picker.at - 1) });
      else if (key.downArrow) {
        setPicker({ ...picker, at: Math.min(picker.rows.length, picker.at + 1) });
      } else if (key.return) {
        const row = picker.rows[picker.at - 1];
        if (row === undefined) setPicker(null);
        else rewind(row.seq);
      }
      return true;
    },
  };
}

/** Sends `chat.interrupt` for the answer in progress; the messages it held come back to the input. */
function interruptAnswer(args: PlanningArgs, draft: string, setDraft: (draft: string) => void) {
  const { actions, state } = args;
  if (state.office === null || args.refusedOffline()) return;
  void actions
    .sendCommand({
      office: state.office,
      command: "chat.interrupt",
      args: {},
      requestId: actions.newRequestId(),
      confirmed: false,
    })
    .then((outcome) => {
      if (!outcome.ok) {
        args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
        return;
      }
      const returned = (outcome.result as { returned?: readonly string[] } | null)?.returned ?? [];
      if (returned.length > 0)
        setDraft([...returned, draft].filter((text) => text !== "").join("\n"));
    });
}

/**
 * Esc stops the answer in progress; then it clears a recalled message; then a second Esc in a row
 * empties a typed draft, or on an empty input opens the rewind picker. Chat stays open.
 */
function escape(
  args: PlanningArgs,
  on: {
    readonly answering: boolean;
    readonly draft: string;
    readonly setDraft: (draft: string) => void;
    readonly history: ReturnType<typeof useHistory>;
    readonly rewinding: ReturnType<typeof useRewind>;
  },
): void {
  args.setMessage(null);
  if (on.answering) interruptAnswer(args, on.draft, on.setDraft);
  else if (!on.history.clear()) on.rewinding.tap(on.draft !== "");
}

/** `/end` was sent: the draft goes and the end question asks. */
function askEnd(setDraft: (draft: string) => void, setEnding: (step: EndStep) => void): void {
  setDraft("");
  setEnding({ stayed: null });
}

/** True while a key leaves Chat for the room: the room digits, on an empty input with nothing asking. */
function leavesChat(
  input: string,
  on: { readonly empty: boolean; readonly stepping: boolean; readonly asking: boolean },
): boolean {
  if (!on.empty || on.stepping) return false;
  return !on.asking && /^[1-46]$/.test(input);
}

/** What a key is routed with: the view's own state and what takes keys before the input does. */
interface KeyParts {
  readonly args: PlanningArgs;
  readonly view: PlanningView | null;
  readonly draft: string;
  readonly setDraft: (draft: string) => void;
  readonly answering: boolean;
  /** A message, a proposal or an end is on its way. */
  readonly sending: boolean;
  readonly cards: ReturnType<typeof useCardDeck>["cards"];
  readonly questions: ReturnType<typeof useQuestions>;
  readonly scrolled: ReturnType<typeof useScroll>;
  readonly mention: ReturnType<typeof useMention>;
  readonly message: (text: string, then: () => void) => void;
  readonly toggleRail: () => void;
  readonly history: ReturnType<typeof useHistory>;
  readonly rewinding: ReturnType<typeof useRewind>;
  readonly slash: ReturnType<typeof useSlash>;
  readonly linked: ReturnType<typeof useLinks>;
}

/** Enter on the draft: saves a proposal's form, runs a slash command or sends the message. */
function submitDraft(on: KeyParts): void {
  const text = on.draft.trim();
  if (on.sending) return;
  if (on.cards.editing !== null) return on.cards.saveEdit();
  if (text === "" && on.slash.menu === null) return on.args.setMessage("write a message first");
  if (on.slash.submit(text)) return;
  on.message(text, () => {
    on.setDraft("");
    on.slash.clearLocal();
  });
}

/** A key nothing else took: Tab, the recall of Up, then the composer's own keys. */
function inputKey(on: KeyParts, input: string, key: Key): void {
  const { args, view, draft, setDraft, history, slash, linked } = on;
  if (key.tab) {
    if (view === null) return;
    if (linked.links.length > 0) linked.step();
    else on.toggleRail();
    return;
  }
  if (on.cards.editing === null && history.key(key)) return;
  const event = composerKey(draft, input, key);
  if (linked.key(event.kind)) return;
  if (event.kind === "cancel") {
    if (!on.answering && slash.dismiss()) return;
    escape(args, { answering: on.answering, draft, setDraft, history, rewinding: on.rewinding });
  } else if (event.kind === "send") submitDraft(on);
  else if (event.kind === "edit") {
    linked.clear();
    history.leave();
    setDraft(event.draft);
  }
}

/** Routes a key: what takes it before the input does, in this order, then the input. */
function routeKey(on: KeyParts, input: string, key: Key): void {
  const { cards, slash } = on;
  const taken = [
    () => on.rewinding.key(key),
    () => slash.pickerKey(input, key),
    () => cards.editing === null && cards.asking === null && slash.shortcutKey(input, key),
    () => on.scrolled.page(key),
    () => on.questions.onKey(input, key),
    () => cards.onKey(input, key),
    () => on.mention.key(key),
    () => slash.menuKey(key),
  ].some((took) => took());
  if (!taken) inputKey(on, input, key);
}

/** The planning view's state; always mounted, so an open draft survives a visit to another mode. */
export function usePlanning(args: PlanningArgs): Planning {
  const { state } = args;
  const view = state.planning;
  const office = state.office;
  const session = view === null ? null : (view.session ?? view.run);
  const [draft, setDraft] = useDraft(args.viewer, args.clock, office);
  const [sending, setSending] = useState<Sending | null>(null);
  const [rail, setRail] = useState(false);
  const [ending, setEnding] = useState<EndStep | null>(null);
  const outbox = useOutbox(args);
  const transcript = useTranscript(args, outbox.parts, endLine(args.state, outbox.parts));
  const activity = useActivity(args, session);
  const linked = useLinks(transcript, session, office, args.openLink);
  const scrolled = useScroll(session, office);
  const history = useHistory(args, draft, setDraft, outbox.failed);
  const mention = useMention(view?.files ?? [], draft, setDraft);
  const rewinding = useRewind(args, session, setDraft, history.forget);
  useResets(session, office, setEnding);
  const send: Send = (which, command, commandArgs, done) =>
    sendCommand(args, setSending, which, { command, args: commandArgs }, done);
  const { chat, cards } = useCardDeck(
    args,
    { draft, setDraft, send, sending: sending !== null },
    () => questions.dialog !== null,
  );
  const questions = useQuestions(args, send, sending !== null, cards.editing);
  const endKey = useEnd(args, send, sending !== null, ending, setEnding);
  const answering = view?.state === "working";

  const message = (text: string, then: () => void) =>
    sendChat(args, outbox, history.forget, text, then);
  const slash = useSlash(args, view, draft, setDraft, {
    message,
    askEnd: () => askEnd(setDraft, setEnding),
    parts: transcript,
  });

  const keys: KeyParts = {
    args,
    view,
    draft,
    setDraft,
    answering,
    sending: sending !== null,
    cards,
    questions,
    scrolled,
    mention,
    message,
    toggleRail: () => setRail((open) => !open),
    history,
    rewinding,
    slash,
    linked,
  };
  const onKey = (input: string, key: Key) =>
    ending !== null ? endKey(input, key) : routeKey(keys, input, key);

  return {
    view,
    draft,
    transcript,
    sending,
    ending,
    activity,
    answering,
    asking: state.planning === null || questions.dialog !== null ? null : cards.asking,
    rewinding: rewinding.picker,
    recalling: history.recalling,
    clearing: rewinding.armed,
    menu: slash.menu ?? mention.menu,
    choosing: slash.picker,
    local: slash.local,
    shortcuts: slash.shortcuts,
    chatCards: chat,
    editing: cards.editing,
    rail,
    links: linked.links,
    link: linked.link,
    ...scrolled.state,
    dialog: questions.dialog,
    waiting: questions.waiting,
    keysIn: (mode) => mode === "planning",
    leaveKey: (input) =>
      leavesChat(input, {
        empty: draft === "",
        stepping:
          ending !== null ||
          questions.dialog !== null ||
          slash.picker !== null ||
          rewinding.picker !== null,
        asking: cards.asking !== null || cards.editing !== null,
      }),
    discuss: setDraft,
    ask: (text) => message(text, slash.clearLocal),
    onKey,
  };
}

/**
 * The thread line above the conversation (chat-cli 01): which thread, its title, the model and the
 * effort it thinks with, in subtle; without a thread, what to do.
 */
export function headRow(view: PlanningView | null, columns: number, display: Display): string {
  const { dot, ellipsis } = glyphs(display.ascii);
  if (view === null) return " no thread yet · write a message to start one".replaceAll("·", dot);
  const title = truncate(
    (view.title ?? view.goal).replace(/\s+/g, " "),
    Math.max(10, columns - 40),
    ellipsis,
  );
  return [
    ...(view.thread === undefined ? [] : [`thread ${view.thread.n} of ${view.thread.of}`]),
    title,
    modelWord(view.model),
    ...(view.effort === undefined ? [] : [`${view.effort} effort`]),
  ]
    .join(` ${dot} `)
    .replace(/^/, " ");
}

/** Pure: the line of the latest refused proposal block and its problems; none without one. */
export function refusalLines(view: PlanningView, columns: number, display: Display): string[] {
  const latest = view.refusals?.at(-1);
  if (latest === undefined) return [];
  const { ellipsis } = glyphs(display.ascii);
  return [
    truncate(
      `refused a proposal at ${clockTime(Date.parse(latest.at))}: ${latest.problems.join("; ")}`,
      Math.max(10, columns - 4),
      ellipsis,
    ),
  ];
}

/** A proposal's title, proposed tier and role: what a card and the end list call it. */
function proposalHead(proposal: PlanningProposalView["proposal"]): {
  title: string;
  tier?: string;
} {
  switch (proposal.kind) {
    case "story":
    case "refine":
      return { title: proposal.title, tier: `${proposal.tier} · ${proposal.role}` };
    case "fix":
      return { title: `fix: ${proposal.title}`, tier: `S · ${proposal.role}` };
    case "edit":
      return {
        title: `edit ${proposal.id}${proposal.title === undefined ? "" : `: ${proposal.title}`}`,
      };
    case "split":
      return {
        title: `split ${proposal.id} + ${proposal.story.title}`,
        tier: `${proposal.story.tier} · ${proposal.story.role}`,
      };
    case "drop":
      return { title: `drop ${proposal.draft}` };
    case "role":
      return { title: `add role ${proposal.name} · ${proposal.roleKind ?? "code"}` };
    case "role-edit":
      return { title: `edit role ${proposal.name}` };
    case "role-remove":
      return { title: `remove role ${proposal.name}` };
    case "memory":
      return {
        title: `${proposal.action} rule: ${proposal.text ?? proposal.rule ?? ""}`,
      };
    default:
      return { title: String((proposal as { kind?: unknown }).kind ?? "proposal") };
  }
}

/** A card's second line: the story line of a story, else why it is proposed. */
function firstLine(proposal: PlanningProposalView["proposal"]): string {
  const line =
    (proposal.kind === "story" || proposal.kind === "refine" || proposal.kind === "fix") &&
    proposal.storyLine !== undefined
      ? proposal.storyLine
      : (proposal.kind === "role" || proposal.kind === "role-edit") &&
          proposal.purpose !== undefined
        ? proposal.purpose
        : proposal.why;
  return line.replace(/\s+/g, " ");
}

/**
 * The summaries a proposal carries, each with the part it belongs to (DIPO-505); a proposal from an
 * engine before the summary has none.
 */
function summariesOf(
  proposal: PlanningProposalView["proposal"],
): { readonly label: string; readonly summary: PlanningSummary }[] {
  switch (proposal.kind) {
    case "story":
    case "refine":
    case "fix":
    case "edit":
      return proposal.summary === undefined ? [] : [{ label: "", summary: proposal.summary }];
    case "split":
      return [
        { label: "new story ", summary: proposal.story.summary },
        { label: "edit ", summary: proposal.edit.summary },
      ].filter((part) => part.summary !== undefined);
    default:
      return [];
  }
}

/**
 * A card's kind and problem line, `bug: the probe fails on a short file`, from the first brief the
 * proposal carries; null for a proposal stored before the brief (DIPO-615).
 */
function briefLine(proposal: PlanningProposalView["proposal"]): string | null {
  const brief = summariesOf(proposal).find(({ summary }) => summary.brief !== undefined)?.summary
    .brief;
  return brief === undefined ? null : `${brief.change}: ${brief.problem}`;
}

/**
 * The rows of the summary of a focused card stored before the brief (DIPO-615): what it does not
 * do, each ADR line and the risks.
 */
function summaryRows(
  proposal: PlanningProposalView["proposal"],
  width: number,
  ellipsis: string,
): Row[] {
  const rows: Row[] = [];
  const add = (text: string, role: Role = "fg") =>
    rows.push({ text: truncate(text, width, ellipsis), role });
  for (const { label, summary } of summariesOf(proposal)) {
    add(`    ${label}does not do:`, "dim");
    if (summary.notDoing.length === 0) add("      none");
    for (const item of summary.notDoing) add(`      - ${item}`);
    add(`    ${label}ADR lines that change:`, "dim");
    if (summary.adrLines.length === 0) add("      none");
    for (const line of summary.adrLines) {
      add(`      - ${line.file}, section ${line.section}`);
      add(`        was: ${line.quote ?? "(new line)"}`, "dim");
      add(`        becomes: ${line.becomes}`);
    }
    add(`    ${label}risks:`, "dim");
    if (summary.risks.length === 0) add("      none");
    for (const risk of summary.risks) add(`      - ${risk.kind}: ${risk.text}`);
  }
  return rows;
}

/** One row of the view: its text, and the role it is painted in. */
export interface Row {
  readonly text: string;
  readonly role?: Role;
  readonly bold?: boolean;
}

/** Pure: what a confirmed proposal's line says: where it waits while filing, then where it was filed. */
function filingWords(
  item: PlanningProposalView,
  lane: LaneProgress | null,
  ellipsis: string,
): string {
  if (item.state === "filing") {
    return `filing${ellipsis}${lane === null ? "" : ` waiting for ${waitsOn(lane)}`}`;
  }
  const ids = item.stories ?? [];
  return `${item.onBase === true ? "on the base" : "filed"}${ids.length === 0 ? "" : ` as ${ids.join(", ")}`}`;
}

/**
 * Pure: a confirmed fix's line (0026): `fix · filing…`, then `filed DIPO-n · starts when its filing
 * lands`, or `filed DIPO-n Refined, not started:` with the gate's first message, then where its
 * story is: started, merged or parked.
 */
function fixWords(
  item: PlanningProposalView,
  lane: LaneProgress | null,
  ellipsis: string,
): { readonly text: string; readonly mark: "pending" | "met" | "failed" } {
  if (item.state === "filing")
    return { text: `fix · ${filingWords(item, lane, ellipsis)}`, mark: "pending" };
  const id = (item.stories ?? []).join(", ");
  const filed = `filed${id === "" ? "" : ` ${id}`}`;
  const refined = (item.gate ?? []).find((line) => line.includes(" is Refined: "));
  if (refined !== undefined) {
    const why = refined.slice(refined.indexOf(" is Refined: ") + " is Refined: ".length);
    return { text: `${filed} Refined, not started: ${why}`, mark: "failed" };
  }
  const start = item.fixStart;
  switch (start?.state) {
    case "started":
    case "merged":
    case "parked":
      return {
        text: `${filed} · ${start.state}`,
        mark: start.state === "parked" ? "failed" : "met",
      };
    case "refused":
      return {
        text: `${filed} · not started: ${start.why ?? "the pickup check refused it"}`,
        mark: "failed",
      };
    case "cancelled":
      return {
        text: `${filed} · start cancelled${start.why === undefined ? "" : `: ${start.why}`}`,
        mark: "failed",
      };
    default:
      return { text: `${filed} · starts when its filing lands`, mark: "met" };
  }
}

/**
 * Pure: what the conversation shows of the proposals (DIPO-487): a line for each confirmed one,
 * `filing…` (with the backlog PR it waits on and its CI, from the lane's progress, DIPO-481) and
 * then `filed as DIPO-n`, with what the Ready gate decided. One that still needs a decision asks in
 * the place of the input (`askSpans`); a declined one shows nothing.
 */
export function filingRows(
  view: PlanningView,
  lane: LaneProgress | null,
  width: number,
  display: Display,
): Span[][] {
  const glyph = glyphs(display.ascii);
  const { ellipsis, met } = glyph;
  const rows: Span[][] = [];
  for (const item of view.proposals ?? []) {
    if (item.state !== "filing" && item.state !== "filed") continue;
    const { title } = proposalHead(item.proposal);
    const filed = item.state === "filed";
    const fix = item.proposal.kind === "fix" ? fixWords(item, lane, ellipsis) : null;
    const mark = fix === null ? (filed ? met : " ") : glyph[fix.mark];
    rows.push([
      {
        text: truncate(
          ` ${mark} ${fix === null ? filingWords(item, lane, ellipsis) : fix.text} · ${title}`,
          width,
          ellipsis,
        ),
        role: fix?.mark === "failed" ? "danger" : filed ? "success" : "subtle",
      },
    ]);
    // What the Ready gate decided as each story was filed: Ready, or Refined and why (DIPO-495).
    for (const line of item.gate ?? []) {
      rows.push([{ text: truncate(`   ${line}`, width, ellipsis), role: "subtle" }]);
    }
  }
  return rows;
}

/**
 * The one line of each card the maintainer answered with 1 (07-states.txt, DIPO-525): sending, sent
 * or failed, in place under the conversation. `gutter` is the cells before it.
 */
export function cardLines(planning: Planning, ascii: boolean, gutter: number): Span[][] {
  const { views, sends } = planning.chatCards;
  return views.flatMap((card): Span[][] => {
    const send = sends.get(card.n);
    return send === undefined
      ? []
      : [[{ text: " ".repeat(gutter) }, ...sendLine(card, send, ascii)]];
  });
}

/**
 * The review line of a card (0026, DIPO-596), under its summary: the open findings of the separate
 * review, each with its kind, evidence and change, or why the review was not done. Nothing for a
 * pass.
 */
function reviewWords(item: PlanningProposalView): string[] {
  const { review } = item;
  if (review === undefined) return [];
  const findings = review.findings ?? [];
  return [
    ...(review.notDone === undefined ? [] : [`review: not done (${review.notDone})`]),
    ...(findings.length === 0
      ? []
      : [
          `review: ${findings.length === 1 ? "1 open finding" : `${findings.length} open findings`} after ${review.round === 1 ? "1 review" : `${review.round} reviews`}`,
          ...findings.map(
            (finding) => `  - ${finding.kind}: ${finding.evidence} Change: ${finding.change}`,
          ),
        ]),
  ];
}

/**
 * The words of a proposal: its title and tier, why, what it changes and what failed. Only the
 * focused card, the one that asks, shows its summary; any other shows the kind and the problem.
 */
export function proposalWords(item: PlanningProposalView, focused = true, more = false): string[] {
  const { title, tier } = proposalHead(item.proposal);
  const brief = briefOf(item.proposal);
  if (focused && brief !== null) {
    return [...briefCard(item, brief, tier, more), ...reviewWords(item), ...failedWords(item)];
  }
  const lines = [`${title}${tier === undefined ? "" : ` · ${tier}`}`, firstLine(item.proposal)];
  if (item.proposal.kind === "fix") lines.push(`cause: ${item.proposal.cause}`);
  if (focused) {
    const summary = summaryRows(item.proposal, 10_000, "…");
    lines.push(...summary.map((row) => row.text.slice(2)));
  } else {
    const line = briefLine(item.proposal);
    if (line !== null) lines.push(line);
  }
  lines.push(...reviewWords(item));
  lines.push(...failedWords(item));
  return lines;
}

function failedWords(item: PlanningProposalView): string[] {
  return item.state === "failed" ? [`failed: ${item.detail ?? "not filed"}`] : [];
}

/** The first brief a proposal carries, or null for one stored before the brief (DIPO-615). */
function briefOf(proposal: PlanningProposalView["proposal"]): PlanningSummary["brief"] | null {
  return (
    summariesOf(proposal).find(({ summary }) => summary.brief !== undefined)?.summary.brief ?? null
  );
}

/** The width of the label column of a focused card's sections (DIPO-621). */
export const LABEL_WIDTH = 10;

/**
 * A focused story card (DIPO-621): a header line, the title, then the problem with its cause, the
 * solution and the how, numbered, each in a label column that wraps under its text; one folded line
 * says what else the card holds, and `more` lists it.
 */
function briefCard(
  item: PlanningProposalView,
  brief: NonNullable<PlanningSummary["brief"]>,
  tier: string | undefined,
  more: boolean,
): string[] {
  const { proposal } = item;
  const story = (proposal.kind === "split" ? proposal.story : proposal) as Partial<{
    type: string;
    milestone: string;
  }>;
  const header = [
    `#${item.n}`,
    proposal.kind,
    story.type,
    tier?.split(" · ")[0],
    story.milestone,
  ].filter((part) => part !== undefined);
  const label = (name: string, text: string) => `${name.padEnd(LABEL_WIDTH)}${text}`;
  const pad = " ".repeat(LABEL_WIDTH);
  const how = brief.how.split("\n");
  const lines = [
    header.join(" · "),
    proposalHead(proposal).title,
    "",
    label("PROBLEM", brief.problem),
    `${pad}cause: ${brief.cause}`,
    label("SOLUTION", brief.fix),
    ...how.map((line, at) => (at === 0 ? label("HOW", `1. ${line}`) : `${pad}${at + 1}. ${line}`)),
  ];
  const rest = foldedRows(proposal, tier?.split(" · ")[0]);
  if (!more) return [...lines, "", `${FOLD_KEY} shows more: ${rest.names.join(", ")}`];
  return [...lines, "", `${FOLD_KEY} hides: ${rest.names.join(", ")}`, ...rest.rows];
}

/** What the fold holds: its words for the folded line, and its rows when it is open. */
function foldedRows(
  proposal: PlanningProposalView["proposal"],
  tier: string | undefined,
): { names: string[]; rows: string[] } {
  const names = ["the other brief fields", "the lists"];
  const rows: string[] = [];
  for (const { label, summary } of summariesOf(proposal)) {
    const { brief } = summary;
    if (brief !== undefined) {
      rows.push(`${label}change: ${brief.change}`);
      rows.push(`${label}seen: ${brief.seen}`);
      rows.push(`${label}origin: ${brief.origin}`);
      rows.push(`${label}effort${tier === undefined ? "" : ` (tier ${tier})`}: ${brief.effort}`);
      rows.push(`${label}architecture: ${brief.architecture}`);
    }
    rows.push(`${label}does not do:`);
    if (summary.notDoing.length === 0) rows.push("  none");
    for (const item of summary.notDoing) rows.push(`  - ${item}`);
    rows.push(`${label}ADR lines that change:`);
    if (summary.adrLines.length === 0) rows.push("  none");
    for (const line of summary.adrLines) {
      rows.push(`  - ${line.file}, section ${line.section}`);
      rows.push(`    was: ${line.quote ?? "(new line)"}`);
      rows.push(`    becomes: ${line.becomes}`);
    }
    rows.push(`${label}risks:`);
    if (summary.risks.length === 0) rows.push("  none");
    for (const risk of summary.risks) rows.push(`  - ${risk.kind}: ${risk.text}`);
  }
  const body = (proposal.kind === "split" ? proposal.story : proposal) as Partial<{
    storyLine: string;
    criteria: string[];
    testPlan: PlanningTestPlan;
    dependencies: string[];
  }>;
  if (body.storyLine !== undefined) {
    rows.push(`story line: ${body.storyLine}`);
  }
  if (body.criteria !== undefined) {
    names.push("criteria");
    rows.push("criteria:");
    body.criteria.forEach((criterion, at) => rows.push(`  ${at + 1}. ${criterion}`));
  }
  const plan = body.testPlan;
  if (plan !== undefined) {
    names.push("test plan");
    rows.push("test plan:");
    if ("entries" in plan) {
      for (const entry of plan.entries) {
        rows.push(
          `  - ${entry.kind}: ${entry.check}${entry.expect === undefined ? "" : ` (expect: ${entry.expect})`}`,
        );
      }
    } else rows.push(`  not applicable: ${plan.notApplicable}`);
  }
  if (body.dependencies !== undefined && body.dependencies.length > 0) {
    names.push("dependencies");
    rows.push(`dependencies: ${body.dependencies.join(", ")}`);
  }
  return { names, rows };
}

/** Pure: the stories fold-out (Tab): the plan's proposals with their state, and what the end will offer. */
export function railRows(view: PlanningView, columns: number, display: Display): Row[] {
  const { ellipsis, met, failed, dot } = glyphs(display.ascii);
  const width = Math.max(10, columns - 4);
  const rows: Row[] = [{ text: "IN THIS PLAN", role: "dim" }];
  const proposals = view.proposals ?? [];
  if (proposals.length === 0) rows.push({ text: "  no proposal yet", role: "dim" });
  for (const item of proposals) {
    const { title } = proposalHead(item.proposal);
    const mark =
      item.state === "filed"
        ? met
        : item.state === "failed"
          ? failed
          : item.state === "open"
            ? display.ascii
              ? "#"
              : "◆"
            : dot;
    const ids = item.stories ?? [];
    rows.push({
      text: truncate(
        `  ${mark} ${ids.length === 0 ? "" : `${ids.join(", ")} `}${title} ${dot} ${item.state}`,
        width,
        ellipsis,
      ),
      role: item.state === "filed" ? "ok" : item.state === "declined" ? "dim" : "fg",
    });
  }
  const left = stayedRefined(view).length;
  rows.push(
    { text: "ON END", role: "dim" },
    {
      text:
        left === 0
          ? "  nothing stayed Refined; /end ends the session"
          : `  ${left} stayed Refined ${dot} /end lists them`,
    },
  );
  return rows;
}

/** Pure: the end question, or once ended the stories that stayed Refined (DIPO-497). */
export function endRows(step: EndStep, columns: number, display: Display): Row[] {
  const { ellipsis, dot } = glyphs(display.ascii);
  const width = Math.max(10, columns - 4);
  if (step.stayed === null) return [{ text: "End the planning session? [y/N]" }];
  const count = step.stayed.length;
  return [
    {
      text: `Ended ${dot} ${count === 1 ? "1 story stayed" : `${count} stories stayed`} Refined`,
      role: "acc",
      bold: true,
    },
    ...step.stayed.flatMap(({ story, message }): Row[] => [
      { text: truncate(`  ${story} stays Refined: ${message}`, width, ellipsis), role: "err" },
      {
        text: truncate(
          `    set it Ready later: space and Y in the Queue, or dipo ready ${story}`,
          width,
          ellipsis,
        ),
        role: "dim",
      },
    ]),
  ];
}
/** The rows of the last call: the dock asks for its size and then for its rows in one render. */
let lastRows: {
  readonly transcript: Transcript;
  readonly columns: number;
  readonly options: TranscriptOptions;
  readonly rows: TranscriptRow[];
} | null = null;

const sameOptions = (a: TranscriptOptions, b: TranscriptOptions): boolean =>
  (Object.keys(a) as (keyof TranscriptOptions)[]).every((key) => a[key] === b[key]);

/** The transcript's rows, wrapped once for the same transcript, width and options. */
function rowsOf(planning: Planning, columns: number, options: TranscriptOptions): TranscriptRow[] {
  const { transcript } = planning;
  if (
    lastRows?.transcript === transcript &&
    lastRows.columns === columns &&
    sameOptions(lastRows.options, options)
  ) {
    return lastRows.rows;
  }
  const rows = transcriptRows(transcript, columns, options);
  lastRows = { transcript, columns, options, rows };
  return rows;
}

/**
 * The last `room` rows of the conversation, or those above the scroll position, with a subtle line
 * at the foot while scrolled up (DIPO-536, DIPO-546). While an answer runs the working line closes
 * the conversation. A drawn window (`draw`) tells PgUp, PgDn and the wheel what it held.
 */
export function conversationRows(
  planning: Planning,
  columns: number,
  display: Display,
  room: number,
  options: { readonly now?: number; readonly short?: boolean; readonly draw?: boolean } = {},
) {
  const { dot, ellipsis } = glyphs(display.ascii);
  const { tool, result } = glyphs(display.ascii);
  const rows = rowsOf(planning, columns, {
    dot,
    ellipsis,
    rule: display.ascii ? "-" : "─",
    tool,
    result,
    link: planning.link,
    tools: planning.activity.tools,
    working: planning.answering,
    interrupts: planning.activity.interrupts,
    interrupted: "Interrupted · What should dipo do instead?",
    places: options.short !== true,
  });
  const all: TranscriptRow[] = planning.answering
    ? [
        ...rows,
        { spans: [] },
        {
          spans: workingSpans({
            seconds: answerSeconds(planning, options.now ?? 0),
            tokens: planning.activity.outputTokens,
            thinking: planning.activity.thinking,
            short: options.short === true,
            ascii: display.ascii,
          }),
        },
      ]
    : planning.view?.waitsFor === undefined
      ? rows
      : [...rows, { spans: [] }, { spans: waitsSpans(planning.view.waitsFor, display.ascii) }];
  if (options.draw === true) {
    planning.window.room = room;
    planning.window.total = all.length;
  }
  const paused = planning.scroll !== null && planning.scroll < all.length && room > 1;
  const space = paused ? room - 1 : room;
  const end = paused ? Math.max(Math.min(space, all.length), planning.scroll ?? 0) : all.length;
  const shown = all.slice(Math.max(0, end - space), end);
  if (!paused) return shown;
  return [...shown, { spans: [{ text: `paused ${dot} PgDn to follow`, role: "subtle" } as Span] }];
}

export interface PlanningModeProps {
  readonly planning: Planning;
  readonly display: Display;
  readonly columns: number;
  /** Rows for the view, from its first line to the end of the input. */
  readonly height: number;
  /** The planning lane's open changes and the backlog PR they wait on (DIPO-481); null when none. */
  readonly lane: LaneProgress | null;
  /** The clock's now, for the working line's seconds. */
  readonly now: number;
  /** What shows at the right of the hint row: what else runs (`◌ 2 in background · 1 run`). */
  readonly chip: string;
  /** The keys of the form the foot holds (the dialog, a proposal's edit, the end list), or "". */
  readonly hint: string;
}

/** The rows of the answers, or why there are none yet. */
function Answers(props: { rows: readonly Span[][]; display: Display }) {
  return (
    <>
      {props.rows.map((spans, i) => (
        <SpanLine key={`row:${i}`} spans={spans} display={props.display} />
      ))}
    </>
  );
}

/** The input rows the full screen's foot may take: the input grows up to this many. */
const FULL_INPUT_ROWS = 6;

/** The rows at the foot: the end step, the question dialog, nothing while a card asks, or the input. */
function footRows(on: {
  readonly step: readonly Row[] | null;
  readonly dialog: readonly Span[][] | null;
  readonly asking: readonly Span[][];
  readonly editing: number | null;
  readonly input: Span[][];
}): Span[][] {
  const { step, dialog, asking, editing, input } = on;
  if (step !== null)
    return step.map((row): Span[] => [
      {
        text: ` ${row.text}`,
        ...(row.role === undefined ? {} : { role: row.role }),
        ...(row.bold === true ? { bold: true } : {}),
      },
    ]);
  if (dialog !== null) return dialog.map((spans): Span[] => [{ text: " " }, ...spans]);
  if (asking.length > 0) return [];
  return editing === null
    ? input
    : [[{ text: ` editing proposal ${editing}:` }], ...input.slice(0, -1)];
}

/** The picker that takes the input's place, the rewind's or a command's, or null. */
function pickerRows(planning: Planning, width: number, ascii: boolean): Span[][] | null {
  if (planning.rewinding !== null) {
    return rewindSpans({
      picker: planning.rewinding,
      width,
      ascii,
      time: (at) => clockTime(Date.parse(at)),
    });
  }
  return planning.choosing === null ? null : pickerSpans(planning.choosing, width, ascii);
}

/** The thread line and what the engine refused, above the conversation. */
function headBlock(view: PlanningView | null, columns: number, display: Display): Span[][] {
  return [
    [{ text: headRow(view, columns, display), role: "subtle" }],
    ...(view === null
      ? []
      : refusalLines(view, columns, display).map((text): Span[] => [
          { text: ` ${text}`, role: "warning" },
        ])),
  ];
}

/** What the last slash command left in the conversation, cut to `room` rows (DIPO-547). */
function localBlock(
  planning: Planning,
  on: { readonly width: number; readonly ascii: boolean; readonly now: number },
  room: number,
): Span[][] {
  if (planning.local === null) return [];
  return localRows({
    local: planning.local,
    view: planning.view,
    ...on,
    time: (at) => clockTime(Date.parse(at)),
  }).slice(0, room);
}

/**
 * The chat's full-screen body (chat-cli 01 and 02): the thread line, the conversation as the CLI
 * draws its chat, and at the foot the input between two rules with its hint row; what asks, the
 * question dialog and the end question take the place of the input.
 */
export function PlanningMode(props: PlanningModeProps) {
  const { planning, display, columns } = props;
  const { view } = planning;
  const width = columns - 1;
  const ascii = display.ascii;
  const head = headBlock(view, columns, display);
  const step =
    view !== null && planning.ending !== null ? endRows(planning.ending, columns, display) : null;
  const dialog =
    planning.dialog === null
      ? null
      : dialogRows(planning.dialog.block, planning.dialog.state, columns, display);
  const asking =
    view === null ? [] : askSpans({ planning, width, ascii, proposalLines: proposalWords });
  const editing = planning.editing;
  const input = inputSpans({
    draft: planning.draft,
    width,
    rows: editing === null ? FULL_INPUT_ROWS : FORM_ROWS,
    focused: true,
    recalling: planning.recalling,
    clearing: planning.clearing,
    ascii,
    idle: "",
    panel: false,
    chip: props.chip,
    menu: planning.menu ?? undefined,
    shortcuts: planning.shortcuts,
  });
  const picked = pickerRows(planning, width, ascii);
  const foot = picked ?? footRows({ step, dialog, asking, editing, input });
  const hints: Span[][] =
    props.hint === "" || (step === null && dialog === null && planning.editing === null)
      ? []
      : [[{ text: `  ${props.hint}`, role: "subtle" }]];
  const filed = [
    ...(view === null ? [] : filingRows(view, props.lane, width, display)),
    ...cardLines(planning, ascii, 1),
  ];
  const extra: Span[][] =
    view === null || !planning.rail
      ? []
      : railRows(view, columns, display).map((row): Span[] => [
          { text: ` ${row.text}`, ...(row.role === undefined ? {} : { role: row.role }) },
        ]);
  const local = localBlock(
    planning,
    { width, ascii, now: props.now },
    Math.max(3, props.height - head.length - foot.length - hints.length - 2),
  );
  const below = [
    ...(filed.length === 0 ? [] : [[], ...filed]),
    ...(asking.length === 0 ? [] : [[], ...asking]),
    ...extra,
    ...local,
  ];
  const room = Math.max(0, props.height - head.length - foot.length - hints.length - below.length);
  const rows =
    view === null && planning.transcript.length === 0
      ? []
      : conversationRows(planning, width, display, room, { now: props.now, draw: true }).map(
          (row) => [...row.spans],
        );
  const filler = Math.max(
    0,
    props.height - head.length - rows.length - below.length - foot.length - hints.length,
  );
  const all = [
    ...head,
    ...rows,
    ...below,
    ...Array.from({ length: filler }, (): Span[] => []),
    ...foot,
    ...hints,
  ];
  return (
    <Box flexDirection="column" height={props.height}>
      <Answers rows={all.slice(0, props.height)} display={display} />
    </Box>
  );
}

/** The keys the end question takes: its question, or the stories that stayed Refined (DIPO-497). */
export function endingKind(planning: Planning): "ask" | "listed" | null {
  const { ending } = planning;
  if (ending === null) return null;
  return ending.stayed === null ? "ask" : "listed";
}
