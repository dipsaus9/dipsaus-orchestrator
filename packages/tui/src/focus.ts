// Focus (DIPO-529, 0024; spec.md, Focus): `!` to the next thing that waits on the maintainer, `'`
// back to where they were before the first jump or the last link, and Enter on a link of an
// answer. Where the maintainer was is a room, what it had open and what it had selected;
// the draft is the chat's own and stays where it is.

import { type CopyResult, copyVerb } from "./clipboard";
import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import { useEffect, useRef, useState } from "react";

import { type Attention, attentionList, nextAttention } from "./attention";
import type { Chat } from "./chat";
import type { Home, HomePlace } from "./home";
import type { Link } from "./links";
import type { Mode, ModeAction } from "./mode";
import type { Planning } from "./planning";

/** What the Screen needs of focus: the number for the header and whether `'` has a place to go. */
export interface FocusView {
  readonly count: number;
  /** The list holds a background failure or an answer not seen: only then the footer offers `!`. */
  readonly beyondDesk: boolean;
  readonly back: boolean;
}

/** A room and what was open and selected in home; the planning view and the rooms keep their own. */
interface Place {
  readonly room: "home" | "retro" | "roles" | "planning";
  readonly home: HomePlace;
}

/** True when the chat has an answer the maintainer has not seen. */
export function unseenAnswer(planning: Planning, chat: Chat): boolean {
  return (planning.view?.turns ?? 0) > chat.seen;
}

interface FocusArgs {
  readonly state: OfficeStoreState;
  readonly mode: Mode;
  readonly dispatch: (action: ModeAction) => void;
  readonly home: Home;
  readonly chat: Chat;
  readonly planning: Planning;
  readonly focusChat: () => void;
  readonly copy: (text: string) => Promise<CopyResult>;
  readonly setMessage: (message: string | null) => void;
}

export function useFocus(args: FocusArgs) {
  const { state, mode, dispatch, home, chat, planning } = args;
  const list = attentionList({
    desk: home.deskItems,
    state,
    unseenAnswer: unseenAnswer(planning, chat),
  });
  // What `!` has visited in this round, by item; and where `'` goes.
  const visited = useRef(new Set<string>());
  const [back, setBack] = useState<Place | null>(null);
  // A `!` that came before the Desk was read waits for its items.
  const [waiting, setWaiting] = useState(false);

  const here = (): Place => ({
    room:
      mode.kind === "retro" || mode.kind === "roles" || mode.kind === "planning"
        ? mode.kind
        : "home",
    home: home.place(),
  });

  /** Leaves the room for home, where the Desk, the Floor and the story reader are. */
  const toHome = () => {
    if (mode.kind !== "home") dispatch({ type: "home" });
  };

  const go = (item: Attention) => {
    if (item.kind === "answer") {
      chat.see(planning.view?.turns ?? 0);
      args.focusChat();
      return;
    }
    toHome();
    if (item.kind === "desk") home.goDesk(item.item);
    else home.goBackground(item.id);
  };

  const advance = () => {
    const next = nextAttention(list.items, visited.current);
    if (next === null) {
      args.setMessage("nothing waits for you");
      return;
    }
    if (next.round) visited.current.clear();
    visited.current.add(next.item.id);
    if (back === null) setBack(here());
    go(next.item);
  };
  useEffect(() => {
    if (!waiting || home.deskItems === null) return;
    setWaiting(false);
    advance();
  });

  return {
    count: list.count,
    beyondDesk: list.items.some((item) => item.kind !== "desk"),
    canBack: back !== null,
    /** `!`: the next item of the list; the place before the first one is kept for `'`. */
    next() {
      if (home.deskItems !== null) {
        advance();
        return;
      }
      home.wantDesk();
      setWaiting(true);
    },
    /** `'`: back to the place the last jump or link left. */
    back() {
      if (back === null) return;
      setBack(null);
      // The reducer steps into a room only from home or a neighbour, so every way goes by home.
      dispatch({ type: "home" });
      if (back.room !== "home") dispatch({ type: back.room });
      home.restore(back.home);
    },
    /** Enter on a link: its story, its PR, or its path copied; the place before it is kept. */
    open(link: Link) {
      if (link.kind === "path") {
        void args
          .copy(link.text)
          .then((result) => args.setMessage(`${copyVerb(result)} ${link.text}`));
        return;
      }
      const place = here();
      if (link.kind === "story") {
        if (!state.stories.some((story) => String(story.story) === link.text)) {
          args.setMessage(`${link.text} is not in the office's list`);
          return;
        }
        toHome();
        home.openStoryLink(link.text);
      } else {
        toHome();
        home.openPr(Number(link.text.slice(1)));
      }
      setBack(place);
    },
  };
}
