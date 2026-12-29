// `dipo story <id> [--office <id>] [--json]` and `dipo why <id> [--office <id>] [--json]` (0030):
// the story page (`story.page`) and the story's one diagnosis (`story.why`). With `--json` each
// prints the read's result as it is, one object, which the Mac app reads
// (docs/design/dipo-v3/cli-json.md); a failure is then one object with an `error` key on stdout,
// and the message stays on stderr too (`app-json.ts`). Without `--json` each prints a short readable page. Every
// value comes from the engine; this file only lays it out. Read only: neither command starts the
// daemon (`running`), so `DIPO_NO_DAEMON_START` holds for them without a check of its own.

import {
  type AppAction,
  type Diagnosis,
  type StoryPage,
  type StoryRefValue,
  storyPage,
  storyWhy,
} from "@dipsaus-orchestrator/contract";
import { storyRef } from "@dipsaus-orchestrator/client";

import { asJson } from "./app-json";
import { engineFailure, usage } from "./daemon-commands";
import { type OfficeCommandDeps, parseOptions, withOffice } from "./office-commands";

interface Parsed {
  readonly story: StoryRefValue;
  readonly json: boolean;
  readonly rest: string[];
}

function parseStoryArgs(
  name: string,
  args: readonly string[],
  deps: OfficeCommandDeps,
): Parsed | number {
  let story: StoryRefValue | null = null;
  let json = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--json") json = true;
    else if (arg === "--office") {
      rest.push(arg, ...(i + 1 < args.length ? [args[i + 1] ?? ""] : []));
      i += 1;
    } else if (!arg.startsWith("-") && story === null) {
      story = storyRef(arg);
      if (story === null) return usage(deps, `${name}: ${JSON.stringify(arg)} is not a story id`);
    } else rest.push(arg);
  }
  if (story === null) return usage(deps, `${name} needs one story id, such as DIPO-12`);
  return { story, json, rest };
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;
const count = (n: number): string => n.toLocaleString("en-US");
const of = (used: number, cap: number | null): string =>
  cap === null ? `${used}` : `${used} of ${cap}`;
const TIMELINE_MARKS: Readonly<Record<string, string>> = {
  done: "✓",
  now: "▸",
  todo: "·",
  failed: "✗",
};

/** Pure: how an action is typed at a terminal. */
export function actionLine(action: AppAction): string {
  const argv = action.argv.map((arg) => (/^[\w./:@%+-]+$/.test(arg) ? arg : JSON.stringify(arg)));
  const text =
    action.text === null
      ? ""
      : "flag" in action.text
        ? ` ${action.text.flag} "<text>"`
        : ` "<text>"`;
  const choice =
    action.choice === undefined
      ? ""
      : ` ${action.choice.flag} <${action.choice.options.map((option) => option.value).join("|")}>`;
  return `${action.key}  ${action.label}: dipo ${argv.join(" ")}${choice}${text}`;
}

/** Pure: the diagnosis as plain lines. */
export function formatDiagnosis(diagnosis: Diagnosis): string[] {
  return [
    `${diagnosis.state.toUpperCase()}  ${diagnosis.story} · ${diagnosis.cause}`,
    `rule     ${diagnosis.rule}`,
    ...diagnosis.checked.map((line, i) => `${i === 0 ? "checked " : "        "} ${line}`),
    ...(diagnosis.pattern === null
      ? []
      : [`pattern  ${diagnosis.pattern.name}: ${diagnosis.pattern.text}`]),
    ...diagnosis.tried.map((line, i) => `${i === 0 ? "tried   " : "        "} ${line}`),
    ...(diagnosis.recommended === null
      ? []
      : [`advice   ${diagnosis.recommended.key} (rule: ${diagnosis.recommended.rule})`]),
    ...diagnosis.actions.map(
      (action, i) => `${i === 0 ? "do      " : "        "} ${actionLine(action)}`,
    ),
  ];
}

