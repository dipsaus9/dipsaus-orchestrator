// The drafts and ideas as the chat's `drafts` tool reads them (0025, DIPO-587): each draft of the
// backlog with the thread that filed it and the entry of that thread's record, each idea with its
// audit result. Derived from the office's rows whenever it is read; it selects only the fields it
// lists. Text in it comes from the maintainer, workers and the audit: a reader quotes it as data.

import { ideaOriginWords, type IdeaView } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { draftOrigins, ideaViews, ideasByPrefix } from "../records/ideas";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 240);

interface DraftRow {
  story_id: string;
  title: string;
  status: string;
}

interface PlaceRow {
  session_id: string;
  seq: number;
  how: string;
  at: number;
  thread: string | null;
}

/** Where a draft was filed: the thread, by its title, and the entry of its record; null if unknown. */
function placeOf(office: OfficeHandle, story: string): string | null {
  const place = office.get<PlaceRow>(
    `select p.session_id, p.seq, p.text as how, p.at,
            (select g.text from planning_records g
              where g.office_id = p.office_id and g.session_id = p.session_id and g.kind = 'goal'
              order by g.seq limit 1) as thread
       from planning_records p
      where p.office_id = $office_id and p.kind = 'story' and p.subject = $story
      order by p.at desc, p.seq desc limit 1`,
    { story },
  );
  return place === null
    ? null
    : `${place.how} in thread ${place.session_id} (${oneLine(place.thread ?? "no title")}), entry ${place.seq}, ${new Date(place.at).toISOString()}`;
}

const draftsOf = (office: OfficeHandle): DraftRow[] =>
  office.all<DraftRow>(
    `select s.story_id as story_id, m.title as title, m.status as status
       from stories s
       join backlog_mirror m on m.office_id = s.office_id and m.key = s.key
      where s.office_id = $office_id and s.removed_at is null and m.kind = 'draft'
      order by s.story_id`,
  );

function ideaLine(idea: IdeaView): string {
  const audit =
    idea.state === "held"
      ? `held for its audit, ${idea.attempts} ${idea.attempts === 1 ? "attempt" : "attempts"}${idea.lastProblem === undefined ? "" : `, last problem: ${oneLine(idea.lastProblem)}`}`
      : idea.state === "passed"
        ? `passed the audit${idea.decidedAt === undefined ? "" : ` at ${idea.decidedAt}`}; ${idea.answer === undefined ? "waits for the maintainer" : `${idea.answer}${idea.draft === undefined ? "" : ` as ${idea.draft}`}`}`
        : `rejected by ${idea.decidedBy ?? "code"}: ${oneLine(idea.reason ?? "no reason kept")}`;
  return `- idea ${idea.id.slice(0, 12)} (${ideaOriginWords(idea.origin)}${idea.story === undefined ? "" : `, of ${idea.story}`}): ${oneLine(idea.title)}; ${audit}`;
}

export interface DraftFacts {
  /** True while the office has neither a draft nor an idea of that id; only when `item` is given. */
  readonly missing: boolean;
  readonly lines: readonly string[];
}

/** The drafts and the ideas, or the one an `item` names (a draft id, or the start of an idea id). */
export function draftFacts(
  office: OfficeHandle,
  item: string | undefined,
  max: number,
): DraftFacts {
  const origins = draftOrigins(office);
  const draftLine = (draft: DraftRow): string => {
    const origin = origins.get(draft.story_id.toUpperCase());
    const place = placeOf(office, draft.story_id);
    return `- ${draft.story_id}: ${oneLine(draft.title)} (${draft.status}); ${place === null ? "no thread filed it" : `filed ${place}`}${origin === undefined ? "" : `; from ${ideaOriginWords(origin.origin)} "${oneLine(origin.title)}"`}`;
  };
  const cut = (lines: readonly string[]): string[] => [
    ...lines.slice(0, max),
    ...(lines.length > max ? [`[cut: ${lines.length - max} more]`] : []),
  ];
  if (item !== undefined) {
    const draft = draftsOf(office).find((row) => row.story_id.toUpperCase() === item.toUpperCase());
    if (draft !== undefined) return { missing: false, lines: [draftLine(draft)] };
    const ideas = /^[0-9a-f]{4,64}$/i.test(item) ? ideasByPrefix(office, item) : [];
    if (ideas.length === 0) return { missing: true, lines: [] };
    return { missing: false, lines: ideas.map(ideaLine) };
  }
  const drafts = draftsOf(office);
  const ideas = ideaViews(office);
  return {
    missing: false,
    lines: [
      `drafts (${drafts.length}):`,
      ...(drafts.length === 0 ? ["none"] : cut(drafts.map(draftLine))),
      `ideas (${ideas.length}):`,
      ...(ideas.length === 0 ? ["none"] : cut(ideas.map(ideaLine))),
    ],
  };
}
