// The prechecks a chat card is held to (0026, DIPO-595): the checks `work.resume` and `work.run` make
// before they act, taken out of their handlers and read here against the office's state when a card's
// answer is read. The handlers call the same functions, so a card never offers a command that its
// own handler would refuse. Nothing is written or sent.

import { CommandError } from "../commands/errors";
import type { OfficeHandle } from "../db/office";
import { resolveStoryRef } from "../records/story-keys";

import type { CardCheck, CardPrechecks } from "./chat-cards";
import type { Resumption } from "./resumption";
import type { WorkRun } from "./work-run";

/** What the card prechecks read: the resumption and the run command, which are built after the chat. */
export interface CardPrecheckSources {
  readonly resumption: () => Resumption | undefined;
  readonly workRun: () => WorkRun | undefined;
}

/** The prechecks of `office`, each as one read of its state. */
export function cardPrechecks(office: OfficeHandle, sources: CardPrecheckSources): CardPrechecks {
  const identity = (story: string) => {
    const found = resolveStoryRef(office, story);
    if (!found.ok) throw new Error(found.error.message);
    return { key: found.key, story: found.story };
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
    run: (story): CardCheck => {
      const workRun = sources.workRun();
      if (workRun === undefined) throw new Error("this office has no run");
      const refusal = workRun.precheck(office, identity(story));
      return refusal === null ? { ok: true } : { ok: false, refusal };
    },
  };
}
