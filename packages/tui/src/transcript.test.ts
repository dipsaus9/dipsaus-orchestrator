// The planning conversation as rows (DIPO-546): tool lines with their results, the answer glyph,
// hidden blocks, the question view, wrapping at the column width and markdown in the roles of
// roles.json.

import { beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { PlanningQuestionBlock, PlanningView } from "@dipsaus-orchestrator/contract";

import { markdownRows, wrapSpans } from "./markdown";
import type { Display } from "./options";
import { dialogRows, freshDialog, type DialogState } from "./question-dialog";
import { spansText } from "./spans";
import {
  clearKeptRows,
  ConversationCache,
  conversationParts,
  cutMiddle,
  transcriptRows,
  visibleLines,
  wrapped,
  type TranscriptOptions,
  answerTexts,
  type TranscriptPart,
} from "./transcript";

const ROLES_JSON = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "docs",
  "design",
  "tui-v2",
  "roles.json",
);
const ROLE_NAMES = Object.keys(
  (JSON.parse(readFileSync(ROLES_JSON, "utf8")) as { roles: object }).roles,
);

const options = (extra: Partial<TranscriptOptions> = {}): TranscriptOptions => ({
  dot: "·",
  ellipsis: "…",
  rule: "─",
  tool: "⏺",
  result: "⎿",
  ...extra,
});
const display: Display = { color: true, ascii: false } as Display;
const text = (rows: readonly { spans: readonly { text: string }[] }[]) =>
  rows.map((row) => spansText(row.spans));

const TARGET = `packages/engine/src/${"deep/".repeat(12)}export.ts`;
const ANSWER = [
  "[thinking] 1.0s ~300 tokens",
  "[thinking] 2.0s ~500 tokens",
  `[tool] Read ${TARGET}`,
  "Here is the plan.",
  "",
].join("\n");

