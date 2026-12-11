# The chat as the CLI's chat

Base: `docs/design/chat-and-activity/` and `docs/design/tui-v2/` on `origin/main` (65c5122d, 2026-11-30), with DIPO-523 to DIPO-534, DIPO-536 and DIPO-537 merged. The maintainer's answers of 2026-11-30:

1. The chat reads dipo's live state through read-only dipo tools, which a spike decides first (ADR 0025).
2. The chat copies the Claude Code CLI's chat: layout, glyphs, colours, keys, slash commands and settings, as closely as the TUI allows. 0001 has the exception; no code, product name or logo is copied.
3. Beyond the base set below, the chat gets `@` file mentions, `/compact` and esc twice to rewind. Ctrl+O's transcript toggle is not wanted.

What the chat is for (chat-and-activity spec.md) does not change: dipo's voice in the office, aware of the room and item, never acting by itself.

## What the maintainer misses today

- **No sign of work.** The engine streams only the answer's text (`planning.output`) and a state and spend line (`planning.updated`). Tool use and thinking never reach the TUI, so while the session reads, nothing moves.
- **No way to stop it**, change its model or effort, or recall a message.
- **Unclear context.** The `<context>` block (DIPO-524) is sent but never shown.
- **No live dipo state.** The session has Read, Glob and Grep on the base copy and the web; it cannot look at the desk, a run or a CI log.

Scrolling landed in DIPO-536.

## The screens

| File | Shows |
|---|---|
| `screens/01-chat-working.txt` | Full screen while dipo works: its words, tool lines, the working line, the input between rules |
| `screens/02-chat-card.txt` | An action card asked as the CLI asks before a tool runs |
| `screens/03-input-menus.txt` | The `/` list, narrowing, `@` files, `?` shortcuts, ↑ history |
| `screens/04-pickers.txt` | `/model`, `/effort`, `/context`, `/cost`, rewind, an interrupt, `/compact` |
| `screens/05-panel.txt` | The panel at 56 columns while dipo works |
| `screens/06-tier-milestone.txt` | The tier and milestone question dipo asks before a proposal's card, and the card with the review's open findings (0026, DIPO-596) |
| `screens/06-chat-card-top-up.txt` | A resume card with a top-up and the caps before and after, asked as a run card is (DIPO-595) |
| `screens/07-fix-card.txt` | A fix proposal's card, asked "Fix it now?" with 1 Yes, 2 Edit, 3 No (0026, DIPO-597) |

They replace `chat-and-activity/screens/02-chat-room.txt` and the chat parts of `05-run-with-dock-wide.txt`, `08-desk-chat-panel.txt` and `01-queue-with-dock.txt`. The story that builds a screen marks the old caption `(replaced by chat-cli/…)` in the same PR, so `mock-screens.ts` stops holding it. The strip, the chat line and the 07-states.txt C5 forms stay, with the working line's words.

Markup as in tui-v2 (`[role]…[/]`, `**bold**`, `__underline__`, `[sel]`, a caption with `cols × rows`, `--- notes ---`). Story B adds `chat-cli` to `FOLDERS` in `packages/tui/test/support/mock-screens.ts`, with a `KNOWN_GAPS` entry naming C, D or E for each caption of 03 and 04 that it does not draw (DIPO-535). The read-only dipo tools' rows (`dipo - <tool> (MCP)`) are in `01-chat-working.txt` for `desk` and `story` (DIPO-582); the tools of later waves add theirs.

## The chat roles

The chat copies the CLI's colours as six new roles, used only inside the chat (dock, panel, strip, line, full screen). dipo's header, rules outside the chat and every room keep the tui-v2 roles. Body text is `fg`. Story B adds the six to `docs/design/tui-v2/roles.json` with every theme's value.

| Role | Use | Default (ANSI 256) | Dark (truecolor) | Light (truecolor) | 16 colours and NO_COLOR |
|---|---|---|---|---|---|
| `brand` | spinner, working word, a tool that runs, the `/context` grid | `38;5;173` | `#d77757` | `#d77757` | `acc` |
| `subtle` | `>`, hints, rules of the input, tool results | `38;5;246` | `#999999` | `#666666` | `dim` |
| `success` | a tool that is done | `38;5;71` | `#4eba65` | `#2c7a39` | `ok` |
| `danger` | a failed tool, interrupted | `38;5;204` | `#ff6b80` | `#ab2b3f` | `err` |
| `warning` | a refused command, a cap close | `38;5;214` | `#ffc107` | `#966c1e` | `acc` |
| `suggest` | the focused row of a list or picker, a card's rule and title | `38;5;147` | `#b1b9f9` | `#5769f7` | `hi` |

dipo's default theme paints the terminal's ANSI slots, and the tui-v2 roles take the 16 base colours. The chat roles take the 256-colour codes above, which no tui-v2 role uses, so the CLI's colours show in the default theme and `mock-screens.ts` tells every role apart: story B teaches `readRow` the `38;5;n` form and adds the six to `PAINTS`.

The values are read from the CLI's own dark and light themes as the maintainer's terminal shows them. The maintainer said OK to the screens on 2026-11-30; a value that looks off once built is changed here, not in code. In a light terminal, `subtle` (246) and `suggest` (147) may read faint: story B shows both on a light background in its PR so the maintainer can check them.

