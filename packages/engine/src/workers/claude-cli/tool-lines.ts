// The one-line summaries of a tool call for the chat's tool lines (DIPO-545, chat-cli): built by
// code from the tool's name and its result text, never by a model, and never holding more of the
// result than a count or a short first line. The result text itself is not kept.

import { oneLineInput } from "../../ingest/output";

/** At most this many characters of a failed call's first line. */
export const TOOL_ERROR_MAX_CHARS = 100;

/** The lines of `text`, not counting the one a trailing newline ends. */
function lineCount(text: string): number {
  if (text === "") return 0;
  const lines = text.split("\n");
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * The call's input as the chat shows it in brackets: its path, or what the search looks for, or
 * the URL, scrubbed and cut by `oneLineInput`. A shell command is never shown.
 */
export function shownInput(
  tool: string,
  path: string | undefined,
  input: string | undefined,
): string | undefined {
  if (tool === "Bash") return undefined;
  const text = path ?? input;
  return text === undefined ? undefined : oneLineInput(text);
}

/**
 * The summary of a finished call: `Read 92 lines`, `Found 4 files`, `Found 7 lines` (a search that
 * lists lines), `Fetched`, `Did 1 search`; a failed call says its first line, cut. Any other tool
 * says how many lines it returned.
 */
export function toolSummary(tool: string, text: string, ok: boolean): string {
  if (!ok) {
    const first = text.split("\n").find((line) => line.trim() !== "") ?? "";
    const line = oneLineInput(first);
    return Array.from(line).length > TOOL_ERROR_MAX_CHARS
      ? `${Array.from(line).slice(0, TOOL_ERROR_MAX_CHARS).join("").trimEnd()}…`
      : line === ""
        ? "Failed"
        : line;
  }
  switch (tool) {
    case "Read":
      return `Read ${plural(lineCount(text), "line")}`;
    case "Glob":
      return `Found ${plural(lineCount(text), "file")}`;
    case "Grep": {
      // The default `files_with_matches` mode starts with `Found N files`; other modes list lines.
      const counted = /^Found (\d+) files?\b/.exec(text);
      if (counted?.[1] !== undefined) return `Found ${plural(Number(counted[1]), "file")}`;
      return `Found ${plural(lineCount(text), "line")}`;
    }
    case "WebFetch":
      return "Fetched";
    case "WebSearch":
      return "Did 1 search";
    default:
      return `Received ${plural(lineCount(text), "line")}`;
  }
}