describe("the planning conversation", () => {
  it("shows each tool call as one line with its input cut in the middle, and no thinking (#1)", () => {
    const rows = transcriptRows(ANSWER, 80, options());
    const lines = text(rows);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("");
    // The input keeps the end of the path, its extension, and the line fits the width.
    expect(lines[1]).toMatch(/^⏺ Read\(packages\/engine\/src\/.*…\.ts\)$/);
    expect(lines[1]!.length).toBeLessThanOrEqual(80);
    expect(lines[2]).toBe("");
    expect(lines[3]).toBe("⏺ Here is the plan.");
    expect(lines.join("\n")).not.toContain("thinking");
    // The name is bold; without an event the call is done: success.
    expect(rows[1]?.spans).toMatchObject([
      { text: "⏺", role: "success" },
      { text: " " },
      { text: "Read", bold: true },
      { text: expect.stringMatching(/^\(/) },
    ]);
  });

  it("follows chat.activity: a running call is brand, a done one has its result in subtle, a failed one is danger", () => {
    const answer =
      "[tool] Read a.md\n[tool] Grep docs DIPO-1\n[tool] Read b.md\n[tool] Bash bun test\n";
    const rows = transcriptRows(
      answer,
      80,
      options({
        working: true,
        tools: [
          { id: "1", tool: "Read", summary: "Read 92 lines", state: "done" },
          { id: "2", tool: "Grep", summary: "Found 4 files", state: "done" },
          { id: "3", tool: "Read", summary: "File does not exist.", state: "failed" },
          { id: "4", tool: "Bash", state: "running" },
        ],
      }),
    );
    expect(text(rows)).toEqual([
      "",
      "⏺ Read(a.md)",
      "  ⎿  Read 92 lines",
      "",
      '⏺ Search(pattern: "DIPO-1", path: "docs")',
      "  ⎿  Found 4 files",
      "",
      "⏺ Read(b.md)",
      "  ⎿  File does not exist.",
      "",
      "⏺ Bash(bun test)",
    ]);
    const roles = rows.filter((row) => row.spans[0]?.text === "⏺").map((row) => row.spans[0]?.role);
    expect(roles).toEqual(["success", "success", "danger", "brand"]);
    expect(rows[2]?.spans[0]).toMatchObject({ role: "subtle" });
    expect(rows[8]?.spans[0]).toMatchObject({ role: "danger" });
  });

  it("keeps the calls from before the TUI opened plain, and the last still running without its start event", () => {
    const rows = transcriptRows(
      "[tool] Read old.md\n[tool] Read new.md\n[tool] Bash bun test\n",
      80,
      options({
        working: true,
        tools: [{ id: "2", tool: "Read", summary: "Read 2 lines", state: "done" }],
      }),
    );
    // One event, for the last of the three lines: the first two have no result, as after a restart.
    expect(text(rows)).toEqual([
      "",
      "⏺ Read(old.md)",
      "",
      "⏺ Read(new.md)",
      "",
      "⏺ Bash(bun test)",
      "  ⎿  Read 2 lines",
    ]);
    expect(rows[5]?.spans[0]).toMatchObject({ role: "success" });
  });

  it("draws a call of dipo's tools as dipo - <tool> (MCP) with its input and its size or its error (DIPO-582)", () => {
    const rows = transcriptRows(
      "[tool] mcp__dipo__desk\n[tool] mcp__dipo__story\n[tool] mcp__dipo__queue\n",
      90,
      options({
        tools: [
          {
            id: "1",
            tool: "mcp__dipo__desk",
            summary: "Received 8 lines, 612 characters",
            state: "done",
          },
          {
            id: "2",
            tool: "mcp__dipo__story",
            input: 'story: "DIPO-116"',
            summary: "Received 21 lines, 1,480 characters",
            state: "done",
          },
          {
            id: "3",
            tool: "mcp__dipo__queue",
            summary: "rate limit: 12 calls per answer",
            state: "failed",
          },
        ],
      }),
    );
    expect(text(rows)).toEqual([
      "",
      "⏺ dipo - desk (MCP)",
      "  ⎿  Received 8 lines, 612 characters",
      "",
      '⏺ dipo - story (MCP)(story: "DIPO-116")',
      "  ⎿  Received 21 lines, 1,480 characters",
      "",
      "⏺ dipo - queue (MCP)",
      "  ⎿  rate limit: 12 calls per answer",
    ]);
    expect(rows[8]?.spans[0]).toMatchObject({ role: "danger" });
  });

  it("closes with the calls whose lines are not stored yet", () => {
    const rows = transcriptRows(
      "[tool] Read old.md\n",
      80,
      options({
        tools: [
          { id: "1", tool: "Read", summary: "Read 2 lines", state: "done" },
          { id: "2", tool: "Grep", input: "x", state: "running" },
        ],
      }),
    );
    expect(text(rows)).toEqual([
      "",
      "⏺ Read(old.md)",
      "  ⎿  Read 2 lines",
      "",
      '⏺ Search(pattern: "x")',
    ]);
    expect(rows[4]?.spans[0]).toMatchObject({ role: "brand" });
  });

  it("marks an interrupt in danger under the answer it stopped, where the maintainer's messages say", () => {
    const parts = [
      { kind: "you", text: "first" },
      { kind: "model", text: "[tool] Read a.md\n" },
      { kind: "you", text: "second" },
      { kind: "model", text: "Done.\n" },
    ] as const;
    const rows = transcriptRows(
      parts,
      80,
      options({ interrupts: [1], interrupted: "Interrupted · What should dipo do instead?" }),
    );
    expect(text(rows)).toEqual([
      "",
      "> first",
      "",
      "⏺ Read(a.md)",
      "  ⎿  Interrupted · What should dipo do instead?",
      "",
      "> second",
      "",
      "⏺ Done.",
    ]);
    expect(rows[4]?.spans[0]).toMatchObject({ role: "danger" });
  });

  it("cuts a long input in the middle and keeps its extension", () => {
    expect(cutMiddle("short.md", 20, "…")).toBe("short.md");
    const cut = cutMiddle("backlog/tasks/dipo-116 - a-very-long-name-indeed.md", 24, "…");
    expect(cut).toHaveLength(24);
    expect(cut).toMatch(/^backlog\/tasks\/dipo-1….md$/);
  });

  it("no answer row is cut: an answer wraps at the width its indent leaves (#1)", () => {
    const long = `${"word ".repeat(30)}end`;
    const answer = `${long}\n- ${long}\n[tool] Read ${TARGET}\n${long}\n`;
    for (const columns of [60, 80]) {
      const rows = transcriptRows(answer, columns - 2, options());
      for (const row of text(rows)) {
        expect(row.length).toBeLessThanOrEqual(columns - 2);
        expect(row.endsWith("…")).toBe(false);
      }
      // The answer's text is all there, in order, with no word lost at a row end.
      expect(
        text(rows)
          .join(" ")
          .split(/\s+/)
          .filter((w) => w === "word"),
      ).toHaveLength(90);
    }
  });

  it("marks a list item in an answer with the dot, not the answer's bullet (#3)", () => {
    const rows = transcriptRows("- first item\n2. second item\n", 60, options());
    expect(text(rows)).toEqual(["", "⏺ · first item", "  2. second item"]);
    expect(text(rows)[1]?.slice(2)).not.toContain("⏺");
  });

  it("never shows a question or proposal block as text, closed, open or being written (#2)", () => {
    const blocks = [
      'Which one?\n```dipo-questions\n{"questions":[1]}\n```\nAfter.\n',
      'Which one?\n```dipo-proposal\n{"kind":"story"}\n```\nAfter.\n',
      'Which one?\n```dipo-questions\n{"questions":[1',
      "Which one?\n``` dipo-pro",
    ];
    for (const block of blocks) {
      const shown = text(transcriptRows(block, 80, options())).join("\n");
      expect(shown).toContain("Which one?");
      expect(shown).not.toMatch(/dipo-|questions|kind|```/);
    }
    expect(visibleLines("```js\ncode\n```\n```dipo-questions\n{}\n```\n")).toEqual([
      "```js",
      "code",
      "```",
    ]);
  });

  const block: PlanningQuestionBlock = {
    id: "q1",
    at: "2026-10-14T10:04:00.000Z",
    questions: [
      {
        header: "Scope",
        question: "Should the export cover archived stories as well as the active ones?",
        purpose: "It decides whether the CSV needs a status column for every row.",
        options: [
          {
            label: "No",
            description: "Only active stories, which keeps the file small and the columns few.",
            recommended: true,
          },
          { label: "Yes", description: "Archived stories too." },
        ],
      },
      {
        header: "Format",
        question: "Which separator?",
        purpose: "The importers differ.",
        options: [{ label: "Comma", description: "Standard." }],
      },
    ],
  } as PlanningQuestionBlock;

  it("sets the question apart, lists the options with the recommended one marked, and shows the choices (#3)", () => {
    let state: DialogState = freshDialog(block);
    const before = dialogRows(block, state, 100, display);
    const lines = before.map(spansText);
    expect(lines[1]).toMatch(/^\? Should the export/);
    expect(before[1]?.[1]).toMatchObject({ role: "hi", bold: true });
    expect(lines.find((l) => l.includes("1. No"))).toContain("(recommended)");
    expect(lines.some((l) => l.includes("2. Yes"))).toBe(true);
    expect(lines.filter((l) => l.includes("not answered"))).toHaveLength(2);
    expect(lines.join("\n")).not.toContain("✓");

    // A choice shows at once, and changes before sending.
    state = { ...state, answers: [{ option: 0 }, null] };
    let after = dialogRows(block, state, 100, display).map(spansText);
    expect(after.find((l) => l.includes("1. No"))).toContain("✓");
    expect(after.find((l) => l.includes("Scope:"))).toContain("No ✓");
    state = { ...state, answers: [{ option: 1 }, null] };
    after = dialogRows(block, state, 100, display).map(spansText);
    expect(after.find((l) => l.includes("2. Yes"))).toContain("✓");
    expect(after.find((l) => l.includes("Scope:"))).toContain("Yes ✓");
  });

  it("wraps every line at the column width at word boundaries, at 80 and 112 columns (#4)", () => {
    const long = `${"word ".repeat(40)}${"x".repeat(30)}`;
    const answer = [
      `# ${long}`,
      `- ${long}`,
      long,
      `[tool] Read ${TARGET}`,
      "```",
      long,
      "```",
    ].join("\n");
    for (const columns of [80, 112]) {
      const width = columns - 2;
      const rows = text(transcriptRows(answer, width, options()));
      const dialog = dialogRows(
        {
          ...block,
          questions: [
            {
              ...block.questions[0]!,
              question: long,
              options: [{ label: long, description: long }],
            },
          ],
        } as PlanningQuestionBlock,
        { ...freshDialog(block), answers: [{ free: long }] },
        columns,
        display,
      ).map(spansText);
      for (const row of [...rows, ...dialog]) expect(row.length).toBeLessThanOrEqual(width);
    }
    // A break falls at a space: no word of the text is split, except the one longer than a row.
    const rows = wrapSpans([{ text: "alpha beta gamma delta" }], 11).map(spansText);
    expect(rows).toEqual(["alpha beta", "gamma delta"]);
    expect(wrapSpans([{ text: "ab cdefghijkl" }], 5).map(spansText)).toEqual([
      "ab",
      "cdefg",
      "hijkl",
    ]);
  });

  it("renders markdown with the colour roles of roles.json and no other (#5)", () => {
    const rows = markdownRows(
      [
        "# Title",
        "",
        "Some **bold** and `code` words.",
        "- first item",
        "2. second item",
        "```ts",
        "const a = 1;",
        "```",
      ],
      60,
      { bullet: "●" },
    );
    expect(rows.map(spansText)).toEqual([
      "Title",
      "",
      "Some bold and code words.",
      "● first item",
      "2. second item",
      "  const a = 1;",
    ]);
    expect(rows[0]?.[0]).toMatchObject({ role: "hi", bold: true });
    expect(rows[2]?.find((s) => s.text === "bold")).toMatchObject({ role: "hi", bold: true });
    expect(rows[2]?.find((s) => s.text === "code")).toMatchObject({ role: "acc" });
    expect(rows[3]?.[0]).toMatchObject({ role: "acc" });
    expect(rows[5]?.[0]).toMatchObject({ role: "dim" });
    const used = new Set(
      rows.flat().flatMap((span) => (span.role === undefined ? [] : [span.role])),
    );
    for (const role of used) expect(ROLE_NAMES).toContain(role);
  });
});

describe("who wrote a line (DIPO-490, DIPO-491)", () => {
  it("renders a model line that starts with you> as the model's text, not as a maintainer message", () => {
    const rows = transcriptRows("you> is how the model starts a line\n", 60, options());
    expect(text(rows)).toEqual(["", "⏺ you> is how the model starts a line"]);
    expect(rows[1]?.spans.some((span) => span.shade === true)).toBe(false);
  });

  it("shows a maintainer message as its own block: > in subtle, the shade background, a blank row around it (#5)", () => {
    const parts = [
      { kind: "model", text: "First answer.\n" },
      { kind: "you", text: "confirmed right?" },
      { kind: "model", text: "[thinking] 1.6s ~100 tokens\nYes.\n" },
    ] as const;
    const rows = transcriptRows(parts, 60, options());
    expect(text(rows)).toEqual(["", "⏺ First answer.", "", "> confirmed right?", "", "⏺ Yes."]);
    const own = rows[3]?.spans ?? [];
    expect(own.every((span) => span.shade === true)).toBe(true);
    // The prefix is subtle on the shade background; the answer is not shaded.
    expect(own[0]).toMatchObject({ text: ">", role: "subtle", shade: true });
    expect(rows[1]?.spans.some((span) => span.shade === true)).toBe(false);
  });

  it("draws the place divider in subtle, and none in the panel (places: false)", () => {
    const parts = [
      { kind: "place", text: "in Queue · on DIPO-116" },
      { kind: "you", text: "hi" },
    ] as const;
    const rows = transcriptRows(parts, 60, options());
    expect(text(rows)).toEqual(["", " ── in Queue · on DIPO-116 ──", "", "> hi"]);
    expect(rows[1]?.spans[0]).toMatchObject({ role: "subtle" });
    expect(text(transcriptRows(parts, 60, options({ places: false })))).toEqual(["", "> hi"]);
  });

  it("falls back to an ASCII marker and keeps the blank rows and prefix without colour", () => {
    const rows = transcriptRows(
      [
        { kind: "model", text: "Answer.\n" },
        { kind: "you", text: "hi" },
      ],
      60,
      options({ tool: "*" }),
    );
    expect(text(rows)).toEqual(["", "* Answer.", "", "> hi"]);
  });
});

const thread = (count: number): TranscriptPart[] =>
  Array.from({ length: count }, (_, i): TranscriptPart[] => [
    { kind: "you", text: `kept question ${i} of the thread` },
    { kind: "model", text: `kept answer ${i} with some **words** to wrap` },
  ]).flat();
const wraps = (run: () => void): number => {
  const before = wrapped.parts;
  run();
  return wrapped.parts - before;
};

describe("the wrapped rows are kept per part (DIPO-560)", () => {
  beforeEach(clearKeptRows);

  it("wraps no part again after a keystroke, and wraps again for another width or option", () => {
    const parts = thread(500);
    const first = wraps(() => transcriptRows(parts, 40, options()));
    expect(first).toBe(1000);
    // A keystroke renders again with parts that are equal but new objects.
    const again = parts.map((part) => ({ ...part }));
    expect(wraps(() => transcriptRows(again, 40, options()))).toBe(0);
    expect(wraps(() => transcriptRows(again, 30, options()))).toBe(1000);
    expect(wraps(() => transcriptRows(again, 40, options({ dot: "-", tool: ">" })))).toBe(1000);
  });

  it("draws the same rows from the cache as the first time", () => {
    const parts = thread(3);
    const one = text(transcriptRows(parts, 20, options()));
    expect(text(transcriptRows(parts, 20, options()))).toEqual(one);
  });

  it("re-wraps only the streaming part, and an interruption does not change the kept rows", () => {
    const parts = thread(50);
    transcriptRows(parts, 40, options());
    const streaming = [
      ...parts.slice(0, -1),
      { kind: "model" as const, text: "kept answer 49 and more" },
    ];
    expect(wraps(() => transcriptRows(streaming, 40, options()))).toBe(1);
    const interrupted = options({ interrupted: "stop", interrupts: [1] });
    transcriptRows(streaming, 40, interrupted);
    expect(text(transcriptRows(streaming, 40, options()))).not.toContain("  ⎿  stop");
  });
});

describe("conversationParts decodes only new output (DIPO-560)", () => {
  const view = {
    run: "r1",
    startedAt: "2026-12-01T10:00:00Z",
    messages: [{ run: "r1", outputOffset: 6, text: "hi" }],
  } as unknown as PlanningView;

  it("encodes and decodes the bytes added since the last call", () => {
    const cache = new ConversationCache();
    const head = `first ${"é".repeat(500)}\n`;
    const one = conversationParts(view, { r1: head }, [], cache);
    const bytes = new TextEncoder().encode(head).length;
    expect(cache.encoded).toBe(bytes);
    expect(cache.decoded).toBe(bytes);
    const more = conversationParts(view, { r1: `${head}next\n` }, [], cache);
    expect(cache.encoded).toBe(bytes + 5);
    expect(cache.decoded).toBe(bytes + 5);
    expect(more.map((part) => part.text)).toEqual([
      ...one.map((part) => part.text).slice(0, -1),
      `${one.at(-1)?.text}next\n`,
    ]);
    conversationParts(view, { r1: `${head}next\n` }, [], cache);
    expect(cache.decoded).toBe(bytes + 5);
  });
});

describe("answerTexts (DIPO-561)", () => {
  it("keeps each model part's visible text and drops parts with none", () => {
    const parts: TranscriptPart[] = [
      { kind: "model", text: "[tool] Read a\n[thinking] 2s\n" },
      { kind: "you", text: "Why?" },
      { kind: "model", text: "\n[tool] Grep x\n**Because**\n```dipo-proposal\nx\n```\nit is.\n" },
      { kind: "note", text: "continued" },
      { kind: "model", text: "Half" },
    ];
    expect(answerTexts(parts)).toEqual(["**Because**\nit is.", "Half"]);
  });
});

const fence = (name: string, json: unknown) => `\`\`\`${name}\n${JSON.stringify(json)}\n\`\`\`\n`;
const answer = (body: string) => answerTexts([{ kind: "model", text: body }]);

describe("answerTexts keeps blocks as plain text (DIPO-575)", () => {
  it("keeps a question block in its place with numbered options and the recommended one marked", () => {
    const block = fence("dipo-questions", {
      questions: [
        {
          header: "Scope",
          question: "Which one?",
          purpose: "to pick",
          options: [
            { label: "A", description: "first", recommended: true },
            { label: "B", description: "second" },
          ],
        },
      ],
    });
    expect(answer(`Two choices are yours:\n${block}Then more.\n`)).toEqual([
      "Two choices are yours:\nScope: Which one?\n  1. A (recommended): first\n  2. B: second\nThen more.",
    ]);
  });

  it("keeps a proposal as a Proposal line and fields, and each kind of card as a Card line", () => {
    const proposal = fence("dipo-proposal", {
      kind: "drop",
      draft: "DRAFT-1",
      why: "no longer needed",
    });
    const [plain = ""] = answer(proposal);
    expect(plain.split("\n")[0]).toBe("Proposal: drop DRAFT-1");
    expect(plain).not.toContain("edit the fields");
    const cards = [
      [{ kind: "steer", story: "DIPO-1", text: "go on" }, "Card: steer DIPO-1\ngo on\ngo on"],
      [
        { kind: "answer", question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P01", text: "yes" },
        "Card: answer qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P01\nyes\nyes",
      ],
      [{ kind: "resume", story: "DIPO-2" }, "Card: resume DIPO-2\nresumes the story with no note"],
      [
        { kind: "command", line: "dipo status", effect: "shows it" },
        "Card: command\nshows it\ndipo status",
      ],
    ] as const;
    for (const [card, expected] of cards)
      expect(answer(fence("dipo-card", card))).toEqual([expected]);
    const [ready = ""] = answer(
      fence("dipo-card", { kind: "ready", stories: ["DIPO-3", "DIPO-4"] }),
    );
    expect(ready.split("\n")[0]).toBe("Card: ready");
    expect(ready.endsWith("DIPO-3 DIPO-4")).toBe(true);
  });

  it("leaves out a block that does not parse and one still open; visibleLines still hides them", () => {
    expect(answer("a\n```dipo-card\nnot json\n```\nb\n")).toEqual(["a\nb"]);
    expect(answer('a\n```dipo-questions\n{"questions":')).toEqual(["a"]);
    expect(visibleLines("a\n```dipo-card\n{}\n```\nb\n")).toEqual(["a", "b"]);
  });
});
