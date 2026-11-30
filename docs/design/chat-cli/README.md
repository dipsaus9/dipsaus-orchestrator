# dipo: the chat as the CLI's chat — design addendum

Base: `docs/design/chat-and-activity/` and `docs/design/tui-v2/` on `origin/main` (65c5122d, 2026-11-30). The maintainer's answers of 2026-11-30 decided three things: read-only dipo tools for the chat (a spike writes ADR 0025 first); a chat that copies the Claude Code CLI's layout, glyphs, colours, keys, slash commands and settings (0001, approved with this wording on 2026-11-30); and `@` mentions, `/compact` and esc twice to rewind, without Ctrl+O's transcript.

## Files

- `spec.md`: the answers, what is missing today, the chat roles and their colours, behaviour, engine and contract additions, the stories in order.
- `screens/`: five files in the tui-v2 markup. `test/support/mock-screens.ts` reads them once story B (spec.md, Stories) adds `chat-cli` to its folders.

## Filing

The maintainer said OK to the screens on 2026-11-30; colour values that look off once built are changed in `spec.md`, not in code. The spike and stories A to E (spec.md, Stories) are filed with the Backlog CLI; the story that builds the read-only dipo tools is written after 0025 is accepted. They replace the chat captions of `chat-and-activity/screens/` that the spec names.

The mocks win over the code. A story that finds a mock wrong changes the mock in the same PR and says so.
