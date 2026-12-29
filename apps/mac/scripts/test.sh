#!/bin/sh
# Runs the Swift tests (swift-testing). With Xcode, `swift test` alone works. With only the Command
# Line Tools, swift-testing lives in a framework outside the default search path, and its
# Testing+Foundation cross-import overlay ships without a module, so this adds the flags for both.
set -eu
cd "$(dirname "$0")/.." || exit 1
clt="/Library/Developer/CommandLineTools/Library/Developer/Frameworks"
active="$(xcode-select -p 2>/dev/null || true)"
case "$active" in
  *CommandLineTools*)
    exec swift test \
      -Xswiftc -F -Xswiftc "$clt" \
      -Xswiftc -Xfrontend -Xswiftc -disable-cross-import-overlays \
      -Xlinker -rpath -Xlinker "$clt" \
      "$@"
    ;;
  *)
    exec swift test "$@"
    ;;
esac
