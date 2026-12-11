// A fixture of `office.memory` (DIPO-602): two rules, one marked `check`, a refused line, and a stale
// and a due watch item. The Roles and Retro rooms and `/memory` draw this one answer.

export const MEMORY = {
  rules: [
    {
      text: "The code wins over a stale mock",
      date: "2026-12-07",
      ref: "docs/design/tui-v2/spec.md",
      line: 3,
    },
    {
      text: "Keep PRs small",
      date: "2026-05-01",
      line: 4,
      check: "decided 220 days ago, more than 180",
    },
  ],
  problems: [".dipo/memory.md:5: a rule needs a date"],
  watch: [
    {
      id: "01J9ZK5Q8W3V4X6Y7Z8A9B0WAT1",
      title: "Retro rows never wrap",
      evidence: "packages/tui/src/retro.tsx:200 the row is cut",
      sightings: [
        "2026-12-01T09:00:00.000Z",
        "2026-12-04T09:00:00.000Z",
        "2026-12-08T09:00:00.000Z",
      ],
      firstSeen: "2026-12-01T09:00:00.000Z",
      lastSeen: "2026-12-08T09:00:00.000Z",
      ageDays: 10,
      state: "watching",
      due: true,
    },
    {
      id: "01J9ZK5Q8W3V4X6Y7Z8A9B0WAT2",
      title: "Old gap",
      evidence: "packages/engine/src/x.ts:1 odd",
      sightings: ["2026-10-01T09:00:00.000Z"],
      firstSeen: "2026-10-01T09:00:00.000Z",
      lastSeen: "2026-10-01T09:00:00.000Z",
      ageDays: 71,
      state: "stale",
    },
  ],
};
