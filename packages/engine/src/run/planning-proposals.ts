// The proposals of a planning session (DIPO-450, 0022), pure. The session writes each proposal in its
// answer as a fenced block with the info string `dipo-proposal` holding one JSON object
// (`PLANNING_PROPOSAL_FENCE`). At each turn end the engine reads every block of the answer: the
// JSON is held to `PROPOSAL_BLOCK_MAX_CHARS`, every string is cleaned at the door (0008) and a key
// cleaning would change is refused, then the contract's `PlanningProposal` schema and the Ready
// gate's Story line check (0012 R05) decide. A block that fails is refused with its problems, which
// go back to the session as one message (`refusalMessage`).
//
// A confirmed proposal becomes planning-lane targets (0010): a new story a `file` target, an edit a
// `revise` target, a split one of each, a refined draft a `refine` target and a dropped draft a
// `drop` of the draft (DIPO-454).

import {
  cleanText,
  PLANNING_PROPOSAL_FENCE,
  PlanningProposal,
  type PlanningEditFields,
  type PlanningStoryFields,
  type PlanningSummary,
} from "@dipsaus-orchestrator/contract";

import { cleanDoorStrings, doorKeysClean } from "../box/door";
import { checkStoryLine, TIER_CEILINGS } from "../gate/rules";
import { parseCodeowners, releasePathsOf } from "../story-store/release-path";
import { editRoleFile, renderRoleFile, roleFilePath } from "../roles/file";
import { loadRoleFiles } from "../roles/base";
import { applyMemoryChange, MEMORY_FILE } from "../roles/memory";
import { parseRoleFile } from "../roles/parse";
import { pathForms, PROTECTED_TEXT, protectedKind, textForms } from "../story-store/protected";
import {
  type FileTarget,
  type RefineTarget,
  type ReviseTarget,
  type MemoryTarget,
  type RoleAddTarget,
  type RoleEditTarget,
  storyDescription,
} from "../story-store/planning";

/** The largest proposal block, in characters of JSON, before it is parsed. */
export const PROPOSAL_BLOCK_MAX_CHARS = 32_000;
/** How many refused blocks the planning view shows: the latest. */
export const PLANNING_REFUSALS_SHOWN = 3;
/**
 * How many turns in a row dipo sends the session by itself, with no input of the maintainer between:
 * refusals, the filing review's findings and the turn that carries what the maintainer decided
 * (DIPO-622). After that the next turn waits for the maintainer, so a session never loops on its own.
 */
export const AUTO_TURNS_MAX = 3;
/** The statuses a confirmed edit applies from (0012: never In Progress, In Review or Done). */
export const REVISABLE_STATUSES = ["Refined", "Ready", "Parked", "To Do"];

/** One block read from an answer: a valid proposal, or why it was refused. */
export type ProposalRead =
  | { readonly ok: true; readonly proposal: PlanningProposal }
  | { readonly ok: false; readonly problems: readonly string[] };

const CLOSE_LINE = /^\s*```\s*$/;

/** Pure: the content of every proposal block in `text`, in order; an unclosed block is null. */
export function proposalBlocks(text: string): (string | null)[] {
  return fencedBlocks(text, PLANNING_PROPOSAL_FENCE);
}

/** Pure: the content of every block with the info string `fence` in `text`; unclosed is null. */
export function fencedBlocks(text: string, fence: string): (string | null)[] {
  const OPEN_LINE = new RegExp(`^\\s*\`\`\`${fence}\\s*$`);
  const blocks: (string | null)[] = [];
  let open: string[] | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (open === null) {
      if (OPEN_LINE.test(line)) open = [];
    } else if (CLOSE_LINE.test(line)) {
      blocks.push(open.join("\n"));
      open = null;
    } else {
      open.push(line);
    }
  }
  if (open !== null) blocks.push(null);
  return blocks;
}

