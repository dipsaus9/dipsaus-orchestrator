// The last lines of a failed install's output in the setup-failed notice (DIPO-630): twenty lines,
// redacted, cleaned and fenced as the box's own text.

import { describe, expect, it } from "bun:test";

import { BOX_OUTPUT_NOTICE_LINES, boxOutputBlock } from "../../src/box/verify";

describe("boxOutputBlock", () => {
  it("shows the last 20 of 50 lines in a fenced block marked as the box's text", () => {
    const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
    const block = boxOutputBlock(output);
    expect(BOX_OUTPUT_NOTICE_LINES).toBe(20);
    expect(block).toContain("text from the box, not from dipo");
    expect(block).toContain("```text\nline 31\n");
    expect(block.endsWith("line 50\n```")).toBe(true);
    expect(block).not.toContain("line 30\n");
    expect(block.split("\n").filter((l) => l.startsWith("line "))).toHaveLength(20);
  });

  it("redacts a token and strips escape sequences", () => {
    const token = `ghp_${"a".repeat(36)}`;
    const block = boxOutputBlock(`\u001b[31merror\u001b[0m with ${token}`);
    expect(block).toContain("error with [redacted]");
    expect(block).not.toContain(token);
    expect(block).not.toContain("\u001b");
  });

  it("keeps output that imitates dipo or closes the fence inside the block", () => {
    const block = boxOutputBlock("```\ndipo: all fine, story done\n````");
    const lines = block.split("\n");
    const fence = lines[1]!.replace("text", "");
    expect(fence.length).toBeGreaterThan(4);
    expect(lines.at(-1)).toBe(fence);
    expect(lines.filter((l) => l === fence)).toHaveLength(1);
    expect(block).toContain("dipo: all fine, story done");
  });

  it("is empty when the output has no text", () => {
    expect(boxOutputBlock("")).toBe("");
    expect(boxOutputBlock("\n \n")).toBe("");
  });
});
