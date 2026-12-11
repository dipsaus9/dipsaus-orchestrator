// The digest behind the chat's `why` tool (0025, DIPO-587): why a story does not run, in one call.
// Code builds it from the reads the rooms use, in the Desk's order, one line per cause with its
// source and as of when. The verdict's reason is the Desk's own (its items, from `sources.desk`), so
// the chat and the room cannot disagree. A cause that does not apply is not printed; a read that
// fails prints `unknown: <read> failed` and is never guessed; the digest holds no advice and at
// most `WHY_LINES_MAX` lines. Text in it comes from stories, runs and the maintainer: a reader
// quotes it as data.

import type {
  BackgroundItem,
  DeskItem,
  OfficeSummary,
  StoryKey,
  StoryView,
} from "@dipsaus-orchestrator/contract";

import { overlappingPaths } from "../box/collisions";
import type { OfficeHandle } from "../db/office";
import { backlogCheckBlocked, type LiveJournalEntry, openPrs } from "../records/backlog-pr-reads";
import { resolveStoryRef } from "../records/story-keys";
import { storyFilesOf } from "../records/verify-records";
import { failureLine } from "./backlog-prs";
import { latestRunOf } from "./run-record";
import { activeStoryViews } from "./story";
import { activeWorkViews } from "./work";

/** The most lines a digest has (0025). */
export const WHY_LINES_MAX = 40;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 300);

/** What the digest reads besides the office's rows; a read that is absent or throws shows as unknown. */
export interface WhySources {
  readonly now: number;
  readonly desk?: () => readonly DeskItem[];
  readonly summary?: () => OfficeSummary | undefined;
  readonly background?: () => readonly BackgroundItem[] | undefined;
  /** The lane's journal entries that wait or failed, of a story's key; read only inside `backlog/` (0010). */
  readonly journal?: (key: StoryKey) => readonly LiveJournalEntry[];
  /** What a confirmed fix of the chat waits for or why it did not start, of a story's key (0026). */
  readonly fixStart?: (key: StoryKey) => string | undefined;
  /** The open questions of a run, from the questions store (a layer above the views). */
  readonly questions?: (run: string) => readonly { text: string; askedAt: number }[];
}

