// The links in an answer (DIPO-529, 0024; spec.md, Focus), pure: story ids, PR numbers and
// `path:line` are links; `tab` in the conversation moves between the ones of the latest answer,
// which then show in acc (the one `tab` is on underlined), and Enter opens one at its level. An
// answer at rest keeps its words as the mocks draw them.

import type { Span } from "./spans";

export interface Link {
  readonly kind: "story" | "pr" | "path";
  /** As the answer writes it: `DIPO-116`, `#698`, `packages/tui/src/app.tsx:42`. */
  readonly text: string;
}

/** A path with a line, a story id, or a PR number, in that order of preference. */
const LINK = /[\w./-]+\.[A-Za-z0-9]+:\d+\b|\b[A-Z][A-Z0-9]+-\d+\b|(?<![\w&])#\d+\b/g;

function kindOf(text: string): Link["kind"] {
  if (text.startsWith("#")) return "pr";
  return text.includes(":") ? "path" : "story";
}

/**
 * The spans of a row with its links painted while `focus`, the number of the link `tab` is on
 * (counted over the answer, in reading order), is not null: acc, and underlined for that one.
 * `found` collects the links of the row either way, so the rows of an answer number them in
 * step. Dim text (code blocks) is left as written.
 */
export function linkSpans(spans: readonly Span[], found: Link[], focus: number | null): Span[] {
  return spans.flatMap((span): Span[] => {
    if (span.role === "dim") return [span];
    const out: Span[] = [];
    let at = 0;
    for (const match of span.text.matchAll(LINK)) {
      const text = match[0];
      if (match.index > at) out.push({ ...span, text: span.text.slice(at, match.index) });
      const own = focus === found.length;
      found.push({ kind: kindOf(text), text });
      out.push(
        focus === null
          ? { ...span, text }
          : { ...span, text, role: "acc", ...(own ? { underline: true } : {}) },
      );
      at = match.index + text.length;
    }
    if (at === 0) return [span];
    if (at < span.text.length) out.push({ ...span, text: span.text.slice(at) });
    return out;
  });
}
