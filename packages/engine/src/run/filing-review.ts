// What happens to a story, split or refine proposal before its card asks (0026, 0022, DIPO-596),
// pure. Two steps, both code's:
//
// - The question. Code builds one block of 0022's dialog for the proposals of an answer, two
//   questions each, Tier and Milestone, at most four to a block: the proposed value first and
//   recommended. The maintainer's answers replace the proposal's values (`withTierMilestone`) and
//   go to the chat as `[dipo]` lines (`settledLine`).
// - The review. A session of the audit kind checks the proposal against the code and the backlog and
//   answers `pass` or findings (`FilingReviewAnswer`). Findings go back to the chat as one message
//   (`findingsMessage`); after `FILING_REVIEW_ROUNDS` reviews with findings the card shows the open
//   findings under its summary (`reviewView`).
//
// Reviewed: a story, split or refine proposal, and an edit that changes the Story line, the criteria
// or the references. Role proposals and drops are not.

import {
  FilingReviewAnswer,
  type FilingFinding,
  KNOWN_TIERS,
  type PlanningProposal,
  type PlanningProposalReview,
  type PlanningStoredQuestion,
  PLANNING_QUESTION_CAPS,
} from "@dipsaus-orchestrator/contract";

import { REVIEW_CODE_DIR } from "../box/review-box";
import { renderSystemFile } from "../prompts/system";
import { rendered, renderTemplate, ROLE_TEMPLATES, TASK_TEMPLATES } from "../prompts/templates";
import { toJsonSchema } from "../workers/json-schema";
import type { JsonSchema } from "../workers/types";

/** The reviews of one proposal that may end in findings; the last one's findings show on the card. */
export const FILING_REVIEW_ROUNDS = 2;
/** The most questions of one block (0022): two proposals of two questions. */
export const QUESTIONS_PER_BLOCK = PLANNING_QUESTION_CAPS.questions;
/** The headers of the code-built questions. */
export const TIER_HEADER = "Tier";
export const MILESTONE_HEADER = "Milestone";

/** The structured output a filing review's answer must follow. */
export const FILING_REVIEW_JSON_SCHEMA: JsonSchema = toJsonSchema(FilingReviewAnswer, "input");

/** An open milestone of the office, for the question's options. */
export interface OpenMilestone {
  readonly id: string;
  readonly title: string;
}

/** What a proposal's tier and milestone are, and the tier's line of why. */
/** One of the tiers. */
export type Tier = (typeof KNOWN_TIERS)[number];

export interface Settable {
  readonly tier: Tier;
  readonly milestone: string;
  readonly why: string | null;
  /** A fix asks only its milestone: its tier is S (0026). */
  readonly fix?: true;
}

/** Pure: whether the proposal is a new story that code asks the tier and milestone of (a fix, the milestone). */
export function asksTierMilestone(proposal: PlanningProposal): boolean {
  return (
    proposal.kind === "story" ||
    proposal.kind === "split" ||
    proposal.kind === "refine" ||
    proposal.kind === "fix"
  );
}

/** Pure: whether a filing review checks the proposal. */
export function isReviewed(proposal: PlanningProposal): boolean {
  if (asksTierMilestone(proposal)) return true;
  return (
    proposal.kind === "edit" &&
    (proposal.storyLine !== undefined ||
      proposal.criteria !== undefined ||
      proposal.references !== undefined)
  );
}

/** Pure: the tier and milestone of a story, split, refine or fix proposal; null for any other. */
export function settableOf(proposal: PlanningProposal): Settable | null {
  if (proposal.kind === "fix")
    return { tier: "S", milestone: proposal.milestone, why: null, fix: true };
  if (proposal.kind === "split") return settableStory(proposal.story, proposal.story.summary.risks);
  if (proposal.kind === "story" || proposal.kind === "refine")
    return settableStory(proposal, proposal.summary.risks);
  return null;
}

function settableStory(
  story: { readonly tier: Tier; readonly milestone: string },
  risks: readonly { readonly kind: string; readonly text: string }[] = [],
): Settable {
  const why = risks.find((risk) => risk.kind === "tier")?.text ?? null;
  return { tier: story.tier, milestone: story.milestone, why };
}

