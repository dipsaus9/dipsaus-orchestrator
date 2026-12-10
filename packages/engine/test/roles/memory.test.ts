// The memory file (DIPO-599, 0028): its rules, its problems and the changes a confirmed proposal makes.

import { describe, expect, it } from "bun:test";

import {
  applyMemoryChange,
  MEMORY_RULE_MAX_CHARS,
  MEMORY_RULES_MAX,
  parseMemoryFile,
} from "../../src/roles/memory";

const FILE = [
  "# Standing rules",
  "",
  "- The code wins over a stale mock. (2026-12-07)",
  "- Tests never call Claude. (2026-12-01) [ADR 17]",
  "- Roles live in files. (2026-11-30) [.dipo/roles/developer.md]",
  "",
].join("\n");

describe("parseMemoryFile", () => {
  it("reads rules with a date, a path and an ADR, and skips headings and blank lines", () => {
    expect(parseMemoryFile(FILE)).toEqual({
      rules: [
        { text: "The code wins over a stale mock.", date: "2026-12-07", line: 3 },
        { text: "Tests never call Claude.", date: "2026-12-01", ref: "ADR 17", line: 4 },
        {
          text: "Roles live in files.",
          date: "2026-11-30",
          ref: ".dipo/roles/developer.md",
          line: 5,
        },
      ],
      problems: [],
    });
  });

  it("reads a missing file as no rules", () => {
    expect(parseMemoryFile(undefined)).toEqual({ rules: [], problems: [] });
    expect(parseMemoryFile("")).toEqual({ rules: [], problems: [] });
  });

  it("leaves out each malformed line with one problem naming the file and the line", () => {
    const text = [
      "- Good rule. (2026-12-07)",
      "a stray sentence",
      "- No date",
      "- Bad day. (2026-13-45)",
      "- Another good rule. (2026-12-08)",
    ].join("\n");
    const parsed = parseMemoryFile(text);
    expect(parsed.rules.map((rule) => rule.text)).toEqual(["Good rule.", "Another good rule."]);
    expect(parsed.problems).toHaveLength(3);
    expect(parsed.problems[0]).toStartWith(".dipo/memory.md:2: not a rule");
    expect(parsed.problems[1]).toStartWith(".dipo/memory.md:3: not a rule");
    expect(parsed.problems[2]).toBe(".dipo/memory.md:4: `2026-13-45` is not a day");
  });

  it("refuses a rule over 240 characters and keeps one of exactly 240", () => {
    const edge = "x".repeat(MEMORY_RULE_MAX_CHARS);
    const parsed = parseMemoryFile(`- ${edge} (2026-12-07)\n- ${edge}y (2026-12-07)\n`);
    expect(parsed.rules).toHaveLength(1);
    expect(parsed.problems).toEqual([
      `.dipo/memory.md:2: the rule has 241 characters; at most ${MEMORY_RULE_MAX_CHARS}`,
    ]);
  });

  it("leaves out the 41st rule with a problem naming its line", () => {
    const lines = Array.from(
      { length: MEMORY_RULES_MAX + 1 },
      (_, n) => `- Rule ${n}. (2026-12-07)`,
    );
    const parsed = parseMemoryFile(lines.join("\n"));
    expect(parsed.rules).toHaveLength(MEMORY_RULES_MAX);
    expect(parsed.problems).toEqual([
      `.dipo/memory.md:41: more than ${MEMORY_RULES_MAX} rules; the rule is left out`,
    ]);
  });
});

describe("applyMemoryChange", () => {
  it("adds a rule as a new last line, creating the file when it is missing", () => {
    const added = applyMemoryChange(FILE, {
      action: "add",
      text: "New rule.",
      date: "2026-12-09",
      adr: 28,
    });
    expect(added).toEqual({
      ok: true,
      text: `${FILE.trimEnd()}\n- New rule. (2026-12-09) [ADR 28]\n`,
    });
    expect(
      applyMemoryChange(undefined, { action: "add", text: "First.", date: "2026-12-09" }),
    ).toEqual({
      ok: true,
      text: "- First. (2026-12-09)\n",
    });
  });

  it("edits only the named rule, keeping its date and reference unless given", () => {
    const edited = applyMemoryChange(FILE, {
      action: "edit",
      rule: "Tests never call Claude.",
      text: "Tests replay recordings.",
    });
    expect(edited).toEqual({
      ok: true,
      text: FILE.replace("Tests never call Claude.", "Tests replay recordings."),
    });
  });

  it("removes the named rule and keeps every other line", () => {
    expect(applyMemoryChange(FILE, { action: "remove", rule: "Tests never call Claude." })).toEqual(
      {
        ok: true,
        text: FILE.replace("- Tests never call Claude. (2026-12-01) [ADR 17]\n", ""),
      },
    );
  });

  it("refuses an edit or removal of a rule the file does not hold, and a 41st rule", () => {
    const missing = applyMemoryChange(FILE, { action: "remove", rule: "No such rule." });
    expect(missing.ok).toBe(false);
    expect(applyMemoryChange(FILE, { action: "edit", rule: "No such.", text: "x" }).ok).toBe(false);
    const full = Array.from(
      { length: MEMORY_RULES_MAX },
      (_, n) => `- Rule ${n}. (2026-12-07)`,
    ).join("\n");
    const over = applyMemoryChange(full, { action: "add", text: "One more.", date: "2026-12-09" });
    expect(over).toEqual({ ok: false, reason: ".dipo/memory.md holds 40 rules already" });
  });

  it("holds an add or an edit that is on the file already", () => {
    expect(
      applyMemoryChange(FILE, {
        action: "add",
        text: "The code wins over a stale mock.",
        date: "2026-12-07",
      }),
    ).toEqual({ ok: true, text: FILE });
    expect(
      applyMemoryChange(FILE, {
        action: "edit",
        rule: "Old text.",
        text: "Tests never call Claude.",
        adr: 17,
      }),
    ).toEqual({ ok: true, text: FILE });
  });
});
