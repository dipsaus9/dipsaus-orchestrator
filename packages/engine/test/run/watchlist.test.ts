// The watch list (0028, DIPO-600), on a fixture-built test database with a scripted audit worker:
// `watchlist.add` lists a gap as a watching idea with its evidence and first sighting, and refuses
// a 21st; `watchlist.seen` adds a sighting and the third marks the item due; `watchlist.drop`
// removes it; `watchlist.file` moves it to held, so the audit takes it, and the story it became is
// linked back. A watching item is never audited.

import { describe, expect, it } from "bun:test";

import { type IdeaView, RequestId, WATCH_LIMIT } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { recordDraftId } from "../../src/backlog/lane/propose";
import { executeCommand } from "../../src/commands/execute";
import { stateOfficeDirectory } from "../../src/commands/offices";
import { buildRegistry } from "../../src/commands/registry";
import { MemoryRequestTable } from "../../src/commands/requests";
import { OFFICE_DEFAULTS } from "../../src/config";
import type { OfficeHandle } from "../../src/db/office";
import { answerIdea, ideaViews } from "../../src/records/ideas";
import { IdeaAudits, type AuditSessionRequest, auditRef } from "../../src/run/idea-audits";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { viewsFeature } from "../overview/views-feature";

const STORY_LINE =
  "As maintainer I want the scan to stop re-reading every file so that a large repository opens quickly";

interface World {
  readonly t: TestState;
  readonly office: OfficeHandle;
  readonly audits: IdeaAudits;
  readonly requests: AuditSessionRequest[];
  n: number;
}

function world(t: TestState): World {
  const office = addOffice(t);
  const requests: AuditSessionRequest[] = [];
  const audits = new IdeaAudits({
    clock: t.clock,
    offices: { get: () => office, config: () => OFFICE_DEFAULTS },
    runner: () => ({
      run: async (request) => {
        requests.push(request);
        return {
          kind: "answered",
          runId: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0AUD",
          answer: {
            ideas: request.ideas.map((idea) => ({
              idea: auditRef(idea),
              verdict: "pass",
              found: "The scan re-reads every file.",
              evidence: [{ file: "src/scan/index.ts", line: 1 }],
              storyLine: STORY_LINE,
              proposed: "Cache the file hashes.",
              why: "A large repository opens slowly.",
              serves: "tech-debt",
            })),
          },
        };
      },
    }),
  });
  return { t, office, audits, requests, n: 0 };
}

const withWorld = (fn: (w: World) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(world(t));
    } finally {
      t.state.close();
    }
  });

/** Sends one command through a registry with the audits' feature. */
async function send(w: World, name: string, args: unknown) {
  w.n += 1;
  return await executeCommand(
    {
      registry: buildRegistry([viewsFeature, w.audits.feature]),
      offices: stateOfficeDirectory(w.t.state),
      clock: w.t.clock,
      ids: w.t.ids,
      softwareRequests: new MemoryRequestTable(w.t.clock),
    },
    {
      requestId: RequestId.parse(`01J9ZK5Q8W3V4X6Y7Z${String(w.n).padStart(8, "0")}`),
      name,
      args,
      origin: "cli",
      office: w.office.officeId,
      confirmed: false,
    },
  );
}

const EVIDENCE = "packages/engine/src/scan/index.ts:1 slow";

async function add(w: World, title = "Slow scan", evidence = EVIDENCE): Promise<string> {
  const reply = await send(w, "watchlist.add", { title, evidence });
  if (!reply.ok) throw new Error(`add failed: ${reply.error.code}`);
  return (reply.result as { idea: string }).idea;
}

const views = (w: World): IdeaView[] => w.office.deferred(() => ideaViews(w.office));

