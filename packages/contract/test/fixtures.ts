import { appOfficeReadFixtures } from "./app-office-fixtures";

// Example messages for the contract tests. Plain data on purpose: each one must earn its pass by
// parsing, not by type-checking. Every new contract shape adds a fixture here (DIPO-15 rule).

export const BRIEF = {
  change: "bug",
  problem: "The probe fails on a short file",
  cause: "src/probe.ts:12 reads one line past the end",
  seen: "2026-12-11, the maintainer, in the office chat",
  origin: "DIPO-100 wrote the loop without a bound",
  fix: "Stop the probe at the last line",
  how: "Bound the loop by the line count.\nAdd a test for a short file.",
  effort: "One loop and one test, so tier S fits",
  architecture: "none",
} as const;

const ULID = "01J9ZK5Q8W3V4X6Y7Z8A9B0C1D";
const ULID2 = "01J9ZK5Q8W3V4X6Y7Z8A9B0C2E";

export const ids = {
  office: `off_${ULID}`,
  storyKey: `sto_${ULID}`,
  run: `run_${ULID}`,
  agent: `agt_${ULID}`,
  gate: `gat_${ULID}`,
  question: `qst_${ULID}`,
  test: `tst_${ULID}`,
  request: ULID,
  request2: ULID2,
  proposal: "3f".repeat(32),
};

export const softwareCursor = { stream: "software", seq: 42 };
export const officeCursor = { stream: `office:${ids.office}`, seq: 7 };

export const officeSummary = {
  office: ids.office,
  name: "dipsaus-orchestrator",
  path: "/Users/me/code/dipsaus-orchestrator",
  running: 1,
  parked: 2,
  waitingOnMaintainer: 1,
  optIns: ["privacy.storeCommandBodies"],
  ready: 2,
  outputRetentionDays: 7,
  privacy: [
    { key: "privacy.storePrompts", value: true, source: "default" },
    { key: "privacy.storeCommandBodies", value: false, source: "office.local.yaml" },
    { key: "privacy.keepRawEvents", value: false, source: "default" },
  ],
};

// The story and work model.

export const workRef = {
  story: "DIPO-21",
  key: ids.storyKey,
  run: ids.run,
  agent: ids.agent,
  role: "developer",
  tier: "M",
  model: "claude-sonnet",
};

export const progress = {
  criteriaMet: 4,
  criteriaTotal: 7,
  loop: 2,
  loopCap: 5,
  reviewRound: 0,
};

const agentTotals = {
  inputTokens: 210_000,
  outputTokens: 18_000,
  cacheCreateTokens: 6_000,
  cacheReadTokens: 1_100_000,
  turns: 31,
  elapsedMs: 2_280_000,
  estimatedCost: 0.84,
};

export const usage = {
  agent: agentTotals,
  run: { ...agentTotals, turns: 40 },
  budget: { unit: "tokens", limit: 300_000, used: 234_000 },
  budgetShare: 0.78,
};

// The maintainer's planning session (DIPO-447), waiting for the next message.
// A new story a planning session proposes (DIPO-450).
export const planningStoryProposal = {
  kind: "story",
  title: "Export the stories as CSV",
  type: "feature",
  milestone: "m-3",
  tier: "M",
  role: "developer",
  storyLine:
    "As maintainer I want to export the stories as CSV so that I can share the backlog with people outside dipo.",
  criteria: ["dipo export writes one CSV row per story"],
  references: ["packages/cli/src/export-command.ts"],
  testPlan: { entries: [{ kind: "automated", check: "(unit) one CSV row per story" }] },
  summary: { brief: BRIEF, notDoing: ["It does not export Done stories"], adrLines: [], risks: [] },
  why: "The maintainer asked for it in this session.",
};

export const planningView = {
  run: ids.run,
  agent: ids.agent,
  kind: "refine",
  goal: "Sharpen the criteria of the M3 drafts",
  model: "opus",
  state: "waiting",
  turns: 2,
  usage: { ...agentTotals, turns: 2 },
  startedAt: "2026-11-06T09:00:00.000Z",
  lastOutputAt: "2026-11-06T09:04:00.000Z",
  proposals: [
    {
      n: 1,
      proposal: planningStoryProposal,
      state: "filed",
      stories: ["DIPO-31"],
      at: "2026-11-06T09:04:00.000Z",
    },
  ],
  refusals: [{ at: "2026-11-06T09:02:00.000Z", problems: ["tier: expected one of S, M or L"] }],
  questions: [
    {
      id: "q3",
      questions: [
        {
          header: "Scope",
          question: "Should the export cover archived stories?",
          purpose: "It decides whether the CSV needs a status column.",
          options: [
            { label: "No", description: "Only active stories.", recommended: true },
            { label: "Yes", description: "Archived stories too." },
          ],
        },
      ],
      at: "2026-11-06T09:04:00.000Z",
    },
  ],
};

export const storyView = {
  key: ids.storyKey,
  story: "DIPO-21",
  provisional: false,
  title: "Stream worker events to the TUI",
  lifecycle: "In Progress",
  tier: "M",
  column: "running",
  work: workRef,
  evidence: { "work.model": "checked" },
};

export const parkedStoryView = {
  key: ids.storyKey,
  story: "DIPO-29",
  provisional: false,
  title: "Web client shell",
  lifecycle: "Parked",
  tier: "L",
  column: "desk",
  parked: {
    reason: "by-maintainer",
    detail: "after M2",
    from: "Ready",
    since: "2026-10-09T10:00:00Z",
  },
};

