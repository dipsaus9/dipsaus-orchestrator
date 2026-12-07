// The git object reader (0025 sections 1.4 and 6, DIPO-588): the one read path over the office's
// repository for the chat's git tools, and for any later reader of git's objects (the code map's
// `code_built`, 0027). It is a read of objects, never of a worktree: `GIT_DIR` and `GIT_COMMON_DIR`
// are the paths the engine recorded (`hardened.ts`), the call is hardened as every engine git call
// is, and only six subcommands exist for it: `cat-file`, `log`, `diff`, `rev-parse`, `for-each-ref`
// and `merge-base`. Any other subcommand throws before a process starts, and so does a flag that is
// not on the subcommand's list, so an option such as `--output` or `--ext-diff` has no way in. It
// never fetches and never writes a ref or an object.
//
// A ref the model names is resolved here to one sha (`resolve`): `main`, `story:<id>`, the exact
// name of a branch of the remote as last fetched, or a 40-hex sha that is an ancestor of one of
// those. Only that sha reaches git.

import { GitError, type GitResult, type GitStepRunner, runGitStep } from "./runner";

/** The only subcommands the reader runs. */
export const OBJECT_SUBCOMMANDS: readonly string[] = [
  "cat-file",
  "log",
  "diff",
  "rev-parse",
  "for-each-ref",
  "merge-base",
];

/**
 * The flags of each subcommand, matched whole: the argv is fixed in code, so a flag that is not
 * here (`--output=x`, `--ext-diff`, `--textconv`, `-O`, `--exec`) is refused before git starts.
 * Arguments after `--` are input slots and are not flags.
 */
const FLAGS: Readonly<Record<string, readonly RegExp[]>> = {
  "cat-file": [/^-[ptse]$/],
  log: [
    /^-n$/,
    /^--format=[^\n]*$/,
    /^--no-textconv$/,
    /^--no-ext-diff$/,
    /^--no-color$/,
    /^--no-show-signature$/,
  ],
  diff: [
    /^--name-status$/,
    /^--numstat$/,
    /^-z$/,
    /^--no-renames$/,
    /^--no-textconv$/,
    /^--no-ext-diff$/,
    /^--no-color$/,
    /^--unified=\d{1,2}$/,
  ],
  "rev-parse": [/^--verify$/, /^--quiet$/],
  "for-each-ref": [/^--format=[^\n]*$/],
  "merge-base": [/^--is-ancestor$/],
};

/** The empty tree, which a root commit's changes are read against. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** How long one read may take on the runner's clock. */
const READ_TIMEOUT_MS = 10_000;
/** The most tips a sha's reachability is asked of. */
const MAX_TIPS = 300;
/** A file larger than this is named, not read. */
export const OBJECT_FILE_MAX_BYTES = 1_000_000;

/** Pure: whether `args` of `subcommand` carry only flags on its list. */
function flagProblem(subcommand: string, args: readonly string[]): string | null {
  const allowed = FLAGS[subcommand] ?? [];
  const end = args.indexOf("--");
  for (const arg of end === -1 ? args : args.slice(0, end)) {
    if (arg.startsWith("-") && !allowed.some((pattern) => pattern.test(arg))) {
      return `the flag ${JSON.stringify(arg.slice(0, 40))} is not one of ${subcommand}'s`;
    }
  }
  return null;
}

/** A branch of the remote as the engine last fetched it. */
export interface BranchTip {
  readonly name: string;
  readonly sha: string;
  /** The commit's time, in seconds. */
  readonly time: number;
  readonly subject: string;
}

/** The story branches the office knows, for `story:<id>` and the reachability of a sha. */
export interface StoryBranches {
  /** The branch of `story`, or null when no run recorded one. */
  of(story: string): string | null;
  /** Every recorded story branch. */
  all(): readonly string[];
}

export type Resolved =
  | { readonly ok: true; readonly sha: string; readonly label: string }
  | { readonly ok: false; readonly reason: string };

export interface CommitLine {
  readonly sha: string;
  readonly time: number;
  readonly author: string;
  readonly subject: string;
}

export interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly sha: string;
  readonly name: string;
}

export interface FileChange {
  readonly status: string;
  readonly path: string;
  /** Added and deleted lines; null for a binary file. */
  readonly added: number | null;
  readonly deleted: number | null;
}

