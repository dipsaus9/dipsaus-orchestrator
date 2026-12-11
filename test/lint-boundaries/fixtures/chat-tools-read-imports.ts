// What the chat's tool module may import (0025): the read views, the read-only handle's type, the
// secret scrub, the git object reader and the endpoint's types. None of it is a write path.

import type { McpTools } from "../box/mcp";
import type { ProxyOwner } from "../box/model-proxy";
import { isSecretPath, scrubResultText } from "../context/secrets";
import type { OfficeHandle } from "../db/office";
<<<<<<< 3c722af79031e125de95713ea46a68e8a4e0acae
import {
  actionsJobOf,
  CodeHostError,
  type GithubReads,
  type HostPr,
  type PrCheck,
} from "../platform/host";
=======
import { type GitObjectReader, OBJECT_FILE_MAX_BYTES } from "../git/objects";
>>>>>>> 299addc5168762c13d2fd3f67e77c6a28e76b35f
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
<<<<<<< 3c722af79031e125de95713ea46a68e8a4e0acae
export type Read = [McpTools, ProxyOwner, OfficeHandle];

export const github = [actionsJobOf, CodeHostError];
export type Github = [GithubReads, HostPr, PrCheck];
=======
export const limit = OBJECT_FILE_MAX_BYTES;
export type Read = [McpTools, ProxyOwner, OfficeHandle, GitObjectReader];
>>>>>>> 299addc5168762c13d2fd3f67e77c6a28e76b35f