/** The Story line problems of `text`, each named by `where`; none when there is no text. */
function lineProblems(text: string | undefined, spike: boolean, where: string): string[] {
  return text === undefined
    ? []
    : checkStoryLine(text, spike).map((problem) => `${where}: ${problem}`);
}

/** What the role proposals are checked against: the base's role files and the open stories. */
export interface RoleFacts {
  /** The text of every role file on the base, by path (`BaseRoles.files`); undefined: no file. */
  readonly files: ReadonlyMap<string, string | undefined>;
  /** The ids of the stories that are not Done and have the label `role:<name>`. */
  readonly openStories: (name: string) => readonly string[];
}

/** The engine's checks of a role proposal beyond the schema (DIPO-474). */
function roleProblems(
  proposal: Extract<PlanningProposal, { kind: "role" | "role-edit" | "role-remove" }>,
  facts: RoleFacts | undefined,
): string[] {
  if (facts === undefined) return ["this office's role files are not loaded yet; try again soon"];
  const path = roleFilePath(proposal.name);
  const exists = facts.files.has(path);
  if (proposal.kind === "role") {
    if (exists)
      return [`the role \`${proposal.name}\` already has a file, ${path}; propose a role-edit`];
    const { kind: _kind, why: _why, ...fields } = proposal;
    const loaded = parseRoleFile(path, renderRoleFile(fields));
    return loaded.ok ? [] : [loaded.message];
  }
  if (!exists) return [`the role \`${proposal.name}\` has no file ${path} on the base`];
  if (proposal.kind === "role-remove") {
    const stories = facts.openStories(proposal.name);
    return stories.length === 0
      ? []
      : [
          `the role \`${proposal.name}\` is still the label of ${stories.join(", ")}, which ${stories.length === 1 ? "is" : "are"} not Done`,
        ];
  }
  const current = facts.files.get(path);
  if (current === undefined) return [`${path}: not a regular file`];
  const { kind: _kind, why: _why, name: _name, ...changes } = proposal;
  const text = editRoleFile(current, changes);
  if (text === null) return [`${path}: no YAML frontmatter between --- lines at the top`];
  const loaded = parseRoleFile(path, text);
  return loaded.ok ? [] : [loaded.message];
}

/** The engine's checks of a memory proposal against the memory file on the base (DIPO-599, 0028). */
function memoryProblems(
  proposal: Extract<PlanningProposal, { kind: "memory" }>,
  facts: RoleFacts | undefined,
): string[] {
  if (facts === undefined) return ["this office's memory file is not loaded yet; try again soon"];
  const { kind: _kind, why: _why, ...change } = proposal;
  const result = applyMemoryChange(facts.files.get(MEMORY_FILE), {
    ...change,
    // The day is the one the maintainer's confirm gives; any day checks the rest.
    date: change.date ?? "1970-01-01",
  });
  return result.ok ? [] : [result.reason];
}

/** The problem when `role` is not in the roster of the base's role files (DIPO-476). */
export function rosterProblems(
  role: string,
  facts: RoleFacts | undefined,
  where: string,
): string[] {
  if (facts === undefined) return ["this office's role files are not loaded yet; try again soon"];
  const names = loadRoleFiles(facts.files).roles.map((candidate) => candidate.name);
  return names.includes(role)
    ? []
    : [
        `${where}: the role \`${role}\` is not in the roster; the roster has ${names.join(", ") || "no roles"}`,
      ];
}

const ROLE_PROPOSAL_KINDS: readonly string[] = ["role", "role-edit", "role-remove"];

/**
 * The problem when a session of `sessionKind` may not take `proposal` (DIPO-475): a roles session
 * takes only role proposals, every other kind takes none. None while the session's kind is not known.
 */
