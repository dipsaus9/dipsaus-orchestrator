// The place the chat is written from (DIPO-526, 0024): the room the maintainer is in and the item in
// focus, as the context line of the panel and the dock says it and as `chat.message` carries it.
// Code builds the questions under `ask about this` from the item's kind: the model is asked
// nothing until one is picked.

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { ChatContext, DeskItem } from "@dipsaus-orchestrator/contract";

import type { ChatRoom } from "./chat-layout";
import { storyOf } from "./queue";
import type { Home } from "./home";
import type { Mode } from "./mode";
import type { Roles } from "./roles";

/** Where the chat is written from: the room, the item in focus and what is said of it. */
export interface ChatPlace {
  /** The room the chat is in; `chat` on the full-screen view, which has no room under it. */
  readonly room: ChatRoom | "chat";
  /** The room as a word: `Desk`, `Queue`. */
  readonly label: string;
  /** The focused item's id or name, or null. */
  readonly item: string | null;
  /** The item's state in words, shown after it, or null. */
  readonly state: string | null;
  /** The questions code builds for the item; none sends anything until one is picked. */
  readonly questions: readonly string[];
}

const LABELS: Readonly<Record<ChatPlace["room"], string>> = {
  desk: "Desk",
  floor: "Floor",
  run: "Run",
  queue: "Queue",
  story: "Story",
  retro: "Retro",
  roles: "Roles",
  chat: "Chat",
};

/** The questions of a Desk item's kind. */
const DESK_QUESTIONS: Readonly<Record<string, readonly string[]>> = {
  MERGE: [
    "what should I test by hand?",
    "what does merging unblock?",
    "is the advisory worth a story?",
  ],
  QUESTION: ["what is the worker asking?", "what would you answer?"],
  PARKED: ["why did it park?", "what should I tell it to resume?"],
  "PROPOSED STORY": ["is this worth a story?", "how would you refine it?"],
  "NEXT UP": ["what starts if I confirm?", "what does it unblock?"],
};

/** The questions of a Queue story that waits, is Ready or is Refined. */
const QUEUE_QUESTIONS: Readonly<Record<string, readonly string[]>> = {
  Refined: ["why can't this one go Ready?"],
  Ready: ["when does this one start?", "what does it unblock?"],
};

function place(
  room: ChatPlace["room"],
  item: string | null,
  state: string | null,
  questions: readonly string[] = [],
): ChatPlace {
  return { room, label: LABELS[room], item, state, questions };
}

function deskPlace(item: DeskItem | null): ChatPlace {
  if (item === null) return place("desk", null, null);
  const id = item.story === undefined ? null : String(item.story);
  return place("desk", id, item.kind, DESK_QUESTIONS[item.kind] ?? []);
}

function rolesPlace(roles: Roles): ChatPlace {
  const role = roles.result?.roles[Math.min(roles.selected, (roles.result?.roles.length ?? 1) - 1)];
  return place("roles", role?.name ?? null, null);
}

function runPlace(detail: NonNullable<Home["detail"]>, state: OfficeStoreState): ChatPlace {
  const story = state.stories.find((candidate) => candidate.key === detail.target.key);
  const work = state.work.find((candidate) => candidate.work.run === detail.target.run);
  return place(
    "run",
    story === undefined ? null : String(story.story),
    work?.health === undefined ? null : String(work.health),
  );
}

function queuePlace(home: Home): ChatPlace {
  const row = storyOf(home.queue[home.queueSelected]);
  if (row === null) return place("queue", null, null);
  const failure = row.view.gateFailures?.[0];
  const lifecycle = String(row.view.lifecycle);
  const words = failure === undefined ? lifecycle : `${lifecycle}, gate ✗ ${failure.rule}`;
  return place("queue", String(row.view.story), words, QUEUE_QUESTIONS[lifecycle] ?? []);
}

function homePlace(home: Home): ChatPlace {
  switch (home.view) {
    case "queue":
      return queuePlace(home);
    case "overview": {
      const entry = home.overviewEntry;
      const item = entry === null ? (home.backgroundItem?.ref ?? null) : String(entry.story);
      return place("floor", item, null);
    }
    case "desk":
      return home.card === null
        ? deskPlace(home.deskItem)
        : place(
            "story",
            home.card.item.story === undefined ? null : String(home.card.item.story),
            null,
          );
    default:
      return deskPlace(home.deskItem);
  }
}

/**
 * The chat's place for the screen: the room from the mode and the home view, the item from what
 * the room has in focus.
 */
export function chatPlace(
  mode: Mode,
  home: Home,
  state: OfficeStoreState,
  roles: Roles,
): ChatPlace {
  if (mode.kind === "planning") return place("chat", null, null);
  if (mode.kind === "retro") return place("retro", null, null);
  if (mode.kind === "roles") return rolesPlace(roles);
  return home.detail === null ? homePlace(home) : runPlace(home.detail, state);
}

/** The context `chat.message` carries: the room and the focused item. */
export function chatContext(chat: ChatPlace): ChatContext {
  return { room: chat.room, ...(chat.item === null ? {} : { item: chat.item }) };
}

/** The context line: `in Desk · on DIPO-446 · MERGE`; a worker's question reads `on DIPO-512's question`. */
export function contextLine(chat: ChatPlace, dot: string): string {
  const question = chat.item !== null && chat.state === "QUESTION";
  return [
    `in ${chat.label}`,
    ...(chat.item === null ? [] : [`on ${chat.item}${question ? "'s question" : ""}`]),
    ...(chat.state === null || question ? [] : [chat.state]),
  ].join(` ${dot} `);
}