describe("watchlist.add", () => {
  it("stores a watching item with its title, evidence and first sighting", () =>
    withWorld(async (w) => {
      const id = await add(w);
      const [item, ...rest] = views(w);
      expect(rest).toEqual([]);
      expect(item).toMatchObject({
        id,
        origin: "watch",
        state: "watching",
        title: "Slow scan",
        text: EVIDENCE,
        attempts: 0,
      });
      expect(item?.sightings).toEqual([new Date(w.t.clock.now()).toISOString()]);
      expect(item?.due).toBeUndefined();
    }));

  it("has no thread when no thread is open", () =>
    withWorld(async (w) => {
      await add(w);
      expect(views(w)[0]?.thread).toBeUndefined();
    }));

  it("refuses a 21st watching item naming the limit, and the same item twice", () =>
    withWorld(async (w) => {
      for (let i = 1; i <= WATCH_LIMIT; i++) await add(w, `Gap ${i}`);
      const full = await send(w, "watchlist.add", { title: "Gap 21", evidence: EVIDENCE });
      expect(full).toMatchObject({ ok: false, error: { code: "watch.full" } });
      const message = full.ok ? "" : full.error.message;
      expect(message).toContain("20 items");
      expect(message).toContain("watchlist drop");
      expect(message).toContain("watchlist file");
      expect(views(w)).toHaveLength(WATCH_LIMIT);
      const again = await send(w, "watchlist.add", { title: "Gap 1", evidence: EVIDENCE });
      expect(again).toMatchObject({ ok: false, error: { code: "watch.exists" } });
    }));

  it("refuses evidence that does not start with a file and a line", () =>
    withWorld(async (w) => {
      for (const evidence of ["slow", "file.ts slow", "file.ts:0 slow", "a.ts:1\nb"]) {
        const reply = await send(w, "watchlist.add", { title: "Slow", evidence });
        expect(reply).toMatchObject({ ok: false, error: { code: "args.invalid" } });
      }
      expect(views(w)).toEqual([]);
    }));

  it("is never audited while it watches", () =>
    withWorld(async (w) => {
      await add(w);
      w.audits.retryAll([w.office.officeId as never]);
      await w.audits.idle();
      expect(w.requests).toEqual([]);
      expect(views(w)[0]?.state).toBe("watching");
    }));
});

describe("watchlist.seen, drop and file", () => {
  it("adds a sighting, and the third marks the item due", () =>
    withWorld(async (w) => {
      const id = await add(w);
      const prefix = id.slice(0, 8);
      const second = await send(w, "watchlist.seen", { idea: prefix });
      expect(second).toMatchObject({ ok: true, result: { idea: id, sightings: 2, due: false } });
      const third = await send(w, "watchlist.seen", { idea: prefix });
      expect(third).toMatchObject({ ok: true, result: { idea: id, sightings: 3, due: true } });
      const [item] = views(w);
      expect(item?.sightings).toHaveLength(3);
      expect(item?.due).toBe(true);
      expect(item?.state).toBe("watching");
    }));

  it("drops the item, and refuses it afterwards", () =>
    withWorld(async (w) => {
      const id = await add(w);
      expect(await send(w, "watchlist.drop", { idea: id })).toMatchObject({
        ok: true,
        result: { idea: id, dropped: true },
      });
      expect(views(w)).toEqual([]);
      expect(await send(w, "watchlist.seen", { idea: id })).toMatchObject({
        ok: false,
        error: { code: "idea.unknown" },
      });
      // A dropped item frees its place on the list.
      for (let i = 1; i <= WATCH_LIMIT; i++) await add(w, `Gap ${i}`);
      const first = views(w)[0]?.id ?? "";
      await send(w, "watchlist.drop", { idea: first });
      expect(await send(w, "watchlist.add", { title: "Gap 21", evidence: EVIDENCE })).toMatchObject(
        { ok: true },
      );
    }));

  it("sends a filed item through the audit and links the story it became", () =>
    withWorld(async (w) => {
      const id = await add(w);
      await send(w, "watchlist.seen", { idea: id });
      await send(w, "watchlist.seen", { idea: id });
      const filed = await send(w, "watchlist.file", { idea: id });
      expect(filed).toMatchObject({ ok: true, result: { idea: id, state: "held" } });
      await w.audits.idle();
      expect(w.requests).toHaveLength(1);
      const [passed] = views(w);
      expect(passed).toMatchObject({ id, origin: "watch", state: "passed", decidedBy: "audit" });
      expect(passed?.sightings).toHaveLength(3);
      expect(passed?.due).toBeUndefined();
      // The maintainer's accept files the draft, and the item records it.
      w.office.immediate(() => answerIdea(w.office, id, "accepted", w.t.clock.now()));
      recordDraftId(w.office, id, "DRAFT-7");
      expect(views(w)[0]).toMatchObject({ answer: "accepted", draft: "DRAFT-7" });
      // A filed item is no longer on the list.
      expect(await send(w, "watchlist.seen", { idea: id })).toMatchObject({
        ok: false,
        error: { code: "watch.notWatching" },
      });
      expect(await send(w, "watchlist.file", { idea: id })).toMatchObject({
        ok: false,
        error: { code: "watch.notWatching" },
      });
    }));

  it("names an unknown item", () =>
    withWorld(async (w) => {
      expect(await send(w, "watchlist.file", { idea: "deadbeef" })).toMatchObject({
        ok: false,
        error: { code: "idea.unknown" },
      });
    }));
});
