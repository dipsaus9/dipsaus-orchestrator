// The action cards of a chat answer (DIPO-525, pure). The model writes each card in its answer as a
// fenced block with the info string `dipo-card` (`CHAT_CARD_FENCE`) holding one JSON object. At each
// turn end the engine reads every block as it reads proposals (`planning-proposals.ts`): the JSON is
// held to `CARD_BLOCK_MAX_CHARS`, strings are cleaned at the door (0008), the contract's `ChatCard`
// schema decides, then the office's state: a steer card names a running story, an answer card an
// open question, a resume card a parked story and a ready card stories that exist and are not
// running, parked or done. A block that fails is refused with its problems, which go back to the
// session as one message (`cardRefusalMessage`).
//
// A card never sends anything: the maintainer's Yes sends the matching command as their own (origin
// `chat`). A `command` card's line is resolved here by a fixed table of line forms (`resolveLine`)
// into the command and args its view carries as `run`; any other line is copy-only. Drop and discard
// have no card of their own: they are `command` cards that never run, whose Yes opens their prompt,
// so a card that would drop or discard is refused unless it is a command card.
//
// A card that resumes or runs a story, approves or rejects a gate, updates dipo or resumes the paused
// starts is also held to its command's precheck (`CardFacts.prechecks`, 0026): the refusal the
// command would give refuses the card, and so does a precheck that throws. The handler runs the same
// precheck when the Yes arrives. A resume with a top-up carries the caps before and after it. An
// approve or reject card carries the gate and the short sha of its head, which the precheck read:
// the Yes is refused when the head moved since (DIPO-604).

import {
  CHAT_CARD_FENCE,
  ChatCard,
  cleanText,
  type ChatCardView,
  IDEA_CAPS,
  parseBudget,
  type ResumeBudget,
  WatchEvidence,
} from "@dipsaus-orchestrator/contract";

import { cleanDoorStrings, doorKeysClean } from "../box/door";
import { fencedBlocks } from "./planning-proposals";

/** The largest card block, in characters of JSON, before it is parsed. */
export const CARD_BLOCK_MAX_CHARS = 8_000;

/** The contract command and args a command card's line resolved to. */
export type ChatCardRun = NonNullable<ChatCardView["run"]>;

/** What a command's precheck says of a card: it may go on, with the caps a top-up shows, or why not. */
export type CardCheck =
  | {
      readonly ok: true;
      readonly caps?: NonNullable<ChatCardView["caps"]>;
      /** Args the command needs that only the office's state gives: the gate and its head, the office. */
      readonly args?: Readonly<Record<string, unknown>>;
      /** What the command does, for the card's line. */
      readonly consequence?: string;
      /** The story or other item the command acts on, as the office writes it. */
      readonly target?: string;
    }
  | { readonly ok: false; readonly refusal: string };

/** The prechecks of the commands a card sends (0026), each reading the office's state only. */
export interface CardPrechecks {
  /** `work.steer` of the named story: it runs, and its next session or turn takes the text. */
  steer(story: string): CardCheck;
  /** `work.answer` of the named question: it is open. */
  answer(question: string): CardCheck;
  /** `story.park` of the named story. */
  park(story: string): CardCheck;
  /** `story.drop` of the named story: it is not Removed, being dropped, Done or active, and has no dependents. */
  drop(story: string): CardCheck;
  /** `work.discard` of the named story: its PR has not merged, and it has work or leftovers to discard. */
  discard(story: string): CardCheck;
  /** `story.ready` of one story: Refined, filed on the base, with no edit open. */
  ready(story: string): CardCheck;
  /** `nextUp.confirm` or `nextUp.decline` of the named story: a NEXT UP item is offered for it. */
  next(answer: "confirm" | "decline", story: string): CardCheck;
  /** `idea.accept` or `idea.dismiss` of the idea: it is open. */
  idea(answer: "accept" | "dismiss", idea: string): CardCheck;
  /** `note.dismiss` of the decision note: it is open. */
  note(note: string): CardCheck;
  /** `work.resume` of the story, with the top-up the card carries. */
  resume(
    story: string,
    args: { readonly note?: string; readonly budget?: ResumeBudget },
  ): CardCheck;
  /** `work.run` of the named story. */
  run(story: string): CardCheck;
  /** `gate.approve` of the story's merge gate that waits for the maintainer, with its note. */
  approve(story: string, args: { readonly note?: string }): CardCheck;
  /** `gate.reject` of the same, with its note. */
  reject(story: string, args: { readonly note: string }): CardCheck;
  /** `daemon.update` of this office. */
  update(): CardCheck;
  /** `daemon.resumeStarts` for this office's starts paused. */
  resumeStarts(): CardCheck;
}

