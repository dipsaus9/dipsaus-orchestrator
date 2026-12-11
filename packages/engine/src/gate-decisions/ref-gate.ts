// The Ready gate at a ref, for the chat's `gate` tool (DIPO-591, 0025): the story as the ref's tree
// has it, evaluated without storing anything. The ref's code is extracted with `git archive` of its
// sha (`stageBoxCode`, no tree attributes) into a temp folder of the daemon's, which no worker can
// write, and read by the same `readGateInput` the base's gate uses. It never calls
// `storeGateDecision`: nothing is recorded.

import type { Clock, OfficeId, Spawn, StoryId } from "@dipsaus-orchestrator/contract";

import { stageBoxCode } from "../box/code";
import type { OfficeConfig } from "../config";
import type { OfficeGit } from "../git/office";
import type { StoryStore } from "../story-store/store";
import type { GateResult, GateRole } from "../gate/types";
import { evaluationOf, gateConfigOf } from "./feature";
import { readGateInput, StoryNotFoundError } from "./read";

/** What the chat's tool may ask of the gate: a story at a resolved sha, and nothing of how. */
export interface GatePort {
  /** The gate's result for `story` in the tree of `sha`; throws a `GateRefError` the tool reads out. */
  evaluate(sha: string, story: string): Promise<GateResult>;
}

/** The reason the gate could not run at the ref, in words for the chat. */
export class GateRefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GateRefError";
  }
}

export interface RefGateDeps {
  readonly git: { forOffice(office: OfficeId): OfficeGit | undefined };
  readonly stories: StoryStore;
  readonly config: (office: OfficeId) => OfficeConfig | undefined;
  readonly roster: (office: OfficeId) => readonly GateRole[];
  readonly spawn: Spawn;
  readonly clock: Clock;
  /** dipo's temp root; the extracted folder is made in it and removed after the read. */
  readonly tmpRoot: string;
}

/** The gate port of one office. */
export function refGateOf(deps: RefGateDeps, office: OfficeId): GatePort | undefined {
  const git = deps.git.forOffice(office);
  const config = deps.config(office);
  if (git === undefined || config === undefined) return undefined;
  return {
    evaluate: async (sha, story) => {
      const staged = await stageBoxCode(
        { spawn: deps.spawn, clock: deps.clock },
        {
          git,
          commit: sha,
          files: [],
          source: "",
          tmpRoot: deps.tmpRoot,
          ignoreTreeAttributes: true,
        },
      );
      try {
        const input = await readGateInput(deps.stories, staged.dir, story, gateConfigOf(config));
        return evaluationOf(story as StoryId, { ...input, roster: deps.roster(office) }).result;
      } catch (error) {
        if (error instanceof StoryNotFoundError) {
          throw new GateRefError(`${story} is not in the tree of ${sha.slice(0, 8)}.`);
        }
        throw new GateRefError(
          `the gate cannot read ${story} at ${sha.slice(0, 8)}: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        await staged.remove();
      }
    },
  };
}
