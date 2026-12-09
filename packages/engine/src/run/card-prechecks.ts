// The prechecks a chat card is held to (0026, DIPO-595, DIPO-604): the checks `work.resume`, `work.run`,
// `gate.approve`, `gate.reject`, `daemon.update` and `daemon.resumeStarts` make before they act, taken out of their handlers and read here against the office's state when a card's
// answer is read. The handlers call the same functions, so a card never offers a command that its
// own handler would refuse. Nothing is written or sent.

import { CommandError } from "../commands/errors";
import type { OfficeHandle } from "../db/office";
import { gatePrecheck } from "../run-state/gate-precheck";
import { resolveStoryRef } from "../records/story-keys";
import { openMaintainerMergeGate } from "../run-state/gates";
import type { SelfUpdate } from "../update/self-update";
import type { OfficeId } from "@dipsaus-orchestrator/contract";

import type { CardCheck, CardPrechecks } from "./chat-cards";
import type { Resumption } from "./resumption";
import { resumeStartsPrecheck, type StartsPaused } from "./starts-paused";
import type { WorkRun } from "./work-run";

/** What the card prechecks read: the resumption and the run command, which are built after the chat. */
export interface CardPrecheckSources {
  readonly resumption: () => Resumption | undefined;
  readonly workRun: () => WorkRun | undefined;
  /** The update service, built with the features; null when this daemon cannot update. */
  readonly update: () => Pick<SelfUpdate, "precheck"> | null | undefined;
  readonly startsPaused: () => Pick<StartsPaused, "state"> | undefined;
  /** The lifecycle's `database.unavailable`, or null. */
  readonly unavailable: () => { code: string; message: string; details?: unknown } | null;
}

/** How many characters of a head a card shows and binds. */
const HEAD_SHOWN = 12;

/** The prechecks of `office`, each as one read of its state. */
export function cardPrechecks(office: OfficeHandle, sources: CardPrecheckSources): CardPrechecks {
  const identity = (story: string) => {
    const found = resolveStoryRef(office, story);
    if (!found.ok) throw new Error(found.error.message);
    return { key: found.key, story: found.story };
  };
  /** The story's merge gate that waits for the maintainer, held to the decision's precheck. */
  const gateCheck = (
    story: string,
    input: { decision: "approve" | "reject"; note?: string },
  ): CardCheck => {
    const { key, story: id } = identity(story);
    const gate = openMaintainerMergeGate(office, key);
    if (gate === null)
      return { ok: false, refusal: `no merge gate of ${id} waits for the maintainer` };
    const checked = gatePrecheck(office, gate.gate, input);
    if (checked instanceof CommandError) return { ok: false, refusal: checked.message };
    if (gate.head === "") return { ok: false, refusal: `the gate ${gate.gate} has no head` };
    const head = gate.head.slice(0, HEAD_SHOWN);
    const verb = input.decision === "approve" ? "approves" : "rejects";
    return {
      ok: true,
      args: { gate: gate.gate, head },
      consequence: `${verb} ${id} at ${head.slice(0, 8)}, gate ${gate.gate}`,
    };
  };
  return {
    resume: (story, args): CardCheck => {
      const resumption = sources.resumption();
      if (resumption === undefined) throw new Error("this office has no resume");
      const checked = resumption.precheck(office, identity(story), {
        story: identity(story).story,
        ...args,
      });
      if (checked instanceof CommandError) return { ok: false, refusal: checked.message };
      return checked.caps === null ? { ok: true } : { ok: true, caps: checked.caps };
    },
    approve: (story, args) => gateCheck(story, { decision: "approve", ...args }),
    reject: (story, args) => gateCheck(story, { decision: "reject", ...args }),
    update: (): CardCheck => {
      const update = sources.update();
      if (update === undefined || update === null) throw new Error("this daemon cannot update");
      const refused = update.precheck(office.officeId as OfficeId);
      return refused === null
        ? { ok: true, args: { office: office.officeId }, consequence: "updates and restarts dipo" }
        : { ok: false, refusal: refused.message };
    },
    resumeStarts: (): CardCheck => {
      const paused = sources.startsPaused();
      if (paused === undefined) throw new Error("this office has no starts paused");
      const refused = resumeStartsPrecheck({
        unavailable: sources.unavailable(),
        paused: paused.state(office.officeId as OfficeId),
      });
      return refused === null
        ? { ok: true, consequence: "lifts the starts paused in every office" }
        : { ok: false, refusal: refused.message };
    },
    run: (story): CardCheck => {
      const workRun = sources.workRun();
      if (workRun === undefined) throw new Error("this office has no run");
      const refusal = workRun.precheck(office, identity(story));
      return refusal === null ? { ok: true } : { ok: false, refusal };
    },
  };
}
