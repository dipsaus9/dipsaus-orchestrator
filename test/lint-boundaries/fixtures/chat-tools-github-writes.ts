// A tool module of the chat that reaches for GitHub's write side (0025): each import of the host's
// write types and each call of a write method is one diagnostic of the boundary rules when this
// file is packages/engine/src/run/chat-tools.ts.

import type { AutoMergeHost, CiRerunHost, CodeHost, NewPr, PrReviewHost } from "../platform/host";
import { GhHost } from "../platform/host";

export const host = new GhHost({} as never);
export type Reached = [AutoMergeHost, CiRerunHost, CodeHost, NewPr, PrReviewHost];

export async function writes(github: Record<string, (...args: unknown[]) => Promise<unknown>>) {
  await github.commentPr?.("o/r", 1, "body");
  await github.createPr?.("o/r", {});
  await github.updatePr?.("o/r", 1, {});
  await github.closePr?.("o/r", 1, "why");
  await github.enableAutoMerge?.("o/r", 1, {});
  await github.disableAutoMerge?.("o/r", 1);
  await github.rerunFailedJobs?.("o/r", "1");
}
