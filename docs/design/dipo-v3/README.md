# dipo v3: the pass

A new design direction for everything the developer sees and does in dipo, made 2026-12-29 on the maintainer's request to go through every UX feature, research what matters for an orchestration tool, and think beyond what exists. The maintainer approved it on 2026-12-29 and asked to build it as a native SwiftUI Mac app that is a shell on the CLI (0030); the TUI stays until the app works.

## Read in this order
1. `designs/dipo-v3.html`: the design document and a clickable prototype, self-contained; open it in a browser. `frames/` holds every screen and state as a PNG at 2880×1800 and all of them in `dipo-v3-screens.pdf`.
1. `cli-json.md`: the JSON each CLI command prints, which the Mac app reads (0030).
2. `spec.md`: the problem, the idea, ten principles, the surfaces, the map, every feature rebuilt (today, evidence, v3), what the engine adds, what stays, and the decisions.
3. `research.md`: the evidence: the maintainer's use, the inventory of `main`, the external research.

## In short
The developer stands at the pass, the counter where every plate stops before it goes out; dipo runs the kitchen. The design protects the developer's attention: quiet when work is on track, one complete question at a time at a good moment, one true cause for every stop, proof instead of claims, one page per story from idea to merge, a mandate when the developer leaves and a briefing when they return, and dipo's own health as a place. The Mac app is the counter and the CLI is its engine room: every screen is a `dipo` command first. The count reaches the menu bar.
