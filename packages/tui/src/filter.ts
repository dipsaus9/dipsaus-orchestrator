// The `/` filter of the lists (keymap.json: filter, nextMatch, DIPO-530): the Desk, the Queue, the
// Floor and the offices list narrow to the rows that hold the typed text, and `n` `N` step between
// those rows while the filter is open. Code only: matching is a case-insensitive substring of the
// story id, its title and a row's own words.

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { DeskItem } from "@dipsaus-orchestrator/contract";

import type { Key } from "ink";

/** The open filter: its text, and whether the maintainer is still typing it. */
export interface Filter {
  readonly text: string;
  readonly editing: boolean;
}

/** True when the lowercase `text` is in one of the fields; every field matches an empty text. */
export function matches(text: string, ...fields: readonly (string | undefined)[]): boolean {
  const needle = text.trim().toLowerCase();
  return needle === "" || fields.some((field) => field?.toLowerCase().includes(needle) === true);
}

/** The office state with only the stories, runs and background rows that match. */
export function filterState(state: OfficeStoreState, text: string): OfficeStoreState {
  if (text.trim() === "") return state;
  const stories = state.stories.filter((story) => matches(text, String(story.story), story.title));
  const keys = new Set(stories.map((story) => String(story.key)));
  return {
    ...state,
    stories,
    work: state.work.filter((view) => keys.has(String(view.work.key))),
    background: state.background.filter((item) =>
      matches(text, item.ref, item.subject, String(item.kind)),
    ),
  };
}

/** The desk items that match: by story id, kind and what the row says. */
export function filterDesk(items: readonly DeskItem[], text: string): DeskItem[] {
  return items.filter((item) =>
    matches(
      text,
      item.story === undefined ? undefined : String(item.story),
      item.kind,
      item.detail,
    ),
  );
}

/** What a key does to the filter while it is typed: the new filter, or null when it closes. */
export function typeFilter(filter: Filter, input: string, key: Key): Filter | null {
  if (key.escape) return null;
  if (key.return) return filter.text === "" ? null : { ...filter, editing: false };
  if (key.backspace || key.delete) return { ...filter, text: filter.text.slice(0, -1) };
  if (key.ctrl || key.meta || input === "" || key.tab) return filter;
  return { ...filter, text: filter.text + input };
}

/** The index `step` rows from `at` in a list of `count` rows, wrapping round its ends. */
export function stepWrapped(at: number, step: 1 | -1, count: number): number {
  return count === 0 ? 0 : (at + step + count) % count;
}

/** The ticker's line of an open filter. */
export function filterLine(filter: Filter, dot: string, cursor: string): string {
  return filter.editing
    ? `/ ${filter.text}${cursor}`
    : `/ ${filter.text}  ${dot}  n N next, previous  ${dot}  esc clears`;
}