## Behaviour

- **Working line.** While an answer runs: a spinner (`· ✢ ✳ ✶ ✻ ✽`, brand), a word from a fixed list in code that changes every few seconds, elapsed seconds, the output tokens with `↑`, `esc to interrupt`. While the session thinks, the word is `Thinking`; thinking text is never shown or stored (DIPO-105).
- **Tool lines.** One `⏺` line per tool call, with the tool's name bold and its input in brackets. The `⏺` is brand while it runs, success when done and danger when it failed. A `⎿` line under it carries a one-line result summary that the engine builds. Read-only dipo tools show as `dipo - <tool> (MCP)`.
- **Esc interrupts** the running answer at once: the turn is kept as far as it came, `Interrupted` in danger, cursor in the input. In the panel and dock, esc with nothing running gives the keys back to the room (DIPO-526). In full screen, esc no longer leaves Chat: on an empty input the room digits do (the backtick is text); with text in the input they are text.
- **Esc twice rewinds** (full screen): a picker of the thread's own messages. Picking one starts a fresh model session from the thread up to before it, by the 0024 handover, and puts that message in the input. Confirmed commands stay done.
- **↑ recalls** earlier messages of this office, across threads and restarts.
- **Cards ask** as the CLI asks before a tool: 1 Yes (sends, origin `chat`), 2 Copy (DIPO-537), 3 No (esc: declined, cursor in the input). A `dipo` command card whose line the engine resolved by its fixed table (park, resume, ready, next confirm and decline, idea accept and dismiss, note dismiss; 0024) sends that command on 1 and turns into its sent line. Any other line is copy-only and asks "Do you want to copy it?" with two choices, 1 Copy the command and 2 No (esc); approve, reject and test verdicts are the maintainer's own. A drop or discard line keeps 1 opening its prompt. Capitals keep their asks-first step.
- **Slash commands:** `/model`, `/effort`, `/context` (with `general` and `here`), `/clear`, `/resume`, `/compact`, `/cost`, `/memory` (your rules and the watch list with their marks, DIPO-602), `/copy` (the last answer, or the Nth from the end, to the clipboard), `/new`, `/end` and `/help`. `/general`, `/here` and `/threads` fold into `/context` and `/resume`.
- **`@` mentions** list the base copy's files. The engine adds the chosen file to the message within the 0014 budget.
- **Settings.** `/model` and `/effort` are stored per thread and used from the thread's next answer, which starts a fresh model session when they changed. The office defaults move from `planning.model` and `planning.effort` to `chat.model` and `chat.effort`, with the old keys kept as an alias for one release. This is a new office key, so the pinned binary is rebuilt right after the merge.
- **Keys.** `docs/design/tui-v2/keymap.json` gains esc (interrupt), esc twice (rewind), ↑ (recall), `?` (shortcuts) and the empty-input rule for the digits; the `?` overlay reads it. The old Chat footer's `↑ cards` gives way to the cards' numbered choices; `tab links` (DIPO-529) stays: tab moves between the links of an answer while no list is open.

Left out on purpose: `!` shell mode, permission modes and `#` memory (the chat runs no commands and writes nothing), and Ctrl+O's transcript toggle (the maintainer's answer).

## Engine and contract additions

1. `chat.activity` (office stream): per running answer, each tool call as it starts and ends (name, input as text cut by code, the result summary, ok or failed), a thinking marker, and output tokens. The adapter already reads these from the stream; they go to the TUI, never to the thinking text.
2. `chat.interrupt`: stops the running answer's session; the thread stays open.
3. `chat.rewind { message }`: a fresh session from the thread up to before that message.
4. `chat.compact`: the 0024 handover, on command.
5. `chat.settings { model?, effort? }` per thread, with the thread view carrying them; `chat.model` and `chat.effort` in the office config.
   `chat.resume { thread }` and the read `chat.threads` give `/resume` its list (DIPO-547). The models and efforts the pickers offer come from the worker adapter with the thread view (`choices`), so no client names a model.
6. `chat.history`: the office's earlier messages for ↑.
7. `@` paths: `chat.message` carries the mentioned paths; the engine reads them from the base copy.
8. The read-only dipo tools: ADR 0025 decides (the spike).

## Stories, in order

| # | Story | Tier | After |
|---|---|---|---|
| S | Spike: ADR 0025, read-only dipo tools for the chat (which tools, how the read-only box reaches them over the proxy route, limits, probes as 0023) | M | — |
| A | Engine: `chat.activity`, `chat.interrupt`, `chat.history` | M | — |
| B | TUI: 01, 02 and 05 to their mocks; chat roles; esc interrupts; ↑ history; the keymap | M | A |
| C | Slash commands, `/model`, `/effort`, `/context`, `/cost`, `/clear`, `/resume`, `/compact`, `/copy`, `/help`; `chat.settings`; 03 and 04 | M | B |
| D | `@` file mentions | S | B |
| E | Esc twice rewinds (`chat.rewind`) | M | B |
| F | Build the read-only dipo tools of 0025: written after 0025 is accepted (CLAUDE.md) | M | S |

Each story names the captions it must pass and ends the KNOWN_GAPS entries it owns (DIPO-535). A story that runs short of budget hands what passes and lists the rest (DIPO-534).
