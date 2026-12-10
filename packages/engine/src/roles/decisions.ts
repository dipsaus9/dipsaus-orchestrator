// The decision files as committed on the office's base (DIPO-505), read from git's objects at
// `<remote>/<base>` as the role files are (0017). A planning proposal's ADR quotes are checked
// against them.

import { baseCommit, filesAt } from "../box/image";
import { CODEOWNERS_LOCATIONS } from "../story-store/release-path";

import type { OfficeGit } from "../git/office";

export const DECISIONS_DIR = "docs/decisions";

/** The decision files of the base at one commit: the text of each, by path. */
export interface BaseDecisions {
  readonly commit: string;
  readonly files: ReadonlyMap<string, string | undefined>;
  /**
   * The CODEOWNERS text at the commit, in the first of GitHub's locations that exists ("" when none
   * does); null when it exists and cannot be read. A fix's limits are checked against it (0026).
   */
  readonly codeowners: string | null;
}

/**
 * The `.md` files directly under `docs/decisions/` at the commit `<remote>/<base>` points at. Null
 * when the office has no base yet, or when that commit is `seen` already.
 */
export function readBaseDecisions(
  git: OfficeGit,
  seen: string | undefined,
): Promise<BaseDecisions | null> {
  return git.run(async (session) => {
    const commit = await baseCommit(git, session)
      .then((found) => found.commit)
      .catch(() => null);
    if (commit === null || commit === "" || commit === seen) return null;
    const listed = await session.ok(session.repository, [
      "ls-tree",
      "-r",
      "-z",
      "--name-only",
      "--full-tree",
      commit,
      "--",
      `${DECISIONS_DIR}/`,
    ]);
    const paths = listed
      .split("\0")
      .filter(
        (path) =>
          path.startsWith(`${DECISIONS_DIR}/`) &&
          path.endsWith(".md") &&
          !path.slice(DECISIONS_DIR.length + 1).includes("/"),
      );
    const read = await filesAt(session, commit, paths);
    const owners = await filesAt(session, commit, CODEOWNERS_LOCATIONS).catch(() => null);
    const found =
      owners === null ? undefined : CODEOWNERS_LOCATIONS.find((path) => owners.has(path));
    const codeowners =
      owners === null ? null : found === undefined ? "" : (owners.get(found)?.text ?? null);
    return {
      commit,
      files: new Map(paths.map((path) => [path, read.get(path)?.text])),
      codeowners,
    };
  });
}
