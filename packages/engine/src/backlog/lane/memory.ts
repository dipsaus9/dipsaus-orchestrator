// The lane-b kind `memory` (DIPO-599; 0010, 0022, 0028): what a planning session's confirmed memory
// proposal changes, the one file `.dipo/memory.md` (0017). The target is a state applied to the
// `_backlog` worktree's file and checked again when it applies:
//
// - `add`: the file holds the rule with its day. A file that holds the rule already, or 40 rules,
//   does not apply.
// - `edit`: the file holds the named rule changed in the fields given, every other line kept. A
//   rule the file no longer holds does not apply.
// - `remove`: the file holds no rule of the named text; one that is gone does not apply.
//
// The kind changes `.dipo/memory.md` only (`paths`); the lane drops anything else outside `backlog/`.
// No Ready gate runs: the reviewed backlog PR is the check (0028).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { applyMemoryChange, MEMORY_FILE } from "../../roles/memory";
import { MEMORY_KIND, MemoryTarget } from "../../story-store/planning";

import type { LaneOpKind } from "./ops";

export { MEMORY_KIND };

export const memoryKind: LaneOpKind = {
  kind: MEMORY_KIND,
  paths: [MEMORY_FILE],
  async apply(ctx, raw) {
    const parsed = MemoryTarget.safeParse(raw);
    if (!parsed.success) {
      return {
        applies: false,
        reason: `the target is not a valid memory change: ${parsed.error.message}`,
      };
    }
    const { run: _run, proposal: _proposal, ...change } = parsed.data;
    const file = join(ctx.cwd, MEMORY_FILE);
    const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
    const result = applyMemoryChange(current, change);
    if (!result.ok) return { applies: false, reason: result.reason };
    if (result.text !== current) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, result.text);
    }
    return { applies: true };
  },
};