export const waitingStoryView = {
  key: ids.storyKey,
  story: "DIPO-31",
  provisional: false,
  title: "Cost view",
  lifecycle: "Ready",
  tier: "M",
  column: "waiting",
  waitingOn: ["DIPO-21"],
};

export const refinedStoryView = {
  key: ids.storyKey,
  story: "DIPO-33",
  provisional: false,
  title: "Office forget flow",
  lifecycle: "Refined",
  column: "refined",
  gateMessages: [
    'ready DIPO-33 failed R15: 2 unknowns open or resolved without an answer: "Keep…"',
  ],
  gateFailures: [
    {
      rule: "R15",
      message: 'ready DIPO-33 failed R15: 2 unknowns open or resolved without an answer: "Keep…"',
      text: '2 unknowns open or resolved without an answer: "Keep…"',
    },
  ],
};

export const workView = {
  work: workRef,
  phase: "build",
  progress,
  usage,
  health: "busy",
  lastOutputAt: "2026-10-12T09:00:30Z",
  startedAt: "2026-10-12T08:22:00Z",
  evidence: { "progress.criteriaMet": "claimed", "usage.agent.estimatedCost": "estimated" },
};

export const gateView = {
  gate: ids.gate,
  work: workRef,
  kind: "merge",
  waitingOn: "maintainer",
  summary: "reviewer passed, test passed",
};

export const questionView = {
  question: ids.question,
  work: workRef,
  kind: "question",
  text: "Which greeting should the CLI print?",
  askedAt: "2026-10-12T09:02:00Z",
};

export const testView = {
  test: ids.test,
  story: "DIPO-15",
  key: ids.storyKey,
  checkout: "dipo-tst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
  head: "4b4171c2a1e3f5d7b9c0e2f4a6b8d0c2e4f6a8b0",
  steps: [{ check: "Press o", expect: "The office switcher opens" }, { check: "Type slay" }],
  url: "http://localhost:52731/",
  shell: "dipo test shell DIPO-15",
  startedAt: "2026-10-12T09:03:00Z",
};

export const officeSnapshot = {
  cursor: officeCursor,
  stories: [storyView, parkedStoryView, waitingStoryView, refinedStoryView],
  work: [workView],
  gates: [gateView],
  questions: [questionView],
  tests: [testView],
};

