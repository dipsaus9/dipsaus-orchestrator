// The slash commands of the chat (DIPO-547, chat-cli 03 and 04): the `/` list under the input, the
// pickers of `/model`, `/effort` and `/resume`, the blocks `/context`, `/cost`, `/help` and
// `/compact` leave in the conversation, and `?` for the shortcuts. A command that sets or asks
// something sends `chat.settings`, `chat.compact`, `chat.resume` or a message; the rest is drawn
// from the view (`chat-slash.ts`).

import type { EngineError, PlanningView } from "@dipsaus-orchestrator/contract";
import type { Key } from "ink";
import { useState } from "react";

import {
  type ChoicePicker,
  effortPicker,
  isPassedOn,
  type LocalOutput,
  modelPicker,
  parseSlash,
  resumePicker,
  slashMatches,
  slashMenu,
  slashQuery,
  type SlashCall,
} from "./chat-slash";
import { copyVerb } from "./clipboard";
import type { PlanningArgs } from "./planning";
import { type TranscriptPart, answerTexts } from "./transcript";
import { clockTime } from "./views";

/** What a command of the chat is given to run with. */
export interface SlashRun {
  /** Sends `text` as a message of the chat; `then` runs once it was taken. */
  readonly message: (text: string, then: () => void) => void;
  /** `/end`: the end question asks. */
  readonly askEnd: () => void;
  /** The conversation `/copy` takes its answers from. */
  readonly parts: readonly TranscriptPart[];
}

/** What each command works with: the view, the place to say what it did, and the commands it sends. */
interface Env {
  readonly args: PlanningArgs;
  readonly view: PlanningView | null;
  /** The thread's id, or null without one. */
  readonly thread: string | null;
  readonly on: SlashRun;
  readonly setLocal: (local: LocalOutput | null) => void;
  readonly setPicker: (picker: ChoicePicker | null) => void;
}

/** The words of an error of a command. */
const errorText = (error: EngineError): string => `${error.code}: ${error.message}`;

const NO_THREAD = "No thread is open: ask something first.";

/** Says what a command did (or why it did not) under its echo. */
function note(env: Env, command: string, text: string, failed = false): void {
  env.setLocal({ kind: "note", command, text, failed });
}

/** Sends an office command of the chat; its error is the command's result. */
function send(
  env: Env,
  command: string,
  commandArgs: Readonly<Record<string, unknown>>,
  echo: string,
  then: (result: unknown) => void,
): void {
  const { actions, state } = env.args;
  if (state.office === null || env.args.refusedOffline()) return;
  void actions
    .sendCommand({
      office: state.office,
      command,
      args: commandArgs,
      requestId: actions.newRequestId(),
      confirmed: false,
    })
    .then((outcome) =>
      outcome.ok ? then(outcome.result) : note(env, echo, errorText(outcome.error), true),
    );
}

/** `/model` or `/effort` set: the thread's own choice, from its next answer. */
function setting(env: Env, kind: "model" | "effort", value: string | null, label: string): void {
  if (env.thread === null) return note(env, `/${kind}`, NO_THREAD, true);
  send(env, "chat.settings", { thread: env.thread, [kind]: value }, `/${kind}`, () =>
    note(env, `/${kind}`, `Set ${kind} to ${label} · applies from this thread's next answer`),
  );
}

/** `/model` and `/effort`: the picker, or the choice named after the command. */
function choose(env: Env, call: SlashCall): void {
  const command = `/${call.name}`;
  const { view } = env;
  if (view === null) return note(env, command, NO_THREAD, true);
  const { choices } = view;
  if (choices === undefined) return note(env, command, "This worker offers no choice.", true);
  if (call.rest === "") {
    return env.setPicker(call.name === "model" ? modelPicker(view) : effortPicker(view));
  }
  const word = call.rest.toLowerCase();
  if (call.name === "model") {
    const found = choices.models.find((model) => model.value === word);
    if (word !== "default" && found === undefined) {
      const names = ["default", ...choices.models.map((model) => model.value)].join(", ");
      return note(env, command, `Unknown model ${call.rest}. Try ${names}.`, true);
    }
    return setting(env, "model", found?.value ?? null, found?.label ?? "the office's default");
  }
  const found = choices.efforts.find((effort) => effort.value === word);
  if (found === undefined) {
    const names = choices.efforts.map((effort) => effort.value).join(", ");
    return note(env, command, `Unknown effort ${call.rest}. Try ${names}.`, true);
  }
  return setting(env, "effort", found.value, found.label);
}