function kindProblems(
  proposal: PlanningProposal,
  sessionKind: string | undefined,
  place?: string,
): string[] {
  if (sessionKind === undefined) return [];
  const isRole = ROLE_PROPOSAL_KINDS.includes(proposal.kind);
  const where = place === undefined ? "" : ` (this message came from ${place})`;
  if (sessionKind === "roles" && !isRole) {
    return [
      `a roles session takes only role, role-edit and role-remove proposals, not a \`${proposal.kind}\` proposal${where}`,
    ];
  }
  if (sessionKind !== "roles" && isRole) {
    return [
      `a ${sessionKind} session takes no \`${proposal.kind}\` proposal: role changes are made from the Roles room${where}`,
    ];
  }
  return [];
}

/** The text of the decision files on the base, by path (DIPO-505). */
export type DecisionFiles = ReadonlyMap<string, string | undefined>;

const DECISION_PATH = /^docs\/decisions\/[^/]+\.md$/;

/**
 * The problems of a summary's ADR lines (DIPO-505): the file is a decision file, and a quote is word
 * for word within one line of it at the base's tip. Each problem names the file and the section.
 */
function summaryProblems(
  summary: PlanningSummary,
  decisions: DecisionFiles | undefined,
  where: string,
): string[] {
  const problems: string[] = [];
  for (const [index, line] of summary.adrLines.entries()) {
    const at = `${where}.adrLines.${index}`;
    const named = `${line.file}, section ${line.section}`;
    if (!DECISION_PATH.test(line.file)) {
      problems.push(`${at}: ${named}: the file must be a .md file directly under docs/decisions/`);
      continue;
    }
    if (line.quote === null) continue;
    if (decisions === undefined) {
      problems.push(`${at}: the decision files are not loaded yet; try again soon`);
      continue;
    }
    const text = decisions.get(line.file);
    if (text === undefined) {
      problems.push(`${at}: ${named}: the file is not on the base`);
    } else if (!text.split(/\r?\n/).some((row) => row.includes(line.quote as string))) {
      problems.push(
        `${at}: ${named}: the quote is not word for word within one line of the file at the base`,
      );
    }
  }
  return problems;
}

/** What the checks beyond the schema also know: the place the message came from, and a fix's facts. */
export interface ProposalChecks {
  readonly place?: string;
  readonly fixes?: FixFacts;
}

/** What a fix's limits are read from on the office's base: its code owners file and story folders. */
export interface FixBase {
  /** The base's CODEOWNERS text, "" when it has none; null when it cannot be read. */
  readonly codeowners: string | null;
  /** The folders the story store keeps its stories in (`StoryStore.storyFolders`). */
  readonly storyFolders: readonly string[];
}

/** What a fix proposal's limits are checked against (0026); the engine reads it fresh each time. */
export interface FixFacts extends FixBase {
  /** The office's `story.securityPhrases` (R30). */
  readonly securityPhrases: readonly string[];
  /** Whether the story is Done now; false for one the office does not know. */
  readonly dependencyDone: (id: string) => boolean;
}

const DECISIONS_FOLDER = "docs/decisions";
const AS_STORY = "propose it as a story";

type Fix = Extract<PlanningProposal, { kind: "fix" }>;

