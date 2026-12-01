// The `@` files of a chat message (DIPO-548): read from the base copy within the budget, a secret
// file never read.

import { describe, expect, it } from "bun:test";

import { mentionedFiles } from "../../src/context/mentions";
import { memoryWorkspace } from "./helpers";

describe("mentionedFiles", () => {
  it("adds the text of each mentioned file to the message", async () => {
    const ws = memoryWorkspace({ "docs/a.md": "alpha\n", "src/b.ts": "beta\n" });
    const text = await mentionedFiles(ws, ["docs/a.md", "src/b.ts"], 1_000);
    expect(text).toContain("@docs/a.md\nalpha\n");
    expect(text).toContain("@src/b.ts\nbeta\n");
  });

  it("never reads a secret file, and lists it by path only", async () => {
    const ws = memoryWorkspace({ ".env": "TOKEN=abc\n", "keys/id_ed25519": "PRIVATE" });
    const text = await mentionedFiles(ws, [".env", "keys/id_ed25519"], 1_000);
    expect(ws.reads).toEqual([]);
    expect(text).toContain("@.env: a secret file, not read");
    expect(text).toContain("@keys/id_ed25519: a secret file, not read");
    expect(text).not.toContain("TOKEN=abc");
  });

  it("keeps the file text within the budget and lists what no longer fits", async () => {
    const ws = memoryWorkspace({ "a.txt": "x".repeat(60), "b.txt": "y".repeat(60) });
    const text = await mentionedFiles(ws, ["a.txt", "b.txt"], 100);
    expect(text).toContain("@a.txt");
    expect(text).not.toContain("y".repeat(60));
    expect(text).toContain("@b.txt: no room left in the message, not read");
  });

  it("lists a missing file and a binary file without their bytes", async () => {
    const ws = memoryWorkspace({ "bin.dat": new Uint8Array([1, 0, 2]) });
    const text = await mentionedFiles(ws, ["gone.md", "bin.dat"], 1_000);
    expect(text).toContain("@gone.md: not in the base copy");
    expect(text).toContain("@bin.dat: a binary file, not read");
  });

  it("lists every path as not read when the office has no base copy", async () => {
    const text = await mentionedFiles(null, ["a.md"], 1_000);
    expect(text).toContain("@a.md: not read, the office has no base copy");
  });

  it("adds nothing without mentions", async () => {
    expect(await mentionedFiles(memoryWorkspace({}), [], 1_000)).toBe("");
  });
});