/** `/resume`: the picker of the office's open threads. */
function resume(env: Env): void {
  const { actions, state } = env.args;
  if (state.office === null) return;
  void actions.readThreads(state.office).then((outcome) => {
    if (!outcome.ok) return note(env, "/resume", errorText(outcome.error), true);
    if (outcome.result.threads.length < 2) {
      return note(env, "/resume", "This office has no other open thread.");
    }
    env.setPicker(resumePicker(outcome.result.threads, (at) => clockTime(Date.parse(at))));
  });
}

/** `/compact`: the working line while `chat.compact` runs, then what it did. */
function compact(env: Env): void {
  if (env.thread === null) return note(env, "/compact", NO_THREAD, true);
  const startedAt = env.args.clock.now();
  const base = { kind: "compact" as const, command: "/compact", startedAt };
  env.setLocal({ ...base, endedAt: null, result: null });
  send(env, "chat.compact", { thread: env.thread }, "/compact", (result) =>
    env.setLocal({
      ...base,
      endedAt: env.args.clock.now(),
      result: (result as { messages?: number } | null)?.messages ?? 0,
    }),
  );
}

/** `/context`: the block, or `general` and `here` for the next messages' place. */
function context(env: Env, call: SlashCall): void {
  if (call.rest === "") return env.setLocal({ kind: "context", command: "/context" });
  const word = call.rest.toLowerCase();
  if (word !== "general" && word !== "here") {
    return note(env, "/context", `Unknown word ${call.rest}. Try general or here.`, true);
  }
  env.on.message(`/${word}`, () =>
    note(
      env,
      `/context ${word}`,
      word === "general"
        ? "Your next messages go without the focused item · /context here adds it again"
        : "Your next messages go with the focused item again",
    ),
  );
}

/** `/cost`: the office's spend today and this month is read now, from its summary. */
function cost(env: Env): void {
  const { state } = env.args;
  const summary = state.offices.find((entry) => entry.office === state.office)?.summary;
  env.setLocal({
    kind: "cost",
    command: "/cost",
    office: {
      tokens: summary?.dayUsage?.tokens ?? null,
      cost: summary?.dayUsage?.estimatedCost ?? null,
      month: summary?.monthUsage?.estimatedCost ?? null,
    },
  });
}

/** `/memory`: the office's rules and watch list as `office.memory` answers; it sends nothing to the model. */
function memory(env: Env): void {
  const { actions, state } = env.args;
  if (state.office === null) return;
  void actions.readMemory(state.office).then((outcome) => {
    if (!outcome.ok) return note(env, "/memory", errorText(outcome.error), true);
    env.setLocal({ kind: "memory", command: "/memory", view: outcome.result });
  });
}

/** `/copy [N]`: the Nth answer from the end goes to the clipboard, and the note says how. */
function copy(env: Env, call: SlashCall): void {
  const answers = answerTexts(env.on.parts);
  const command = call.rest === "" ? "/copy" : `/copy ${call.rest}`;
  if (answers.length === 0) {
    return note(env, command, "This thread has no answer to copy yet.", true);
  }
  const n = call.rest === "" ? 1 : /^\d+$/.test(call.rest) ? Number(call.rest) : 0;
  if (n < 1) {
    return note(
      env,
      command,
      "Give the number of an answer from the end: /copy 1 is the last.",
      true,
    );
  }
  const text = answers[answers.length - n];
  if (text === undefined) {
    const count = answers.length === 1 ? "1 answer" : `${answers.length} answers`;
    return note(env, command, `This thread has ${count}: /copy ${n} is past them.`, true);
  }
  const which = n === 1 ? "the last answer" : `answer ${n} from the end`;
  void env.args.actions
    .copy(text)
    .then((result) =>
      note(
        env,
        command,
        `${copyVerb(result)} ${which} · ${text.length.toLocaleString("en-US")} characters`,
      ),
    );
}

/** Runs a command of the list; `typed` is what the maintainer wrote, for `/new`. */
function runCall(env: Env, call: SlashCall, typed: string): void {
  env.setLocal(null);
  switch (call.name) {
    case "model":
    case "effort":
      return choose(env, call);
    case "context":
      return context(env, call);
    case "cost":
      return cost(env);
    case "memory":
      return memory(env);
    case "copy":
      return copy(env, call);
    case "help":
      return env.setLocal({ kind: "help", command: "/help" });
    case "resume":
      return resume(env);
    case "compact":
      return compact(env);
    case "clear":
      return env.on.message("/new", () =>
        note(
          env,
          "/clear",
          "New thread · the open one stays in /resume. Your next message starts it.",
        ),
      );
    case "end":
      return env.view === null ? env.on.message("/end", () => {}) : env.on.askEnd();
    default:
      // `/new` keeps its behaviour: the engine opens the thread the text names.
      return env.on.message(typed, () => {});
  }
}