/** `text` as a security phrase is looked for in it: plain words, lower case, marks and quotes gone. */
function plainWords(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The first of `phrases` that `texts` name (R30's list): a whole-word match in plain words, so a
 * quote, a backtick, a possessive or a plural (`guard`, "guards", "guard's") does not hide it.
 */
function securityPhraseIn(
  texts: readonly string[],
  phrases: readonly string[],
): string | undefined {
  const words = texts.map(plainWords);
  return phrases.find((phrase) => {
    const needle = plainWords(phrase);
    if (needle === "") return false;
    const escaped = needle.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?:e?s)?(?![\\p{L}\\p{N}])`, "u");
    return words.some((text) => pattern.test(text));
  });
}

/** Limit 1: at most tier S's ceilings, a refusal for a fix. */
function sizeProblems(fix: Fix): string[] {
  const ceiling = TIER_CEILINGS.S as { readonly criteria: number; readonly references: number };
  const problems: string[] = [];
  if (fix.criteria.length > ceiling.criteria) {
    problems.push(
      `limit 1: a fix has at most ${ceiling.criteria} criteria, this one has ${fix.criteria.length}; ${AS_STORY}`,
    );
  }
  if (fix.references.length > ceiling.references) {
    problems.push(
      `limit 1: a fix has at most ${ceiling.references} references, this one has ${fix.references.length}; ${AS_STORY}`,
    );
  }
  return problems;
}

/** Limits 2 and 3: no reference under the decisions folder, owned by the code owners file or protected. */
function referenceProblems(fix: Fix, facts: FixFacts): string[] {
  if (facts.codeowners === null) {
    return [
      `limit 3: the base's code owners file cannot be read, so no reference can be checked against it; ${AS_STORY}`,
    ];
  }
  const owners = textForms(facts.codeowners).map((text) => parseCodeowners(text));
  const problems: string[] = [];
  for (const reference of fix.references) {
    const forms = pathForms(reference);
    if (forms.length === 0) {
      problems.push(
        `limit 2: reference "${reference}" is not a path inside the repository; ${AS_STORY}`,
      );
      continue;
    }
    if (
      forms.some((form) => form === DECISIONS_FOLDER || form.startsWith(`${DECISIONS_FOLDER}/`))
    ) {
      problems.push(
        `limit 2: reference "${reference}" is under ${DECISIONS_FOLDER}/, where a change needs the maintainer's wording; ${AS_STORY}`,
      );
    }
    if (owners.some((rules) => releasePathsOf(rules, forms).length > 0)) {
      problems.push(
        `limit 3: reference "${reference}" is owned by the base's code owners file (the release path); ${AS_STORY}`,
      );
    }
    const kind = forms
      .map((form) => protectedKind(form, facts.storyFolders))
      .find((found) => found !== null && found !== "link");
    if (kind !== undefined && kind !== null) {
      problems.push(
        `limit 3: reference "${reference}" names ${PROTECTED_TEXT[kind]}, which only dipo or the maintainer writes; ${AS_STORY}`,
      );
    }
  }
  return problems;
}

/** Limits 4 and 5: no security phrase in the title or Story line, no spike, a test plan with a test. */
function kindOfWorkProblems(fix: Fix, facts: FixFacts): string[] {
  const problems: string[] = [];
  const phrase = securityPhraseIn([fix.title, fix.storyLine], facts.securityPhrases);
  if (phrase !== undefined) {
    problems.push(
      `limit 4: the title or Story line names a security barrier ("${phrase}"), which needs its barrier tests; ${AS_STORY}`,
    );
  }
  if (fix.type === "spike") problems.push(`limit 5: a fix is no spike; ${AS_STORY}`);
  if (fix.testPlan === undefined || "notApplicable" in fix.testPlan) {
    problems.push(`limit 5: a fix changes behaviour and proves it with a test plan; ${AS_STORY}`);
  }
  return problems;
}

/** Limits 6 and 7: every dependency Done, and a role of the roster whose kind is code or docs. */
function waitingAndRoleProblems(fix: Fix, roles: RoleFacts, facts: FixFacts): string[] {
  const problems = (fix.dependencies ?? [])
    .filter((dependency) => !facts.dependencyDone(dependency.toUpperCase()))
    .map(
      (dependency) =>
        `limit 6: dependency ${dependency} is not Done; a fix that waits is no fix; ${AS_STORY}`,
    );
  const role = loadRoleFiles(roles.files).roles.find((candidate) => candidate.name === fix.role);
  if (role === undefined) {
    problems.push(`limit 7: the role \`${fix.role}\` is not in the roster; ${AS_STORY}`);
  } else if (role.kind !== "code" && role.kind !== "docs") {
    problems.push(`limit 7: the role \`${fix.role}\` is a ${role.kind} role; ${AS_STORY}`);
  }
  return problems;
}

/**
 * The problems of a fix against the seven limits of 0026, each ending with what to do:
 * propose it as a story. Fails closed: without the facts, or when a check cannot be made, the fix is
 * refused. Checked when the block is read, when the maintainer edits it and again at the Yes.
 */
export function fixProblems(
  fix: Fix,
  roles: RoleFacts | undefined,
  facts: FixFacts | undefined,
): string[] {
  if (facts === undefined || roles === undefined) {
    return [
      `a fix's limits cannot be checked yet, because this office's base is not loaded; ${AS_STORY}`,
    ];
  }
  try {
    return [
      ...sizeProblems(fix),
      ...referenceProblems(fix, facts),
      ...kindOfWorkProblems(fix, facts),
      ...waitingAndRoleProblems(fix, roles, facts),
    ];
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return [`a fix's limits could not be checked (${cleanText(why)}); ${AS_STORY}`];
  }
}

/** The engine's checks beyond the schema: the Story lines (0012 R05) and the roles (DIPO-474). */
export function proposalProblems(
  proposal: PlanningProposal,
  roles?: RoleFacts,
  sessionKind?: string,
  decisions?: DecisionFiles,
  checks?: ProposalChecks,
): string[] {
  const refused = kindProblems(proposal, sessionKind, checks?.place);
  if (refused.length > 0) return refused;
  switch (proposal.kind) {
    case "role":
    case "role-edit":
    case "role-remove":
      return roleProblems(proposal, roles);
    case "memory":
      return memoryProblems(proposal, roles);
    case "story":
      return [
        ...lineProblems(proposal.storyLine, proposal.type === "spike", "storyLine"),
        ...rosterProblems(proposal.role, roles, "role"),
        ...summaryProblems(proposal.summary, decisions, "summary"),
      ];
    case "fix":
      return [
        ...lineProblems(proposal.storyLine, false, "storyLine"),
        ...rosterProblems(proposal.role, roles, "role"),
        ...summaryProblems(proposal.summary, decisions, "summary"),
        ...fixProblems(proposal, roles, checks?.fixes),
      ];
    case "edit":
      return [
        ...lineProblems(proposal.storyLine, isSpikeLine(proposal.storyLine), "storyLine"),
        ...(proposal.role === undefined ? [] : rosterProblems(proposal.role, roles, "role")),
        ...summaryProblems(proposal.summary, decisions, "summary"),
      ];
    case "split":
      return [
        ...lineProblems(
          proposal.edit.storyLine,
          isSpikeLine(proposal.edit.storyLine),
          "edit.storyLine",
        ),
        ...lineProblems(
          proposal.story.storyLine,
          proposal.story.type === "spike",
          "story.storyLine",
        ),
        ...rosterProblems(proposal.story.role, roles, "story.role"),
        ...(proposal.edit.role === undefined
          ? []
          : rosterProblems(proposal.edit.role, roles, "edit.role")),
        ...summaryProblems(proposal.story.summary, decisions, "story.summary"),
        ...summaryProblems(proposal.edit.summary, decisions, "edit.summary"),
      ];
    case "refine":
      return [
        ...lineProblems(proposal.storyLine, proposal.type === "spike", "storyLine"),
        ...rosterProblems(proposal.role, roles, "role"),
        ...summaryProblems(proposal.summary, decisions, "summary"),
      ];
    case "drop":
      return [];
  }
}

/** An edit does not say its story's type; a spike's Story line reads `We need to decide`. */
function isSpikeLine(text: string | undefined): boolean {
  return text?.trimStart().startsWith("We need to decide") ?? false;
}

/** Pure: a proposal as the maintainer or the session wrote it, checked: valid, or its problems. */
export function checkProposal(
  value: unknown,
  roles?: RoleFacts,
  sessionKind?: string,
  decisions?: DecisionFiles,
  checks?: ProposalChecks,
): ProposalRead {
  if (!doorKeysClean(value)) {
    return { ok: false, problems: ["a key holds characters dipo does not accept"] };
  }
  const parsed = PlanningProposal.safeParse(cleanDoorStrings(value));
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "proposal"}: ${issue.message}`,
      ),
    };
  }
  const problems = proposalProblems(parsed.data, roles, sessionKind, decisions, checks);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, proposal: parsed.data };
}

/** Pure: every proposal block of an answer, read and checked. */
export function readProposals(
  text: string,
  roles?: RoleFacts,
  sessionKind?: string,
  decisions?: DecisionFiles,
  checks?: ProposalChecks,
): ProposalRead[] {
  return proposalBlocks(text).map((block): ProposalRead => {
    if (block === null) return { ok: false, problems: ["the block is not closed with ```"] };
    if (block.length > PROPOSAL_BLOCK_MAX_CHARS) {
      return {
        ok: false,
        problems: [`the block has ${block.length} characters; at most ${PROPOSAL_BLOCK_MAX_CHARS}`],
      };
    }
    let value: unknown;
    try {
      value = JSON.parse(block);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      return { ok: false, problems: [`the block is not one JSON object: ${cleanText(why)}`] };
    }
    return checkProposal(value, roles, sessionKind, decisions, checks);
  });
}

