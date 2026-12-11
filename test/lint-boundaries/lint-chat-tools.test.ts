// Asserts that lint keeps every write path out of the chat's tool module (0025, DIPO-581): in
// packages/engine/src/run/chat-tools.ts, an import of the command bus, the Backlog CLI runner or the
// story store, the process runner, the code host, or the git writer is reported by
// `no-restricted-imports` and fails `bun run lint`. The read imports the module has pass, and the
// same write imports in another run/ file are not this rule's (other rules guard them there).

import { describe, expect, it } from "bun:test";

import { LINT_TIMEOUT_MS, lintTree, type Diagnostic } from "./lint-tree";

const RULE = "eslint(no-restricted-imports)";
const TOOLS = "packages/engine/src/run/chat-tools.ts";

/** The imports of `chat-tools-write-imports.ts`, each one write path. */
const WRITE_IMPORTS = 12;

const ofRule = (diagnostics: readonly Diagnostic[], filename: string) =>
  diagnostics.filter((d) => d.code === RULE && d.filename === filename);

/** The rule's own message, which oxlint gives as the diagnostic's help. */
const helpOf = (d: Diagnostic): string => (d as Diagnostic & { help?: string }).help ?? "";

/** The names of the host's write side in `chat-tools-github-writes.ts`: 5 types, `GhHost`. */
const WRITE_HOST_IMPORTS = 6;
/** The GitHub write methods that file calls. */
const WRITE_METHODS = [
  "commentPr",
  "createPr",
  "updatePr",
  "closePr",
  "enableAutoMerge",
  "disableAutoMerge",
  "rerunFailedJobs",
];
const PROPERTY_RULE = "eslint(no-restricted-properties)";

describe("the chat's tool module imports no write path (0025)", () => {
  it(
    "reports each write import in the tool module and fails lint, the command bus included",
    () => {
      const result = lintTree([
        { fixture: "chat-tools-write-imports.ts", target: TOOLS },
        { fixture: "chat-tools-write-imports.ts", target: "packages/engine/src/run/other.ts" },
      ]);
      expect(result.exitCode).not.toBe(0);
      const found = ofRule(result.diagnostics, TOOLS);
      expect(found).toHaveLength(WRITE_IMPORTS);
      expect(found.some((d) => helpOf(d).includes("send no command (0025)"))).toBe(true);
      for (const part of [
        "Backlog CLI",
        "start no process",
        "code host",
        "git writer",
        "object reader",
        "check runner",
      ]) {
        expect(found.some((d) => helpOf(d).includes(part))).toBe(true);
      }
      expect(ofRule(result.diagnostics, "packages/engine/src/run/other.ts")).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "forbids CodeHost, GhHost, the write interfaces and each GitHub write method, in both tool modules",
    () => {
      const GITHUB = "packages/engine/src/run/chat-github.ts";
      const result = lintTree([
        { fixture: "chat-tools-github-writes.ts", target: TOOLS },
        { fixture: "chat-tools-github-writes.ts", target: GITHUB },
        { fixture: "chat-tools-github-writes.ts", target: "packages/engine/src/run/other.ts" },
      ]);
      expect(result.exitCode).not.toBe(0);
      for (const target of [TOOLS, GITHUB]) {
        const imports = ofRule(result.diagnostics, target);
        expect(imports).toHaveLength(WRITE_HOST_IMPORTS);
        expect(imports.every((d) => helpOf(d).includes("CodeHost, GhHost"))).toBe(true);
        const methods = result.diagnostics.filter(
          (d) => d.code === PROPERTY_RULE && d.filename === target,
        );
        for (const method of WRITE_METHODS) {
          expect(
            methods.some((d) => d.message.includes(method) || helpOf(d).includes(method)),
          ).toBe(true);
        }
      }
      expect(ofRule(result.diagnostics, "packages/engine/src/run/other.ts")).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "passes the read imports the tool module has",
    () => {
      const result = lintTree([{ fixture: "chat-tools-read-imports.ts", target: TOOLS }]);
      expect(result.diagnostics).toEqual([]);
      expect(result.exitCode).toBe(0);
    },
    LINT_TIMEOUT_MS,
  );
});
