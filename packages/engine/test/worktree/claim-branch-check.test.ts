// The branch check the claim and the dry run share (DIPO-609): the same refusal text, read only.

import { describe, expect, it } from "bun:test";

import { git, withBareRemote } from "@dipsaus-orchestrator/testkit";

import { checkBranch, claimStory, liveClaims } from "../../src/worktree";
import { BACKLOG_FIXTURE, BRANCH_1, claimSetup, notices, publish } from "./helpers";

const FIXTURE = { fixture: BACKLOG_FIXTURE };

describe("the shared branch check", () => {
  it("gives the claim's refusal text for a local and remote branch dipo did not create, and stores nothing", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await claimSetup(repo);
      await repo.git("push", "--quiet", "origin", `HEAD:refs/heads/${BRANCH_1}`);
      await repo.git("branch", BRANCH_1);
      const request = s.request(s.key());
      const refs = await repo.git("for-each-ref");

      const text = await checkBranch(s.deps(), request);

      expect(text).toContain("already exists locally and on origin and dipo did not create it");
      expect(notices(s.office)).toEqual([]);
      expect(liveClaims(s.office)).toEqual([]);
      expect(await repo.git("for-each-ref")).toBe(refs);
      const outcome = await claimStory(s.deps(), request);
      expect(outcome.ok ? "" : outcome.notice).toBe(text);
    }, FIXTURE);
  });

  it("refuses a branch that exists only on the remote, and passes one that does not exist", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await claimSetup(repo);
      expect(await checkBranch(s.deps(), s.request(s.key()))).toBeNull();
      await repo.git("push", "--quiet", "origin", `HEAD:refs/heads/${BRANCH_1}`);

      const text = await checkBranch(s.deps(), s.request(s.key()));

      expect(text).toContain("already exists on origin and");
    }, FIXTURE);
  });

  it("refuses a released branch missing locally and passes one that exists locally", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await claimSetup(repo);
      const key = s.key();
      s.office.immediate(() =>
        s.office.run(
          `insert into released_branches (office_id, branch, released_at, key, reason)
           values ($office_id, $branch, $at, $key, 'amend')`,
          { branch: BRANCH_1, at: s.t.clock.now(), key },
        ),
      );

      const missing = await checkBranch(s.deps(), s.request(key));
      expect(missing).toContain("its released branch");
      expect(missing).toContain("is missing locally");

      await repo.git("branch", BRANCH_1);
      expect(await checkBranch(s.deps(), s.request(key))).toBeNull();
    }, FIXTURE);
  });

  it("throws when git ls-remote fails", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await claimSetup(repo);
      await git(repo.dir, repo.home, "remote", "set-url", "origin", "/nonexistent/remote.git");

      await expect(checkBranch(s.deps(), s.request(s.key()))).rejects.toThrow("ls-remote");
    }, FIXTURE);
  });
});
