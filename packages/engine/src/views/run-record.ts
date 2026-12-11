// One run's record as the chat's `run` tool reads it (0025, DIPO-586): its steps, its agents and
// hosts with their exit records, the parts its box handed (by name and commit, never content), the
// files and verdicts of its story, its usage and its end. A host no daemon claimed shows with its
// launch deadline. Derived from the office's rows whenever it is read; it selects only the fields it
// lists, and no table that holds a credential (not `prompt_texts`, the grants or the env files).

import type { RunId, StoryKey } from "@dipsaus-orchestrator/contract";

import { originLines } from "./origin";
import type { OfficeHandle } from "../db/office";
import { runSteps, type StoredRunStep } from "../records/run-records";
import { resolveStoryRef } from "../records/story-keys";
import { storyFilesOf } from "../records/verify-records";
import { hostLaunchDeadline } from "../records/worker-hosts";

/** The most steps a run record lists; the newest stay. */
export const RUN_STEPS_MAX = 40;
const TEXT_MAX = 200;

const iso = (ms: number): string => new Date(ms).toISOString();
const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > TEXT_MAX ? `${flat.slice(0, TEXT_MAX)}...` : flat;
};

/** A run's record, or null when the office has no such run. `files` are the story's paths. */
export interface RunRecord {
  readonly run: string;
  readonly story: string | null;
  readonly lines: readonly string[];
  readonly files: readonly string[];
}