/** What a card is checked against: the office's stories, and the commands' prechecks. */
export interface CardFacts {
  /** The story `id` names: its id as the office writes it and its lifecycle; null when unknown. */
  story(id: string): { readonly id: string; readonly lifecycle: string } | null;
  /** The commands' prechecks; a card is held to them when given (0026). */
  readonly prechecks?: CardPrechecks;
}

/** One block read from an answer: a valid card with its target and consequence, or why not. */
export type CardRead =
  | {
      readonly ok: true;
      readonly card: ChatCard;
      readonly target: string;
      readonly consequence: string;
      readonly run?: ChatCardRun;
      readonly caps?: NonNullable<ChatCardView["caps"]>;
    }
  | { readonly ok: false; readonly problems: readonly string[] };

/** The kinds a model might guess for a drop or a discard, which only a command card can carry. */
const DESTRUCTIVE_KINDS = ["drop", "discard", "delete", "remove", "archive"];

/** What a copied line may not hold: a second command, a redirect, a substitution or a newline. */
const UNSAFE_LINE = /[;|&`$<>\\\r\n]/;

/** Pure: the content of every card block in `text`, in order; an unclosed block is null. */
export function cardBlocks(text: string): (string | null)[] {
  return fencedBlocks(text, CHAT_CARD_FENCE);
}

/** The problems of a `dipo …` line a command card holds. */
export function commandLineProblems(line: string): string[] {
  if (!/^dipo [a-z]/.test(line)) return ["line: must start with `dipo ` and a command"];
  if (UNSAFE_LINE.test(line)) {
    return ["line: must be one plain command: no `;`, `|`, `&`, `$`, backtick, `<`, `>` or `\\`"];
  }
  return [];
}

/** The words of a line: a double-quoted string (spaces allowed) or one word; null if malformed. */
function lineWords(line: string): string[] | null {
  const words: string[] = [];
  const pattern = /(?:"([^"]*)"|([^\s"]+))(?:\s+|$)/y;
  const rest = line.trim();
  let at = 0;
  while (at < rest.length) {
    pattern.lastIndex = at;
    const match = pattern.exec(rest);
    if (match === null) return null;
    words.push(match[1] ?? (match[2] as string));
    at = pattern.lastIndex;
  }
  return words;
}

const HEX_REF = /^[0-9a-f]{8,64}$/;
const STORY_ID = /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/;

type Resolved = { readonly run: ChatCardRun } | { readonly problems: string[] } | null;

/** A hex ref (an idea or a note) as the run of `command`; null when it is not one. */
function refRun(command: string, key: string, value: string | undefined): Resolved {
  return value !== undefined && HEX_REF.test(value)
    ? { run: { command, args: { [key]: value } } }
    : null;
}

/**
 * A watch list line (0028, DIPO-600): `add "<title>" --evidence "<file:line> <text>"`, or `seen`,
 * `drop` or `file` with an item's hex id; null when the words are not one of those forms.
 */
function watchlistRun(words: readonly string[]): Resolved {
  const [, , action, a, flag, evidence] = words;
  if (words.length === 6) {
    if (action !== "add" || flag !== "--evidence") return null;
    const title = (a ?? "").trim();
    const checked = WatchEvidence.safeParse(evidence);
    if (title === "" || Array.from(title).length > IDEA_CAPS.title || !checked.success) return null;
    return { run: { command: "watchlist.add", args: { title, evidence: checked.data } } };
  }
  if (words.length !== 4) return null;
  return action === "seen" || action === "drop" || action === "file"
    ? refRun(`watchlist.${action}`, "idea", a)
    : null;
}

/** The `--note <text>` flag and its text as args; null when the words are not that. */
function noteOf(flag: string | undefined, text: string | undefined): { note: string } | null {
  return flag === "--note" && text !== undefined && text !== "" ? { note: text } : null;
}

/**
 * The flags of a resume line after its story: `--note <text>` and `--budget +<n>%|+<tokens>`, each
 * at most once and in that order; null for any other words.
 */
function resumeFlags(rest: readonly string[]): { note?: string; budget?: ResumeBudget } | null {
  const args: { note?: string; budget?: ResumeBudget } = {};
  let at = 0;
  if (rest[at] === "--note") {
    const note = noteOf(rest[at], rest[at + 1]);
    if (note === null) return null;
    args.note = note.note;
    at += 2;
  }
  if (rest[at] === "--budget") {
    const budget = parseBudget(rest[at + 1] ?? "");
    if (budget === null) return null;
    args.budget = budget;
    at += 2;
  }
  return at === rest.length ? args : null;
}

/** The command of a line that names stories, which the office must know; null when an id is not one. */
function withStoryIds(
  facts: CardFacts,
  command: string,
  ids: readonly string[],
  extra: object,
): Resolved {
  const found: string[] = [];
  for (const id of ids) {
    if (!STORY_ID.test(id)) return null;
    const story = facts.story(id);
    if (story === null) return { problems: [`line: this office has no story ${id}`] };
    found.push(story.id);
  }
  const args =
    command === "story.ready" || command === "work.run"
      ? { stories: found }
      : { story: found[0], ...extra };
  return { run: { command, args } };
}

/** A resume line: its story and the flags after it, or null when they are not in the table. */
function resumeRun(
  withIds: (command: string, ids: readonly string[], extra: object) => Resolved,
  story: string,
  rest: readonly string[],
): Resolved {
  const flags = resumeFlags(rest);
  return flags === null ? null : withIds("work.resume", [story], flags);
}

/** The verb and word count of each line `operatorRun` reads. */
const OPERATOR_FORMS: ReadonlySet<string> = new Set([
  "approve 3",
  "approve 5",
  "reject 5",
  "update 2",
  "daemon 3",
]);

/**
 * The lines of the maintainer's verdicts and the daemon (DIPO-604): approve with an optional note,
 * reject with its note, update and daemon resume-starts, each with exactly its flags.
 */
function operatorRun(
  verb: string,
  words: readonly string[],
  withIds: (command: string, ids: readonly string[], extra: object) => Resolved,
): Resolved {
  const [, , a, b, c] = words;
  const note = noteOf(b, c);
  const decide = (command: string): Resolved => {
    if (words.length === 3)
      return command === "gate.approve" ? withIds(command, [a as string], {}) : null;
    return note === null ? null : withIds(command, [a as string], note);
  };
  if (verb === "approve") return decide("gate.approve");
  if (verb === "reject") return decide("gate.reject");
  if (verb === "update") return { run: { command: "daemon.update", args: {} } };
  return a === "resume-starts" ? { run: { command: "daemon.resumeStarts", args: {} } } : null;
}

/** The idea and note lines: accept or dismiss an idea, dismiss a note. */
function ideaOrNoteRun(verb: string, a: string | undefined, b: string | undefined): Resolved {
  if (verb === "idea") {
    return a === "accept" || a === "dismiss" ? refRun(`idea.${a}`, "idea", b) : null;
  }
  return a === "dismiss" ? refRun("note.dismiss", "note", b) : null;
}

/**
 * The fixed table of line forms a command card may run (DIPO-578, 0026): park, resume with a note
 * and a top-up, run, ready, next-up, idea, note, the watch list's add, seen, drop and file,
 * approve with an optional note, reject with its note, update and daemon resume-starts, each with
 * exactly its flags. Null leaves the line copy-only: test pass and fail record the maintainer's
 * own test (0002), drop and discard ask at their own prompt, and any other line or flag is not in
 * the table. Problems refuse the card: a story the
 * office does not know. An idea or note id the office does not know is refused by its command.
 */
export function resolveLine(line: string, facts: CardFacts): Resolved {
  const words = lineWords(line);
  if (words === null || words[0] !== "dipo") return null;
  const [, verb, a, b, c] = words;
  const note = noteOf(b, c);
  const withIds = (command: string, ids: readonly string[], extra: object): Resolved =>
    withStoryIds(facts, command, ids, extra);
  if (OPERATOR_FORMS.has(`${verb} ${words.length}`)) {
    return operatorRun(verb as string, words, withIds);
  }
  switch (`${verb} ${words.length}`) {
    case "park 5":
      return note === null ? null : withIds("story.park", [a as string], note);
    case "resume 3":
    case "resume 5":
    case "resume 7":
      return resumeRun(withIds, a as string, words.slice(3));
    case "run 3":
      return withIds("work.run", [a as string], {});
    case "next 4":
      if (a !== "confirm" && a !== "decline") return null;
      return withIds(`nextUp.${a}`, [b as string], {});
    case "idea 4":
    case "note 4":
      return ideaOrNoteRun(verb as string, a, b);
    default:
      if (verb === "watchlist") return watchlistRun(words);
      return verb === "ready" && words.length >= 3
        ? withIds("story.ready", words.slice(2), {})
        : null;
  }
}

/** The args of a card's command that its precheck reads. */
interface CheckArgs {
  story?: string;
  stories?: string[];
  note?: string;
  budget?: ResumeBudget;
  question?: string;
  idea?: string;
}

/** What asks the precheck of each command a card sends (0026). */
const CHECKS: Readonly<Record<string, (prechecks: CardPrechecks, args: CheckArgs) => CardCheck>> = {
  "work.resume": (p, a) =>
    p.resume(a.story as string, {
      ...(a.note === undefined ? {} : { note: a.note }),
      ...(a.budget === undefined ? {} : { budget: a.budget }),
    }),
  "work.run": (p, a) => p.run((a.stories as string[])[0] as string),
  "gate.approve": (p, a) =>
    p.approve(a.story as string, a.note === undefined ? {} : { note: a.note }),
  "gate.reject": (p, a) => p.reject(a.story as string, { note: a.note as string }),
  "daemon.update": (p) => p.update(),
  "daemon.resumeStarts": (p) => p.resumeStarts(),
  "work.steer": (p, a) => p.steer(a.story as string),
  "work.answer": (p, a) => p.answer(a.question as string),
  "story.park": (p, a) => p.park(a.story as string),
  "story.ready": (p, a) => readyChecked(p, a.stories as string[]),
  "nextUp.confirm": (p, a) => p.next("confirm", a.story as string),
  "nextUp.decline": (p, a) => p.next("decline", a.story as string),
  "idea.accept": (p, a) => p.idea("accept", a.idea as string),
  "idea.dismiss": (p, a) => p.idea("dismiss", a.idea as string),
  "note.dismiss": (p, a) => p.note(a.note as string),
};

/**
 * A card's command held to its precheck (0026): the problem that refuses the card, or what the
 * precheck adds to it. A precheck that throws refuses the card too, so a card never goes on past
 * a check that could not be made.
 */
function prechecked(
  facts: CardFacts,
  run: ChatCardRun,
  field = "line",
):
  | { readonly problems: string[] }
  | {
      readonly caps?: NonNullable<ChatCardView["caps"]>;
      readonly args?: Readonly<Record<string, unknown>>;
      readonly consequence?: string;
      readonly target?: string;
    } {
  const { prechecks } = facts;
  // Without them a card that needs the office's state to be sent is not offered.
  if (prechecks === undefined) {
    return STATE_COMMANDS.has(run.command) ? noPrechecks(field) : {};
  }
  const check = CHECKS[run.command];
  if (check === undefined) return {};
  let checked: CardCheck;
  try {
    checked = check(prechecks, run.args as CheckArgs);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return {
      problems: [
        `${field}: dipo could not check it first (${cleanText(why)}), so it is not offered`,
      ],
    };
  }
  if (!checked.ok) return { problems: [`${field}: ${cleanText(checked.refusal)}`] };
  return {
    ...(checked.caps === undefined ? {} : { caps: checked.caps }),
    ...(checked.args === undefined ? {} : { args: checked.args }),
    ...(checked.consequence === undefined ? {} : { consequence: checked.consequence }),
    ...(checked.target === undefined ? {} : { target: checked.target }),
  };
}

/** `story.ready` of every story it names: the first refusal, else what each one goes through. */
function readyChecked(prechecks: CardPrechecks, stories: readonly string[]): CardCheck {
  const checks = stories.map((story) => prechecks.ready(story));
  const refused = checks.find((check) => !check.ok);
  if (refused !== undefined) return refused;
  const oks = checks.flatMap((check) => (check.ok ? [check] : []));
  return {
    ok: true,
    target: oks.map((check) => check.target).join(", "),
    consequence:
      oks.length === 1
        ? (oks[0]?.consequence ?? "")
        : oks.map((check) => `${check.target} ${check.consequence}`).join("; "),
  };
}

/** The commands whose args hold what only the office's state gives (DIPO-604). */
const STATE_COMMANDS: ReadonlySet<string> = new Set([
  "gate.approve",
  "gate.reject",
  "daemon.update",
  "work.steer",
  "work.answer",
  "story.park",
  "story.ready",
  "nextUp.confirm",
  "nextUp.decline",
  "idea.accept",
  "idea.dismiss",
  "note.dismiss",
]);

function noPrechecks(field: string) {
  return {
    problems: [`${field}: dipo could not check it first (no prechecks here), so it is not offered`],
  };
}

type CardChecked = ReturnType<typeof cardProblems>;

/** A resume card: a parked story, which the command's precheck lets resume. */
function resumeCardProblems(card: Extract<ChatCard, { kind: "resume" }>, facts: CardFacts) {
  const story = facts.story(card.story);
  if (story === null) return { problems: [`story: this office has no story ${card.story}`] };
  if (story.lifecycle !== "Parked") {
    return {
      problems: [
        `story: ${story.id} is ${story.lifecycle}, not parked; only a parked story resumes`,
      ],
    };
  }
  const checked = prechecked(facts, {
    command: "work.resume",
    args: { story: story.id, ...(card.note === undefined ? {} : { note: card.note }) },
  });
  if ("problems" in checked) return checked;
  return { target: story.id, consequence: "resumes it" };
}

/** The story a `dipo drop` or `dipo discard` line names, as the TUI's prompt reads it. */
function dropOrDiscard(line: string): { action: "drop" | "discard"; story: string } | null {
  const match = /^dipo (drop|discard) ([A-Za-z][A-Za-z0-9]*-[0-9]+)(?: |$)/.exec(line);
  return match === null
    ? null
    : { action: match[1] as "drop" | "discard", story: (match[2] as string).toUpperCase() };
}

/** A drop or discard card held to its command's precheck; a precheck that throws refuses it too. */
function dropChecked(
  prechecks: CardPrechecks,
  asked: { action: "drop" | "discard"; story: string },
): { readonly problems: string[] } | { readonly consequence?: string } {
  let checked: CardCheck;
  try {
    checked =
      asked.action === "drop" ? prechecks.drop(asked.story) : prechecks.discard(asked.story);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return {
      problems: [`line: dipo could not check it first (${cleanText(why)}), so it is not offered`],
    };
  }
  if (!checked.ok) return { problems: [`line: ${cleanText(checked.refusal)}`] };
  return checked.consequence === undefined ? {} : { consequence: checked.consequence };
}

/** A command card: one plain line, resolved by the table, held to its command's precheck. */
function commandCardProblems(
  card: Extract<ChatCard, { kind: "command" }>,
  facts: CardFacts,
): CardChecked {
  const problems = commandLineProblems(card.line);
  if (problems.length > 0) return { problems };
  const asked = dropOrDiscard(card.line);
  if (asked !== null && facts.prechecks !== undefined) {
    // No `run`: the maintainer's Yes opens the typed-id prompt, never the command (DIPO-625).
    const checked = dropChecked(facts.prechecks, asked);
    if ("problems" in checked) return checked;
    return { target: card.line, consequence: checked.consequence ?? "" };
  }
  const resolved = resolveLine(card.line, facts);
  if (resolved !== null && "problems" in resolved) return resolved;
  const checked = resolved === null ? {} : prechecked(facts, resolved.run);
  if ("problems" in checked) return checked;
  // The args the precheck read replace the story the line named: a gate and its head (DIPO-604).
  const run =
    resolved === null
      ? undefined
      : checked.args === undefined
        ? resolved.run
        : {
            command: resolved.run.command,
            args: {
              ...Object.fromEntries(
                Object.entries(resolved.run.args).filter(([key]) => key !== "story"),
              ),
              ...checked.args,
            },
          };
  return {
    target: card.line,
    consequence: checked.consequence ?? "",
    ...(run === undefined ? {} : { run }),
    ...(checked.caps === undefined ? {} : { caps: checked.caps }),
  };
}

/** The engine's checks of a valid card against the office's state: its problems, or its words. */
export function cardProblems(
  card: ChatCard,
  facts: CardFacts,
):
  | { readonly problems: string[] }
  | {
      readonly target: string;
      readonly consequence: string;
      readonly run?: ChatCardRun;
      readonly caps?: NonNullable<ChatCardView["caps"]>;
    } {
  switch (card.kind) {
    case "steer": {
      const story = facts.story(card.story);
      if (story === null) return { problems: [`story: this office has no story ${card.story}`] };
      const checked = prechecked(
        facts,
        { command: "work.steer", args: { story: story.id } },
        "story",
      );
      if ("problems" in checked) return checked;
      return { target: story.id, consequence: checked.consequence ?? "" };
    }
    case "answer": {
      const checked = prechecked(
        facts,
        { command: "work.answer", args: { question: card.question } },
        "question",
      );
      if ("problems" in checked) return checked;
      return { target: checked.target ?? card.question, consequence: checked.consequence ?? "" };
    }
    case "resume":
      return resumeCardProblems(card, facts);
    case "ready": {
      const problems: string[] = [];
      const ids: string[] = [];
      const consequences: string[] = [];
      for (const [index, id] of card.stories.entries()) {
        const story = facts.story(id);
        if (story === null) {
          problems.push(`stories.${index}: this office has no story ${id}`);
          continue;
        }
        const checked = prechecked(
          facts,
          { command: "story.ready", args: { stories: [story.id] } },
          `stories.${index}`,
        );
        if ("problems" in checked) problems.push(...checked.problems);
        else {
          ids.push(story.id);
          consequences.push(checked.consequence ?? "");
        }
      }
      if (problems.length > 0) return { problems };
      return {
        target: ids.join(", "),
        consequence:
          ids.length === 1
            ? (consequences[0] ?? "")
            : ids.map((id, at) => `${id} ${consequences[at]}`).join("; "),
      };
    }
    case "command":
      return commandCardProblems(card, facts);
  }
}

/** Pure: a card as the model wrote it, checked: valid with its words, or its problems. */
export function checkCard(value: unknown, facts: CardFacts): CardRead {
  if (!doorKeysClean(value)) {
    return { ok: false, problems: ["a key holds characters dipo does not accept"] };
  }
  const cleaned = cleanDoorStrings(value);
  const parsed = ChatCard.safeParse(cleaned);
  if (!parsed.success) {
    const kind = (cleaned as { kind?: unknown } | null)?.kind;
    if (typeof kind === "string" && DESTRUCTIVE_KINDS.includes(kind)) {
      return {
        ok: false,
        problems: [
          `kind: a \`${kind}\` card does not exist; to drop or discard a story write a \`command\` card holding the \`dipo\` line, which the maintainer copies or opens in its prompt`,
        ],
      };
    }
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "card"}: ${issue.message}`,
      ),
    };
  }
  const checked = cardProblems(parsed.data, facts);
  return "problems" in checked
    ? { ok: false, problems: checked.problems }
    : { ok: true, card: parsed.data, ...checked };
}

/** Pure: every card block of an answer, read and checked. */
export function readCards(text: string, facts: CardFacts): CardRead[] {
  return cardBlocks(text).map((block): CardRead => {
    if (block === null) return { ok: false, problems: ["the block is not closed with ```"] };
    if (block.length > CARD_BLOCK_MAX_CHARS) {
      return {
        ok: false,
        problems: [`the block has ${block.length} characters; at most ${CARD_BLOCK_MAX_CHARS}`],
      };
    }
    let value: unknown;
    try {
      value = JSON.parse(block);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      return { ok: false, problems: [`the block is not one JSON object: ${cleanText(why)}`] };
    }
    return checkCard(value, facts);
  });
}

/** Pure: the message that tells the session which card blocks of its answer were refused, and why. */
export function cardRefusalMessage(refused: readonly (readonly string[])[]): string {
  const lines = refused.map(
    (problems, index) => `- block ${index + 1} of the refused ones: ${problems.join("; ")}`,
  );
  return [
    `[dipo] dipo refused ${refused.length === 1 ? "a card block" : `${refused.length} card blocks`} of your last answer, so the maintainer cannot send ${refused.length === 1 ? "it" : "them"}. A card is one \`\`\`${CHAT_CARD_FENCE} block holding one JSON object of kind steer, answer, resume, ready or command, against the stories and questions the facts of your message list:`,
    ...lines,
  ].join("\n");
}

/** The view of a card read from an answer. */
export function cardView(
  n: number,
  read: Extract<CardRead, { ok: true }>,
  at: string,
): ChatCardView {
  return {
    n,
    card: read.card,
    target: read.target,
    consequence: read.consequence,
    ...(read.run === undefined ? {} : { run: read.run }),
    ...(read.caps === undefined ? {} : { caps: read.caps }),
    at,
  };
}
