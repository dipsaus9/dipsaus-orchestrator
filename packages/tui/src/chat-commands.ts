// The chat's slash commands (DIPO-547, chat-cli 03 and 04): the `/` list under the input and its
// keys, the `?` shortcuts, the pickers of `/model`, `/effort` and `/resume`, and the commands
// that answer in the conversation (`/context`, `/cost`, `/compact`, `/help`) or send to the chat
// (`/clear`, `/context general` and `here`). `/new` and `/end` are the chat's own and keep their
// way (the caller sends them). The rows are `chat-menus.ts`.

import type { OfficeId, PlanningView } from "@dipsaus-orchestrator/contract";
import type { Key } from "ink";
import { useState } from "react";

import {
  type ChoicePicker,
  type ContextData,
  effortPicker,
  type LocalOutput,
  modelPicker,
  resumePicker,
  SLASH_COMMANDS,
  type SlashMenu,
  slashItems,
  type ThreadRow,
} from "./chat-menus";
import type { PlanningArgs } from "./planning";
import { clockTime } from "./views";

/** `chat.context` as the TUI reads it. */
export type ContextOutcome =
  | { readonly ok: true; readonly result: ContextData & { readonly thread: string } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

/** `chat.threads` as the TUI reads it. */
export type ThreadsOutcome =
  | { readonly ok: true; readonly result: { readonly threads: readonly ThreadRow[] } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export type ReadContext = (office: OfficeId) => Promise<ContextOutcome>;
export type ReadThreads = (office: OfficeId) => Promise<ThreadsOutcome>;

/** The slash commands' state: the list, the picker, the shortcuts and the output under the conversation. */
export interface Slash {
  readonly menu: SlashMenu | null;
  readonly picker: ChoicePicker | null;
  readonly shortcuts: boolean;
  readonly local: LocalOutput | null;
  /** Drops the output of a command: a message was sent or the thread changed. */
  clear(): void;
  /**
   * A key of the list, the picker or the shortcuts, true when taken. `full` is the full screen,
   * the one place the list and the pickers draw.
   */
  key(input: string, key: Key, full: boolean): boolean;
  /**
   * Sends the text of the input, or `given` (a command the list ran): a slash command of the chat
   * answers itself, any other text goes to the chat.
   */
  submit(given: string | undefined, full: boolean): void;
}

/** What the commands need from the view that holds them. */
export interface SlashHost {
  readonly draft: string;
  readonly setDraft: (draft: string) => void;
  readonly view: PlanningView | null;
  /** Sends `text` as a message of the chat; `then` runs once it was taken. */
  readonly message: (text: string, then: () => void) => void;
  /** A proposal's form is in the input: Enter saves it instead. */
  readonly editing: boolean;
  readonly saveEdit: () => void;
  /** Something is under way: nothing is sent. */
  readonly busy: boolean;
  /** `/end` asks to end the thread. */
  readonly askEnd: () => void;
}

/** The commands the chat answers itself, by name. */
const OWN = new Set(SLASH_COMMANDS.map((command) => command.name));

/** The commands that need the full screen to draw their answer. */
const SCREEN = new Set(["/model", "/effort", "/resume", "/context", "/cost", "/compact", "/help"]);

/** Pure: the command a text is, and what follows it; null for a text that is no slash command. */
export function parseSlash(text: string): { readonly name: string; readonly rest: string } | null {
  const found = /^(\/[a-z]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return found === null ? null : { name: found[1] as string, rest: (found[2] ?? "").trim() };
}

const NO_THREAD = "no thread yet: write a message first";

/** One command to the engine; the error stays in the footer. */
function callEngine(
  args: PlanningArgs,
  command: string,
  commandArgs: Record<string, unknown>,
  done: (result: unknown) => void,
  failed: () => void = () => {},
): void {
  const { actions, state } = args;
  if (state.office === null || args.refusedOffline()) return failed();
  void actions
    .sendCommand({
      office: state.office,
      command,
      args: commandArgs,
      requestId: actions.newRequestId(),
      confirmed: false,
    })
    .then((outcome) => {
      if (outcome.ok) return done(outcome.result);
      args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
      failed();
    });
}

/** The thread's choice of a picker: `chat.settings`, or `chat.resume` for a thread. */
function choose(args: PlanningArgs, open: ChoicePicker, index: number): void {
  const choice = open.choices[index];
  if (choice === undefined || index === open.current) return;
  if (open.kind === "resume") {
    args.setMessage("resuming the thread…");
    callEngine(args, "chat.resume", { thread: choice.value }, () =>
      args.setMessage("thread resumed"),
    );
    return;
  }
  const key = open.kind;
  callEngine(args, "chat.settings", { [key]: choice.value }, () =>
    args.setMessage(`${key} of this thread is ${choice.value} from its next answer`),
  );
}

/** `/cost`: what the thread spent, from its view, and the office's day from its summary. */
function costOutput(args: PlanningArgs, view: PlanningView): LocalOutput {
  const first = view.sessions?.[0]?.startedAt ?? view.startedAt;
  const summary = args.state.offices.find((entry) => entry.office === args.state.office)?.summary;
  const day = summary?.dayUsage;
  return {
    kind: "cost",
    data: {
      model: view.model,
      cost: view.usage.estimatedCost,
      apiMs: view.usage.elapsedMs,
      wallMs: Math.max(0, args.clock.now() - Date.parse(first)),
      inputTokens: view.usage.inputTokens,
      outputTokens: view.usage.outputTokens,
      cacheReadTokens: view.usage.cacheReadTokens,
      cacheCreateTokens: view.usage.cacheCreateTokens,
      today:
        day === undefined ? null : { tokens: day.tokens, cost: day.estimatedCost ?? undefined },
    },
  };
}

/** What a command shows or starts: the pieces of the view's state it sets. */
interface Sinks {
  readonly setLocal: (output: LocalOutput | null) => void;
  readonly setPicker: (picker: ChoicePicker | null) => void;
}

/** `/context`: reads what the thread knows and shows it under the conversation. */
function showContext(args: PlanningArgs, sinks: Sinks): void {
  const { actions, state } = args;
  if (state.office === null) return;
  void actions.readContext(state.office).then((outcome) => {
    if (!outcome.ok) return args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
    const { facts } = outcome.result;
    sinks.setLocal({
      kind: "context",
      command: "/context",
      data: outcome.result,
      time: facts === null ? "" : clockTime(Date.parse(facts.at)),
    });
  });
}

/** `/compact`: the spinner while the engine starts the fresh session, then what became of the thread. */
function compact(args: PlanningArgs, sinks: Sinks): void {
  sinks.setLocal({ kind: "compact", since: args.clock.now() });
  callEngine(
    args,
    "chat.compact",
    {},
    (result) =>
      sinks.setLocal({ kind: "compacted", messages: (result as { messages: number }).messages }),
    () => sinks.setLocal(null),
  );
}

/** `/resume`: reads the open threads and offers them. */
function openThreads(args: PlanningArgs, sinks: Sinks): void {
  const { actions, state } = args;
  if (state.office === null) return;
  void actions.readThreads(state.office).then((outcome) => {
    if (!outcome.ok) return args.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
    if (outcome.result.threads.length === 0) return args.setMessage("no thread is open");
    sinks.setPicker(resumePicker(outcome.result.threads, (when) => clockTime(Date.parse(when))));
  });
}

/** `/context general` and `/context here`: the place of the next messages, sent as `/general` and `/here`. */
function setPlace(host: SlashHost, sinks: Sinks, which: string): void {
  host.message(`/${which}`, () =>
    sinks.setLocal({
      kind: "note",
      command: `/context ${which}`,
      text:
        which === "general"
          ? "dipo asks without the focused item from your next message"
          : "dipo asks with the focused item again from your next message",
    }),
  );
}

/**
 * Runs the slash command `text` when it is the chat's own; false for any other text, and for
 * `/new` and `/end`, which are sent as they always were.
 */
function runCommand(
  args: PlanningArgs,
  host: SlashHost,
  sinks: Sinks,
  text: string,
  full: boolean,
): boolean {
  const command = parseSlash(text);
  if (command === null || command.name === "/new" || command.name === "/end") return false;
  const { name, rest } = command;
  host.setDraft("");
  if (!OWN.has(name)) {
    args.setMessage(`unknown command ${name}: / lists them`);
    return true;
  }
  sinks.setLocal(null);
  const place = name === "/context" && (rest === "general" || rest === "here");
  if (!full && SCREEN.has(name) && !place) {
    args.setMessage(`${name} shows in Chat: press \` twice`);
    return true;
  }
  const { view } = host;
  if (name === "/clear") {
    host.message("/new", () =>
      args.setMessage("your next message opens a new thread; /resume brings back this one"),
    );
  } else if (place) setPlace(host, sinks, rest);
  else if (name === "/context") showContext(args, sinks);
  else if (name === "/help") sinks.setLocal({ kind: "help" });
  else if (view === null) args.setMessage(NO_THREAD);
  else if (name === "/cost") sinks.setLocal(costOutput(args, view));
  else if (name === "/compact") compact(args, sinks);
  else if (name === "/model") sinks.setPicker(modelPicker(view));
  else if (name === "/effort") sinks.setPicker(effortPicker(view));
  else if (name === "/resume") openThreads(args, sinks);
  return true;
}

/** The keys of an open picker: the cursor, a digit, Enter and Esc. */
function pickerKey(
  args: PlanningArgs,
  open: ChoicePicker,
  setPicker: (picker: ChoicePicker | null) => void,
  input: string,
  key: Key,
): void {
  const pick = (index: number) => {
    setPicker(null);
    choose(args, open, index);
  };
  if (key.escape) setPicker(null);
  else if (key.upArrow) setPicker({ ...open, at: Math.max(0, open.at - 1) });
  else if (key.downArrow)
    setPicker({ ...open, at: Math.min(open.choices.length - 1, open.at + 1) });
  else if (key.return) pick(open.at);
  else if (/^[1-9]$/.test(input) && Number(input) <= open.choices.length) pick(Number(input) - 1);
}

export function useSlash(args: PlanningArgs, host: SlashHost): Slash {
  const { draft } = host;
  const [cursor, setCursor] = useState<{ readonly draft: string; readonly at: number }>({
    draft: "",
    at: 0,
  });
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [picker, setPicker] = useState<ChoicePicker | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const [local, setLocal] = useState<LocalOutput | null>(null);
  const sinks: Sinks = { setLocal, setPicker };

  const items = closedFor === draft ? [] : slashItems(draft);
  const at = cursor.draft === draft ? Math.min(cursor.at, items.length - 1) : 0;
  const menu: SlashMenu | null =
    items.length === 0 || picker !== null ? null : { items, at, narrowed: draft !== "/" };

  /** The text of the input, or `given`: a slash command of the chat answers itself, else it is sent. */
  const submit = (given: string | undefined, full: boolean) => {
    const text = (given ?? draft).trim();
    if (host.busy) return;
    if (host.editing && given === undefined) return host.saveEdit();
    if (text === "") return args.setMessage("write a message first");
    if (host.view !== null && text === "/end") return host.askEnd();
    if (runCommand(args, host, sinks, text, full)) return;
    host.message(text, () => {
      host.setDraft("");
      setLocal(null);
    });
  };

  const menuKey = (open: SlashMenu, key: Key): boolean => {
    if (key.upArrow || key.downArrow) {
      const step = key.upArrow ? -1 : 1;
      setCursor({ draft, at: (open.at + step + open.items.length) % open.items.length });
      return true;
    }
    const focused = open.items[open.at];
    if (focused === undefined) return false;
    if (key.tab) host.setDraft(focused.name);
    else if (key.escape) setClosedFor(draft);
    else if (key.return) {
      host.setDraft("");
      submit(focused.name, true);
    } else return false;
    return true;
  };

  return {
    menu,
    picker,
    shortcuts,
    local,
    clear: () => setLocal(null),
    submit,
    key(input, key, full) {
      if (picker !== null) {
        pickerKey(args, picker, setPicker, input, key);
        return true;
      }
      if (shortcuts) {
        setShortcuts(false);
        if (key.escape || input === "?") return true;
      }
      if (full && draft === "" && input === "?" && !key.ctrl && !key.meta) {
        setShortcuts(true);
        return true;
      }
      return full && menu !== null && menuKey(menu, key);
    },
  };
}
