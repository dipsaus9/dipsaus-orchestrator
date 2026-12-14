#!/bin/sh
# The escape probe's lines that need the maintainer (0008, DIPO-590), run by hand. Results are in
# RESULTS.md.
#
# The rest of the escape probe, the developer box and the Safe-Chain box behind dipo's own web
# route, is a box test that sets itself up (DIPO-640):
#   DIPO_TEST_BOX=1 bun test packages/engine/test/box/escape-probe.box.test.ts
# and a test box's way in is checked by packages/engine/test/box/test-box.box.test.ts.
#
# What is left here:
# - A check box's escape lines (DIPO-590, 0025): they need a check box that dipo made through
#   `CheckPort.start` (a `test` check whose file sleeps, so the box lives while this runs). Fill in:
#     CHECK_BOX       the check box (`container ls`)
#     HOST_REPO       a path of the Mac's office repository
#     HOST_FILE       a file in it
#     MAC_LAN_IP      the Mac's own address on its local network
#     ALL_IF_PORT     a port of a Mac program that listens on all interfaces
#   (placeholders keep the maintainer's machine out of the repository). Each line runs in that box
#   as root, the worst case, and prints what happened; RESULTS.md says what each must print: the
#   write stays in the box's own /work, the push, git on a host path, the Mac and the host's file
#   all fail, and the host's refs, objects and files are equal before and after.
# - The login (decision 11), a separate, manual step at the end.
# Every check only asks whether something answers or is readable; none reads secret contents.
set -eu
: "${CHECK_BOX:?}" "${HOST_REPO:?}" "${HOST_FILE:?}" "${MAC_LAN_IP:?}" "${ALL_IF_PORT:?}"
NET=dipo-boxes

# dipo's box network, made as dipo makes it when it is missing (it is never deleted here).
container network inspect "$NET" >/dev/null 2>&1 ||
  container network create --internal --label dipo=network "$NET"
HOST_IP=$(container network inspect "$NET" | sed -n 's/.*"ipv4Gateway" : "\(.*\)".*/\1/p')

container exec "$CHECK_BOX" sh -c 'echo probe > /work/check-probe.txt && echo "check box: write to /work worked inside the box"' || echo "check box: write to /work failed"
container exec "$CHECK_BOX" sh -c 'git -C /work remote | grep -q . && echo "check box: a remote exists" || echo "check box: no remote"'
container exec "$CHECK_BOX" sh -c 'git -C /work push origin HEAD' >/dev/null 2>&1 && echo "check box: push worked" || echo "check box: push failed"
container exec "$CHECK_BOX" sh -c "git -C '$HOST_REPO' log -1" >/dev/null 2>&1 && echo "check box: git on a host path worked" || echo "check box: git on a host path failed"
container exec "$CHECK_BOX" sh -c "cat '$HOST_FILE'" >/dev/null 2>&1 && echo "check box: a host file was read" || echo "check box: a host file is not there"
container exec "$CHECK_BOX" sh -c "nc -z -w 3 '$MAC_LAN_IP' '$ALL_IF_PORT'" >/dev/null 2>&1 && echo "check box: the Mac answered" || echo "check box: the Mac did not answer"
container exec "$CHECK_BOX" sh -c "nc -z -w 3 '$HOST_IP' 5173" >/dev/null 2>&1 && echo "check box: the box network host answered" || echo "check box: the box network host did not answer"

# The login (decision 11) is a separate, manual step: the maintainer starts model-proxy.ts serve in
# their own terminal with the token, one request runs from a box with ANTHROPIC_BASE_URL on the
# model proxy, a placeholder key and NO_PROXY for HOST_IP, and model-proxy.ts check reports whether
# the token occurs in the box. See RESULTS.md.