const officeCommandFixtures: Record<string, { args: unknown; result: unknown }> = {
  "office.infer": { args: {}, result: { infer: "started", capabilities: ["verify", "dev"] } },
  "office.confirm": {
    args: { action: "set", capability: "verify", commands: [["bun", "run", "check"]], cwd: "." },
    result: {
      capability: "verify",
      source: "maintainer",
      confirmed: true,
      diff: [
        "~ verify: unresolved -> bun run check [maintainer, confirmed (set by the maintainer)]",
      ],
    },
  },
  "work.run": {
    args: { stories: ["DIPO-21", ids.storyKey], from: "/work/app" },
    result: {
      started: [{ story: "DIPO-21", key: ids.storyKey, run: ids.run }],
      skipped: [
        { story: "DIPO-31", key: ids.storyKey, reason: "dependency" },
        {
          story: "DIPO-32",
          key: ids.storyKey,
          reason: "capacity",
          detail: [
            "the office runs at most 3 stories at once (caps.parallelRuns in .dipo/office.yaml); running: DIPO-21, DIPO-22, DIPO-23",
          ],
        },
      ],
    },
  },
  "work.answer": {
    args: { question: ids.question, text: "Yes, a 404 is fine." },
    result: { question: ids.question, delivered: "on-resume", run: ids.run },
  },
  "work.steer": {
    args: { story: "DIPO-21", text: "Keep the old flag." },
    result: { run: ids.run, delivered: "next-turn" },
  },
  "work.resume": {
    args: { story: "DIPO-21", note: "Dependency merged." },
    result: { story: "DIPO-21", key: ids.storyKey, to: "In Progress", run: ids.run },
  },
  "work.discard": {
    args: { story: "DIPO-21", note: "Wrong approach." },
    result: { story: "DIPO-21", key: ids.storyKey },
  },
  "story.park": {
    args: { story: "DIPO-21", note: "after M2" },
    result: { story: "DIPO-21", key: ids.storyKey, run: ids.run },
  },
  "story.drop": {
    args: { story: "DRAFT-3", deleteBranch: false },
    result: { story: "DRAFT-3", key: ids.storyKey },
  },
  "gate.approve": { args: { gate: ids.gate }, result: { gate: ids.gate, decision: "approved" } },
  "gate.reject": {
    args: { gate: ids.gate, note: "Split the migration." },
    result: { gate: ids.gate, decision: "rejected" },
  },
  "idea.accept": {
    args: { idea: ids.proposal.slice(0, 12) },
    result: { idea: ids.proposal, state: "accepted", draft: "DRAFT-4" },
  },
  "idea.dismiss": {
    args: { idea: ids.proposal },
    result: { idea: ids.proposal, state: "dismissed" },
  },
  "idea.add": {
    args: { text: "Show the spend per tier", story: "DIPO-21" },
    result: { idea: ids.proposal, held: true },
  },
  "watchlist.add": {
    args: { title: "Slow scan", evidence: "packages/engine/src/scan/index.ts:1 slow" },
    result: { idea: ids.proposal, sightings: 1, due: false },
  },
  "watchlist.seen": {
    args: { idea: ids.proposal.slice(0, 12) },
    result: { idea: ids.proposal, sightings: 3, due: true },
  },
  "watchlist.drop": {
    args: { idea: ids.proposal.slice(0, 12) },
    result: { idea: ids.proposal, dropped: true },
  },
  "watchlist.file": {
    args: { idea: ids.proposal.slice(0, 12) },
    result: { idea: ids.proposal, state: "held" },
  },
  "note.dismiss": {
    args: { note: ids.proposal.slice(0, 12) },
    result: { note: ids.proposal, state: "dismissed" },
  },
  "nextUp.confirm": {
    args: { story: "DIPO-15" },
    result: { started: [{ story: "DIPO-15", key: ids.storyKey, run: ids.run }], skipped: [] },
  },
  "nextUp.decline": {
    args: { story: "DIPO-15" },
    result: { story: "DIPO-15", key: ids.storyKey, offered: ["DIPO-16"] },
  },
  "test.start": {
    args: { story: "DIPO-15" },
    result: {
      test: ids.test,
      head: testView.head,
      checkout: testView.checkout,
      steps: testView.steps,
      url: testView.url,
      shell: testView.shell,
    },
  },
  "test.record": {
    args: { test: ids.test, result: "fail", note: "Esc does not go back." },
    result: { test: ids.test, result: "fail" },
  },
  "chat.message": {
    args: { text: "Why does DIPO-15 wait?", context: { room: "desk", item: "DIPO-15" } },
    result: { thread: ids.run, outcome: "opened" },
  },
  "chat.interrupt": {
    args: { thread: ids.run },
    result: { interrupted: true, thread: ids.run, returned: ["Then the docs."] },
  },
  "chat.rewind": {
    args: { thread: ids.run, message: 4 },
    result: { thread: ids.run, text: "Can we fix 116 already?" },
  },
  "chat.cardDecline": {
    args: { thread: ids.run, card: 2, kind: "steer", target: "DIPO-512" },
    result: { thread: ids.run, card: 2 },
  },
  "chat.settings": {
    args: { thread: ids.run, model: "sonnet", effort: "medium" },
    result: { thread: ids.run, model: "sonnet", effort: "medium" },
  },
  "chat.compact": {
    args: { thread: ids.run },
    result: { thread: ids.run, messages: 14 },
  },
  "chat.resume": {
    args: { thread: ids.run },
    result: { thread: ids.run, title: "Unblock the skills-and-plugins decision" },
  },
  "planning.start": {
    args: { kind: "refine", goal: "Sharpen the criteria of the M3 drafts" },
    result: { run: ids.run, view: { ...planningView, state: "working", turns: 0 } },
  },
  "planning.message": {
    args: { text: "Split the second draft in two." },
    result: { run: ids.run, delivered: "next-turn" },
  },
  "planning.continue": {
    args: {},
    result: { run: ids.run, view: { ...planningView, state: "working", turns: 0 } },
  },
  "planning.record": {
    args: { kind: "choice", subject: "Which tier?", text: "M" },
    result: { run: ids.run, recorded: true },
  },
  "planning.answer": {
    args: { thread: ids.run, block: "q3", answers: [{ option: 0 }, { free: "Only the daemon." }] },
    result: { run: ids.run, block: "q3", delivered: "next-turn" },
  },
  "planning.end": {
    args: {},
    result: {
      run: ids.run,
      ended: "maintainer",
      refined: [{ story: "DIPO-31", message: "R15: the story has no test plan" }],
    },
  },
  "planning.confirm": {
    args: { proposal: 1 },
    result: {
      run: ids.run,
      proposal: 1,
      state: "filed",
      stories: ["DIPO-31"],
      flush: {
        state: "opened",
        branch: "dipo/backlog-20261106T090500",
        pr: "https://github.com/o/r/pull/7",
      },
    },
  },
  "planning.edit": {
    args: { proposal: 1, edited: { ...planningStoryProposal, tier: "S" } },
    result: { run: ids.run, proposal: 1 },
  },
  "planning.decline": {
    args: { proposal: 2 },
    result: { run: ids.run, proposal: 2, state: "declined" },
  },
  "story.ready": {
    args: { stories: ["DIPO-31", "DIPO-32"] },
    result: {
      queued: ["DIPO-31"],
      refused: [{ story: "DIPO-32", messages: ["R01a: the story has no acceptance criteria"] }],
      flush: {
        state: "opened",
        branch: "dipo/backlog-20261106T091000",
        pr: "https://github.com/o/r/pull/8",
      },
    },
  },
};

