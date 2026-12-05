// The one-line summaries of a tool call for the chat's tool lines (DIPO-545, chat-cli): built by
// code from the tool's name and its result text, never by a model, and never holding more of the
// result than a count or a short first line. The result text itself is not kept.

import { oneLineInput } from "../../ingest/output";

import { DIPO_MCP_PREFIX } from "./tools";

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

/** True for a tool of dipo's own MCP server (0025). */
export const isDipoTool = (tool: string): boolean => tool.startsWith(DIPO_MCP_PREFIX);

/**
 * The input of a call of dipo's tools as the chat shows it: `story: "DIPO-12"`, its string fields
 * in order; undefined when it has none. Cut by `oneLineInput` where it is shown.
 */
export function dipoToolInput(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const fields = Object.entries(input).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return fields.length === 0
    ? undefined
    : fields.map(([key, value]) => `${key}: "${value}"`).join(", ");
}

/** The size of a result of dipo's tools: its lines and its characters, never its text. */
export const dipoResultSize = (text: string): string =>
  `Received ${plural(lineCount(text), "line")}, ${plural(text.length, "character")}`;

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
  if (isDipoTool(tool)) return dipoResultSize(text);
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
