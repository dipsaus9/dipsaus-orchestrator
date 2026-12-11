// The chat's action cards in the TUI (DIPO-525, P4 of the chat design, pure). An answer of dipo may
// carry steer, answer, resume, ready and command cards, which the engine checked against the
// office's state (`PlanningView.cards`). A card asks as numbered choices (DIPO-546): 1 sends the
// matching command as the maintainer's own, with origin `chat`, and the card turns into one line in
// place: pending, sent or failed, the failed one with `^R` to try again; 2 copies; 3 declines. A
// command card whose line the engine resolved (`ChatCardView.run`, DIPO-578) sends that command the
// same way; any other `dipo` line is copy-only, and a drop or a discard line opens the existing
// prompt for the story it names, so a drop or a discard is never sent from a card.

import { type CopyResult, copyVerb } from "./clipboard";
import { type CommandOutcome, type CommandRequest, NOT_STARTED, notStarted } from "./actions";
import type {
  ChatCard,
  ChatCardView,
  EngineError,
  OfficeId,
  RequestId,
} from "@dipsaus-orchestrator/contract";

import type { Span } from "./spans";
import { glyphs } from "./views";

/** How far a card's command got. `sent` carries what the reply said, as words. */
export type CardSend =
  | { readonly status: "sending"; readonly request: CommandRequest }
  | {
      readonly status: "sent";
      readonly request: CommandRequest;
      /** The time of the reply, as the clock shows it (`11:03`). */
      readonly at: string;
      readonly words: string;
    }
  | {
      readonly status: "failed";
      readonly request: CommandRequest;
      readonly error: EngineError;
      /** The time of the failure, as the clock shows it. */
      readonly at: string;
    };

/** The commands a card sends, by kind; a `command` card sends none. */
const COMMANDS = {
  steer: "work.steer",
  answer: "work.answer",
  resume: "work.resume",
  ready: "story.ready",
  decline: "chat.cardDecline",
} as const;

/** The text a card holds: what it sends, or the line it copies. */
export function cardText(card: ChatCard): string {
  switch (card.kind) {
    case "steer":
    case "answer":
      return card.text;
    case "resume":
      return card.note ?? "resumes the story with no note";
    case "ready":
      return "Each one that passes the Ready gate goes into a backlog PR; the others stay Refined.";
    case "command":
      return card.effect;
  }
}

/** What 2 copies from a card: a command's line, a resume's note, a ready card's ids, else its text; null for none. */
export function copyText(card: ChatCard): string | null {
  switch (card.kind) {
    case "command":
      return card.line;
    case "resume":
      return card.note === undefined || card.note === "" ? null : card.note;
    case "ready":
      return card.stories.join(" ");
    case "steer":
    case "answer":
      return card.text;
  }
}

/** 2: copies the card's text and says so; true when something was copied (a resume without a note says so). */
export function copyCard(
  card: ChatCard | undefined,
  copy: (text: string) => Promise<CopyResult>,
  say: (message: string) => void,
): boolean {
  if (card === undefined) return false;
  const text = copyText(card);
  if (text === null) {
    say("this card has no note to copy");
    return false;
  }
  const line = text.replace(/\s+/g, " ").trim();
  void copy(text).then((result) =>
    say(`${copyVerb(result)}: ${line.length > 60 ? `${line.slice(0, 59)}…` : line}`),
  );
  return true;
}

/** The command Yes sends for a card, as the maintainer's own (origin `chat`); null for a copy-only command card. */
export function cardRequest(
  card: ChatCard,
  office: OfficeId,
  requestId: RequestId,
  run?: ChatCardView["run"],
): CommandRequest | null {
  const base = { office, requestId, confirmed: false, origin: "chat" } as const;
  switch (card.kind) {
    case "steer":
      return {
        ...base,
        command: COMMANDS.steer,
        args: { story: card.story, text: card.text },
      };
    case "answer":
      return {
        ...base,
        command: COMMANDS.answer,
        args: { question: card.question, text: card.text },
      };
    case "resume": {
      return {
        ...base,
        command: COMMANDS.resume,
        args: { story: card.story, ...(card.note === undefined ? {} : { note: card.note }) },
      };
    }
    case "ready":
      return { ...base, command: COMMANDS.ready, args: { stories: card.stories } };
    case "command":
      // The Yes confirms what the card showed: a top-up with its caps before and after (0026), a
      // reject, an update (DIPO-604).
      return run === undefined
        ? null
        : {
            ...base,
            confirmed:
              (run.command === "work.resume" && run.args.budget !== undefined) ||
              CONFIRMED_COMMANDS.includes(run.command),
            command: run.command,
            args: run.args,
          };
  }
}

/** The command No sends (DIPO-579): the card's number, kind and target, with the thread, as the maintainer's own. */
export function declineRequest(
  view: ChatCardView,
  thread: string,
  office: OfficeId,
  requestId: RequestId,
): CommandRequest {
  return {
    office,
    requestId,
    confirmed: false,
    origin: "chat",
    command: COMMANDS.decline,
    args: { thread, card: view.n, kind: view.card.kind, target: view.target },
  };
}

/** How many choices a card asks: a copy-only command card has two, 1 Copy and 2 No; every other has three. */
export function cardChoices(view: ChatCardView): number {
  return view.card.kind === "command" && view.run === undefined && dropTarget(view.card) === null
    ? 2
    : 3;
}

