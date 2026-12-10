// The prompt templates (0014): logic-free Markdown with named slots (`{{criteria}}`).
// Code decides whether a section appears, fills its slots, applies budgets and orders it. A
// template never holds a conditional or a loop; `templateProblems` is the check the tests run
// over every template file.

import codeKind from "./contract/kind/code.md" with { type: "text" };
import designKind from "./contract/kind/design.md" with { type: "text" };
import docsKind from "./contract/kind/docs.md" with { type: "text" };
import auditBoxContract from "./contract/audit-box.md" with { type: "text" };
import filingReviewBoxContract from "./contract/filing-review-box.md" with { type: "text" };
import implementBoxContract from "./contract/implement-box.md" with { type: "text" };
import assistantBoxContract from "./contract/assistant-box.md" with { type: "text" };
import reviewBoxContract from "./contract/review-box.md" with { type: "text" };
import scanContract from "./contract/scan.md" with { type: "text" };
import ciFeedback from "./feedback/ci.md" with { type: "text" };
import reportFeedback from "./feedback/report.md" with { type: "text" };
import verifyFeedback from "./feedback/verify.md" with { type: "text" };
import auditorRole from "./roles/auditor.md" with { type: "text" };
import filingReviewerRole from "./roles/filing-reviewer.md" with { type: "text" };
import developerRole from "./roles/developer.md" with { type: "text" };
import assistantRole from "./roles/assistant.md" with { type: "text" };
import reviewerRole from "./roles/reviewer.md" with { type: "text" };
import scannerRole from "./roles/scanner.md" with { type: "text" };
import area from "./task/area.md" with { type: "text" };
import answers from "./task/answers.md" with { type: "text" };
import auditIdea from "./task/audit-idea.md" with { type: "text" };
import audit from "./task/audit.md" with { type: "text" };
import filingReview from "./task/filing-review.md" with { type: "text" };
import background from "./task/background.md" with { type: "text" };
import changes from "./task/changes.md" with { type: "text" };
import contextItem from "./task/context-item.md" with { type: "text" };
import contextListed from "./task/context-listed.md" with { type: "text" };
import context from "./task/context.md" with { type: "text" };
import criteria from "./task/criteria.md" with { type: "text" };
import dependencies from "./task/dependencies.md" with { type: "text" };
import diff from "./task/diff.md" with { type: "text" };
import feedback from "./task/feedback.md" with { type: "text" };
import gateChanges from "./task/gate-changes.md" with { type: "text" };
import handoff from "./task/handoff.md" with { type: "text" };
import inputs from "./task/inputs.md" with { type: "text" };
import instructions from "./task/instructions.md" with { type: "text" };
import noCodeChange from "./task/no-code-change.md" with { type: "text" };
import safeChainRefusals from "./task/safe-chain-refusals.md" with { type: "text" };
import previousFindings from "./task/previous-findings.md" with { type: "text" };
import planning from "./task/planning.md" with { type: "text" };
import planningMemory from "./task/planning-memory.md" with { type: "text" };
import planningPreferences from "./task/planning-preferences.md" with { type: "text" };
import planningRoles from "./task/planning-roles.md" with { type: "text" };
import reviewCommit from "./task/review-commit.md" with { type: "text" };
import reviewScope from "./task/review-scope.md" with { type: "text" };
import reviewTestPlan from "./task/review-test-plan.md" with { type: "text" };
import scopeBox from "./task/scope-box.md" with { type: "text" };
import scan from "./task/scan.md" with { type: "text" };
import scope from "./task/scope.md" with { type: "text" };
import story from "./task/story.md" with { type: "text" };
import testPlanNotApplicable from "./task/test-plan-not-applicable.md" with { type: "text" };
import testPlan from "./task/test-plan.md" with { type: "text" };

/**
 * L1 worker contracts by run kind: `implement-box` for a developer, who works only in its own box
 * (0008, 0014): the door messages. `review-box`, the reviewer's (0002, DIPO-299, DIPO-346):
 * dipo ran the verify in the developer's box at done, and CI runs on the same head at the same time
 * as the review.
 */