/** Pure: the proposal with the maintainer's tier and milestone; any other proposal as it is. */
export function withTierMilestone(
  proposal: PlanningProposal,
  tier: (typeof KNOWN_TIERS)[number],
  milestone: string,
): PlanningProposal {
  if (proposal.kind === "fix") return { ...proposal, milestone };
  if (proposal.kind === "split")
    return { ...proposal, story: { ...proposal.story, tier, milestone } };
  if (proposal.kind === "story" || proposal.kind === "refine") {
    return { ...proposal, tier, milestone };
  }
  return proposal;
}

/** One proposal the block asks about. */
export interface AskedProposal {
  readonly n: number;
  readonly title: string;
  readonly settable: Settable;
}

/** Pure: how many answers settle the proposal, in the order the block asks them. */
export const answerCountOf = (settable: Settable): number => (settable.fix === true ? 1 : 2);

const TIER_MEANING: Readonly<Record<string, string>> = {
  S: "A small story: few criteria and files",
  M: "A medium story",
  L: "A large story: many criteria and files",
};

const oneLine = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1)}…`;
};

/**
 * Pure: the question blocks for `asked`: two questions of each proposal, at most
 * `QUESTIONS_PER_BLOCK` to a block. Tier offers S, M and L with the proposed tier first and
 * recommended, its line of why as the description; Milestone offers the open milestones, the proposed
 * one first and recommended, at most four options (a free answer names any other).
 */
export function tierMilestoneBlocks(
  asked: readonly AskedProposal[],
  milestones: readonly OpenMilestone[],
): PlanningStoredQuestion[][] {
  const questionsFor = (item: AskedProposal): PlanningStoredQuestion[] => {
    const what = `proposal ${item.n} (${oneLine(item.title, 80)})`;
    const tiers = [
      item.settable.tier,
      ...KNOWN_TIERS.filter((tier) => tier !== item.settable.tier),
    ];
    const known = new Map(milestones.map((milestone) => [milestone.id, milestone.title]));
    const ids = [
      item.settable.milestone,
      ...milestones.map((milestone) => milestone.id).filter((id) => id !== item.settable.milestone),
    ].slice(0, PLANNING_QUESTION_CAPS.questions);
    const tierQuestion: PlanningStoredQuestion = {
      header: TIER_HEADER,
      question: oneLine(`Which tier is ${what}?`, PLANNING_QUESTION_CAPS.question),
      purpose: "The tier chooses the model and the caps of the story's run (0008).",
      options: tiers.map((tier, index) => ({
        label: tier,
        description: oneLine(
          index === 0 && item.settable.why !== null
            ? item.settable.why
            : (TIER_MEANING[tier] ?? tier),
          PLANNING_QUESTION_CAPS.description,
        ),
        ...(index === 0 ? { recommended: true } : {}),
      })),
    };
    const milestone: PlanningStoredQuestion = {
      header: MILESTONE_HEADER,
      question: oneLine(`Which milestone does ${what} belong to?`, PLANNING_QUESTION_CAPS.question),
      purpose: "The milestone groups the story in the Queue and in the plan.",
      options: ids.map((id, index) => ({
        label: oneLine(id, PLANNING_QUESTION_CAPS.label),
        description: oneLine(known.get(id) ?? id, PLANNING_QUESTION_CAPS.description),
        ...(index === 0 ? { recommended: true } : {}),
      })),
    };
    return item.settable.fix === true ? [milestone] : [tierQuestion, milestone];
  };
  // A proposal's questions are never split between two blocks.
  const blocks: PlanningStoredQuestion[][] = [];
  let open: PlanningStoredQuestion[] = [];
  for (const item of asked) {
    const own = questionsFor(item);
    if (open.length > 0 && open.length + own.length > QUESTIONS_PER_BLOCK) {
      blocks.push(open);
      open = [];
    }
    open.push(...own);
  }
  if (open.length > 0) blocks.push(open);
  return blocks;
}

/** The tier and milestone one proposal's two answers settle, or why they do not. */
export type Settled =
  | { readonly ok: true; readonly tier: (typeof KNOWN_TIERS)[number]; readonly milestone: string }
  | { readonly ok: false; readonly problem: string };

/** Pure: the tier and milestone of the answers `tier` and `milestone`, as texts. */
export function settleAnswers(tier: string, milestone: string): Settled {
  const wanted = tier.trim().toUpperCase();
  const known = KNOWN_TIERS.find((candidate) => candidate === wanted);
  if (known === undefined) {
    return {
      ok: false,
      problem: `the tier is one of ${KNOWN_TIERS.join(", ")}, not "${tier.trim()}"`,
    };
  }
  const id = milestone.trim();
  if (id === "" || /\s/.test(id)) {
    return { ok: false, problem: `the milestone is one id such as m-3, not "${id}"` };
  }
  return { ok: true, tier: known, milestone: id };
}

/** Pure: the `[dipo]` line that tells the chat what the maintainer settled for a proposal. */
export function settledLine(n: number, was: Settable, now: Settled & { ok: true }): string {
  if (was.fix === true) {
    return `[dipo] The maintainer settled proposal ${n}: milestone ${now.milestone}${now.milestone === was.milestone ? "" : ` (you proposed ${was.milestone})`}; a fix is always tier S. Do not propose ${now.milestone === was.milestone ? "another milestone" : "the old one"} again.`;
  }
  return `[dipo] The maintainer settled proposal ${n}: tier ${now.tier}${now.tier === was.tier ? "" : ` (you proposed ${was.tier})`}, milestone ${now.milestone}${now.milestone === was.milestone ? "" : ` (you proposed ${was.milestone})`}. Do not propose ${was.tier === now.tier && was.milestone === now.milestone ? "other values" : "the old values"} again.`;
}

/** Pure: the filing review's system file (L1 filing review contract, L2 filing reviewer role). */
export function filingReviewSystemFile(): string {
  return renderSystemFile("filing-review-box", ROLE_TEMPLATES.filingReviewer);
}

/** What the review is given besides the proposal: the thread's stories and proposals, as lines. */
export interface FilingReviewInput {
  readonly proposal: PlanningProposal;
  /** The stories the thread filed or edited, one line each. */
  readonly filed: readonly string[];
  /** The proposals the thread still holds, one line each. */
  readonly pending: readonly string[];
}

/** Pure: the review's first message for the base commit its copy holds. */
export function filingReviewTaskMessage(input: FilingReviewInput, commit: string): string {
  return renderTemplate(TASK_TEMPLATES.filingReview, {
    proposal: JSON.stringify(input.proposal, null, 2),
    filed: input.filed.length === 0 ? "none" : input.filed.join("\n"),
    pending: input.pending.length === 0 ? "none" : input.pending.join("\n"),
    commit: rendered(commit),
    dir: rendered(REVIEW_CODE_DIR),
  });
}

/** One review's outcome: its answer, or why none. */
export type FilingOutcome =
  | { readonly kind: "pass" }
  | { readonly kind: "findings"; readonly findings: readonly FilingFinding[] }
  | { readonly kind: "not-done"; readonly reason: string };

/** Pure: the outcome of a review session's raw answer. */
export function outcomeOf(answer: unknown): FilingOutcome {
  const parsed = FilingReviewAnswer.safeParse(answer);
  if (!parsed.success) {
    return { kind: "not-done", reason: "its answer did not match the review's schema" };
  }
  return parsed.data.verdict === "pass"
    ? { kind: "pass" }
    : { kind: "findings", findings: parsed.data.findings };
}

const findingLine = (finding: FilingFinding): string =>
  `- ${finding.kind}: ${finding.evidence} Change: ${finding.change}`;

/** Pure: the one `[dipo]` message that sends a review's findings back to the chat. */
export function findingsMessage(n: number, findings: readonly FilingFinding[]): string {
  return [
    `[dipo] A separate review of proposal ${n} found ${findings.length === 1 ? "a problem" : `${findings.length} problems`} before its card asked the maintainer:`,
    ...findings.map(findingLine),
    `Revise the proposal and propose it again as a new block, and say what you changed. dipo replaces proposal ${n} with it and reviews it again. If a finding is wrong, say why in your answer and propose it unchanged.`,
  ].join("\n");
}

/** Pure: how a review's state shows on a card; null when there is nothing to show. */
export function reviewView(
  round: number,
  findings: readonly FilingFinding[],
  notDone: string | null,
): PlanningProposalReview | null {
  if (notDone === null && findings.length === 0) return null;
  return {
    round,
    ...(findings.length === 0 ? {} : { findings: [...findings] }),
    ...(notDone === null ? {} : { notDone }),
  };
}
