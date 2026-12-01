// Whether a box still holds its files (DIPO-565). A box the backend lists by name may have lost
// its `/work` (the part archive of an empty `/work` exits 0 with no files, and every tracked path
// would read as deleted by the worker). Right after a box is awake and before any part is taken
// from it, dipo reads the box's repository through the box interface's exec, one fixed script of
// dipo's, never running git in the worker's repository:
//
// - `/work` and `/work/.git` are real directories, not links;
// - `HEAD` resolves to a full commit id, through its ref file or `packed-refs`;
// - the start commit the box record holds (`BoxRunRecord.startCommit`) is still in the repository,
//   as a loose object or listed in a pack index (a packed repository passes). Ancestry is not
//   walked: the part's protected-file check still judges what the worker changed. A record made
//   before the start commit was kept passes when `/work/.git/HEAD` is a file.
//
// A box that fails is gone: no part is taken and the run's next session rebuilds it from the
// delivered parts (`BoxLifetime.ensure`). A check that cannot run (the exec fails or times out)
// throws, so nothing is rebuilt and undelivered work is never thrown away on a glitch.

import { BOX_WORKDIR } from "./code";
import { BoxError, type BoxPort } from "./port";

/** How long the check in a box may take. */
export const BOX_CONTENT_TIMEOUT_MS = 60_000;

/** Why a listed box counts as gone: the script's words, by cause. */
export const BOX_CONTENT_CAUSES = {
  work: "its /work is missing, empty of a repository or not a plain folder",
  git: "its /work/.git is missing or not a plain folder",
  head: "its repository's HEAD does not resolve to a commit",
  start: "its repository no longer holds the commit the box started from",
} as const;

export type BoxContentCause = keyof typeof BOX_CONTENT_CAUSES;

/** What the check found. */
export type BoxContent =
  | { readonly kind: "ready" }
  | { readonly kind: "gone"; readonly cause: BoxContentCause };

/** A start commit as the box record keeps it: a full SHA-1 commit id. */
export const START_COMMIT = /^[0-9a-f]{40}$/;

/**
 * The script: prints `ok`, or `gone <cause>`; its argument is the start commit or `-`. Reads files
 * only (`test`, `cat`, `od`, `grep`); no git.
 */
export function boxContentCommand(
  startCommit: string | undefined,
  workdir: string = BOX_WORKDIR,
): [string, ...string[]] {
  return [
    "/bin/sh",
    "-c",
    `cd / 2>/dev/null
W='${workdir}'
gone() { echo "gone $1"; exit 0; }
[ -d "$W" ] && [ ! -L "$W" ] || gone work
[ -d "$W/.git" ] && [ ! -L "$W/.git" ] || gone git
G="$W/.git"
start=$1
if [ "$start" = "-" ]; then
  [ -f "$G/HEAD" ] && [ ! -L "$G/HEAD" ] || gone head
  echo ok; exit 0
fi
hex40() { printf '%s' "$1" | grep -Eq '^[0-9a-f]{40}$'; }
[ -f "$G/HEAD" ] && [ ! -L "$G/HEAD" ] || gone head
head=$(head -c 512 "$G/HEAD" | head -n 1)
case "$head" in
  "ref: "*)
    ref=\${head#ref: }
    printf '%s' "$ref" | grep -Eq '^refs/[A-Za-z0-9._/-]+$' || gone head
    case "$ref" in *..*|*//*) gone head ;; esac
    id=
    if [ -f "$G/$ref" ] && [ ! -L "$G/$ref" ]; then
      id=$(head -c 128 "$G/$ref" | head -n 1)
    elif [ -f "$G/packed-refs" ] && [ ! -L "$G/packed-refs" ]; then
      id=$(awk -v r="$ref" '$2 == r { print $1; exit }' "$G/packed-refs")
    fi
    hex40 "$id" || gone head ;;
  *) hex40 "$head" || gone head ;;
esac
# the start commit: a loose object, or listed in a pack index (version 2)
dir=$(printf '%s' "$start" | cut -c1-2)
rest=$(printf '%s' "$start" | cut -c3-)
[ -f "$G/objects/$dir/$rest" ] && [ ! -L "$G/objects/$dir/$rest" ] && { echo ok; exit 0; }
for idx in "$G"/objects/pack/pack-*.idx; do
  [ -f "$idx" ] && [ ! -L "$idx" ] || continue
  [ "$(od -An -v -tx1 -j0 -N8 "$idx" | tr -d ' \\n')" = "ff744f6300000002" ] || continue
  n=$(od -An -v -tu1 -j1028 -N4 "$idx" | awk '{print $1*16777216+$2*65536+$3*256+$4}')
  [ "$n" -gt 0 ] 2>/dev/null || continue
  if od -An -v -tx1 -w20 -j1032 -N$((n*20)) "$idx" | tr -d ' ' | grep -qx "$start"; then
    echo ok; exit 0
  fi
done
gone start`,
    "dipo-box-content",
    startCommit ?? "-",
  ];
}

/**
 * Checks box `box` (see the file comment); it must be running. Throws a `BoxError` when the check
 * cannot run: the exec fails, times out or prints what the script never does.
 */
export async function checkBoxContent(
  boxes: Pick<BoxPort, "exec">,
  box: string,
  startCommit: string | undefined,
): Promise<BoxContent> {
  const result = await boxes.exec(box, boxContentCommand(startCommit), {
    timeoutMs: BOX_CONTENT_TIMEOUT_MS,
  });
  const line = result.stdout.trim();
  if (result.code === 0 && line === "ok") return { kind: "ready" };
  const cause = line.startsWith("gone ") ? line.slice(5) : "";
  if (result.code === 0 && Object.hasOwn(BOX_CONTENT_CAUSES, cause)) {
    return { kind: "gone", cause: cause as BoxContentCause };
  }
  throw new BoxError(
    "box.failed",
    `the box's files could not be checked (exit ${result.code}).`,
    false,
    { box, stderr: result.stderr.trim().slice(-2000) },
  );
}

/** Why a box counts as gone, for the maintainer. */
export type BoxGoneWhy =
  | { readonly kind: "backend" }
  | { readonly kind: "content"; readonly cause: BoxContentCause };

/** The reason `boxRebuiltText` gives. */
export function boxGoneText(why: BoxGoneWhy): string {
  return why.kind === "backend"
    ? "it was gone from the backend"
    : `the backend listed it but ${BOX_CONTENT_CAUSES[why.cause]}`;
}