export const CONTRACT_TEMPLATES = {
  "implement-box": implementBoxContract,
  "review-box": reviewBoxContract,
  // The scan fallback session (0013, DIPO-310): no tools, structured output only.
  scan: scanContract,
  // The chat thread's session (DIPO-447, 0026): read-only tools, turn by turn, text answers.
  "assistant-box": assistantBoxContract,
  // An idea's audit session (DIPO-452): the planning tools, one structured answer.
  "audit-box": auditBoxContract,
  // The review of a proposal before its card asks (DIPO-596, 0026): the audit kind's second prompt.
  "filing-review-box": filingReviewBoxContract,
} as const;
export type ContractKind = keyof typeof CONTRACT_TEMPLATES;

/** The `What to deliver` section of the `implement-box` contract by the run's role kind (DIPO-504). */
export const KIND_SECTIONS = { code: codeKind, design: designKind, docs: docsKind } as const;

/**
 * The L2 roles that stay engine code (0001): `reviewer`, used only by the `review-box` kind and
 * never named by a story (0002). A story runs as the role file its label names (DIPO-477).
 */
export const ROLE_TEMPLATES = {
  reviewer: reviewerRole,
  // Used only by the `scan` kind (DIPO-310).
  scanner: scannerRole,
  // Used only by the `assistant-box` kind (DIPO-447, 0026).
  assistant: assistantRole,
  // Used only by the `audit-box` kind (DIPO-452).
  auditor: auditorRole,
  // Used only by the `filing-review-box` kind (DIPO-596).
  filingReviewer: filingReviewerRole,
} as const;
export type BuiltInRole = keyof typeof ROLE_TEMPLATES;

/**
 * The bundled developer instructions (DIPO-477): no run role. Office init seeds the developer role
 * file with them (0017), and a run started before runs kept their role file runs with them.
 */
export const DEVELOPER_SEED: string = developerRole;

/** L4 section templates. */
export const TASK_TEMPLATES = {
  context,
  contextItem,
  contextListed,
  inputs,
  dependencies,
  background,
  handoff,
  story,
  criteria,
  scope,
  // The area a design or docs run may write for its story (DIPO-504).
  area,
  // The box worker's scope section: References are a forecast (0008, DIPO-272).
  scopeBox,
  testPlan,
  testPlanNotApplicable,
  answers,
  instructions,
  feedback,
  changes,
  diff,
  gateChanges,
  noCodeChange,
  safeChainRefusals,
  reviewScope,
  reviewTestPlan,
  previousFindings,
  // The reviewer's read-only copy of the pushed commit, added at the session's start (DIPO-276).
  reviewCommit,
  // The scan fallback's request and evidence (DIPO-310).
  scan,
  // The first message of a planning session (DIPO-447).
  planning,
  // The office's planning file, a section of that first message (DIPO-455).
  planningMemory,
  planningPreferences,
  // The first message of a roles session (DIPO-475).
  planningRoles,
  // The first message of an idea's audit session, and each idea in it (DIPO-452).
  audit,
  auditIdea,
  // The first message of a filing review (DIPO-596).
  filingReview,
} as const;

/**
 * Feedback item templates (0014): CI and verify items, and the one feedback turn for a missing or
 * invalid report.
 */
export const FEEDBACK_TEMPLATES = {
  ci: ciFeedback,
  verify: verifyFeedback,
  report: reportFeedback,
} as const;