/** The id of the latest run of `story` in the office, or null. */
export function latestRunOf(office: OfficeHandle, story: string): string | null {
  const resolved = resolveStoryRef(office, story);
  if (!resolved.ok) return null;
  return (
    office.get<{ run_id: string }>(
      `select run_id from runs where office_id = $office_id and kind = 'story' and key = $key
        order by started_at desc, rowid desc limit 1`,
      { key: resolved.key },
    )?.run_id ?? null
  );
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

interface RunRow {
  run_id: string;
  kind: string;
  key: string | null;
  story_id: string | null;
  role: string;
  model: string;
  tier: string | null;
  branch: string | null;
  started_at: number;
  ended_at: number | null;
  end_kind: string | null;
  parked_ms: number;
  loop_cap: number;
  budget_unit: string;
  budget_limit: number;
}

interface AgentRow {
  agent_id: string;
  role: string;
  model: string;
  started_at: number;
  ended_at: number | null;
  end_reason: string | null;
  init_rejected: string | null;
}

interface HostRow {
  agent_id: string;
  started_at: number;
  ended_at: number | null;
  exit_code: number | null;
  exit_signal: string | null;
  mode: string;
  pending: number;
}

interface PromptPartRow {
  agent_id: string;
  part: string;
  bytes: number;
  est_tokens: number;
  nudges: number;
}

interface UsageRow {
  agent_id: string;
  role: string;
  model: string;
  input: number;
  output: number;
  cache_create: number;
  cache_read: number;
  turns: number;
  elapsed_ms: number;
  budget_used: number;
  budget_limit: number;
  budget_unit: string;
}

interface VerdictRow {
  round: number;
  verdict: string;
  commit_sha: string;
  decided_at: number;
}

const section = (title: string, lines: readonly string[]): string[] => [
  title,
  ...(lines.length === 0 ? ["none"] : lines),
];

function headLines(run: RunRow): string[] {
  return [
    `${run.kind} run ${run.run_id}${run.story_id === null ? "" : ` of ${run.story_id}`}: role ${run.role}, model ${run.model}${run.tier === null ? "" : `, tier ${run.tier}`}${run.branch === null ? "" : `, branch ${run.branch}`}`,
    `started ${iso(run.started_at)}; ${run.ended_at === null ? "not ended" : `ended ${iso(run.ended_at)}: ${run.end_kind ?? "no end kind"}`}; parked ${Math.round(run.parked_ms / 60_000)} minutes in all`,
    `caps: loops ${run.loop_cap}, budget ${run.budget_limit} ${run.budget_unit}`,
  ];
}

function stepLines(steps: readonly StoredRunStep[]): string[] {
  const left = steps.length - RUN_STEPS_MAX;
  return section(`steps (${steps.length}):`, [
    ...(left > 0 ? [`[cut: ${left} older steps]`] : []),
    ...steps
      .slice(Math.max(0, left))
      .map((step) => `- ${step.step} ${iso(step.at)} ${step.kind}: ${oneLine(step.value)}`),
  ]);
}

function agentLines(agents: readonly AgentRow[], hosts: readonly HostRow[]): string[] {
  return [
    ...section(
      `agents (${agents.length}):`,
      agents.map(
        (agent) =>
          `- ${agent.agent_id} role ${agent.role}, ${agent.model}, started ${iso(agent.started_at)}, ${agent.ended_at === null ? "running" : `ended ${iso(agent.ended_at)}${agent.end_reason === null ? "" : `: ${oneLine(agent.end_reason)}`}`}${agent.init_rejected === null ? "" : `; init rejected: ${oneLine(agent.init_rejected)}`}`,
      ),
    ),
    ...section(
      `hosts (${hosts.length}):`,
      hosts.map((host) =>
        host.pending === 1
          ? `- agent ${host.agent_id}: unclaimed, written ${iso(host.started_at)}, launch deadline ${iso(hostLaunchDeadline(host.started_at))}`
          : `- agent ${host.agent_id}: claimed, ${host.mode}, started ${iso(host.started_at)}, ${host.ended_at === null ? "running" : `exited ${iso(host.ended_at)} (${host.exit_signal === null ? `code ${host.exit_code ?? "unknown"}` : `signal ${host.exit_signal}`})`}`,
      ),
    ),
  ];
}

function partLines(
  parts: readonly StoredRunStep[],
  prompts: readonly PromptPartRow[],
  verdicts: readonly VerdictRow[],
): string[] {
  return [
    ...section(
      `box parts (${plural(parts.length, "part")} committed; names and sizes only, never content):`,
      [
        ...parts.map(
          (part) => `- part step ${part.step} ${iso(part.at)}: commit ${part.value.slice(0, 12)}`,
        ),
        ...prompts.map(
          (part) =>
            `- prompt part ${part.part} of ${part.agent_id}: ${part.bytes} bytes, about ${part.est_tokens} tokens${part.nudges === 0 ? "" : `, ${plural(part.nudges, "nudge")}`}`,
        ),
      ],
    ),
    ...section(
      `verdicts (${verdicts.length}):`,
      verdicts.map(
        (verdict) =>
          `- review round ${verdict.round}: ${verdict.verdict} at commit ${verdict.commit_sha.slice(0, 7)}, ${iso(verdict.decided_at)}`,
      ),
    ),
  ];
}

const count = (n: number): string => n.toLocaleString("en-US");

function usageLines(usage: readonly UsageRow[]): string[] {
  return section(
    `usage (${usage.length}):`,
    usage.map(
      (row) =>
        `- agent ${row.agent_id} (${row.role}, ${row.model}): ${count(row.input)} input, ${count(row.output)} output, ${count(row.cache_create)} cache written, ${count(row.cache_read)} cache read, ${plural(row.turns, "turn")}, ${Math.round(row.elapsed_ms / 1000)} s; budget ${row.budget_used} of ${row.budget_limit} ${row.budget_unit}`,
    ),
  );
}

/** The record of run `runId`, or null when the office has no such run. */
export function runRecord(office: OfficeHandle, runId: string): RunRecord | null {
  const run = office.get<RunRow>(
    `select run_id, kind, key, story_id, role, model, tier, branch, started_at, ended_at, end_kind,
            parked_ms, loop_cap, budget_unit, budget_limit
       from runs where office_id = $office_id and run_id = $run`,
    { run: runId },
  );
  if (run === null) return null;
  const steps = runSteps(office, runId as RunId);
  const agents = office.all<AgentRow>(
    `select agent_id, role, model, started_at, ended_at, end_reason, init_rejected
       from agents where office_id = $office_id and run_id = $run order by started_at, agent_id`,
    { run: runId },
  );
  const hosts = office.all<HostRow>(
    `select agent_id, started_at, ended_at, exit_code, exit_signal, mode, pending
       from worker_hosts where office_id = $office_id and run_id = $run order by started_at, agent_id`,
    { run: runId },
  );
  const prompts = office.all<PromptPartRow>(
    `select agent_id, part, bytes, est_tokens, nudges from prompt_parts
      where office_id = $office_id and run_id = $run order by agent_id, part`,
    { run: runId },
  );
  const usage = office.all<UsageRow>(
    `select agent_id, role, model, input, output, cache_create, cache_read, turns, elapsed_ms,
            budget_used, budget_limit, budget_unit
       from usage_totals where office_id = $office_id and run_id = $run order by agent_id`,
    { run: runId },
  );
  const verdicts = office.all<VerdictRow>(
    `select round, verdict, commit_sha, decided_at from review_verdicts
      where office_id = $office_id and run_id = $run order by round, decided_at`,
    { run: runId },
  );
  return {
    run: run.run_id,
    story: run.story_id,
    lines: [
      ...headLines(run),
      ...originLines(office, run.key),
      ...stepLines(steps),
      ...agentLines(agents, hosts),
      ...partLines(
        steps.filter((step) => step.kind === "part"),
        prompts,
        verdicts,
      ),
      ...usageLines(usage),
    ],
    files: run.key === null ? [] : storyFilesOf(office, run.key as StoryKey),
  };
}
