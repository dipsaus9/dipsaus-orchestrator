// The golden JSON of the Mac app's commands (0030, cli-json.md), under `test/fixtures/app/`: each
// file parses with its contract schema to exactly itself, so no field is unknown to the schema and
// none is missing. The Swift tests decode the same files.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import {
  AppDeskItem,
  AppError,
  DoctorOutput,
  OfficesOutput,
  officeBoard,
  officeBriefing,
  officeInsights,
  officePlan,
  PulseOutput,
} from "@dipsaus-orchestrator/contract";

function golden(name: string): unknown {
  const url = new URL(`../test/fixtures/app/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as unknown;
}

const SCHEMAS: readonly [string, { parse: (value: unknown) => unknown }][] = [
  ["offices", OfficesOutput],
  ["pulse", PulseOutput],
  ["pulse-stopped", PulseOutput],
  ["desk", AppDeskItem.array()],
  ["board", officeBoard.result],
  ["briefing", officeBriefing.result],
  ["doctor", DoctorOutput],
  ["doctor-stopped", DoctorOutput],
  ["insights", officeInsights.result],
  ["plan", officePlan.result],
  ["error", AppError],
];

describe("the app's golden JSON", () => {
  for (const [name, schema] of SCHEMAS) {
    it(`${name}.json parses with its schema to itself`, () => {
      const value = golden(name);
      expect(schema.parse(value)).toEqual(value);
    });
  }
});
