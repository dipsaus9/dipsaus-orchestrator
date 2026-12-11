// The narrow port of the chat's checks (DIPO-590, 0025): what a tool may ask of the check box, and
// nothing of how it runs. The tool module imports this file and never the runner (`check-box.ts`);
// the boundary is a lint rule (test/lint-boundaries/lint-chat-tools.test.ts).
//
// - The command is dipo's, never the input's: a check is one of `CHECK_NAMES`, a ref DIPO-588's
//   resolver resolved to a sha, and for `test` one tracked test file (`checkRefusal`, pure). The
//   file is one argv slot, never a shell string, and its name is a plain path: no shell
//   metacharacter, no quote, no space, no leading `-`, no `..`.

/** The checks of the list (0025): the tests of one file, and the office's verify. */
export const CHECK_NAMES = ["test", "verify"] as const;
export type CheckName = (typeof CHECK_NAMES)[number];

/** The deadline of a `test` check (0025); `verify` has the office's own verify deadline. */
export const CHECK_TEST_MINUTES = 10;

/** The longest file path a check takes. */
export const CHECK_FILE_MAX = 200;

/** A test file's path: plain characters, ending in `.test.ts` or `.test.tsx`. */
const CHECK_FILE = /^[A-Za-z0-9_@][A-Za-z0-9_@+./-]*\.test\.tsx?$/;
const SHA = /^[0-9a-f]{40}$/;

/** What the chat asks for: a check at a resolved ref, for `test` with its file. */
export interface CheckRequest {
  readonly check: string;
  /** The sha DIPO-588's resolver resolved. */
  readonly ref: string;
  readonly file?: string;
}

/** How a check ended. */
export type CheckOutcome =
  | { readonly kind: "green"; readonly command: string }
  /** A command went red, with the cleaned tail of its output. */
  | {
      readonly kind: "red";
      readonly command: string;
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly output: string;
    }
  /** The runner killed the box at the check's deadline. */
  | { readonly kind: "timed out"; readonly minutes: number }
  /** dipo could not run it: the reason, with no box output in it. */
  | { readonly kind: "failed"; readonly reason: string };

export type CheckStarted =
  /** The check runs; `done` settles when it ended and its box is gone. Never rejects. */
  | { readonly ok: true; readonly id: string; readonly done: Promise<CheckOutcome> }
  /** Refused before any box started. */
  | { readonly ok: false; readonly reason: string };

export interface CheckPort {
  start(request: CheckRequest): Promise<CheckStarted>;
}

/** Pure: why `request` is refused before any box starts, or null (the file's presence at the ref is the runner's). */
export function checkRefusal(request: CheckRequest): string | null {
  if (!(CHECK_NAMES as readonly string[]).includes(request.check)) {
    return `${JSON.stringify(request.check.slice(0, 40))} is not a check; the checks are ${CHECK_NAMES.join(" and ")}.`;
  }
  if (!SHA.test(request.ref)) return "the ref is not a resolved commit.";
  if (request.check === "verify") {
    return request.file === undefined ? null : "the verify check takes no file.";
  }
  const file = request.file;
  if (file === undefined) return "the test check needs one test file.";
  if (file.length > CHECK_FILE_MAX) return "the test file's path is too long.";
  if (!CHECK_FILE.test(file)) {
    return "the test file must be a plain path that ends in .test.ts or .test.tsx.";
  }
  if (
    file.includes("..") ||
    file.split("/").some((part) => part === "" || part === "." || part.startsWith("-"))
  ) {
    return "the test file's path may not hold an empty part, `.`, `..` or a part that starts with `-`.";
  }
  return null;
}