/** Pure: the message that tells the session which blocks of its answer were refused, and why. */
export function refusalMessage(refused: readonly (readonly string[])[]): string {
  const lines = refused.map(
    (problems, index) => `- block ${index + 1} of the refused ones: ${problems.join("; ")}`,
  );
  return [
    `[dipo] dipo refused ${refused.length === 1 ? "a proposal block" : `${refused.length} proposal blocks`} of your last answer, so the maintainer cannot confirm ${refused.length === 1 ? "it" : "them"}. Write each again as one \`\`\`${PLANNING_PROPOSAL_FENCE} block holding one JSON object that passes the proposal schema of your first message:`,
    ...lines,
  ].join("\n");
}

/** Pure: the `file` target of a confirmed new story (0012: Refined, tier label, field block). */
export function fileTargetOf(
  run: string,
  proposal: number,
  story: PlanningStoryFields,
): FileTarget {
  const testPlan =
    story.testPlan === undefined
      ? undefined
      : "entries" in story.testPlan
        ? {
            entries: story.testPlan.entries.map((entry) => ({
              kind: entry.kind,
              check: entry.check.trim(),
              ...(entry.expect === undefined ? {} : { expect: entry.expect.trim() }),
            })),
          }
        : { not_applicable: story.testPlan.notApplicable.trim() };
  return {
    run,
    proposal,
    title: story.title.trim(),
    type: story.type,
    milestone: story.milestone.trim(),
    tier: story.tier,
    role: story.role,
    description: storyDescription(story.storyLine, story.context, story.summary),
    criteria: story.criteria.map((text) => text.trim()),
    references: [...new Set(story.references)],
    dependencies: [...new Set((story.dependencies ?? []).map((id) => id.toUpperCase()))],
    ...(testPlan === undefined ? {} : { testPlan }),
  };
}

