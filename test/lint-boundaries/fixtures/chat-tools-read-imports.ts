// What the chat's tool module may import (0025): the read views, the read-only handle's type, the
// secret scrub, the git object reader and the endpoint's types. None of it is a write path.

import type { McpTools } from "../box/mcp";
import type { ProxyOwner } from "../box/model-proxy";
import { isSecretPath, scrubResultText } from "../context/secrets";
import type { OfficeHandle } from "../db/office";
import { type GitObjectReader, OBJECT_FILE_MAX_BYTES } from "../git/objects";
import {
  actionsJobOf,
  CodeHostError,
  type GithubReads,
  type HostPr,
  type PrCheck,
} from "../platform/host";
import { storedFeedbackOf } from "../records/open-feedback";
import { activeStoryViews } from "../views/story";

import { storyFactsOf } from "./chat-facts";

export const read = [
  isSecretPath,
  scrubResultText,
  storedFeedbackOf,
  activeStoryViews,
  storyFactsOf,
];

export const github = [actionsJobOf, CodeHostError];
export type Github = [GithubReads, HostPr, PrCheck];
export const limit = OBJECT_FILE_MAX_BYTES;
export type Read = [McpTools, ProxyOwner, OfficeHandle, GitObjectReader];
