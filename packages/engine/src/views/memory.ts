// The chat's memory as one answer (0028, DIPO-601): the rules of `.dipo/memory.md` on the base with
// the marks code gives them, and the watch list. `office.memory`, the chat's `memory` tool and the
// first message of a thread read this one function, so the marking exists once. Code only marks:
// a rule is `check` when its path or ADR is gone from the base or it was decided more than
// `ruleDays` ago; a watch item is `stale` when it was not seen for `watchDays`. No entry is
// dropped or rewritten.

import type { MemoryRuleView, MemoryView, MemoryWatchView } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import type { OfficeHandItem } from "../overview/desk";
import { ideaViews } from "../records/ideas";
import { MEMORY_FILE, memoryRefPath, parseMemoryFile } from "../roles/memory";

const DAY_MS = 86_400_000;

/** What the view reads from the base: the memory file and what its rules point at. */
export interface MemoryBase {
  /** The text of every file read from the base, by path; `.dipo/memory.md` is among them. */
  readonly files: ReadonlyMap<string, string | undefined>;
  /** The paths the rules name that exist on the base; undefined when unknown, so none is marked. */
  readonly present?: ReadonlySet<string>;
  /** The decision files of the base, by path; undefined when not loaded, so no ADR is marked. */
  readonly decisions?: ReadonlyMap<string, string | undefined>;
}

export interface MemorySettings {
  readonly ruleDays: number;
  readonly watchDays: number;
}

const adrExists = (decisions: ReadonlyMap<string, string | undefined>, n: number): boolean => {
  const prefix = `docs/decisions/${String(n).padStart(4, "0")}-`;
  return [...decisions.keys()].some((path) => path.startsWith(prefix));
};

const dayMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** Pure: why `rule` should be looked at again, or undefined. */
function checkOf(
  rule: { readonly date: string; readonly ref?: string | undefined },
  base: MemoryBase,
  settings: MemorySettings,
  now: number,
): string | undefined {
  const why: string[] = [];
  if (rule.ref !== undefined) {
    const path = memoryRefPath(rule.ref);
    if (path !== null) {
      if (base.present !== undefined && !base.present.has(path)) {
        why.push(`${path} is not on the base`);
      }
    } else if (base.decisions !== undefined && base.decisions.size > 0) {
      const n = Number(rule.ref.slice(4));
      if (!adrExists(base.decisions, n)) why.push(`ADR ${n} is not on the base`);
    }
  }
  const age = Math.floor((now - dayMs(rule.date)) / DAY_MS);
  if (age > settings.ruleDays) {
    why.push(`decided ${age} days ago, more than ${settings.ruleDays}`);
  }
  return why.length === 0 ? undefined : why.join("; ");
}

/** Pure: the rules of the memory file with their marks, and the problems of its lines. */
export function memoryRules(
  base: MemoryBase | undefined,
  settings: MemorySettings,
  now: number,
): { readonly rules: MemoryRuleView[]; readonly problems: string[] } {
  if (base === undefined) return { rules: [], problems: [] };
  const file = parseMemoryFile(base.files.get(MEMORY_FILE));
  return {
    rules: file.rules.map((rule) => {
      const check = checkOf(rule, base, settings, now);
      return {
        text: rule.text,
        date: rule.date,
        ...(rule.ref === undefined ? {} : { ref: rule.ref }),
        line: rule.line,
        ...(check === undefined ? {} : { check }),
      };
    }),
    problems: [...file.problems],
  };
}