/** Pure: the `revise` target of a confirmed edit. */
export function reviseTargetOf(
  run: string,
  proposal: number,
  edit: PlanningEditFields,
): ReviseTarget {
  return {
    run,
    proposal,
    from: REVISABLE_STATUSES,
    ...(edit.title === undefined ? {} : { title: edit.title.trim() }),
    ...(edit.storyLine === undefined ? {} : { storyLine: edit.storyLine.trim() }),
    ...(edit.context === undefined ? {} : { context: edit.context.trim() }),
    ...(edit.criteria === undefined ? {} : { criteria: edit.criteria.map((text) => text.trim()) }),
    ...(edit.references === undefined ? {} : { references: [...new Set(edit.references)] }),
    ...(edit.dependencies === undefined
      ? {}
      : { dependencies: [...new Set(edit.dependencies.map((id) => id.toUpperCase()))] }),
    ...(edit.role === undefined ? {} : { role: edit.role }),
  };
}

/**
 * The story a fix proposal files (0026): tier S, with the cause opening the context below
 * the Story line.
 */
export function fixStoryOf(proposal: Fix): PlanningStoryFields {
  const { kind: _kind, why: _why, cause, context, ...fields } = proposal;
  return {
    ...fields,
    tier: "S",
    context: context === undefined ? `Cause: ${cause}` : `Cause: ${cause}\n\n${context}`,
  };
}

