// The desk notification reads `office.desk` itself (DIPO-357); that is the engine's own read, so
// it asks the surface for it as internal and writes no request line (DIPO-320).

import { describe, expect, it } from "bun:test";

import type { DeskItem, OfficeId, ReadReply, ReadRequest } from "@dipsaus-orchestrator/contract";
import { createLogger } from "../../src/log/logger";
import { DeskNotifier, watchDesk } from "../../src/overview/desk-notify";
import { ManualClock } from "@dipsaus-orchestrator/testkit";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;

describe("the desk notification's read", () => {
  it("is asked as the engine's own read", async () => {
    const asked: { request: ReadRequest; options: unknown }[] = [];
    const listeners: ((office: OfficeId) => void)[] = [];
    const logger = createLogger({ clock: new ManualClock(), sinks: [], component: "test" });
    const stop = watchDesk({
      surface: {
        onOfficeChanged: (listener) => {
          listeners.push(listener);
          return () => undefined;
        },
        executeRead: async (request, options) => {
          asked.push({ request, options });
          return { ok: true, requestId: request.requestId, result: { items: [] } } as ReadReply;
        },
        officeSummary: () => undefined,
      },
      notifier: new DeskNotifier({ post: async () => undefined, logger }),
      announce: () => undefined,
      logger,
      nextId: () => "01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    });
    for (const listener of listeners) listener(OFFICE);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    stop();
    expect(asked).toEqual([
      {
        request: expect.objectContaining({ name: "office.desk", args: { office: OFFICE } }),
        options: { internal: true },
      },
    ]);
  });
});

const item = (story: string, kind = "NEXT UP"): DeskItem =>
  ({
    kind,
    story,
    detail: "d",
    since: "2026-12-10T00:00:00.000Z",
    blocks: [],
    actions: [],
  }) as unknown as DeskItem;

describe("the desk's change notice (DIPO-610)", () => {
  const logger = createLogger({ clock: new ManualClock(), sinks: [], component: "test" });

  it("tells a change at the first read and for an added or removed item, not for the same items", async () => {
    const posted: string[] = [];
    const notifier = new DeskNotifier({
      post: async (notice) => {
        posted.push(notice.body);
      },
      logger,
    });
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-1")])).toBe(true);
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-1")])).toBe(false);
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-1"), item("DIPO-2")])).toBe(true);
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-2")])).toBe(true);
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-2")])).toBe(false);
    // Each added item posts once; the first read and a removal post nothing.
    expect(posted).toEqual(["DIPO-2 · NEXT UP: d"]);
  });

  it("tells a change without a way to post a notification", async () => {
    const notifier = new DeskNotifier({ logger });
    expect(await notifier.observe(OFFICE, "demo", [item("DIPO-1")])).toBe(true);
    expect(await notifier.observe(OFFICE, "demo", [])).toBe(true);
    expect(await notifier.observe(OFFICE, "demo", [])).toBe(false);
  });

  it("announces once per change of the items, as the office changes", async () => {
    const listeners: ((office: OfficeId) => void)[] = [];
    let items: DeskItem[] = [item("DIPO-1")];
    const announced: OfficeId[] = [];
    const stop = watchDesk({
      surface: {
        onOfficeChanged: (listener) => {
          listeners.push(listener);
          return () => undefined;
        },
        executeRead: async (request) =>
          ({ ok: true, requestId: request.requestId, result: items }) as ReadReply,
        officeSummary: () => undefined,
      },
      notifier: new DeskNotifier({ logger }),
      announce: (office) => announced.push(office),
      logger,
      nextId: () => "01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    });
    const changed = async () => {
      for (const listener of listeners) listener(OFFICE);
      for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    await changed();
    await changed();
    expect(announced).toEqual([OFFICE]);
    items = [];
    await changed();
    await changed();
    stop();
    expect(announced).toEqual([OFFICE, OFFICE]);
  });
});