/** Pure: the page as plain lines. */
export function formatStoryPage(page: StoryPage): string[] {
  const head = [
    page.tier === null ? null : `tier ${page.tier}`,
    page.milestone,
    page.role === null ? null : `role ${page.role}`,
    page.lifecycle,
  ].filter((part): part is string => part !== null);
  const lines = [
    `${page.story}  ${page.title}  ${head.join(" · ")}`,
    `now      ${page.now.text}`,
    `timeline ${page.timeline.map((step) => `${step.step} ${TIMELINE_MARKS[step.state] ?? step.state}`).join(" · ")}`,
  ];
  if (page.storyLine !== null) lines.push(`story    ${page.storyLine}`);
  page.criteria.forEach((criterion, i) =>
    lines.push(
      `${i === 0 ? "criteria" : "        "} ${criterion.n}  ${criterion.text ?? "(text not read)"}  [${criterion.proof.text}]`,
    ),
  );
  if (page.rounds !== null) {
    const r = page.rounds;
    const sources = Object.entries(r.fixRounds.sources)
      .filter(([, n]) => n > 0)
      .map(([source, n]) => `${source} ${n}`);
    lines.push(
      `rounds   loops ${of(r.loops.used, r.loops.cap)} · review ${of(r.reviewRounds.used, r.reviewRounds.cap)} (${r.reviewRounds.failed} failed${r.reviewRounds.note === null ? "" : `; ${r.reviewRounds.note}`}) · fix rounds ${r.fixRounds.count}${sources.length === 0 ? "" : ` (${sources.join(", ")})`} · CI ${of(r.ciAttempts.used, r.ciAttempts.cap)}${r.ciAttempts.note === null ? "" : ` (${r.ciAttempts.note})`}`,
      `budget   ${percent(r.budget.share)} · ${count(r.budget.tokens)} of ${count(r.budget.tokenLimit)} tokens · ${of(r.budget.minutes, r.budget.minuteCap)} minutes · ${of(r.budget.turns, r.budget.turnCap)} turns`,
    );
  }
  page.steers.forEach((steer, i) =>
    lines.push(`${i === 0 ? "steers  " : "        "} ${steer.state ?? "failed"}: ${steer.text}`),
  );
  page.history
    .slice(-5)
    .forEach((event, i) =>
      lines.push(
        `${i === 0 ? "history " : "        "} ${new Date(event.at).toISOString().slice(0, 16)} ${event.actor}: ${event.text.split("\n")[0]}`,
      ),
    );
  page.cost.forEach((cost, i) =>
    lines.push(
      `${i === 0 ? "cost    " : "        "} ${cost.role} ${cost.usd === null ? "cost unknown" : `$${cost.usd.toFixed(2)}`} · ${count(cost.tokens)} tokens`,
    ),
  );
  if (page.pr !== null) lines.push(`pr       #${page.pr.number} ${page.pr.state} ${page.pr.url}`);
  if (page.diagnosis !== null) lines.push("", ...formatDiagnosis(page.diagnosis));
  else
    page.actions.forEach((action, i) =>
      lines.push(`${i === 0 ? "do      " : "        "} ${actionLine(action)}`),
    );
  return lines;
}

async function readCommand(
  name: "story" | "why",
  args: readonly string[],
  deps: OfficeCommandDeps,
): Promise<number> {
  return asJson(args.includes("--json"), deps, async (out) => {
    const parsed = parseStoryArgs(name, args, out);
    if (typeof parsed === "number") return parsed;
    const options = parseOptions(parsed.rest, false);
    if (typeof options === "string") return usage(out, `${name}: ${options}`);
    return withOffice(
      out,
      options.office,
      async (session, office) => {
        if (name === "story") {
          const outcome = await session.read(storyPage, { office, story: parsed.story });
          if (!outcome.ok) {
            return outcome.error.code === "office.unknown"
              ? "unknown"
              : engineFailure(out, outcome.error);
          }
          if (parsed.json) out.writeLine(JSON.stringify(outcome.result));
          else for (const line of formatStoryPage(outcome.result)) out.writeLine(line);
          return 0;
        }
        const outcome = await session.read(storyWhy, { office, story: parsed.story });
        if (!outcome.ok) {
          return outcome.error.code === "office.unknown"
            ? "unknown"
            : engineFailure(out, outcome.error);
        }
        if (parsed.json) out.writeLine(JSON.stringify(outcome.result));
        else for (const line of formatDiagnosis(outcome.result)) out.writeLine(line);
        return 0;
      },
      undefined,
      undefined,
      "running",
      false,
    );
  });
}

export const storyCommand = (args: readonly string[], deps: OfficeCommandDeps): Promise<number> =>
  readCommand("story", args, deps);

export const whyCommand = (args: readonly string[], deps: OfficeCommandDeps): Promise<number> =>
  readCommand("why", args, deps);
