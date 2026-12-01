# A secret that never left the box: DIPO-544, 2026-11-30

A worked example of how dipo protects the maintainer. A worker wrote two secret-shaped strings into a decision file. dipo saw them before anything was committed, kept them in the box, and stopped the run, without quoting the strings and without naming the file in anything the maintainer or GitHub sees.

## What the maintainer saw

The desk at 19:08 (local time) showed:

> PARKED DIPO-544 · scope-violation · The part the worker delivered holds what looks like a secret: a private key; an AWS access key, in 1 file. dipo committed and pushed nothing, and the files stay in the box.

The only command it offered was `dipo discard DIPO-544 --note "<why>"`. `dipo resume` refuses a story parked this way, because a box that produced a secret can no longer be trusted (`packages/engine/src/run/park-resume.ts`).

## Where it was

The maintainer allowed one read-only look at the run's stored stream, with every match masked. The worker had written one file, `docs/decisions/0025-chat-dipo-tools.md` (27,293 characters), in its section 7, Probes:

- **Line 134**, the probe that one office cannot see another's data. The second office's fixture holds a marker and a line with an AWS access key.
- **Line 174**, probe P6, "secrets stay out of results". Its fixture holds `export TOKEN=AKIA************MPLE` and a `-----BEGIN … PRIVATE KEY-----` line.

Neither was a real secret:
- The access key is the placeholder key from AWS's own documentation, which ends in `EXAMPLE`.
- The private key was only the header line of a PEM block, with no key under it.

## How it got there

DIPO-544 is the spike that writes ADR 0025: read-only dipo tools for the chat. Its story asks two things that lead straight to this:
- 0025 must say how secrets stay out of every tool result (`packages/engine/src/context/secrets.ts`).
- Its probes must give steps and an expected result, in the manner of `tools/box-probe`.

The worker did what a careful engineer would do. It designed a probe that plants fake secrets in a fixture and checks that the tool returns `[redacted: <kind>]` instead. It wrote the fixture's text into the ADR, so the probe could be run exactly as written. A decision about secret handling is the one place where example secrets are almost bound to appear.

## What dipo did, step by step

1. **18:06:16.** The run starts in its own box (setup, then build).
2. In 11 turns, the worker reads the code and decisions it was pointed at. It writes the ADR, corrects two sentences with `sed`, and hands the result to dipo as one part (`dipo-part "Add ADR 0025 on read-only dipo tools for the chat"`).
3. **Before committing,** dipo scans the part.
   - The scan uses the same content patterns that scrub secrets from stored tool lines and logs (`packages/engine/src/context/secrets.ts`). Here two of them matched: a private key header, and an access key of the form `AKIA` or `ASIA` plus 16 capitals or digits.
   - Both matched, so dipo refused the part (`packages/engine/src/box/parts.ts`).
4. **18:08:17.** dipo parks the story `scope-violation`. Nothing is committed, nothing is pushed, and the file stays inside the box.
   - The park detail names only the kinds and the number of files. It never names the path and never quotes the match (`secretDetail` in `parts.ts`), so even a real key reaches no log, desk, PR or chat. Only the run's own part record in its run folder lists the path that hit, never the key.
5. The run cost about 64k of its 800k budget tokens, 11 turns, two minutes and $0.30.

## Why this is the right behaviour

The scan cannot tell an example from a real key, and it must not guess. Being wrong costs very different amounts in the two directions:
- **Refusing a fake key** costs one rerun.
- **Passing a real key** puts it on GitHub, where it has to be treated as leaked: revoked and rotated, and scrubbed from history if it can be.

dipo also does not ask a model whether the key "looks real". Code drives, and AI fills only the gaps code cannot (0001). This is not such a gap.

## What happens next

- **The run:** `dipo discard` with a note telling the next run to describe secret kinds in words and cite `secrets.ts`, never to write a key shape, not even as an example. Then `dipo ready DIPO-544` for a fresh run.
- **The gap:** dipo gives the worker no warning up front, so an ADR or test about secret handling can trip the scan by doing its job. One line in the worker contract ("describe secrets in words; never write key shapes, even as examples") would prevent it for every story. This is an idea for the maintainer's list, not filed.

## How this was found

dipo states the finding but never shows it. To see where and why, the maintainer allowed one read-only look:
- the run's row in `dipo.db`, opened read-only;
- its stored worker text;
- its `events.ndjson`, searched for the two patterns and printed with the keys masked.

No box was started and nothing was changed.
