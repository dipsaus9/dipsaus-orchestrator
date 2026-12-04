// The state of the chat's cards in the TUI (DIPO-525): which card was sent and how far its command
// got and which the maintainer declined or copied away. It is kept per planning
// session, so a card of another thread never shows another's result. Sending is the maintainer's
// choice: `send` is called by 1 and nothing else calls it.

import type { CopyResult } from "./clipboard";
import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { ChatCardView, Clock } from "@dipsaus-orchestrator/contract";
import { useEffect, useState } from "react";

import type { CommandOutcome, CommandRequest } from "./actions";
import {
  type CardSend,
  cardRequest,
  declineRequest,
  copyCard,
  deliveredWords,
  dropTarget,
  resumeNoteRequest,
  retryKind,
} from "./chat-cards";
import { clockTime } from "./views";

/** What the cards need of the app around them. */
export interface ChatCardArgs {
  readonly state: Pick<OfficeStoreState, "planning" | "office">;
  readonly actions: {
    readonly sendCommand: (request: CommandRequest) => Promise<CommandOutcome>;
    readonly newRequestId: () => CommandRequest["requestId"];
    readonly copy: (text: string) => Promise<CopyResult>;
  };
  readonly clock: Clock;
  /** Opens the existing drop or discard prompt for a story; false when it cannot start. */
  readonly startPrompt: (action: "drop" | "discard", story: string) => boolean;
  readonly setMessage: (message: string | null) => void;
  /** True, with the footer saying so, while offline: nothing is sent. */
  readonly refusedOffline: () => boolean;
}

export interface ChatCards {
  /** The cards of the thread the maintainer has not declined or copied away, in order. */
  readonly views: readonly ChatCardView[];
  readonly sends: ReadonlyMap<number, CardSend>;
  /** The cards that wait for an answer: none sent yet, none failed. */
  readonly open: readonly ChatCardView[];
  /** 1: sends the card's command as the maintainer's own; a command card sends nothing. */
  send(n: number): void;
  /** 2: copies the card's text or a command card's line; true when something was copied. */
  copy(n: number): boolean;
  /** 3, or 2 on a copy-only card, and esc: takes the card out of the view and tells the engine (`chat.cardDecline`). */
  decline(n: number): void;
  /** Takes the card out of the view; nothing is sent (a copied card, a drop or discard prompt). */
  hide(n: number): void;
  /** 1 on a command card that names a story: the existing drop or discard prompt opens. */
  startPrompt(n: number, action: "drop" | "discard"): void;
  /** `^R`: sends the latest failed card again; false when none failed. */
  retry(): boolean;
}

interface Kept {
  readonly session: string | null;
  readonly sends: ReadonlyMap<number, CardSend>;
  readonly hidden: readonly number[];
}

const empty = (session: string | null): Kept => ({
  session,
  sends: new Map(),
  hidden: [],
});

/** The state of the cards of the open planning session. */
export function useChatCards(planning: ChatCardArgs): ChatCards {
  const { state, actions } = planning;
  const args = { ...planning, office: state.office };
  const view = state.planning;
  const session = view === null ? null : (view.session ?? view.run);
  const [kept, setKept] = useState<Kept>(() => empty(session));
  // Another session or office starts over.
  useEffect(() => {
    setKept((was) => (was.session === session ? was : empty(session)));
  }, [session, args.office]);
  const current = kept.session === session ? kept : empty(session);

  const views = (view?.cards ?? []).filter((card) => !current.hidden.includes(card.n));
  const open = views.filter((card) => !current.sends.has(card.n));
  const card = (n: number) => views.find((candidate) => candidate.n === n);

  /** Changes what is kept for this session; another session's is dropped first. */
  const update = (change: (base: Kept) => Partial<Kept>) =>
    setKept((was) => {
      const base = was.session === session ? was : empty(session);
      return { ...base, ...change(base) };
    });
  const setSend = (n: number, sent: CardSend) =>
    update((base) => ({ sends: new Map(base.sends).set(n, sent) }));

  const dispatch = (n: number, request: CommandRequest) => {
    const found = card(n);
    if (found === undefined) return;
    setSend(n, { status: "sending", request });
    void actions.sendCommand(request).then((outcome) => {
      const at = clockTime(args.clock.now());
      setSend(
        n,
        outcome.ok
          ? {
              status: "sent",
              request,
              at,
              words: deliveredWords(found.card, outcome.result, found.run),
            }
          : { status: "failed", request, error: outcome.error, at },
      );
    });
  };

  return {
    views,
    sends: current.sends,
    open,
    send: (n) => {
      const found = card(n);
      if (found === undefined || args.office === null || args.refusedOffline()) return;
      const request = cardRequest(found.card, args.office, actions.newRequestId(), found.run);
      if (request !== null) dispatch(n, request);
    },
    copy: (n) => copyCard(card(n)?.card, actions.copy, args.setMessage),
    decline: (n) => {
      const found = card(n);
      if (found === undefined || args.office === null || session === null) return;
      if (args.refusedOffline()) return;
      const request = declineRequest(found, session, args.office, actions.newRequestId());
      update((base) => ({ hidden: [...base.hidden, n] }));
      void actions.sendCommand(request).then((outcome) => {
        if (!outcome.ok)
          args.setMessage(
            `card ${n} declined here, but dipo did not hear it: ${outcome.error.message}`,
          );
      });
    },
    hide: (n) => update((base) => ({ hidden: [...base.hidden, n] })),
    startPrompt: (n, action) => {
      const found = card(n);
      const target = found === undefined ? null : dropTarget(found.card);
      if (target === null || target.action !== action) {
        args.setMessage(`this card holds no dipo ${action} line`);
        return;
      }
      if (args.refusedOffline()) return;
      args.startPrompt(action, target.story);
    },
    retry: () => {
      const failed = [...current.sends.entries()].filter(([, sent]) => sent.status === "failed");
      const latest = failed.at(-1);
      if (latest === undefined) return false;
      const [n, sent] = latest;
      const found = card(n);
      if (found === undefined) return false;
      const how = retryKind(found.card, sent);
      if (how === null) {
        args.setMessage("this card cannot be sent again");
        return true;
      }
      if (args.refusedOffline()) return true;
      const request =
        how === "same" ? sent.request : resumeNoteRequest(found.card, sent, actions.newRequestId());
      if (request !== null) dispatch(n, request);
      return true;
    },
  };
}
