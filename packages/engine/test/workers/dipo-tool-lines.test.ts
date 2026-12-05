// How a call of dipo's tools reads in the chat (DIPO-582, 0025): its input as the CLI would show
// the schema's string fields, and the summary of its result as a size, never its text; a failed
// call says its first line.

import { describe, expect, it } from "bun:test";

import { dipoToolInput, toolSummary } from "../../src/workers/claude-cli/tool-lines";

describe("a call of dipo's tools in the chat", () => {
  it("shows its string input as key: value, and nothing for a tool without input", () => {
    expect(dipoToolInput({ story: "DIPO-12" })).toBe('story: "DIPO-12"');
    expect(dipoToolInput({})).toBeUndefined();
    expect(dipoToolInput(null)).toBeUndefined();
    expect(dipoToolInput([1])).toBeUndefined();
  });

  it("summarises a result by its size, never its text", () => {
    const text = "desk as of 2026-12-05\nitems: 1\n- parked TASK-1: waits";
    expect(toolSummary("mcp__dipo__desk", text, true)).toBe(
      `Received 3 lines, ${text.length} characters`,
    );
    expect(toolSummary("mcp__dipo__desk", text, true)).not.toContain("TASK-1");
  });

  it("summarises a failed call by its first line", () => {
    expect(toolSummary("mcp__dipo__story", "rate limit: 30 calls per minute", false)).toBe(
      "rate limit: 30 calls per minute",
    );
  });
});