/** The fields of an edit proposal, without its kind, id and why. */
export function editFieldsOf(
  proposal: Extract<PlanningProposal, { kind: "edit" }>,
): PlanningEditFields {
  const { kind: _kind, id: _id, why: _why, ...fields } = proposal;
  return fields;
}

/** The fields of a new story proposal, without its kind and why. */
export function storyFieldsOf(
  proposal: Extract<PlanningProposal, { kind: "story" }>,
): PlanningStoryFields {
  const { kind: _kind, why: _why, ...fields } = proposal;
  return fields;
}

/** The fields of a refine proposal, without its kind, draft and why (DIPO-454). */
export function refineFieldsOf(
  proposal: Extract<PlanningProposal, { kind: "refine" }>,
): PlanningStoryFields {
  const { kind: _kind, draft: _draft, why: _why, ...fields } = proposal;
  return fields;
}

/** Pure: the `refine` target of a confirmed refinement of the draft titled `draftTitle`. */
export function refineTargetOf(
  run: string,
  proposal: number,
  story: PlanningStoryFields,
  draftTitle: string,
): RefineTarget {
  return { ...fileTargetOf(run, proposal, story), draftTitle };
}

/** Pure: the `memory` target of a confirmed memory proposal; an add or edit without a day gets `today`. */
export function memoryTargetOf(
  run: string,
  proposal: number,
  memory: Extract<PlanningProposal, { kind: "memory" }>,
  today: string,
): MemoryTarget {
  const { action, rule, text, date, path, adr } = memory;
  return {
    run,
    proposal,
    action,
    ...(rule === undefined ? {} : { rule: rule.trim() }),
    ...(text === undefined ? {} : { text: text.trim() }),
    ...(action === "add" ? { date: date ?? today } : date === undefined ? {} : { date }),
    ...(path === undefined ? {} : { path }),
    ...(adr === undefined ? {} : { adr }),
  };
}

/** Pure: the `role-add` target of a confirmed role proposal. */
export function roleAddTargetOf(
  run: string,
  proposal: number,
  role: Extract<PlanningProposal, { kind: "role" }>,
): RoleAddTarget {
  return {
    run,
    proposal,
    name: role.name,
    purpose: role.purpose.trim(),
    ...(role.model === undefined ? {} : { model: role.model.trim() }),
    ...(role.effort === undefined ? {} : { effort: role.effort.trim() }),
    instructions: role.instructions.trim(),
    ...(role.roleKind === undefined ? {} : { kind: role.roleKind }),
  };
}

/** Pure: the `role-edit` target of a confirmed role-edit proposal: only the fields it names. */
export function roleEditTargetOf(
  run: string,
  proposal: number,
  edit: Extract<PlanningProposal, { kind: "role-edit" }>,
): RoleEditTarget {
  return {
    run,
    proposal,
    name: edit.name,
    ...(edit.purpose === undefined ? {} : { purpose: edit.purpose.trim() }),
    ...(edit.model === undefined ? {} : { model: edit.model.trim() }),
    ...(edit.effort === undefined ? {} : { effort: edit.effort.trim() }),
    ...(edit.instructions === undefined ? {} : { instructions: edit.instructions.trim() }),
    ...(edit.roleKind === undefined ? {} : { kind: edit.roleKind }),
  };
}
