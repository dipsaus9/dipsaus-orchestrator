// The attention list (DIPO-529, 0024; spec.md, Focus), pure: what waits on the maintainer, in the
// order `!` visits it: the Desk's items as the Desk lists them, then the background items that
// failed, then the chat's answer they have not seen. The header counts the same list. The ideas in
// the Desk's IDEAS wait on their audit, not on the maintainer, so `!` never visits them (DIPO-538).

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { DeskItem } from "@dipsaus-orchestrator/contract";

import { deskGroups, deskRowId, waitsOnYou } from "./desk";
import { backgroundKey } from "./overview";
import { forYou } from "./views";

export type Attention =
  | { readonly kind: "desk"; readonly id: string; readonly item: DeskItem }
  | { readonly kind: "background"; readonly id: string }
  | { readonly kind: "answer"; readonly id: "answer" };

/**
 * The list `!` visits, and the number the header shows: the office's own count of what waits on
 * the maintainer (its summary, which is there before the Desk is read), the failed background items
 * and the answer not seen.
 */
export function attentionList(input: {
  readonly desk: readonly DeskItem[] | null;
  readonly state: OfficeStoreState;
  readonly unseenAnswer: boolean;
}): { readonly items: readonly Attention[]; readonly count: number } {
  const { desk, state, unseenAnswer } = input;
  const items: Attention[] = [
    ...(desk === null
      ? []
      : deskGroups(desk)
          .all.filter(waitsOnYou)
          .map((item): Attention => ({ kind: "desk", id: deskRowId(item), item }))),
    ...state.background
      .filter((item) => item.state === "failed")
      .map((item): Attention => ({ kind: "background", id: backgroundKey(item) })),
    ...(unseenAnswer ? [{ kind: "answer", id: "answer" } as const] : []),
  ];
  return { items, count: forYou(state) + items.filter((item) => item.kind !== "desk").length };
}

/** The first item `visited` does not hold, or, when the round is done, the first one again. */
export function nextAttention(
  items: readonly Attention[],
  visited: ReadonlySet<string>,
): { readonly item: Attention; readonly round: boolean } | null {
  const fresh = items.find((item) => !visited.has(item.id));
  if (fresh !== undefined) return { item: fresh, round: false };
  const first = items[0];
  return first === undefined ? null : { item: first, round: true };
}
