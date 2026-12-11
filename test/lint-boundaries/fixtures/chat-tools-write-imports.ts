// A tool module of the chat that reaches for every write path 0025 forbids it: each import is one
// diagnostic of the boundary rule when this file is packages/engine/src/run/chat-tools.ts.

import { execute } from "../commands/execute";
import type { CommandContext } from "../commands/registry";
import { runBacklog } from "../backlog/runner";
import type { StoryStore } from "../story-store";
import { systemSpawn } from "../platform/process";
import type { CodeHost } from "../platform/host";
import { pushRef } from "../git/write";
import { OfficeGit } from "../git";
import { runGitStep } from "../git/runner";
import { HARDENED_CONFIG } from "../git/hardened";
import { CheckBoxes } from "../box/check-box";
import { spawn } from "node:child_process";

export const reached = [
  execute,
  runBacklog,
  systemSpawn,
  pushRef,
  OfficeGit,
  runGitStep,
  HARDENED_CONFIG,
  spawn,
  CheckBoxes,
];
export type Reached = [CommandContext, StoryStore, CodeHost];
