// The models and efforts the chat's `/model` and `/effort` offer (DIPO-547, 0001): Claude's own
// names, which only the adapter knows. A thread stores the value; the picker shows the label and
// the note. The office's `chat.model` and `chat.effort` name the default.

import type { ChatChoices } from "@dipsaus-orchestrator/contract";

export const CHAT_CHOICES: ChatChoices = {
  models: [
    { value: "opus", label: "Opus" },
    { value: "sonnet", label: "Sonnet", note: "faster, for quick questions" },
    { value: "haiku", label: "Haiku", note: "fastest" },
  ],
  efforts: [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
  ],
};
