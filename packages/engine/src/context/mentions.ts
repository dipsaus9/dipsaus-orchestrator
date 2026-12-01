// The files a chat message names with `@` (DIPO-548, chat-cli). Each path is read from the base copy
// the chat reads, and its text goes with the message within the `inputs` budget (0014): the first
// files take the room, the rest are listed by path with why they are not read. A secret path is
// never read (secrets.ts), not even to say what it holds; a binary file is not read either.

import { isSecretPath } from "./secrets";
import { INPUT_FILE_MAX } from "./size";
import { truncateHead } from "./truncate";
import type { Workspace } from "./types";

const decoder = new TextDecoder("utf-8");

/**
 * The text the `@` paths of a message add to it, at most `budget` characters of file text in all.
 * `ws` is null when the office has no base copy to read: every path is then listed as not read.
 */
export async function mentionedFiles(
  ws: Workspace | null,
  paths: readonly string[],
  budget: number,
): Promise<string> {
  if (paths.length === 0) return "";
  const blocks: string[] = [];
  let used = 0;
  for (const path of paths) {
    if (ws === null) {
      blocks.push(`@${path}: not read, the office has no base copy`);
      continue;
    }
    if (isSecretPath(path)) {
      blocks.push(`@${path}: a secret file, not read`);
      continue;
    }
    const bytes = await ws.readFile(path);
    if (bytes === undefined) {
      blocks.push(`@${path}: not in the base copy`);
      continue;
    }
    if (!(bytes instanceof Uint8Array)) {
      blocks.push(`@${path}: not read (${bytes.refused})`);
      continue;
    }
    if (bytes.includes(0)) {
      blocks.push(`@${path}: a binary file, not read`);
      continue;
    }
    const room = Math.min(INPUT_FILE_MAX, budget - used);
    const cut = truncateHead(decoder.decode(bytes).replaceAll("\r\n", "\n"), room, path);
    if (room <= 0 || (cut.truncated && (cut.shown === 0 || cut.text.length > room))) {
      blocks.push(`@${path}: no room left in the message, not read`);
      continue;
    }
    used += cut.text.length;
    blocks.push(`@${path}\n${cut.text}`);
  }
  return `[dipo] The files the maintainer mentioned with @, from the base copy:\n\n${blocks.join("\n\n")}`;
}