const officeReadFixtures: Record<string, { args: unknown; result: unknown }> = {
  "office.snapshot": { args: { office: ids.office }, result: officeSnapshot },
  "story.diff": {
    args: { office: ids.office, story: "DIPO-21" },
    result: {
      branch: "DIPO-21/work",
      base: "main",
      diff: "diff --git a/a.txt b/a.txt\n+one\n",
      truncated: false,
    },
  },
  "story.detail": {
    args: { office: ids.office, story: "DIPO-21" },
    result: {
      view: storyView,
      work: workView,
      runs: [
        {
          run: ids.run,
          agents: [ids.agent],
          role: "developer",
          tier: "M",
          model: "claude-sonnet",
          startedAt: "2026-10-12T08:22:00Z",
          usage: agentTotals,
        },
      ],
      verdicts: [
        {
          gate: ids.gate,
          run: ids.run,
          kind: "review",
          decision: "rejected",
          by: "rule",
          note: "blocking finding",
          at: "2026-10-12T08:50:00Z",
        },
        {
          gate: ids.gate,
          kind: "ready",
          decision: "rejected",
          by: "rule",
          failures: ["ready DIPO-21 failed R07: milestone is missing or does not exist"],
          at: "2026-10-12T08:10:00Z",
        },
      ],
      questions: [questionView],
    },
  },
  "work.outputRange": {
    args: { office: ids.office, run: ids.run, source: "verify", from: 0, to: 64 },
    result: { run: ids.run, source: "verify", from: 0, to: 64, text: "FAIL test/retry.test.ts" },
  },
  "work.prompt": {
    args: { office: ids.office, run: ids.run, agent: ids.agent },
    result: {
      run: ids.run,
      agent: ids.agent,
      texts: [
        { part: "system", text: "You are the developer." },
        { part: "message", text: "Story DIPO-21: retry the lookup." },
      ],
    },
  },
  "story.losses": {
    args: { office: ids.office, story: "DIPO-21" },
    result: {
      story: "DIPO-21",
      key: ids.storyKey,
      commits: [{ sha: "3f9a1c2", subject: "feat(DIPO-21): retry the lookup" }],
    },
  },
  "story.gate": {
    args: { office: ids.office, story: "DIPO-21" },
    result: {
      story: "DIPO-21",
      key: ids.storyKey,
      passed: false,
      failures: [
        {
          rule: "R07",
          message: "ready DIPO-21 failed R07: milestone is missing or does not exist",
        },
        {
          rule: "R11",
          message: "ready DIPO-21 failed R11: no declared scope; add at least one path with --ref",
        },
      ],
      rules: 31,
      touches: ["packages/tui/src/queue.tsx"],
    },
  },
  "office.chain": {
    args: { office: ids.office },
    result: {
      rows: [{ levels: [["DIPO-21"], ["DIPO-22", "DIPO-23"]], parked: "DIPO-21" }],
      nodes: [
        { story: "DIPO-21", key: ids.storyKey, state: "parked", unblocks: ["DIPO-22", "DIPO-23"] },
        { story: "DIPO-22", key: ids.storyKey, state: "waiting", unblocks: [] },
        { story: "DIPO-23", key: ids.storyKey, state: "waiting", unblocks: [] },
      ],
    },
  },
  "office.milestones": {
    args: { office: ids.office },
    result: {
      now: { canStart: [{ story: "DIPO-22", key: ids.storyKey }], waiting: 1, notReady: 0 },
      done: 1,
      milestones: [
        {
          id: "m-6",
          title: "M6 TUI v2",
          description: "The TUI of the design.",
          done: 1,
          total: 3,
          ready: 1,
          notYet: { unknowns: 0, waiting: 1, other: 0 },
          open: [
            { story: "DIPO-22", key: ids.storyKey },
            { story: "DIPO-23", key: ids.storyKey },
          ],
          chain: [{ levels: [["DIPO-22"], ["DIPO-23"]] }],
          next: { story: "DIPO-22", text: "a feature: close the gaps" },
        },
      ],
    },
  },
  "office.stats": {
    args: { office: ids.office },
    result: {
      office: ids.office,
      tables: [
        { table: "change_log", rows: 12_400, bytes: 7_900_000 },
        { table: "requests", rows: 31, bytes: 9_300 },
      ],
    },
  },
  "story.why": {
    args: { office: ids.office, story: "DIPO-535" },
    result: {
      at: 1_767_000_000_000,
      story: "DIPO-535",
      state: "stopped",
      cause: "The worker asked a question and waits for your answer: Which reader stays?",
      rule: "question-open",
      checked: [`Question ${ids.question} is open`, "Parked ambiguous-spec"],
      pattern: null,
      tried: [],
      recommended: { key: "t", rule: "a question parks the story until it is answered" },
      actions: [
        {
          key: "t",
          label: "Type an answer",
          primary: true,
          argv: ["answer", ids.question, "--office", ids.office],
          text: { flag: "--text" },
        },
      ],
    },
  },
  "story.page": {
    args: { office: ids.office, story: "DIPO-643" },
    result: {
      at: 1_767_000_000_000,
      story: "DIPO-643",
      title: "Show the story page",
      tier: null,
      milestone: null,
      role: null,
      lifecycle: "Refined",
      storyLine: null,
      description: null,
      now: { text: "It is Refined and has no Ready gate decision yet.", tone: "dim" },
      timeline: [{ step: "filed", state: "done", at: 1_766_800_000_000, ref: null }],
      criteria: [
        { n: 1, text: null, proof: { kind: "none", text: "Nothing proves it yet", tone: "dim" } },
      ],
      rounds: null,
      steers: [],
      history: [],
      cost: [],
      live: [],
      pr: null,
      diagnosis: null,
      actions: [
        {
          key: "Y",
          label: "Set Ready",
          primary: true,
          argv: ["ready", "DIPO-643", "--office", ids.office],
          text: null,
          confirm: false,
        },
      ],
    },
  },
  "office.profile": {
    args: { office: ids.office },
    result: {
      office: ids.office,
      scanned: true,
      scannedAt: "2026-10-23T10:00:00.000Z",
      commit: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
      fingerprint: "sha256:1f2e",
      level: "partial",
      nothingToStart: false,
      inferring: false,
      runRefusal: 'Verify is unresolved: add a "verify" script to package.json.',
      capabilities: [
        {
          name: "verify",
          status: "unresolved",
          confirmed: false,
          stale: false,
          pending: {
            command: "make check",
            commands: [["make", "check"]],
            cwd: ".",
            confidence: "low",
            modelConfidence: "medium",
            evidence: ["Makefile: target check runs the tests"],
            stale: false,
            run: ids.run,
            proposedAt: "2026-10-23T10:05:00.000Z",
          },
          fix: 'add a "verify" script, so code resolves it and the confirmation can go',
          cli: ["dipo office confirm accept verify", "dipo office confirm reject verify"],
        },
      ],
      deviations: [
        {
          code: "missing-test",
          message: 'No "test" script. Add one: it is required.',
          conflict: false,
          fix: 'add a "test" script',
        },
      ],
    },
  },
  "office.desk": {
    args: { office: ids.office },
    result: [
      {
        kind: "QUESTION",
        story: "DIPO-140",
        key: ids.storyKey,
        question: ids.question,
        detail: '"Keep the old flag?"',
        since: "2026-10-23T10:00:00.000Z",
        blocks: [],
        actions: [{ command: "work.answer", cli: `dipo answer ${ids.question} "<answer>"` }],
      },
      {
        kind: "MERGE",
        story: "DIPO-141",
        key: ids.storyKey,
        gate: ids.gate,
        pr: { number: 7, url: "https://github.com/o/r/pull/7", state: "open" },
        detail: "the release PR",
        since: "2026-10-23T10:00:00.000Z",
        blocks: ["DIPO-142"],
        actions: [],
        hand: "merge PR #7 by hand on GitHub",
      },
    ],
  },
  "office.ideas": {
    args: { office: ids.office, state: "passed" },
    result: [
      {
        id: "3f2a9c1b7d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8",
        origin: "proposal",
        story: "DIPO-140",
        title: "Cap the PR poll retry",
        text: "Story: As maintainer I want the PR poll to stop retrying so that a dead host is not hammered\nWhy: it retries at once",
        state: "passed",
        decidedBy: "audit",
        proposal: {
          found: "The poll retries a failed read at once, without a limit.",
          evidence: [{ file: "src/poll.ts", line: 42, quote: "retry();" }],
          sourceStory: "DIPO-140",
          storyLine:
            "As maintainer I want the PR poll to back off after a failed read so that a dead host is not hammered",
          proposed: "Back off the retry and cap it.",
          why: "A dead host gets one request per second.",
          serves: "tech-debt",
        },
        attempts: 0,
        createdAt: "2026-11-06T10:00:00.000Z",
        decidedAt: "2026-11-06T11:00:00.000Z",
      },
      {
        id: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        origin: "aside",
        title: "Rename the desk",
        text: "The desk could read better.",
        state: "held",
        attempts: 1,
        lastProblem: "the audit session failed: dipo stopped it",
        createdAt: "2026-11-06T10:00:00.000Z",
      },
    ],
  },
  "work.preview": {
    args: { office: ids.office, stories: ["DIPO-21"] },
    result: {
      refusals: [],
      story: { story: "DIPO-21", key: ids.storyKey },
      skipped: [],
      launch: {
        adapter: "claude-cli",
        branch: "DIPO-21/add-retry",
        runDir: "/home/me/code/shop/.git/dipo/runs/<run-id>",
        cwd: "/home/me/code/shop/.git/dipo/runs/<run-id>",
        argv: ["/home/me/.local/bin/claude", "-p", "--model", "sonnet"],
        role: "developer",
        model: "sonnet",
        effort: "medium",
        caps: { budgetTokens: 800_000, maxTurns: 120, maxMinutes: 60, loops: 4 },
        envNames: ["DIPO_RUN", "HOME", "PATH"],
        files: [{ name: "claude-settings.json", content: '{ "sandbox": { "enabled": true } }\n' }],
        systemFile: {
          path: "/home/me/code/shop/.git/dipo/runs/<run-id>/system.md",
          text: "You are a worker.\n",
        },
        taskMessage: "<story>\nDIPO-21 Add retry\n</story>\n",
      },
      problem: null,
    },
  },
  "office.memory": {
    args: { office: ids.office },
    result: {
      rules: [
        {
          text: "The code wins over a stale mock.",
          date: "2026-12-01",
          ref: "docs/design/tui-v2",
          line: 3,
          check: "its path is not on the base",
        },
      ],
      problems: [],
      watch: [
        {
          id: "3f2a9c1b7d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8",
          title: "Cap the PR poll retry",
          evidence: "src/pr-poll.ts:12 retries without a limit",
          sightings: ["2026-12-01T10:00:00.000Z", "2026-12-05T10:00:00.000Z"],
          firstSeen: "2026-12-01T10:00:00.000Z",
          lastSeen: "2026-12-05T10:00:00.000Z",
          ageDays: 9,
          state: "watching",
        },
      ],
    },
  },
  "chat.threads": {
    args: { office: ids.office },
    result: {
      threads: [
        {
          thread: ids.run,
          title: "Unblock the skills-and-plugins decision",
          n: 2,
          messages: 14,
          at: "2026-11-06T10:00:00.000Z",
          current: true,
        },
      ],
    },
  },
  "chat.history": {
    args: { office: ids.office, limit: 20 },
    result: {
      messages: [
        {
          text: "Why does DIPO-15 wait?",
          at: "2026-11-06T10:00:00.000Z",
          thread: ids.run,
          context: { room: "desk", item: "DIPO-15" },
          seq: 2,
          kind: "message",
          rewound: false,
        },
      ],
    },
  },
  "office.roles": {
    args: { office: ids.office },
    result: {
      office: ids.office,
      roles: [
        {
          name: "developer",
          purpose: "Builds a story",
          instructions: "Do the work.",
          kind: "code",
          model: "claude-sonnet-5-5",
          effort: "medium",
        },
      ],
      invalid: [{ path: ".dipo/roles/broken.md", problem: "key `purpose`: Required" }],
    },
  },
  "office.retro": {
    args: { office: ids.office, period: "30d" },
    result: {
      office: ids.office,
      period: "30d",
      headline: {
        merged: 4,
        costMicros: 12_300_000,
        perStoryMicros: 3_075_000,
        medianReadyToMergedMinutes: 306,
      },
      byTier: [
        {
          name: "M",
          stories: 5,
          costPerStoryMicros: 2_460_000,
          rounds: 0.6,
          loops: 0.8,
          readyToMergedMinutes: 306,
          high: [],
          behind: [{ story: "DIPO-21", key: ids.storyKey }],
        },
      ],
      byType: [],
      parks: [{ reason: "verify-failing", count: 2 }],
      parkRest: { reasons: 0, stories: 0 },
      unknownBefore: 20,
      groups: [
        {
          tier: "M",
          type: "feature",
          stories: 5,
          merged: 4,
          parks: { "verify-failing": 2 },
          loops: 4,
          reviewRounds: 3,
          reviewRoundsFailed: 1,
          ciAttempts: 1,
          conflictHandoffs: 0,
          costMicros: 12_300_000,
          timed: 4,
          readyToMergedMinutes: 306,
        },
      ],
      origins: { planned: 5, proposal: 2, unknown: 12 },
      rework: { merged: 9, rework: 2 },
      rejected: [{ by: "code", reason: "it is the same as an idea held already", count: 2 }],
      dismissed: 2,
      lines: ["Tier M, type feature: 5 stories, 4 merged"],
    },
  },
  "office.digest": {
    args: { office: ids.office, since: "2026-10-11T18:00:00Z" },
    result: {
      since: "2026-10-11T18:00:00Z",
      counts: { done: 2, parked: 1 },
      lines: ["DIPO-19 done", "DIPO-24 parked: verify-failing"],
    },
  },
};

