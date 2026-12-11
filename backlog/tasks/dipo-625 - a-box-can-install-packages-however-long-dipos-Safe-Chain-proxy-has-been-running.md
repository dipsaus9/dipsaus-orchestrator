---
id: DIPO-625
title: >-
  a box can install packages however long dipo's Safe-Chain proxy has been
  running
status: Refined
assignee: []
created_date: '2026-12-11 15:29'
updated_date: '2026-12-11 15:29'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/safe-chain-box.ts
  - packages/engine/src/box/web-proxy.ts
priority: high
type: bug
ordinal: 578000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every box to install packages through dipo's Safe-Chain proxy however long that proxy has been running, so that a new office, a new image or a story's install never fails an hour after the last restart.

Why (2026-12-11, field test of a new office): the first two planning sessions of the new presentations office ended `start-failed`: building the office's box image failed with `npm error code CERT_HAS_EXPIRED … request to https://registry.npmjs.org/@anthropic-ai%2fclaude-code failed, reason: certificate has expired`. Measured in the running Safe-Chain box (`dipo-safe-chain-…`, up since 12:05 UTC):

- Safe-Chain's CA (`CN=safe-chain proxy`) was valid 12:05:12 to the next day 12:05:12.
- The certificate it presented for registry.npmjs.org (issuer `CN=safe-chain proxy`) was valid 12:05:12 to 13:05:12: one hour, made when the proxy started and never renewed. Every npm request through it failed from 13:05 on, in every office; offices with a built image only noticed at their next install.
- The box clocks matched the Mac; npm's own certificate (Google Trust Services) was valid; from the Mac the registry answered.
- `dipo daemon restart` stopped the route; the new Safe-Chain box presented a certificate valid for the next hour (14:39:46 to 15:39:46), and the image build passed.

The route lives as long as a box uses it (packages/engine/src/box/web-proxy.ts, `BoxWebRoute`: started with the first box, stopped with the last), and the Safe-Chain box lives exactly as long as the route (packages/engine/src/box/safe-chain-box.ts). With a planning or story box up all afternoon, the route outlives Safe-Chain's one-hour leaf certificates. The pinned Safe-Chain is 1.5.12 (packages/engine/src/box/safe-chain.ts, `SAFE_CHAIN_RELEASE`).

Change:

- Find where the one-hour leaf comes from and whether Safe-Chain renews it: check the newest Safe-Chain release first; if one renews its leaf certificates before they expire, the fix is bumping the pin (with its sha256) and the DIPO-84 checks.
- Otherwise dipo keeps the route's certificates valid itself: it restarts the Safe-Chain processes in the same box before the shortest certificate it hands out expires, keeping the CA on disk so the CA bundle the boxes already trust stays valid; and before the CA itself expires the route is renewed with a new CA that new boxes get. No tunnel is sent to a Safe-Chain that is restarting (fail closed, as today), and a restart is logged at info.
- dipo reads the certificate Safe-Chain presents when the route starts (its validity), so the renewal time comes from what Safe-Chain does, not from a constant.

Not in this story: what the chat shows when a session cannot start (its own story), and Safe-Chain's checks themselves.

```dipo
branch: "DIPO-625/safe-chain-cert-renewal"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a route whose Safe-Chain hands out a leaf certificate that expires within the renewal margin: dipo renews it before it expires, keeps the CA bundle the boxes trust, and sends no tunnel while it restarts; fails on main"
    - kind: "automated"
      check: "(unit) a route near its CA's expiry is renewed with a new CA, and boxes started after get the new bundle"
    - kind: "automated"
      check: "(unit) the renewal time is read from the certificate Safe-Chain presents at the route's start, not a constant"
    - kind: "manual"
      check: "keep a box running for more than one hour, then open a new office and start its first planning session"
      expect: "its image builds and the session starts; no CERT_HAS_EXPIRED"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A box installs packages through the Safe-Chain route however long the route has been running: no certificate it is handed has expired
- [ ] #2 Renewing keeps the CA bundle running boxes trust, sends no tunnel to a Safe-Chain that is restarting, and takes its timing from the certificates Safe-Chain presents
- [ ] #3 If a newer Safe-Chain release renews its certificates itself, the pin is bumped instead, with its sha256 and the DIPO-84 checks
<!-- AC:END -->