/** A steer that failed because its story no longer runs: the text goes on as a resume note. */
export const NOT_RUNNING_CODES: readonly string[] = ["story.notRunning", "story.notSteerable"];

/** The resume that carries a failed steer's text as its note; null when the card is not such a steer. */
export function resumeNoteRequest(
  card: ChatCard,
  send: CardSend,
  requestId: RequestId,
): CommandRequest | null {
  if (card.kind !== "steer" || send.status !== "failed") return null;
  if (!NOT_RUNNING_CODES.includes(send.error.code)) return null;
  return {
    office: send.request.office,
    command: COMMANDS.resume,
    args: { story: card.story, note: card.text },
    requestId,
    confirmed: false,
    origin: "chat",
  };
}

/** What `^R` does for a failed card: a resume note, the same request again, or nothing. */
export function retryKind(card: ChatCard, send: CardSend | undefined): "resume" | "same" | null {
  if (send?.status !== "failed") return null;
  if (card.kind === "steer" && NOT_RUNNING_CODES.includes(send.error.code)) return "resume";
  return send.error.retryable ? "same" : null;
}

/** The story a command card's `dipo drop` or `dipo discard` line names, and which of the two. */
export function dropTarget(
  card: ChatCard,
): { readonly action: "drop" | "discard"; readonly story: string } | null {
  if (card.kind !== "command") return null;
  const match = /^dipo (drop|discard) ([A-Za-z][A-Za-z0-9]*-[0-9]+)(?: |$)/.exec(card.line);
  return match === null
    ? null
    : { action: match[1] as "drop" | "discard", story: (match[2] as string).toUpperCase() };
}

/** The verb a card's lines call it by. */
const verbOf = (card: ChatCard): string => card.kind;

/** The commands of the table whose contract asks the maintainer first; the card's Yes is that answer. */
const CONFIRMED_COMMANDS: readonly string[] = ["gate.reject", "daemon.update"];

/** What a resolved command card's command did, as words. */
const RUN_WORDS: Readonly<Record<string, string>> = {
  "story.park": "parked",
  "work.resume": "resumed",
  "story.ready": "set Ready",
  "nextUp.confirm": "started",
  "nextUp.decline": "declined",
  "idea.accept": "accepted",
  "idea.dismiss": "dismissed",
  "note.dismiss": "dismissed",
  "gate.approve": "approved",
  "gate.reject": "rejected",
  "daemon.update": "updating",
  "daemon.resumeStarts": "starts resumed",
};

/** What the reply of the card's command says, as words after the story. */
export function deliveredWords(card: ChatCard, result: unknown, run?: ChatCardView["run"]): string {
  const reply = (result ?? {}) as { delivered?: unknown; queued?: unknown; refused?: unknown };
  switch (card.kind) {
    case "steer":
      return reply.delivered === "on-resume" ? "delivered when it resumes" : "delivered next turn";
    case "answer":
      return "answered";
    case "resume":
      return reply.queued === true ? "queued to resume" : "resumed";
    case "ready": {
      const refused = Array.isArray(reply.refused) ? reply.refused.length : 0;
      return refused === 0 ? "set Ready" : `${refused} refused by the Ready gate`;
    }
    case "command":
      return run === undefined ? "copied" : (RUN_WORDS[run.command] ?? "done");
  }
}

/** The send a command's reply makes of a card: sent, or failed, which an ok reply that started nothing is too. */
export function replySend(
  found: ChatCardView,
  request: CommandRequest,
  outcome: CommandOutcome,
  at: string,
): CardSend {
  if (!outcome.ok) return { status: "failed", request, error: outcome.error, at };
  const skipped = notStarted(request.command, outcome.result);
  if (skipped !== null) return { status: "failed", request, error: skipped, at };
  return {
    status: "sent",
    request,
    at,
    words: deliveredWords(found.card, outcome.result, found.run),
  };
}

/** Where a card's one line says it is aimed: its target, as the engine worked it out. */
const aimOf = (view: ChatCardView): string => view.target;

/**
 * The one line a card shows once Yes sent it (07-states, C5): `◌ steer · DIPO-512 · sending…`, then
 * `✓ sent 11:03 · steer · DIPO-512 · delivered next turn` or `✗ steer not sent: <why> · ^R retry`.
 */
export function sendLine(view: ChatCardView, send: CardSend, ascii: boolean): Span[] {
  const { dot, ellipsis, met, failed, pending } = glyphs(ascii);
  const verb = verbOf(view.card);
  const aim = aimOf(view);
  switch (send.status) {
    case "sending":
      return [
        { text: pending, role: "acc" },
        { text: ` ${verb} ${dot} ${aim} ${dot} sending${ellipsis}`, role: "dim" },
      ];
    case "sent":
      return [
        {
          text: `${met} sent ${send.at} ${dot} ${verb} ${dot} ${aim} ${dot} ${send.words}`,
          role: "ok",
        },
      ];
    case "failed": {
      const again = retryKind(view.card, send);
      return [
        { text: failed, role: "err" },
        {
          text:
            send.error.code === NOT_STARTED
              ? ` ${send.error.message}`
              : ` ${verb} not sent: ${send.error.message}`,
          role: "err",
        },
        ...(again === null
          ? []
          : [
              { text: ` ${dot} `, role: "dim" as const },
              { text: "^R", role: "acc" as const },
              {
                text: again === "resume" ? " retry as a resume note" : " retry",
                role: "dim" as const,
              },
            ]),
      ];
    }
  }
}