/** The watch list of the office: every item the maintainer listed, newest first. */
export function memoryWatch(
  office: OfficeHandle,
  settings: MemorySettings,
  now: number,
): MemoryWatchView[] {
  return ideaViews(office)
    .filter((idea) => idea.origin === "watch")
    .toSorted((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1))
    .map((idea) => {
      const sightings = idea.sightings ?? [idea.createdAt];
      const first = sightings[0] ?? idea.createdAt;
      const last = sightings.at(-1) ?? first;
      const state =
        idea.state !== "watching"
          ? "filed"
          : now - Date.parse(last) > settings.watchDays * DAY_MS
            ? "stale"
            : "watching";
      return {
        id: idea.id,
        title: idea.title,
        evidence: idea.text,
        sightings,
        firstSeen: first,
        lastSeen: last,
        ageDays: Math.max(0, Math.floor((now - Date.parse(first)) / DAY_MS)),
        state,
        ...(idea.due === true ? { due: true } : {}),
        ...(idea.thread === undefined ? {} : { thread: idea.thread }),
        ...(idea.draft === undefined ? {} : { draft: idea.draft }),
      } satisfies MemoryWatchView;
    });
}

/** The memory of `office` as of `now`; without a loaded base there are no rules. */
export function memoryView(
  office: OfficeHandle,
  base: MemoryBase | undefined,
  settings: MemorySettings,
  now: number,
): MemoryView {
  return { ...memoryRules(base, settings, now), watch: memoryWatch(office, settings, now) };
}

/** The most characters of a watch item's line in the first message (0028). */
export const MEMORY_WATCH_LINE_MAX = 160;

/** Pure: a rule as one line, with its mark when code gave it one. */
export const memoryRuleLine = (rule: MemoryRuleView): string =>
  `- ${rule.text} (${rule.date})${rule.ref === undefined ? "" : ` [${rule.ref}]`}${
    rule.check === undefined ? "" : ` -- check: ${rule.check}`
  }`;

/**
 * Pure: a watch item as one line, `- <id> <title> -- <evidence> [seen N times, D days old, due]`,
 * cut with `…` inside the first part to `max` characters when given; the marks always stay.
 */
export function memoryWatchLine(item: MemoryWatchView, max?: number): string {
  const marks = [
    `seen ${item.sightings.length} ${item.sightings.length === 1 ? "time" : "times"}`,
    `${item.ageDays} days old`,
    ...(item.due === true ? ["due"] : []),
    ...(item.state === "watching" ? [] : [item.state]),
  ];
  const suffix = ` [${marks.join(", ")}]`;
  const head = `- ${item.id.slice(0, 12)} ${item.title} -- ${item.evidence.replace(/\s+/g, " ")}`;
  if (max === undefined || head.length + suffix.length <= max) return `${head}${suffix}`;
  return `${head.slice(0, Math.max(1, max - suffix.length - 1))}…${suffix}`;
}

/** The kind of a desk item that says a rule or a watch item of the chat's memory needs a look (0028). */
export const MEMORY_DESK_KIND = "NOTICE";

/**
 * The Desk's notices for the chat's memory (0028, DIPO-602): a stale watch item, a rule marked
 * `check` and each malformed line of the memory file, one item each, read only. The view's marks
 * are the only source; nothing here decides what is stale or malformed.
 */
export function memoryDeskItems(view: MemoryView, now: number): OfficeHandItem[] {
  const items: OfficeHandItem[] = [];
  for (const rule of view.rules) {
    if (rule.check === undefined) continue;
    items.push({
      kind: MEMORY_DESK_KIND,
      detail: `rule to check (${MEMORY_FILE}:${rule.line}): ${rule.text} -- ${rule.check}`,
      since: now,
      hand: "change or remove the line in .dipo/memory.md through a backlog PR, or leave it",
    });
  }
  for (const problem of view.problems) {
    items.push({
      kind: MEMORY_DESK_KIND,
      detail: `memory file line refused: ${problem}`,
      since: now,
      hand: "fix the line in .dipo/memory.md through a backlog PR",
    });
  }
  for (const item of view.watch) {
    if (item.state !== "stale") continue;
    items.push({
      kind: MEMORY_DESK_KIND,
      detail: `stale watch item ${item.id.slice(0, 12)}: ${item.title} (not seen for ${item.ageDays} days)`,
      since: now,
      hand: "keep it with dipo watchlist seen, remove it with dipo watchlist drop, or file it with dipo watchlist file; Retro has keys for each",
    });
  }
  return items;
}
