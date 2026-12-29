// The story page's own text read from the office's `_base` (0030) on a real temporary repository:
// a task view as the pinned Backlog CLI prints it gives the Story line, the description and the
// criteria; a `_base` whose `.git` names a worktree entry git no longer has (a re-added `_base`
// whose new entry `git worktree prune` dropped as a duplicate) fails with `git.worktreeChanged`,
// which the page logs instead of swallowing.

import { describe, expect, it } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { StoryId } from "@dipsaus-orchestrator/contract";
import { withBareRemote } from "@dipsaus-orchestrator/testkit";

import { parseView } from "../../src/backlog/plain";
import type { OfficeHandle } from "../../src/db/office";
import type { GitError } from "../../src/git";
import { baseStoryText } from "../../src/overview/story-page";
import type { StoryStore } from "../../src/story-store/store";
import { OFFICE, officeGit, published } from "../git/helpers";

const VIEW = readFileSync(
  join(import.meta.dir, "../fixtures/backlog-plain/task-view-full.stdout.txt"),
  "utf8",
);
const STORY = StoryId.parse("TASK-1.1");
const handle = { officeId: OFFICE } as unknown as OfficeHandle;

/** A store whose view prints the recorded `task view --plain`, noting where it was read. */
function recordedStore(): Pick<StoryStore, "view"> & { readonly reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    view: async (checkout, id, kind) => {
      reads.push(`${kind ?? "task"} ${id} in ${checkout}`);
      return parseView(VIEW);
    },
  };
}

describe("the story's text on the office's _base (0030)", () => {
  it("reads the Story line, the description without the field block, and the criteria", async () => {
    await withBareRemote(async (repo) => {
      await published(repo);
      const git = officeGit(repo);
      const stories = recordedStore();
      const text = await baseStoryText({ gitOf: () => git, stories })(handle, STORY, "task");
      expect(text).toEqual({
        storyLine:
          "As maintainer I want the full export to ship with every field set so that one story shows every field.",
        description: "Free context line.",
        criteria: [
          { n: 1, text: "First criterion" },
          { n: 2, text: "Second criterion" },
        ],
      });
      expect(stories.reads).toEqual([`task TASK-1.1 in ${git.baseWorktreePath()}`]);
    });
  });

  it("fails with git.worktreeChanged when _base's .git names a missing worktree entry", async () => {
    await withBareRemote(async (repo) => {
      await published(repo);
      const git = officeGit(repo);
      await git.ensureBaseWorktree();
      const common = realpathSync(join(repo.dir, ".git"));
      writeFileSync(
        join(git.baseWorktreePath(), ".git"),
        `gitdir: ${join(common, "worktrees", "_base1")}\n`,
      );
      const stories = recordedStore();
      const error = (await baseStoryText({ gitOf: () => git, stories })(handle, STORY, "task").then(
        () => {
          throw new Error("expected the read to fail");
        },
        (thrown: unknown) => thrown,
      )) as GitError;
      expect(error.code).toBe("git.worktreeChanged");
      expect(error.message).toContain("no longer points at");
      // No Backlog CLI ran in a worktree whose pointer changed (0008).
      expect(stories.reads).toEqual([]);
    });
  });

  it("fails when the office has no git attached", async () => {
    const read = baseStoryText({ gitOf: () => undefined, stories: recordedStore() });
    await expect(read(handle, STORY, "task")).rejects.toThrow("has no git attached");
  });
});
