// The memory section of a thread's first message (0028, DIPO-601): the maintainer's standing rules
// and the newest watch items, built by code from `office.memory`'s answer, so the marks are the
// ones the tool and the rooms show. It sits in the first message beside the preferences, never in
// the contract or the role. Sizes: the rules in full up to `MEMORY_RULES_MAX_CHARS`, otherwise the
// newest that fit with a marker that names the `memory` tool; the `MEMORY_WATCH_ITEMS` newest items
// of the watch list, one line each of at most `MEMORY_WATCH_LINE_MAX` characters; the whole within
// `MEMORY_SECTION_MAX_CHARS`. A refused line of the memory file is one notice line.

import type { MemoryView } from "@dipsaus-orchestrator/contract";

import { memoryRuleLine, memoryWatchLine, MEMORY_WATCH_LINE_MAX } from "../views/memory";

/** The most characters the rules take in the section. */
export const MEMORY_RULES_MAX_CHARS = 4_000;
/** The most watch items the section lists. */
export const MEMORY_WATCH_ITEMS = 10;
/** The most characters of the whole section's text. */
export const MEMORY_SECTION_MAX_CHARS = 6_000;
/** The most notice lines for refused lines of the memory file. */
export const MEMORY_NOTICES_MAX = 3;

const cut = (line: string, max: number): string =>
  line.length <= max ? line : `${line.slice(0, max - 1)}…`;

/** Pure: the rules that fit `budget` characters, the newest by date first to go in, in file order. */
function fitRules(lines: readonly { line: string; date: string; at: number }[], budget: number) {
  const total = lines.reduce((sum, rule) => sum + rule.line.length + 1, 0);
  if (total <= budget) return { shown: lines.map((rule) => rule.line), left: 0 };
  const newest = lines.toSorted((a, b) =>
    a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1,
  );
  const chosen = new Set<number>();
  let used = 0;
  for (const rule of newest) {
    if (used + rule.line.length + 1 > budget) break;
    chosen.add(rule.at);
    used += rule.line.length + 1;
  }
  const shown = lines.filter((rule) => chosen.has(rule.at)).map((rule) => rule.line);
  return { shown, left: lines.length - shown.length };
}

/** Pure: the body of the memory section, or "" when there is no rule, no watch item and no notice. */
export function memorySectionText(view: MemoryView | undefined): string {
  if (view === undefined) return "";
  const watching = view.watch.filter((item) => item.state !== "filed");
  const items = watching.slice(0, MEMORY_WATCH_ITEMS);
  if (view.rules.length === 0 && items.length === 0 && view.problems.length === 0) return "";

  const notices = view.problems
    .slice(0, MEMORY_NOTICES_MAX)
    .map((problem) => cut(`- ${problem}`, 160));
  if (view.problems.length > MEMORY_NOTICES_MAX) {
    notices.push(`- and ${view.problems.length - MEMORY_NOTICES_MAX} more refused lines`);
  }
  const watchHead =
    items.length < watching.length
      ? `Watch list (the ${items.length} newest of ${watching.length}; the memory tool lists all):`
      : `Watch list (${items.length}):`;
  const watch = items.map((item) => memoryWatchLine(item, MEMORY_WATCH_LINE_MAX));
  const noticeHead = "Left out of the rules (refused lines; the maintainer fixes the file):";

  const parts: string[] = [];
  const rest = [
    ...(notices.length === 0 ? [] : [noticeHead, ...notices]),
    ...(items.length === 0 ? [] : [watchHead, ...watch]),
  ];
  const restSize = rest.reduce((sum, line) => sum + line.length + 1, 0);
  if (view.rules.length > 0) {
    // Room for the heading and a marker line, and for what follows.
    const budget = Math.min(MEMORY_RULES_MAX_CHARS, MEMORY_SECTION_MAX_CHARS - restSize - 200);
    const { shown, left } = fitRules(
      view.rules.map((rule) => ({ line: memoryRuleLine(rule), date: rule.date, at: rule.line })),
      budget,
    );
    parts.push(
      left === 0
        ? `Rules (${shown.length}):`
        : `Rules (the ${shown.length} newest of ${view.rules.length}; the memory tool lists all):`,
      ...shown,
    );
  }
  parts.push(...rest);
  return parts.join("\n");
}