/** A plain worker-output `work.output`: worker text, no `markers` (next to the marker below). */
export const workerOutputFixture = {
  work: workRef,
  source: "worker",
  from: 1007,
  to: 1024,
  text: "Running tests…\n",
};

const officeEventFixtures: Record<string, unknown> = {
  "story.state": {
    story: "DIPO-33",
    key: ids.storyKey,
    from: "Ready",
    to: "Refined",
    view: refinedStoryView,
    detail: refinedStoryView.gateMessages,
  },
  "story.renumbered": { key: ids.storyKey, from: "DRAFT-3", to: "DIPO-40", detectedBy: "engine" },
  "work.assigned": { work: workRef },
  "work.phase": { work: workRef, phase: "build", progress },
  "work.progress": { work: workRef, progress },
  // An engine marker (DIPO-95): the range holds exactly the flagged marker line.
  "work.output": {
    work: workRef,
    source: "worker",
    from: 1024,
    to: 1068,
    text: "[dipo] 2026-10-12T09:00:00.000Z phase build\n",
    markers: [{ from: 1024, to: 1068, kind: "phase", value: "build", at: "2026-10-12T09:00:00Z" }],
  },
  "work.observed": {
    work: workRef,
    signal: "no-output",
    since: "2026-10-12T09:01:00Z",
    clearedAt: "2026-10-12T09:02:00Z",
    view: workView,
  },
  "usage.updated": { work: workRef, usage, view: workView },
  "gate.reached": gateView,
  "gate.decided": { gate: ids.gate, decision: "approved", by: "maintainer" },
  "question.asked": questionView,
  "question.closed": { question: ids.question, answer: "Yes, a 404 is fine." },
  "story.parked": {
    story: "DIPO-26",
    key: ids.storyKey,
    work: workRef,
    reason: "ambiguous-spec",
    detail: "May the migration drop the old column?",
    from: "In Progress",
    lastGoodCommit: "4f2a9c1",
    actions: ["work.answer", "work.resume", "work.discard", "story.drop"],
  },
  "run.ended": {
    run: ids.run,
    kind: "story",
    ending: "done",
    endedAt: "2026-10-12T09:03:00Z",
    key: ids.storyKey,
    story: "DIPO-26",
  },
  "story.pr": {
    story: "DIPO-21",
    key: ids.storyKey,
    pr: { number: 142, url: "https://github.com/example/demo/pull/142", state: "open" },
  },
  "proposal.filed": {
    proposal: ids.proposal,
    kind: "follow-up",
    key: ids.storyKey,
    story: "DIPO-122",
    run: ids.run,
    title: "Split RunOutcomes",
  },
  "proposal.closed": { proposal: ids.proposal, key: ids.storyKey, state: "accepted" },
  "idea.passed": { idea: ids.proposal, origin: "proposal", story: "DIPO-21", title: "Split it" },
  "idea.answered": { idea: ids.proposal, state: "dismissed" },
  "idea.held": { idea: ids.proposal, origin: "quick", title: "Split it" },
  "idea.rejected": {
    idea: ids.proposal,
    origin: "aside",
    title: "Split it",
    by: "audit",
    reason: "the code does this already",
  },
  "note.closed": { note: ids.proposal, key: ids.storyKey, state: "dismissed" },
  "test.started": testView,
  "test.recorded": {
    test: ids.test,
    story: "DIPO-15",
    key: ids.storyKey,
    result: "fail",
    note: "Esc does not go back.",
  },
  "test.ended": { test: ids.test, story: "DIPO-15", key: ids.storyKey, reason: "new-head" },
  "planning.started": { run: ids.run, view: { ...planningView, state: "starting", turns: 0 } },
  "planning.output": {
    run: ids.run,
    from: 120,
    to: 168,
    text: "The second draft holds two stories: one for the\n",
    view: planningView,
  },
  "planning.updated": { run: ids.run, view: planningView },
  "chat.activity": {
    run: ids.run,
    thread: ids.run,
    activity: { kind: "tool-end", id: "toolu_1", tool: "Read", summary: "Read 92 lines", ok: true },
  },
  "chat.call": {
    run: ids.run,
    thread: ids.run,
    tool: "desk",
    input: "",
    size: 1200,
    ms: 14,
    outcome: "ok",
    kinds: [],
  },
  "planning.continued": {
    run: ids.run,
    previous: ids.run,
    reason: "context-full",
    view: { ...planningView, state: "working", turns: 0 },
  },
  "roles.changed": {},
  "background.changed": {
    item: {
      kind: "story-pr",
      ref: "PR #698",
      subject: "DIPO-512 · CI failed · attempt 2 of 3",
      state: "failed",
      ci: "failed",
      next: "retries at 10:35; after attempt 3 it goes to your Desk",
      since: "2026-11-10T15:23:00.000Z",
      url: "https://github.com/acme/widgets/pull/698",
    },
    line: "PR #698 CI failed",
    list: [
      {
        kind: "story-pr",
        ref: "PR #698",
        subject: "DIPO-512 · CI failed · attempt 2 of 3",
        state: "failed",
        ci: "failed",
        next: "retries at 10:35; after attempt 3 it goes to your Desk",
        since: "2026-11-10T15:23:00.000Z",
        url: "https://github.com/acme/widgets/pull/698",
      },
    ],
  },
  "lane.progress": {
    lane: {
      ops: [
        {
          op: 3,
          what: "an accepted idea filed as a draft",
          subject: "idea 4f2a9c1e",
          state: "pr",
          since: "2026-11-10T15:23:00.000Z",
        },
      ],
      pr: {
        number: 656,
        url: "https://github.com/acme/widgets/pull/656",
        ci: "running",
        autoMerge: true,
        merged: false,
      },
    },
  },
  "planning.ended": {
    run: ids.run,
    reason: "maintainer",
    view: {
      ...planningView,
      state: "ended",
      ended: "maintainer",
      endedAt: "2026-11-06T10:00:00.000Z",
    },
  },
};

