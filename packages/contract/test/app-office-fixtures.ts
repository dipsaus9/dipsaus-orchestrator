// The fixtures of the Mac app's reads (0030): the golden JSON the CLI commits under
// `packages/cli/test/fixtures/app/`, which the CLI's tests and the app's Swift tests decode too, so
// one file is the example of each answer.

import { readFileSync } from "node:fs";

/** The office of the golden files (`OFFICE` of `fixtures.ts`). */
const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D";

function golden(name: string): unknown {
  const url = new URL(`../../cli/test/fixtures/app/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as unknown;
}

const { daemon: _daemon, ...pulse } = golden("pulse") as Record<string, unknown>;

export const appOfficeReadFixtures: Record<string, { args: unknown; result: unknown }> = {
  "office.attention": {
    args: { office: OFFICE },
    result: {
      at: 1767002400000,
      forYou: 7,
      later: { count: 1, kinds: { notes: 1 } },
      items: golden("desk"),
    },
  },
  "office.pulse": { args: { office: OFFICE }, result: pulse },
  "office.board": { args: { office: OFFICE }, result: golden("board") },
  "office.briefing": {
    args: { office: OFFICE, since: 1766966400000 },
    result: golden("briefing"),
  },
  "office.insights": { args: { office: OFFICE, days: 30 }, result: golden("insights") },
  "office.plan": { args: { office: OFFICE }, result: golden("plan") },
  "usage.today": {
    args: {},
    result: {
      at: 1767002400000,
      spendToday: 5.3,
      offices: [
        { office: OFFICE, spendToday: 4.1 },
        { office: "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C2E", spendToday: 1.2 },
      ],
    },
  },
};