/** The digest of `story`: its lines, or null when the office has no such story. */
export interface Why {
  readonly story: string;
  readonly lines: readonly string[];
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** Pure: one cause as a line with its source and as of when. */
const cause = (name: string, text: string, source: string, at: number): string =>
  `${name}: ${text} (source: ${source}; as of ${iso(at)})`;

/** What each cause reads: the story, its key, the sources, and the Desk's items or that they failed. */
interface Reads {
  readonly office: OfficeHandle;
  readonly key: StoryKey;
  readonly view: StoryView;
  readonly sources: WhySources;
  /** The Desk's items, or null when the read failed. */
  readonly desk: readonly DeskItem[] | null;
}

type Cause = (reads: Reads) => string[];

/** 1. The verdict: state and column, with the Desk's reason for the story. */
const verdict: Cause = ({ view, desk, sources }) => {
  const head = `${view.lifecycle}${view.tier === undefined ? "" : `, tier ${view.tier}`}, column ${view.column}`;
  if (desk === null) return [`verdict: ${head}`, "unknown: the desk failed"];
  const items = desk.filter(
    (item) => item.story === view.story || item.blocks.includes(view.story),
  );
  if (items.length === 0) {
    const park =
      view.parked === undefined
        ? ""
        : `; parked: ${view.parked.reason}: ${oneLine(view.parked.detail)}`;
    return [
      cause(
        "verdict",
        `${head}${park}; the Desk shows nothing for it`,
        "the story and the desk",
        sources.now,
      ),
    ];
  }
  return items.map((item) =>
    cause(
      "verdict",
      `${head}; Desk reason (${item.kind}${item.story === view.story ? "" : `, on ${item.story ?? "the office"}, blocks this story`}): ${oneLine(item.detail)}`,
      "the story and the desk",
      sources.now,
    ),
  );
};

interface GateRow {
  kind: string;
  decision: string;
  rule_results: string;
  content_hash: string | null;
  decided_at: number;
  current: string | null;
}

/** 2. The Ready gate's last result with its messages and the hash it was for. */
const readyGate: Cause = ({ office, key, view, sources }) => {
  if (view.lifecycle !== "Draft" && view.lifecycle !== "Refined") return [];
  const row = office.get<GateRow>(
    `select g.kind, d.decision, d.rule_results, d.content_hash, d.decided_at,
            (select m.gate_hash from backlog_mirror m
              where m.office_id = d.office_id and m.key = $key) as current
       from gate_decisions d
       join gates g on g.office_id = d.office_id and g.gate_id = d.gate_id
      where d.office_id = $office_id and g.key = $key and g.kind in ('ready', 'pickup')
      order by d.decided_at desc, d.rowid desc limit 1`,
    { key },
  );
  if (row === null)
    return [cause("Ready gate", "no decision yet", "the gate's decisions", sources.now)];
  const results = JSON.parse(row.rule_results) as {
    rule: string;
    passed: boolean;
    messages?: string[];
  }[];
  const failed = results
    .filter((result) => !result.passed)
    .flatMap((result) =>
      (result.messages ?? [""]).map((message) => `${result.rule}: ${oneLine(message)}`),
    );
  const changed =
    row.content_hash !== null && row.current !== null && row.current !== row.content_hash
      ? "; the story changed since"
      : "";
  return [
    cause(
      "Ready gate",
      `${row.decision === "approved" ? "passed" : `failed: ${failed.join("; ")}`} for hash ${(row.content_hash ?? "none").slice(0, 12)}${changed}`,
      `the gate decision (${row.kind})`,
      row.decided_at,
    ),
  ];
};

/** 3. The chain: each dependency and its state, and the first one not Done. */
const chain: Cause = ({ office, key, sources }) => {
  const stored = office.get<{ waiting_on: string | null }>(
    "select waiting_on from backlog_mirror where office_id = $office_id and key = $key",
    { key },
  )?.waiting_on;
  const waiting = stored === undefined || stored === null ? [] : (JSON.parse(stored) as string[]);
  if (waiting.length === 0) return [];
  const views = activeStoryViews(office);
  const stateOf = (id: string): string =>
    views.find((candidate) => candidate.story === id)?.lifecycle ?? "not in the office";
  const first = waiting.find((id) => stateOf(id) !== "Done");
  return [
    cause(
      "chain",
      `waits on ${waiting.map((id) => `${id} (${stateOf(id)})`).join(", ")}${first === undefined ? "" : `; the first not Done is ${first}`}`,
      "the backlog mirror",
      sources.now,
    ),
  ];
};

/** 4a. The blocks a failed structural check left: a merged PR's, and an open PR's that touches the story. */
const prBlocks: Cause = ({ office, key, sources }) => {
  const block = backlogCheckBlocked(office, key);
  const open = openPrs(office).filter((pr) => pr.check === "failed" && pr.touched.includes(key));
  return [
    ...(block === null
      ? []
      : [
          cause(
            "backlog PR block",
            `blocked by ${block.prs.map((pr) => `PR #${pr}`).join(", ")}: ${block.failures.map(failureLine).join("; ") || "no failure recorded"}`,
            "the structural check's record",
            sources.now,
          ),
        ]),
    ...open.map((pr) =>
      cause(
        "backlog PR check",
        `open PR #${pr.number} fails its check: ${pr.failures.map(failureLine).join("; ") || "no failure recorded"}`,
        "the structural check's record",
        pr.checkedAt ?? sources.now,
      ),
    ),
  ];
};

/** 4b. The lane journal entries that name the story and wait or failed. */
const laneJournal: Cause = ({ key, sources }) => {
  if (sources.journal === undefined) throw new Error("no journal");
  return sources
    .journal(key)
    .map((entry) =>
      cause(
        "lane journal",
        `op ${entry.opId} ${entry.kind} is ${entry.state}${entry.prRef === null ? "" : ` on ${entry.prRef}`}${entry.notice === null ? "" : `: ${oneLine(entry.notice)}`}`,
        "the backlog journal",
        entry.updatedAt,
      ),
    );
};

/** 5. The claims: a running story that holds a path this one needs. */
const claims: Cause = ({ office, key, view, sources }) => {
  if (view.work !== undefined || view.lifecycle === "Done") return [];
  const mine = storyFilesOf(office, key);
  if (mine.length === 0) return [];
  return activeWorkViews(office)
    .filter((work) => work.work.story !== view.story)
    .flatMap((work) => {
      const shared = overlappingPaths(mine, storyFilesOf(office, work.work.key));
      if (shared.length === 0) return [];
      const more = shared.length > 5 ? ` and ${shared.length - 5} more` : "";
      return [
        cause(
          "claims",
          `${work.work.story} runs and holds ${shared.slice(0, 5).join(", ")}${more}`,
          "the files the runs recorded",
          sources.now,
        ),
      ];
    });
};

/** 6. The run slots, and whether next up waits for the maintainer's confirm. */
const slots: Cause = ({ desk, view, sources }) => {
  const nextUp = desk?.find((item) => item.kind === "NEXT UP" && item.story === view.story);
  if (view.lifecycle !== "Ready" && nextUp === undefined) return [];
  const summary = sources.summary?.();
  if (summary === undefined) throw new Error("no summary");
  return [
    cause(
      "run slots",
      `${summary.running} used${summary.slots === undefined ? "" : ` of ${summary.slots}`}`,
      "the office's summary",
      sources.now,
    ),
    ...(desk === null
      ? ["unknown: next up failed"]
      : nextUp === undefined
        ? []
        : [
            cause(
              "next up",
              `offered and waits for the maintainer's confirm: ${oneLine(nextUp.detail)}`,
              "the desk",
              sources.now,
            ),
          ]),
  ];
};

/** 6b. A chat fix that waits for a slot, was refused or was cancelled (0026). */
const fixStart: Cause = ({ key, sources }) => {
  const text = sources.fixStart?.(key);
  return text === undefined
    ? []
    : [cause("fix start", oneLine(text), "the fix's start record", sources.now)];
};

/** 7. The run: phase, health, budget, loops, review rounds, the open question, an unclaimed host. */
const runCause: Cause = ({ office, key, sources }) => {
  const work = activeWorkViews(office).find((candidate) => candidate.work.key === key);
  const run = work?.work.run ?? latestRunOf(office, key);
  if (run === null || run === undefined) return [];
  const out: string[] = [];
  if (work === undefined) {
    const ended = office.get<{ end_kind: string | null; ended_at: number | null }>(
      "select end_kind, ended_at from runs where office_id = $office_id and run_id = $run",
      { run },
    );
    if (ended === null || ended.ended_at === null) return [];
    out.push(
      cause(
        "run",
        `${run} ended: ${ended.end_kind ?? "no end kind"}`,
        "the run's rows",
        ended.ended_at,
      ),
    );
  } else {
    const { progress, usage } = work;
    const failed =
      progress.reviewRoundsFailed === undefined ? "" : `, ${progress.reviewRoundsFailed} failed`;
    out.push(
      cause(
        "run",
        `${run} phase ${work.phase}, health ${work.health}; budget ${usage.budget.used} of ${usage.budget.limit} ${usage.budget.unit}; loop ${progress.loop} of ${progress.loopCap}; review round ${progress.reviewRound}${failed}`,
        "the run's rows",
        sources.now,
      ),
    );
  }
  for (const question of sources.questions?.(run) ?? []) {
    out.push(
      cause("open question", oneLine(question.text), "the run's questions", question.askedAt),
    );
  }
  for (const host of office.all<{ agent_id: string; started_at: number }>(
    `select agent_id, started_at from worker_hosts
      where office_id = $office_id and run_id = $run and pending = 1`,
    { run },
  )) {
    out.push(
      cause("host", `agent ${host.agent_id} was never claimed`, "the run's hosts", host.started_at),
    );
  }
  return out;
};

/** 8. The story PR's checks as stored on the background board, the failing one first. */
const storyPr: Cause = ({ view, sources }) => {
  if (view.pr?.state !== "open") return [];
  const number = view.pr.number;
  const item = sources.background?.()?.find((candidate) => candidate.ref === `PR #${number}`);
  if (item === undefined) {
    return [
      cause(
        "story PR",
        `#${number} open; its checks are not stored`,
        "the background board",
        sources.now,
      ),
    ];
  }
  const checks = [...(item.detail?.checks ?? [])].toSorted(
    (a, b) => Number(b.state === "failed") - Number(a.state === "failed"),
  );
  const named =
    checks.length === 0 ? "" : `; checks: ${checks.map((c) => `${c.name} ${c.state}`).join(", ")}`;
  return [
    cause(
      "story PR",
      `#${number} ${item.state}${item.ci === undefined ? "" : `, CI ${item.ci}`}${named}`,
      "the background board",
      Date.parse(item.since),
    ),
  ];
};

/** The causes in the Desk's order, each with the name of its read. */
const CAUSES: readonly (readonly [string, Cause])[] = [
  ["the verdict", verdict],
  ["the Ready gate", readyGate],
  ["the chain", chain],
  ["the backlog PR blocks", prBlocks],
  ["the lane journal", laneJournal],
  ["the claims", claims],
  ["the run slots", slots],
  ["the fix start", fixStart],
  ["the run", runCause],
  ["the story PR's checks", storyPr],
];

/** The digest of `story`, or null when the office has no such story. */
export function whyOf(office: OfficeHandle, story: string, sources: WhySources): Why | null {
  const resolved = resolveStoryRef(office, story);
  if (!resolved.ok) return null;
  const { key } = resolved;
  let view: StoryView | undefined;
  try {
    view = activeStoryViews(office).find((candidate) => candidate.key === key);
  } catch {
    view = undefined;
  }
  if (view === undefined) {
    return { story: resolved.story, lines: ["unknown: the story's state failed"] };
  }
  let desk: readonly DeskItem[] | null = null;
  try {
    desk = sources.desk?.() ?? null;
  } catch {
    desk = null;
  }
  const reads: Reads = { office, key, view, sources, desk };
  const lines = CAUSES.flatMap(([name, build]) => {
    try {
      return build(reads);
    } catch {
      return [`unknown: ${name} failed`];
    }
  });
  const kept =
    lines.length > WHY_LINES_MAX
      ? [
          ...lines.slice(0, WHY_LINES_MAX - 1),
          `[cut: ${lines.length - (WHY_LINES_MAX - 1)} more lines]`,
        ]
      : lines;
  return { story: resolved.story, lines: kept };
}