export interface ObjectReaderDeps {
  readonly runner: GitStepRunner;
  /** `<git-common-dir>`, as the office records it. */
  readonly commonDir: string;
  readonly remote: string;
  /** The `base` of the office's configuration, when it names one. */
  readonly base: () => string | undefined;
  /** When the engine last fetched, in ms, or null before the first fetch. */
  readonly fetchedAt: () => number | null;
}

export interface GitObjectReader {
  /** When the engine last fetched, in ms, or null before the first fetch. */
  fetchedAt(): number | null;
  /** The base branch's name and tip, or null when the repository has neither. */
  base(): Promise<{ readonly name: string; readonly sha: string } | null>;
  /** The branches of the remote as last fetched, `HEAD` and other symbolic refs left out. */
  branches(): Promise<readonly BranchTip[]>;
  resolve(ref: string, stories: StoryBranches): Promise<Resolved>;
  /** A branch's tip (`refs/heads/<name>`, else the remote's), or null. */
  tipOf(branch: string): Promise<string | null>;
  /** The commits `from..to` count, up to `limit`. */
  count(from: string, to: string, limit: number): Promise<number>;
  log(sha: string, path: string | undefined, lines: number): Promise<readonly CommitLine[]>;
  /** The message and changed files of one commit. */
  commit(sha: string): Promise<{
    readonly line: CommitLine;
    readonly message: string;
    readonly changes: readonly FileChange[];
  } | null>;
  /** The tree entry at `path` of `sha`, or null; the root has no entry. */
  entry(sha: string, path: string): Promise<TreeEntry | null>;
  /** The entries of the directory at `path` (the root when empty), or null. */
  list(sha: string, path: string): Promise<readonly TreeEntry[] | null>;
  /** A blob's size, or null. */
  size(sha: string, path: string): Promise<number | null>;
  /** A blob's text, or null. */
  blob(sha: string, path: string): Promise<string | null>;
  changes(base: string, head: string, path: string | undefined): Promise<readonly FileChange[]>;
  /** The diff of one file between two commits. */
  patch(base: string, head: string, path: string): Promise<string>;
}

const HEX40 = /^[0-9a-f]{40}$/;

/** Pure: a remote's name as git accepts it in a ref prefix. */
const REMOTE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The one door of the reader: runs `subcommand` with `args` in the office's repository. A
 * subcommand off the list, or a flag off its list, throws before git starts.
 */
export function objectGit(
  deps: Pick<ObjectReaderDeps, "runner" | "commonDir">,
): (subcommand: string, args: readonly string[]) => Promise<GitResult> {
  const location = { kind: "repository", commonDir: deps.commonDir } as const;
  return (subcommand, args) => {
    if (!OBJECT_SUBCOMMANDS.includes(subcommand)) {
      throw new GitError(
        "git.notAllowed",
        `git ${subcommand.slice(0, 40)} is not one of the object reader's subcommands (${OBJECT_SUBCOMMANDS.join(", ")})`,
      );
    }
    const problem = flagProblem(subcommand, args);
    if (problem !== null) throw new GitError("git.notAllowed", problem);
    return runGitStep(deps.runner, location, [subcommand, ...args], {
      timeoutMs: READ_TIMEOUT_MS,
      // Literal pathspecs: a path is a path, never magic. No lazy fetch of a missing object, no
      // optional lock, and no replacement of an object by a ref of the repository.
      env: {
        GIT_LITERAL_PATHSPECS: "1",
        GIT_NO_LAZY_FETCH: "1",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_NO_REPLACE_OBJECTS: "1",
      },
    });
  };
}