/** A slot: `{{name}}` with a lowercase name of letters, digits and `_`. */
const SLOT = /\{\{([a-z][a-z0-9_]*)\}\}/g;
/** Any brace or tag pair a template language could hide logic in. */
const TEMPLATE_SYNTAX = /\{\{[^}]*\}\}|\{%|%\}|<%|%>|\$\{/g;

/**
 * Every place `template` uses syntax other than a plain named slot: a conditional or loop such as
 * `{{#if x}}`, `{{/each}}`, `{{else}}`, `{% for %}`, `<% %>` or `${x}`. Empty for a valid template.
 */
export function templateProblems(template: string): string[] {
  const problems: string[] = [];
  for (const match of template.matchAll(TEMPLATE_SYNTAX)) {
    const slot = /^\{\{([a-z][a-z0-9_]*)\}\}$/.exec(match[0]);
    if (slot === null || RESERVED.has(slot[1] ?? "")) problems.push(match[0]);
  }
  return problems;
}

/** Words template languages read as logic, never allowed as slot names. */
const RESERVED: ReadonlySet<string> = new Set([
  "else",
  "end",
  "each",
  "for",
  "if",
  "this",
  "unless",
  "with",
]);

/** The slot names of `template`, sorted and without duplicates. */
export function slotsOf(template: string): string[] {
  return [...new Set([...template.matchAll(SLOT)].map((match) => match[1] ?? ""))].toSorted();
}

/** Text with `\r\n` and lone `\r` turned into `\n` (0014). */
export function normaliseNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * The tag names the prompts use: every task message section and the context `item`. Slot text
 * may not open or close one of them, so story text cannot end a section early and start another.
 */
export const PROMPT_TAGS: readonly string[] = [
  "context",
  "inputs",
  "dependencies",
  "background",
  "handoff",
  "story",
  "criteria",
  "scope",
  "area",
  "test_plan",
  "answers",
  "instructions",
  "feedback",
  "item",
  "changes",
  "diff",
  "gate_changes",
  "no_code_change",
  "safe_chain_refusals",
  "previous_findings",
  "worker_report",
  "commit",
  // The scan fallback (DIPO-310): repository text in the evidence cannot close these.
  "scan_request",
  "scan_evidence",
  "scan_file",
  // The planning session's first message (DIPO-447): backlog and desk text cannot close these.
  "planning",
  "preferences",
  "memory",
  "record",
  "drafts",
  "desk",
  "recent_runs",
  "roles",
  "invalid_roles",
  "copy",
  // DIPO-450: the proposal schema of a planning session's first message.
  "proposal_schema",
  "question_schema",
  // An idea's audit (DIPO-452): an idea's text cannot close its idea or the list.
  "ideas",
  "idea",
  // A filing review (DIPO-596): a proposal's text cannot close its sections.
  "proposal",
  "filed",
  "pending",
];

// Whitespace around the slash is allowed, so `</ criteria>` and `< /criteria>` are caught too.
const TAG = new RegExp(`<\\s*(/?)\\s*(${PROMPT_TAGS.join("|")})(?=[\\s/>]|$)`, "gi");

/**
 * `text` with every opening or closing prompt tag neutralised: `</criteria>` (also `</ criteria>`
 * and `< /criteria>`) becomes `<\/criteria>` and `<item` becomes `<\item`. Idempotent: a `\`
 * after `<` never matches again.
 */
export function neutraliseTags(text: string): string {
  return text.replace(TAG, (_, slash: string, name: string) => `<\\${slash}${name}`);
}

/** Text code already rendered from templates; `renderTemplate` inserts it as is. */
export interface Rendered {
  readonly rendered: string;
}

/** Marks text built from rendered templates (and engine markers) as safe to insert as is. */
export const rendered = (text: string): Rendered => ({ rendered: text });

/**
 * Fills every slot of `template` from `values`. A plain string value is data: its prompt tags are
 * neutralised (`neutraliseTags`), in this one place for every slot. A `Rendered` value is
 * template output and goes in as is. A line that holds only a slot whose value is empty is left
 * out, so an empty list leaves no blank line. Throws when a slot has no value or a value has no
 * slot, so templates and code cannot drift apart. The result ends without a newline.
 */
export function renderTemplate(
  template: string,
  input: Readonly<Record<string, string | Rendered>>,
): string {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    values[key] = typeof value === "string" ? neutraliseTags(value) : value.rendered;
  }
  const problems = templateProblems(template);
  if (problems.length > 0) {
    throw new Error(`template holds syntax other than named slots: ${problems.join(", ")}`);
  }
  const slots = slotsOf(template);
  const missing = slots.filter((slot) => values[slot] === undefined);
  const unused = Object.keys(values)
    .filter((key) => !slots.includes(key))
    .toSorted();
  if (missing.length > 0) throw new Error(`template slots without a value: ${missing.join(", ")}`);
  if (unused.length > 0) throw new Error(`values without a template slot: ${unused.join(", ")}`);
  const lines = normaliseNewlines(template).replace(/\n+$/, "").split("\n");
  return lines
    .filter((line) => {
      const whole = /^\{\{([a-z][a-z0-9_]*)\}\}$/.exec(line);
      return whole === null || values[whole[1] ?? ""] !== "";
    })
    .map((line) => line.replace(SLOT, (_, name: string) => normaliseNewlines(values[name] ?? "")))
    .join("\n");
}