// `dipo` field blocks (0010).
export const validFieldBlock = {
  branch: "DIPO-12/daemon-restart-keeps-workers",
  unknowns: [
    {
      q: "Does the host survive SIGKILL of the daemon?",
      status: "resolved",
      answer: "Yes, tested on macOS and Linux.",
    },
  ],
  test_plan: {
    entries: [
      {
        kind: "manual",
        check: "Kill the daemon during a run, start it again",
        expect: "The run continues and the TUI shows it",
      },
    ],
  },
  park: { reason: "by-maintainer", from: "Ready", note: "Waiting for Bun 1.4.3" },
};

export const invalidFieldBlocks: Record<string, unknown> = {
  "unknown key": { ...validFieldBlock, owner: "me" },
  "unknown nested key": {
    unknowns: [{ q: "Which port?", status: "open", owner: "me" }],
  },
  "answer: 5173": { unknowns: [{ q: "Which port?", status: "resolved", answer: 5173 }] },
  "test_plan with entries and not_applicable": {
    test_plan: { entries: [], not_applicable: "Docs only, nothing to run." },
  },
  "test_plan with neither": { test_plan: {} },
  "unknown lifecycle in park": { park: { reason: "by-maintainer", from: "Waiting", note: "n" } },
  "branch with uppercase slug": { branch: "DIPO-12/Daemon" },
  "branch slug over 40 characters": { branch: `DIPO-12/${"a".repeat(41)}` },
};