/** The reader over `deps.commonDir`; it holds no state besides what it is given. */
export function createObjectReader(deps: ObjectReaderDeps): GitObjectReader {
  const remotePrefix = `refs/remotes/${deps.remote}/`;
  const run = objectGit(deps);

  const ok = async (subcommand: string, args: readonly string[]): Promise<string | null> => {
    const result = await run(subcommand, args);
    return result.code === 0 ? result.stdout : null;
  };

  const verify = async (spec: string): Promise<string | null> => {
    const out = await ok("rev-parse", ["--verify", "--quiet", `${spec}^{commit}`]);
    const sha = out?.trim() ?? "";
    return HEX40.test(sha) ? sha : null;
  };

  const readBranches = async (): Promise<{
    branches: BranchTip[];
    head: string | null;
  }> => {
    if (!REMOTE_NAME.test(deps.remote)) return { branches: [], head: null };
    const out = await ok("for-each-ref", [
      "--format=%(refname)%00%(objectname)%00%(symref)%00%(committerdate:unix)%00%(contents:subject)",
      remotePrefix,
    ]);
    const branches: BranchTip[] = [];
    let head: string | null = null;
    for (const line of (out ?? "").split("\n")) {
      const [ref, sha, symref, time, ...subject] = line.split("\0");
      if (ref === undefined || sha === undefined || !ref.startsWith(remotePrefix)) continue;
      const name = ref.slice(remotePrefix.length);
      if (symref !== undefined && symref !== "") {
        if (name === "HEAD" && symref.startsWith(remotePrefix)) {
          head = symref.slice(remotePrefix.length);
        }
        continue;
      }
      if (!HEX40.test(sha)) continue;
      branches.push({ name, sha, time: Number(time) || 0, subject: subject.join("\0") });
    }
    return { branches, head };
  };

  const baseOf = async (): Promise<{ name: string; sha: string } | null> => {
    const { branches, head } = await readBranches();
    const name = deps.base() ?? head;
    if (name === null) return null;
    const remote = branches.find((branch) => branch.name === name);
    if (remote !== undefined) return { name, sha: remote.sha };
    // An office without a remote keeps its base as a local branch.
    const local = await verify(`refs/heads/${name}`);
    return local === null ? null : { name, sha: local };
  };

  const tipOf = async (branch: string): Promise<string | null> => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) || branch.includes("..")) return null;
    return (await verify(`refs/heads/${branch}`)) ?? (await verify(`${remotePrefix}${branch}`));
  };

  const changed = (out: string): FileChange[] => {
    const tokens = out.split("\0");
    const found: FileChange[] = [];
    for (let at = 0; at + 1 < tokens.length; at += 2) {
      found.push({
        status: tokens[at] ?? "",
        path: tokens[at + 1] ?? "",
        added: null,
        deleted: null,
      });
    }
    return found;
  };

  const DIFF_FLAGS = ["--no-renames", "--no-textconv", "--no-ext-diff", "--no-color"];

  const changes = async (
    base: string,
    head: string,
    path: string | undefined,
  ): Promise<FileChange[]> => {
    const tail = [base, head, "--", ...(path === undefined ? [] : [path])];
    const names = await ok("diff", ["--name-status", "-z", ...DIFF_FLAGS, ...tail]);
    if (names === null) throw new GitError("git.failed", "git diff failed");
    const counts = await ok("diff", ["--numstat", "-z", ...DIFF_FLAGS, ...tail]);
    const numbers = new Map<string, [number | null, number | null]>();
    for (const record of (counts ?? "").split("\0")) {
      const [added, deleted, ...rest] = record.split("\t");
      const file = rest.join("\t");
      if (file === "" || added === undefined || deleted === undefined) continue;
      numbers.set(file, added === "-" ? [null, null] : [Number(added), Number(deleted)]);
    }
    return changed(names).map((file) => {
      const [added, deleted] = numbers.get(file.path) ?? [null, null];
      return { ...file, added, deleted };
    });
  };

  const parseTree = (out: string): TreeEntry[] => {
    const entries: TreeEntry[] = [];
    for (const line of out.split("\n")) {
      const match = /^(\d{6}) (blob|tree|commit) ([0-9a-f]{40,64})\t(.*)$/.exec(line);
      if (match !== null) {
        entries.push({
          mode: match[1] ?? "",
          type: match[2] ?? "",
          sha: match[3] ?? "",
          name: match[4] ?? "",
        });
      }
    }
    return entries;
  };

  const list = async (sha: string, path: string): Promise<TreeEntry[] | null> => {
    const out = await ok("cat-file", ["-p", path === "" ? `${sha}^{tree}` : `${sha}:${path}`]);
    return out === null ? null : parseTree(out);
  };

  const reader: GitObjectReader = {
    fetchedAt: () => deps.fetchedAt(),
    base: baseOf,
    branches: async () => (await readBranches()).branches,
    tipOf,
    list,

    resolve: async (ref, stories) => {
      const refused = (reason: string): Resolved => ({ ok: false, reason });
      if (ref === "main") {
        const base = await baseOf();
        return base === null
          ? refused("no such ref in this office: the base branch is not known")
          : { ok: true, sha: base.sha, label: `${base.name} (main)` };
      }
      if (ref.startsWith("story:")) {
        const story = ref.slice("story:".length);
        const branch = stories.of(story);
        const sha = branch === null ? null : await tipOf(branch);
        return sha === null
          ? refused(`no such ref in this office: ${story} has no branch`)
          : { ok: true, sha, label: ref };
      }
      if (HEX40.test(ref)) {
        if ((await verify(ref)) === null) return refused("no such ref in this office");
        const { branches } = await readBranches();
        const base = await baseOf();
        const shas: string[] = [
          ...(base === null ? [] : [base.sha]),
          ...branches.map((branch) => branch.sha),
        ];
        for (const branch of stories.all().slice(0, MAX_TIPS)) {
          const sha = await tipOf(branch);
          if (sha !== null) shas.push(sha);
        }
        for (const tip of [...new Set(shas)].slice(0, MAX_TIPS)) {
          const result = await run("merge-base", ["--is-ancestor", ref, tip]);
          if (result.code === 0) return { ok: true, sha: ref, label: ref.slice(0, 8) };
        }
        return refused("no such ref in this office: that commit is in no known branch");
      }
      // A branch name matches a branch of the remote exactly, or it is no ref.
      const { branches } = await readBranches();
      const found = branches.find((branch) => branch.name === ref);
      return found === undefined
        ? refused("no such ref in this office")
        : { ok: true, sha: found.sha, label: ref };
    },

    count: async (from, to, limit) => {
      const out = await ok("log", [
        "--format=%H",
        "-n",
        String(limit),
        "--no-show-signature",
        `${from}..${to}`,
        "--",
      ]);
      return (out ?? "").split("\n").filter((line) => line !== "").length;
    },

    log: async (sha, path, lines) => {
      const out = await ok("log", [
        "--format=%H%x00%ct%x00%an%x00%s",
        "-n",
        String(lines),
        "--no-show-signature",
        "--no-textconv",
        "--no-ext-diff",
        "--no-color",
        sha,
        "--",
        ...(path === undefined ? [] : [path]),
      ]);
      const commits: CommitLine[] = [];
      for (const line of (out ?? "").split("\n")) {
        const [hash, time, author, ...subject] = line.split("\0");
        if (hash === undefined || !HEX40.test(hash)) continue;
        commits.push({
          sha: hash,
          time: Number(time) || 0,
          author: author ?? "",
          subject: subject.join("\0"),
        });
      }
      return commits;
    },

    commit: async (sha) => {
      const out = await ok("log", [
        "--format=%H%x00%ct%x00%an%x00%s%x00%B",
        "-n",
        "1",
        "--no-show-signature",
        sha,
        "--",
      ]);
      if (out === null) return null;
      const [hash, time, author, subject, ...message] = out.split("\0");
      if (hash === undefined || !HEX40.test(hash.trim())) return null;
      const parent = await verify(`${sha}^`);
      return {
        line: {
          sha,
          time: Number(time) || 0,
          author: author ?? "",
          subject: subject ?? "",
        },
        message: message.join("\0").trim(),
        changes: await changes(parent ?? EMPTY_TREE, sha, undefined),
      };
    },

    entry: async (sha, path) => {
      const at = path.lastIndexOf("/");
      const dir = at === -1 ? "" : path.slice(0, at);
      const name = at === -1 ? path : path.slice(at + 1);
      const entries = await list(sha, dir);
      return entries?.find((entry) => entry.name === name) ?? null;
    },

    size: async (sha, path) => {
      const out = await ok("cat-file", ["-s", `${sha}:${path}`]);
      const size = Number(out?.trim());
      return out === null || !Number.isInteger(size) ? null : size;
    },

    blob: (sha, path) => ok("cat-file", ["-p", `${sha}:${path}`]),

    changes,

    patch: async (base, head, path) =>
      (await ok("diff", [...DIFF_FLAGS, "--unified=3", base, head, "--", path])) ?? "",
  };
  return reader;
}
