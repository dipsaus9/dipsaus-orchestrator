// The models a chat thread can be set to (DIPO-547): what `/model` offers, by the alias the CLI
// takes. The list is the adapter's, so no other place names a model.

import type { ModelChoice } from "@dipsaus-orchestrator/contract";

export const CHAT_MODEL_CHOICES: readonly ModelChoice[] = [
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet", about: "faster, for quick questions" },
  { value: "haiku", label: "Haiku", about: "fastest" },
];
