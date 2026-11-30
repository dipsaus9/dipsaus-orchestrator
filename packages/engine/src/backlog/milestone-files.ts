// The milestones of a repository's Backlog.md folder (DIPO-532): `backlog/milestones/m-5 -
// m5-conversation.md` holds the id and title in its front matter and the description under
// `## Description`. `office.milestones` reads them to head each group of the Queue's plan.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { MilestoneDef } from "../overview/milestones";
import { milestoneNumber } from "../run/next-up";

import { BACKLOG_FOLDER } from "./runner";

/** The id, title and description of a milestone file; null when it has no id. */
export function parseMilestoneFile(text: string): MilestoneDef | null {
  const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const field = (name: string): string | undefined => {
    const found = new RegExp(`^${name}: *(.*)$`, "m").exec(head)?.[1]?.trim();
    return found === undefined ? undefined : found.replace(/^(["'])(.*)\1$/, "$2");
  };
  const id = field("id");
  if (id === undefined || id === "") return null;
  const body = /^## Description\n+([\s\S]*?)(?=\n## |(?![\s\S]))/m.exec(text)?.[1]?.trim() ?? "";
  return { id, title: field("title") ?? id, description: body.replace(/\s+/g, " ") };
}

/** The milestones of the backlog folder of `repository`, in the backlog's order (by number). */
export function readMilestoneDefs(repository: string): MilestoneDef[] {
  const dir = join(repository, BACKLOG_FOLDER, "milestones");
  let files: string[];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".md"));
  } catch {
    return [];
  }
  const defs = files.flatMap((file) => {
    const def = parseMilestoneFile(readFileSync(join(dir, file), "utf8"));
    return def === null ? [] : [def];
  });
  return defs.toSorted(
    (a, b) =>
      (milestoneNumber(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (milestoneNumber(b.id) ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
  );
}