/** Picks row `at` of the picker: it closes and its command goes. */
function pick(env: Env, picker: ChoicePicker, at: number): void {
  const row = picker.rows[at];
  env.setPicker(null);
  if (row === undefined) return;
  if (picker.kind === "resume") {
    if (row.current || row.value === null) return;
    return send(env, "chat.resume", { thread: row.value }, "/resume", () =>
      note(env, "/resume", `Resumed "${row.label}" · your next message goes to it`),
    );
  }
  const label = row.value === null ? "the office's default" : row.label;
  return setting(env, picker.kind, row.value, label);
}

/** The keys of an open picker: Esc, the arrows, Enter and the row numbers. */
function pickerKey(env: Env, picker: ChoicePicker, input: string, key: Key): void {
  const count = picker.rows.length;
  if (key.escape) env.setPicker(null);
  else if (key.upArrow) env.setPicker({ ...picker, at: (picker.at + count - 1) % count });
  else if (key.downArrow) env.setPicker({ ...picker, at: (picker.at + 1) % count });
  else if (key.return) pick(env, picker, picker.at);
  else if (/^[1-9]$/.test(input) && Number(input) <= count) pick(env, picker, Number(input) - 1);
}

/** What `text` says when it starts with `/` but names no command: null for a message. */
function unknownCommand(text: string): string | null {
  if (!/^\/[A-Za-z]\S*(\s|$)/.test(text) || text.includes("\n") || isPassedOn(text)) return null;
  return text.split(/\s/)[0] ?? text;
}

/**
 * The slash commands' state and keys. `draft` is the input; the `/` list opens while it is one
 * word that starts with `/`; `?` on an empty input lists the shortcuts.
 */
export function useSlash(
  args: PlanningArgs,
  view: PlanningView | null,
  draft: string,
  setDraft: (draft: string) => void,
  on: SlashRun,
) {
  const [closed, setClosed] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ query: "", focus: 0 });
  const [picker, setPicker] = useState<ChoicePicker | null>(null);
  const [local, setLocal] = useState<LocalOutput | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const query = slashQuery(draft);
  const focus = cursor.query === query ? cursor.focus : 0;
  const menu = query === null || closed === draft ? null : slashMenu(query, focus);
  const env: Env = {
    args,
    view,
    thread: view === null ? null : (view.session ?? view.run),
    on,
    setLocal,
    setPicker,
  };
  return {
    menu,
    picker,
    local,
    shortcuts,
    clearLocal: () => setLocal(null),
    /** Esc closes what a command opened, one thing at a time; true when something was open. */
    dismiss(): boolean {
      const open = shortcuts || picker !== null || local !== null;
      setShortcuts(false);
      setPicker(null);
      setLocal(null);
      return open;
    },
    /** `?` on an empty input opens the shortcuts; any other key closes them. True when it took the key. */
    shortcutKey(input: string, key: Key): boolean {
      if (input === "?" && draft === "" && !key.ctrl && !key.meta) {
        setShortcuts((open) => !open);
        return true;
      }
      if (shortcuts) setShortcuts(false);
      return false;
    },
    /** The keys of the picker while one is open; true when taken. */
    pickerKey(input: string, key: Key): boolean {
      if (picker === null) return false;
      pickerKey(env, picker, input, key);
      return true;
    },
    /** The keys of the `/` list while it is open; true when taken. */
    menuKey(key: Key): boolean {
      if (menu === null || query === null) return false;
      const matches = slashMatches(query);
      if (key.upArrow || key.downArrow) {
        const step = key.upArrow ? -1 : 1;
        setCursor({ query, focus: (menu.focus + step + matches.length) % matches.length });
      } else if (key.tab) setDraft(`/${matches[menu.focus]?.name ?? ""} `);
      else if (key.escape) setClosed(draft);
      else return false;
      return true;
    },
    /** Enter on the draft: runs the list's focused command or the command typed; true when it was one. */
    submit(text: string): boolean {
      const focused = query === null ? undefined : slashMatches(query)[menu?.focus ?? 0];
      const call =
        menu === null || focused === undefined
          ? parseSlash(text)
          : { name: focused.name, rest: "" };
      if (call !== null) {
        setDraft("");
        runCall(env, call, text);
        return true;
      }
      const unknown = unknownCommand(text);
      if (unknown === null) return false;
      setDraft("");
      note(env, unknown, "Unknown command · / lists them", true);
      return true;
    },
  };
}