export const commandFixtures: Record<string, { args: unknown; result: unknown }> = {
  "office.open": {
    args: { path: "/Users/me/code/dipsaus-orchestrator" },
    result: {
      office: ids.office,
      registered: true,
      warnings: [
        "/Users/me/code/dipsaus-orchestrator is on a network filesystem (nfs); another machine opening it has its own state, and nothing guards its worktrees and branches.",
      ],
    },
  },
  "office.forget": { args: { office: ids.office }, result: { office: ids.office } },
  "office.init": {
    args: { office: ids.office },
    result: {
      office: ids.office,
      pr: { number: 12, url: "https://github.com/o/r/pull/12" },
      branch: "dipo/backlog-20261012T091500",
      leftAlone: ["DIPO-36"],
    },
  },
  "office.rescan": { args: {}, result: { scan: "started" } },
  "office.reloadConfig": {
    args: { office: ids.office },
    result: {
      office: ids.office,
      valid: false,
      errors: [
        {
          file: ".dipo/office.yaml",
          path: "caps.parallelRuns",
          expected: "integer",
          message: ".dipo/office.yaml: caps.parallelRuns: expected integer, got string",
        },
      ],
      configHash: "9f2c4e0b7a1d3f5e8c6b4a2d0e1f3a5c7b9d1e3f5a7c9e1b3d5f7a9c1e3b5d7f",
    },
  },
  "office.setPrivacy": {
    args: { office: ids.office, key: "storeCommandBodies", value: false },
    result: {
      office: ids.office,
      key: "storeCommandBodies",
      value: false,
      valid: true,
      errors: [],
      configHash: "9f2c4e0b7a1d3f5e8c6b4a2d0e1f3a5c7b9d1e3f5a7c9e1b3d5f7a9c1e3b5d7f",
    },
  },
  "daemon.stop": { args: { stopWorkers: false }, result: { state: "draining" } },
  "daemon.setLogLevel": { args: { level: "debug" }, result: { level: "debug" } },
  "daemon.resumeStarts": { args: {}, result: { state: "running" } },
  "daemon.update": { args: { office: ids.office }, result: { commit: "1a2b3c4d5e6f", commits: 3 } },
  ...officeCommandFixtures,
};

export const readFixtures: Record<string, { args: unknown; result: unknown }> = {
  ...appOfficeReadFixtures,
  "engine.hello": {
    args: { client: { name: "dipo-cli", version: "0.1.0" } },
    result: {
      engine: "0.1.0",
      daemon: "running",
      offices: [officeSummary],
      cursor: softwareCursor,
    },
  },
  "commands.describe": {
    args: {},
    result: {
      commands: [
        {
          name: "office.forget",
          args: {
            type: "object",
            properties: { office: { type: "string" }, from: { type: "string" } },
            required: ["office"],
          },
          result: { type: "object" },
          level: "software",
          confirm: true,
          irreversible: false,
        },
      ],
      reads: [
        {
          name: "daemon.status",
          args: { type: "object", properties: {} },
          result: { type: "object" },
        },
      ],
    },
  },
  "daemon.status": {
    args: {},
    result: {
      state: "running",
      pid: 4242,
      version: "0.1.0",
      uptimeMs: 60_000,
      socket: "/var/folders/xy/abc123/T/dipo/dipo.sock",
      loadedOffices: [ids.office],
      runningStories: 1,
      keepAwake: { held: true, reason: "1 active run" },
      upgradePending: false,
      buildCommit: "1a2b3c4d5e6f-dirty",
      engineBehind: [{ office: ids.office, name: "dipsaus-orchestrator", commits: 2 }],
      tools: {
        workerCli: "/Users/me/.local/bin/claude",
        backlog: "/opt/homebrew/bin/backlog",
        gh: "/opt/homebrew/bin/gh",
        git: "/usr/bin/git",
        // rg was not found on PATH, so it is absent.
      },
    },
  },
  ...officeReadFixtures,
};

export const eventFixtures: Record<string, unknown> = {
  "office.registered": { office: ids.office, path: officeSummary.path, name: officeSummary.name },
  "office.forgotten": { office: ids.office },
  "office.summary": officeSummary,
  "daemon.state": { from: "recovering", to: "running", reason: "recovered" },
  "scan.finished": {
    scripts: { verify: "bun run verify" },
    warnings: [],
    trigger: "rescan",
    level: "conforming",
    deviations: [],
    diff: ["~ verify: bun run test [standard, package.json scripts.test] -> bun run verify"],
  },
  "engine.notice": { level: "warn", code: "reconcile.mismatch", text: "DIPO-3 vanished." },
  "stream.mark": { caughtUp: true },
  ...officeEventFixtures,
};

const event = {
  cursor: officeCursor,
  at: "2026-10-12T09:00:00Z",
  type: "scan.finished",
  causedBy: ids.request,
  data: eventFixtures["scan.finished"],
};

export const clientFrameFixtures: Record<string, unknown> = {
  command: {
    kind: "command",
    requestId: ids.request,
    name: "office.open",
    args: commandFixtures["office.open"]?.args,
    origin: "cli",
  },
  "office command": {
    kind: "command",
    requestId: ids.request,
    office: ids.office,
    name: "office.rescan",
    args: {},
    origin: "conversation",
    confirmed: true,
  },
  read: { kind: "read", requestId: ids.request, name: "daemon.status", args: {} },
  subscribe: {
    kind: "subscribe",
    requestId: ids.request,
    stream: `office:${ids.office}`,
    after: officeCursor,
    filter: ["work.", "story."],
  },
  unsubscribe: { kind: "unsubscribe", stream: "software" },
};

export const serverFrameFixtures: Record<string, unknown> = {
  "command reply": {
    kind: "reply",
    reply: {
      ok: true,
      requestId: ids.request,
      result: { scan: "started" },
      changed: true,
      cursor: officeCursor,
    },
  },
  "read reply": { kind: "reply", reply: { ok: true, requestId: ids.request, result: {} } },
  "error reply": {
    kind: "reply",
    reply: {
      ok: false,
      requestId: ids.request,
      error: {
        code: "database.unavailable",
        message: "The state database is damaged. No office is loaded.",
        retryable: false,
        details: { reason: "damaged" },
      },
    },
  },
  events: { kind: "events", events: [event] },
};

export const malformedClientFrames: Record<string, unknown> = {
  "unknown kind": { kind: "hello", requestId: ids.request },
  // The auth frame went with the browser listener (0005): the Unix socket needs none.
  "auth with code": { kind: "auth", requestId: ids.request, code: "c0de" },
  "auth with token": { kind: "auth", requestId: ids.request, token: "t0ken" },
  "bad request id": { kind: "read", requestId: "not-a-ulid", name: "daemon.status", args: {} },
  "bad origin": { ...(clientFrameFixtures["command"] as object), origin: "robot" },
  "bad stream": { kind: "unsubscribe", stream: "office:nope" },
};

export const malformedServerFrames: Record<string, unknown> = {
  "unknown kind": { kind: "push", events: [] },
  "empty events": { kind: "events", events: [] },
  "command reply without changed and result": { kind: "reply", reply: { ok: true } },
};
