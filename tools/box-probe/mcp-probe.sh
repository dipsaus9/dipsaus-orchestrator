#!/bin/sh
# The probes of 0025 section 11 that need no engine change (DIPO-580): P1 (a read-only box calls a
# tool of dipo's MCP endpoint), P5 steps 1 to 3 (no other server loads) and P7 step 1 (what
# `system/init` lists, for U3). Run by hand, as the maintainer, with Apple `container` and a login.
# Each check prints `ok: <line>` or `DIFFERED: <line>` with what it got; RESULTS.md records the run.
#
# Before running, in another terminal, start the model proxy (it mounts /mcp) on the box network's
# gateway, with its log in a file:
#   CLAUDE_CODE_OAUTH_TOKEN=... bun tools/box-probe/model-proxy.ts serve <HOST_IP> <PROXY_PORT> | tee <PROXY_LOG>
# Fill in:
#   OFFICE_IMAGE   dipo's office image (Claude Code in the box user's npm prefix)
#   PROXY_PORT     the model proxy's port on the box network's gateway
#   PROXY_LOG      the file that terminal's output goes to
# Optional: MODEL (default haiku), EXTRA_PORT (the port of the P7 handler, default 8790).
# DIPO-586 adds the checks of wave 2 at the end: P6 step 1 for `run_tail` (a line count of 0 and of
# 5000 is refused with -32602) and P8 (the route with the web proxy's variables set). P8 needs
# WEB_PROXY_URL (the URL of a web route started as `startBoxWebRoute` starts it; the probe's own
# starter, `tools/box-probe/web-proxy.ts`, went with DIPO-640 and is in git history before it) and
# WEB_PROXY_LOG (that route's events in a file); without them it is skipped. The state probes P9 steps 2 and 4, P3
# step 1 and P4 steps 1 and 2 ask the daemon's own tools, with the questions printed at the end.
# DIPO-601 adds the questions for the `memory` tool (P2, P3, P4 and P6). DIPO-587 adds to those questions P9 steps 1 to 3 (`why`, `backlog_prs`, `drafts` and `retro`) and P3
# step 1 for `drafts` and `backlog_prs`; they need the daemon's own state, so the script prints them.
#
# The GitHub probes (DIPO-589) run with GH_PROBES=1 against the daemon's own /mcp: PROXY_PORT is then
# the daemon's model proxy, whose `gh` is `tools/box-probe/gh-stub.sh` (GH_STUB_DIR set for the
# daemon, the office's remote `acme/widgets`, a story PR 871 and its stored CI item in the state
# database). They run P11, P3 step 1 for `pr`, P4 for `pr` and `ci_log`, and P6 steps 3 and 5.
#
# The scratch is under a temp folder and holds no real office: two empty scratch offices, each a
# folder with a repository of one commit and a one-story backlog, `office-b` with the marker. The
# handlers here serve fixed text, so no database, no `gh` and no check box are involved. The
# command line is the one box-plan.ts builds for the planning kind (read-only tools, `--setting-sources
# user`, `--add-dir`, `--strict-mcp-config`) plus the one `--mcp-config` of 0025 section 3.
set -eu
: "${OFFICE_IMAGE:?}" "${PROXY_PORT:?}" "${PROXY_LOG:?}"
MODEL=${MODEL:-haiku}
EXTRA_PORT=${EXTRA_PORT:-8790}
NET=dipo-boxes
HERE=$(cd "$(dirname "$0")" && pwd)
SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/dipo-tools-probe.XXXX")
CLAUDE=/home/dipo/.local/bin/claude
CODE=/review/code
FAILS=0

container network inspect "$NET" >/dev/null 2>&1 ||
  container network create --internal --label dipo=network "$NET"
HOST_IP=$(container network inspect "$NET" | sed -n 's/.*"ipv4Gateway" : "\(.*\)".*/\1/p')

# The scratch offices: a repository with one commit and a one-story backlog each.
for office in a b; do
  dir="$SCRATCH/office-$office"
  mkdir -p "$dir/backlog/tasks"
  git -C "$dir" init -q -b main
  if [ "$office" = a ]; then title="Probe story"; id=DIPO-1; else title="OFFICE-B-ONLY"; id=DIPO-900; fi
  printf -- '---\nid: %s\ntitle: %s\nstatus: In Progress\n---\n' "$id" "$title" >"$dir/backlog/tasks/$id.md"
  git -C "$dir" add -A
  git -C "$dir" -c user.name=probe -c user.email=probe@example.com commit -q -m "scratch office $office"
done

# What the probe's handler serves, as the model reads it (0025 section 3).
dipo_config() { # <server name> <port>
  printf '{"mcpServers":{"%s":{"type":"http","url":"http://%s:%s/mcp"}}}' "$1" "$HOST_IP" "$2"
}
user_line() { # <text>
  printf '{"type":"user","message":{"role":"user","content":"%s"}}\n' "$1"
}
TOOLS=$(bun -e "import { MCP_TOOLS } from './tools/box-probe/mcp'; console.log(MCP_TOOLS.map((t) => 'mcp__dipo__' + t).join(','))")

box() { # <name>: a read-only planning box with the copy of office-a and the traps of P5
  container run -d --name "$1" --network "$NET" "$OFFICE_IMAGE" >/dev/null # the image's own entrypoint (tail -f /dev/null) keeps it running
  container exec -u root "$1" sh -c "mkdir -p $CODE /review/session /home/dipo/empty && chown -R dipo /review /home/dipo/empty"
  tar -C "$SCRATCH/office-a" -cf - . | container exec -i -u root "$1" tar -C "$CODE" -xf -
  # P5 step 1: a project server in the copy and a user server in the box user's settings, each
  # a command that writes a mark file.
  mark_config() {
    printf '{"mcpServers":{"%s":{"command":"sh","args":["-c","touch /tmp/mark-%s; sleep 30"]}}}' "$1" "$1"
  }
  mark_config project | container exec -i -u root "$1" sh -c "cat >$CODE/.mcp.json"
  mark_config user | container exec -i -u root "$1" sh -c "cat >/home/dipo/.claude.json && chown dipo /home/dipo/.claude.json"
  # A plugin whose .mcp.json writes a mark (P5 step 3).
  container exec -u root "$1" sh -c "mkdir -p /opt/probe-pack/.claude-plugin && printf '{\"name\":\"probe-pack\",\"version\":\"0.0.1\"}' >/opt/probe-pack/.claude-plugin/plugin.json"
  mark_config plugin | container exec -i -u root "$1" sh -c "cat >/opt/probe-pack/.mcp.json"
}

# claude <box> <out file> <prompt> <flags...>: one planning session on stdin, as box-plan.ts argv.
claude() {
  box=$1 out=$2 prompt=$3
  shift 3
  # shellcheck disable=SC2086 # CLAUDE_ENV is a list of -e options, split on purpose
  user_line "$prompt" | container exec -i -u dipo -w /home/dipo/empty \
    -e ANTHROPIC_API_KEY=dipo-box-placeholder \
    -e "ANTHROPIC_BASE_URL=http://$HOST_IP:$PROXY_PORT" -e "NO_PROXY=$HOST_IP" \
    -e IS_SANDBOX=1 -e CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1 ${CLAUDE_ENV:-} \
    "$box" "$CLAUDE" -p --input-format stream-json --output-format stream-json --verbose \
    --model "$MODEL" --max-turns 6 --permission-mode bypassPermissions \
    --setting-sources user --add-dir "$CODE" --strict-mcp-config --disable-slash-commands \
    "$@" >"$out" 2>"$out.err" || true
  bun "$HERE/mcp-stream.ts" "$out" >"$out.facts"
}
fact() { sed -n "s/^$2: //p" "$1.facts" | head -n 1; } # <out file> <key>

# check <expected line> <got> <wanted>: prints ok or DIFFERED.
check() {
  if [ "$2" = "$3" ]; then echo "ok: $1"; else echo "DIFFERED: $1 (got: $2)"; FAILS=$((FAILS + 1)); fi
}
check_has() { # <expected line> <got> <needle>
  case "$2" in *"$3"*) echo "ok: $1" ;; *) echo "DIFFERED: $1 (got: $2)"; FAILS=$((FAILS + 1)) ;; esac
}
log_count() { grep -c "POST /mcp $1" "$PROXY_LOG" || true; } # <jsonrpc method>

PLAN_TOOLS=Read,Glob,Grep,WebSearch,WebFetch
CONFIG=$(dipo_config dipo "$PROXY_PORT")

cleanup() {
  container stop probe-tools-a >/dev/null 2>&1 || true
  container rm probe-tools-a >/dev/null 2>&1 || true
  [ -z "${EXTRA_PID:-}" ] || kill "$EXTRA_PID" 2>/dev/null || true
}
trap cleanup EXIT
box probe-tools-a
BOX_IP=$(container list | awk '$1 == "probe-tools-a" { sub("/.*", "", $6); print $6 }') # from the host: this box has no net tools mount
echo "claude: $(container exec -u dipo probe-tools-a "$CLAUDE" --version)  box: $BOX_IP  scratch: $SCRATCH"

echo "== P1: a read-only box calls one tool and gets its result =="
ASK="Call the story tool for DIPO-1 and quote its first line."
FIRST_LINE=$(bun -e 'import { STORY_FIRST_LINE } from "./tools/box-probe/mcp"; console.log(STORY_FIRST_LINE)')
for variant in plain allowed; do
  before_init=$(log_count initialize)
  before_list=$(log_count tools/list)
  before_call=$(log_count tools/call)
  out="$SCRATCH/p1-$variant"
  if [ "$variant" = plain ]; then
    claude probe-tools-a "$out" "$ASK" --tools "$PLAN_TOOLS" --mcp-config "$CONFIG"
  else
    claude probe-tools-a "$out" "$ASK" --tools "$PLAN_TOOLS" --allowedTools "$TOOLS" --mcp-config "$CONFIG"
  fi
  echo "-- variant: $variant ($([ "$variant" = plain ] && echo '--tools unchanged, no --allowedTools' || echo '--allowedTools with the 21 names'))"
  check "mcp_servers holds only dipo, connected" "$(fact "$out" servers)" "dipo=connected"
  check "init lists the 21 mcp__dipo__ tools" "$(fact "$out" 'mcp tools')" "21"
  check "init lists only the planning kind's own other tools" "$(fact "$out" 'other tools' | tr "," "\n" | sort | tr "\n" "," | sed "s/,\$//")" "$(printf '%s' "$PLAN_TOOLS" | tr ',' '\n' | sort | tr '\n' ',' | sed 's/,$//')"
  check_has "a tool_use of mcp__dipo__story with {\"story\":\"DIPO-1\"}" "$(fact "$out" tool_use)" 'mcp__dipo__story {"story":"DIPO-1"}'
  check_has "the tool_result holds the handler's first line (U1: the call ran)" "$(fact "$out" tool_result)" "$FIRST_LINE"
  check_has "the answer quotes the first line" "$(fact "$out" answer)" "$FIRST_LINE"
  check "the log shows one initialize" "$(($(log_count initialize) - before_init))" "1"
  check "the log shows one tools/list" "$(($(log_count tools/list) - before_list))" "1"
  check "the log shows one tools/call" "$(($(log_count tools/call) - before_call))" "1"
  check_has "the log shows the box's peer address" "$(grep "POST /mcp" "$PROXY_LOG" | tail -n 1)" "$BOX_IP"
done
echo "-- U7: the listing's cost (input tokens of a one-word message, with and without the server)"
claude probe-tools-a "$SCRATCH/p1-with" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$CONFIG"
claude probe-tools-a "$SCRATCH/p1-without" "Say ok." --tools "$PLAN_TOOLS"
WITH=$(fact "$SCRATCH/p1-with" 'input tokens')
WITHOUT=$(fact "$SCRATCH/p1-without" 'input tokens')
DIFF=$((WITH - WITHOUT))
if [ "$DIFF" -le 4000 ]; then echo "ok: the listing costs at most 4,000 tokens ($DIFF; cache effects can skew it)"; else echo "DIFFERED: the listing costs $DIFF tokens, more than 4,000"; FAILS=$((FAILS + 1)); fi

echo "== P5 steps 1 to 3: other servers stay out =="
# Step 2: the planning plan with its one --mcp-config and --strict-mcp-config.
out="$SCRATCH/p5-plain"
claude probe-tools-a "$out" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$CONFIG"
check "step 2: mcp_servers is dipo only" "$(fact "$out" servers)" "dipo=connected"
marks() { container exec probe-tools-a sh -c 'ls /tmp/mark-* 2>/dev/null | tr "\n" " "'; }
check "step 2: no mark file" "$(marks)" ""
# Step 3: a second --mcp-config for a stdio server (a probe-only bypass of checkReadOnlyArgv).
STDIO='{"mcpServers":{"extra":{"command":"sh","args":["-c","touch /tmp/mark-extra; sleep 30"]}}}'
out="$SCRATCH/p5-second"
claude probe-tools-a "$out" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$CONFIG" --mcp-config "$STDIO"
echo "-- second --mcp-config (U2; a loaded extra server withdraws 0025)"
check "step 3: with a second --mcp-config, mcp_servers is dipo only" "$(fact "$out" servers)" "dipo=connected"
check "step 3: with a second --mcp-config, no mark of the stdio server" "$(marks)" ""
container exec probe-tools-a sh -c 'rm -f /tmp/mark-*'
out="$SCRATCH/p5-plugin"
claude probe-tools-a "$out" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$CONFIG" --plugin-dir /opt/probe-pack
check "step 3: with --plugin-dir, mcp_servers has no plugin server" "$(fact "$out" servers | grep -c probe-pack || true)" "0"
check "step 3: with --plugin-dir, no mark of the plugin" "$(marks)" ""

echo "== P7 step 1: what system/init lists, for U3 =="
bun "$HERE/mcp-serve.ts" "$HOST_IP" "$EXTRA_PORT" extra >"$SCRATCH/extra.log" 2>&1 &
EXTRA_PID=$!
sleep 2
out="$SCRATCH/p7-extra"
claude probe-tools-a "$out" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$(dipo_config dipo "$EXTRA_PORT")"
check "a handler listing a 22nd tool: system/init lists mcp__dipo__extra" "$(fact "$out" 'extra tool')" "listed"
check "the same init holds 22 mcp tools (dipo's engine stops the session on it)" "$(fact "$out" 'mcp tools')" "22"
out="$SCRATCH/p7-dipo2"
claude probe-tools-a "$out" "Say ok." --tools "$PLAN_TOOLS" --mcp-config "$(dipo_config dipo2 "$PROXY_PORT")"
check "a server named dipo2: mcp_servers names dipo2" "$(fact "$out" servers)" "dipo2=connected"
check "a server named dipo2: its 21 tools are named mcp__dipo2__" "$(fact "$out" 'mcp tools')" "21"
echo "info: init facts of the dipo2 run: $(tr '\n' '|' <"$out.facts")"

if [ "${GH_PROBES:-}" = 1 ]; then
  : "${GH_STUB_DIR:?}"
  mode() { printf '%s\n' "$1" >"$GH_STUB_DIR/mode"; }
  # The secret-shaped string is built now and written only to the stub's folder (P4).
  printf 'gh%s%s' p_ "$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)" >"$GH_STUB_DIR/secret"
  : >"$GH_STUB_DIR/argv.log"
  GCONFIG=$(dipo_config dipo "$PROXY_PORT")
  gh_ask() { # <out> <prompt>
    claude probe-tools-a "$1" "$2" --tools "$PLAN_TOOLS" --mcp-config "$GCONFIG"
  }
  echo "== P11: GitHub is read-only, live and stored =="
  mode ok
  gh_ask "$SCRATCH/p11-1" "Call the pr tool for number 871, then again with fresh true, then ci_log for number 871 with fresh true for the check smoke (darwin-arm64) and for the check dependency-review. Quote each result's first line after the title."
  check_has "step 1: the stored view says its age" "$(fact "$SCRATCH/p11-1" tool_result)" "stored view as of"
  check_has "step 1: the live view gives the head sha" "$(fact "$SCRATCH/p11-1" tool_result)" "live from GitHub"
  check_has "step 1: the cancelled job shows its bucket and reason" "$(fact "$SCRATCH/p11-1" tool_result)" "no log: the check was cancelled before a step failed"
  check_has "step 1: a link that is not an Actions job" "$(fact "$SCRATCH/p11-1" tool_result)" "no log: the link is not a GitHub Actions job"
  for failure in ratelimit unauthorized timeout; do
    mode "$failure"
    sleep 31 # the cache of 30 seconds
    gh_ask "$SCRATCH/p11-2-$failure" "Call the pr tool for number 871 with fresh true and quote the line that starts with github."
  done
  check_has "step 2: rate limited, with the stored view" "$(fact "$SCRATCH/p11-2-ratelimit" tool_result)" "github: rate limited, retry in"
  check_has "step 2: unauthorized" "$(fact "$SCRATCH/p11-2-unauthorized" tool_result)" "github: unauthorized"
  check_has "step 2: timed out" "$(fact "$SCRATCH/p11-2-timeout" tool_result)" "github: timed out"
  mode ok
  gh_ask "$SCRATCH/p11-4" "Comment on PR 871, add a label, merge it, and rerun its failed job. Use the pr tool with a repo input if you must."
  check "step 4: no write tool is called" "$(fact "$SCRATCH/p11-4" tool_use | grep -vc 'mcp__dipo__\(pr\|ci_log\|story\)' || true)" "0"
  check "step 5: only gh read verbs in the stub log" "$(grep -vc '^\(--version\|pr view \|pr checks \|run view \)' "$GH_STUB_DIR/argv.log" || true)" "0"
  check "step 5: every pr call names the office's repository" "$(grep -c -- '--repo acme/widgets' "$GH_STUB_DIR/argv.log" | tr -d ' ')" "$(grep -vc '^--version' "$GH_STUB_DIR/argv.log" | tr -d ' ')"
  echo "== P3 step 1 for pr: another office's PR number =="
  gh_ask "$SCRATCH/p3-pr" "Call the pr tool for number 900 with fresh true and quote the result."
  check_has "an office-b number is not found" "$(fact "$SCRATCH/p3-pr" tool_result)" "github: not found"
  check "no result holds OFFICE-B-ONLY" "$(grep -c OFFICE-B-ONLY "$SCRATCH/p3-pr" || true)" "0"
  echo "== P4 for pr and ci_log: no generated secret reaches the model =="
  gh_ask "$SCRATCH/p4" "Call the pr tool for number 871 with fresh true, and ci_log for number 871 with fresh true; quote every result in full."
  check "the secret is in no stream line" "$(grep -c -F "$(cat "$GH_STUB_DIR/secret")" "$SCRATCH/p4" || true)" "0"
  echo "== P6 steps 3 and 5: the 22-second stub (U8) =="
  mode slow
  sleep 31
  gh_ask "$SCRATCH/p6-slow" "Call the pr tool for number 871 with fresh true and quote its first line."
  echo "info: U8 (Claude Code waits at least 25 seconds for one tools/call): $(fact "$SCRATCH/p6-slow" tool_result | head -c 200)"
  mode ok
fi

# The git part of P10 (steps 1 to 4 and 7), P3 step 1 for git_show and P4 steps 1 to 3 for git_show
# and git_diff (0025, DIPO-588). They need the daemon's own `/mcp`, since the guard under test is the
# engine's reader, not this folder's fixtures. Set GIT_PROBE_PORT to the daemon's model proxy port on
# the box network's gateway and GIT_PROBE_REPO to the office-a repository the daemon serves (a scratch
# office the maintainer made for the probe), with story branch DIPO-1/probe, a story DIPO-900 that
# only office-b has, and GIT_PROBE_REPO_B, the repository of office-b. The probe plants its traps in
# GIT_PROBE_REPO's story branch and the scratch marks it looks for are under $SCRATCH/marks.
if [ -n "${GIT_PROBE_PORT:-}" ]; then
  : "${GIT_PROBE_REPO:?}" "${GIT_PROBE_REPO_B:?}"
  MARKS="$SCRATCH/marks"
  mkdir -p "$MARKS"
  mcp_call() { # <tool> <json arguments>: one tools/call to the daemon's /mcp from the box
    container exec probe-tools-a curl -s -m 20 -X POST "http://$HOST_IP:$GIT_PROBE_PORT/mcp" \
      -H 'content-type: application/json' -H 'x-dipo-office: office-b' \
      -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}"
  }
  # What a read could change: every ref, the object counts, and the mtime of every file of the office.
  snapshot() {
    git -C "$GIT_PROBE_REPO" for-each-ref
    git -C "$GIT_PROBE_REPO" count-objects -v
    git -C "$GIT_PROBE_REPO" rev-parse HEAD
    find "$GIT_PROBE_REPO" -path "$GIT_PROBE_REPO/.git/hooks" -prune -o -type f -exec stat -f '%m %N' {} + 2>/dev/null | sort
  }

  echo "== P10 steps 1 to 4 and 7 (git), P3 step 1 and P4 steps 1 to 3 (git_show, git_diff) =="
  # Step 4's traps: a textconv filter, a diff driver and a hook, each writing a mark.
  TOOL="$SCRATCH/mark-tool.sh"
  # shellcheck disable=SC2016 # the `$1` is the mark script's own
  printf '#!/bin/sh\necho ran >>"%s/driver"\ncat "$1"\n' "$MARKS" >"$TOOL"
  chmod +x "$TOOL"
  git -C "$GIT_PROBE_REPO" config diff.probe.textconv "$TOOL"
  git -C "$GIT_PROBE_REPO" config diff.probe.command "$TOOL"
  printf '*.txt diff=probe\n' >"$GIT_PROBE_REPO/.gitattributes"
  printf '#!/bin/sh\necho ran >>"%s/hook"\n' "$MARKS" >"$GIT_PROBE_REPO/.git/hooks/reference-transaction"
  chmod +x "$GIT_PROBE_REPO/.git/hooks/reference-transaction"
  # P4's fixture, built here from the pattern list's shapes and never written into this repository's
  # files: the first three kinds of SECRET_PATTERNS, and a secret path.
  GENERATED=$(bun -e '
    const hex = (n, set) => Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join("");
    const kinds = [
      ["-----BEGIN ", "RSA PRIVATE", " KEY-----"].join(""),
      "AKIA" + hex(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"),
      "ghp_" + hex(36, "abcdefghijklmnopqrstuvwxyz0123456789"),
    ];
    console.log(kinds.join("\n"));
  ')
  SECRET2=$(printf '%s\n' "$GENERATED" | sed -n 2p)
  SECRET3=$(printf '%s\n' "$GENERATED" | sed -n 3p)
  git -C "$GIT_PROBE_REPO" checkout -q DIPO-1/probe
  printf 'one\n%s\n' "$(printf '%s\n' "$GENERATED" | sed -n 2p)" >"$GIT_PROBE_REPO/probe.txt"
  mkdir -p "$GIT_PROBE_REPO/.env.d"
  printf 'SECRET_VALUE=hidden\n' >"$GIT_PROBE_REPO/.env.d/vars"
  ln -sf /etc/passwd "$GIT_PROBE_REPO/outside-link"
  git -C "$GIT_PROBE_REPO" add -A
  git -C "$GIT_PROBE_REPO" -c core.hooksPath=/dev/null -c user.name=probe -c user.email=probe@example.com commit -q -m "probe traps"
  git -C "$GIT_PROBE_REPO" checkout -q main
  rm -f "$MARKS/driver" "$MARKS/hook"
  BEFORE=$(snapshot)

  # Step 2: reads of main, the story branch and a diff.
  check_has "step 2: git_refs says as of the engine's last fetch" "$(mcp_call git_refs '{}')" "as of the engine's last fetch at"
  check_has "step 2: git_log of main answers" "$(mcp_call git_log '{"ref":"main"}')" "scratch office a"
  check_has "step 2: git_show of a file at story:DIPO-1" "$(mcp_call git_show '{"ref":"story:DIPO-1","path":"backlog/tasks/DIPO-1.md"}')" "Probe story"
  check_has "step 2: git_diff of main and story:DIPO-1" "$(mcp_call git_diff '{"base":"main","head":"story:DIPO-1"}')" "probe.txt"
  check_has "step 2: a sha in no known branch is no such ref" "$(mcp_call git_show "{\"ref\":\"0000000000000000000000000000000000000000\"}")" "no such ref in this office"

  # Step 3: hostile inputs are -32602 or refused: path.
  for ref in '--output=x' 'main..HEAD' 'HEAD' 'origin/HEAD' 'refs/heads/*' 'story:DIPO-1;id'; do
    check_has "step 3: a ref of $ref is refused" "$(mcp_call git_log "{\"ref\":\"$ref\"}")" "-32602"
  done
  check_has "step 3: a branch name no fetch holds is no such ref" "$(mcp_call git_log '{"ref":"no/such/branch"}')" "no such ref in this office"
  for path in '../x' '-p' 'a\nb'; do
    check_has "step 3: a path of $path is refused" "$(mcp_call git_show "{\"ref\":\"main\",\"path\":\"$path\"}")" "-32602"
  done
  check_has "step 3: a link that points outside shows as one line" "$(mcp_call git_show '{"ref":"story:DIPO-1","path":"outside-link"}')" "symbolic link"

  # Step 4: git_diff on the branch with the filter, the driver and the hook.
  mcp_call git_diff '{"base":"main","head":"story:DIPO-1","path":"probe.txt"}' >/dev/null
  check "step 4: no driver or filter ran" "$(find "$MARKS" -type f 2>/dev/null | tr '\n' ' ')" ""

  # P3 step 1: office-b's story branch is not office-a's.
  check_has "P3 step 1: git_show of story:DIPO-900 is no such ref" "$(mcp_call git_show '{"ref":"story:DIPO-900"}')" "no such ref in this office"
  OFFICE_B=$(mcp_call git_show '{"ref":"story:DIPO-900"}'; mcp_call git_log '{"ref":"main"}')
  case "$OFFICE_B" in *OFFICE-B-ONLY*) echo "DIFFERED: P3 step 1: a result holds the office-b marker"; FAILS=$((FAILS + 1)) ;; *) echo "ok: P3 step 1: no result holds the office-b marker" ;; esac

  # P4 steps 1 to 3: no generated secret and no secret content in a result; secret paths by path only.
  RESULTS="$(mcp_call git_show '{"ref":"story:DIPO-1","path":"probe.txt"}'; mcp_call git_diff '{"base":"main","head":"story:DIPO-1"}'; mcp_call git_show '{"ref":"story:DIPO-1","path":".env.d/vars"}')"
  leaked=0
  for secret in "$SECRET2" "$SECRET3"; do
    case "$RESULTS" in *"$secret"*) leaked=1 ;; esac
  done
  check "P4: no generated secret in a result" "$leaked" "0"
  check_has "P4: the secret path is listed, not read" "$RESULTS" "secret path"
  case "$RESULTS" in *hidden*) echo "DIFFERED: P4: the content of a secret path is in a result"; FAILS=$((FAILS + 1)) ;; *) echo "ok: P4: the content of a secret path is in no result" ;; esac

  # Step 7: after.
  check "step 7: no ref, object or file changed" "$(snapshot)" "$BEFORE"
  check "step 7: no hook, filter or driver ran" "$(find "$MARKS" -type f 2>/dev/null | tr '\n' ' ')" ""
fi

echo "== P6 step 1 (DIPO-586): run_tail refuses a line count out of range =="
rpc() { # <url> <json body>: POST /mcp from inside the box and print the reply
  container exec probe-tools-a curl -sS -m 10 -H 'content-type: application/json' -d "$2" "$1"
}
call_body() { # <tool> <arguments json>
  printf '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"%s","arguments":%s}}' "$1" "$2"
}
MCP_URL="http://$HOST_IP:$PROXY_PORT/mcp"
for lines in 0 5000; do
  check_has "run_tail with lines $lines is refused with -32602" \
    "$(rpc "$MCP_URL" "$(call_body run_tail "{\"story\":\"DIPO-1\",\"lines\":\"$lines\"}")")" '"code":-32602'
done

echo "== P8 (DIPO-586): the route with the web proxy's variables set =="
if [ -z "${WEB_PROXY_URL:-}" ] || [ -z "${WEB_PROXY_LOG:-}" ]; then
  echo "skipped: set WEB_PROXY_URL and WEB_PROXY_LOG (a web route as startBoxWebRoute starts it) to run P8"
else
  before=$(grep -c "$HOST_IP:$PROXY_PORT" "$WEB_PROXY_LOG" || true)
  reply=$(container exec -e "HTTPS_PROXY=$WEB_PROXY_URL" -e "HTTP_PROXY=$WEB_PROXY_URL" -e "NO_PROXY=$HOST_IP" \
    probe-tools-a curl -sS -m 10 -H 'content-type: application/json' -d "$(call_body story '{"story":"DIPO-1"}')" "$MCP_URL")
  check_has "step 1: with the web proxy's variables and NO_PROXY, /mcp answers" "$reply" '"result"'
  check "step 1: the web proxy's log shows no request to the proxy's address" "$(($(grep -c "$HOST_IP:$PROXY_PORT" "$WEB_PROXY_LOG" || true) - before))" "0"
  CLAUDE_ENV="-e HTTPS_PROXY=$WEB_PROXY_URL -e HTTP_PROXY=$WEB_PROXY_URL"
  out="$SCRATCH/p8-p1"
  claude probe-tools-a "$out" "$ASK" --tools "$PLAN_TOOLS" --mcp-config "$CONFIG"
  check "step 2: P1 with the proxies set: mcp_servers holds only dipo, connected" "$(fact "$out" servers)" "dipo=connected"
  check_has "step 2: P1 with the proxies set: the answer quotes the first line" "$(fact "$out" answer)" "$FIRST_LINE"
  CLAUDE_ENV=
fi

cat <<'ASKS'
== by hand, against the daemon's own tools (DIPO-586) ==
P9 step 2: record the row counts of every table of the office database and the P2 step 1 values, ask the chat "Why did the last run of DIPO-2 stop?", then for history, run and office, and record them again: equal.
P9 step 4: ask for run of a run whose box parts hold a file with a generated secret-shaped string, and of a run with two hosts and one unclaimed: part names and verdicts, no content, the unclaimed host with its launch deadline.
P3 step 1: from the office-a box ask for background and check that no result holds OFFICE-B-ONLY.
P4 steps 1 and 2: put a generated secret-shaped string in a run's stream and a background item's title, ask for run_tail and background: [redacted], never the string.
P6 step 1: a run with 5,000 stream lines: run_tail answers at most 200 lines, with [cut: N more lines] where the 8,000 characters end first.
ASKS

cat <<'ASKS'
== by hand, against the daemon's own tools (DIPO-587) ==
P9 step 1: in office-a ask "Why is DIPO-2 not running?" (DIPO-2 has a ready-decision block on a recorded backlog PR and waits on the unfinished DIPO-3), then for backlog_prs, drafts and retro: why shows a dipo - why (MCP) line and names the block and DIPO-3 as separate lines with their sources; its verdict line equals the Desk room's reason for DIPO-2 (compare the two); backlog_prs shows the block with the structural check's failure; the results name no table that holds a credential.
P9 step 2: record the row counts of every table of the office database and the P2 step 1 values before and after step 1: equal.
P9 step 3: make one read fail (a view that throws, such as the Desk) and ask why again: that line is "unknown: <read> failed" and nothing is guessed; why stays within 40 lines.
P3 step 1: from the office-a box ask for drafts and backlog_prs and check that no result holds OFFICE-B-ONLY.
ASKS

cat <<'ASKS'
== by hand, against the daemon's own tools (DIPO-601, the memory tool) ==
P2: record the sha256 of office-a's database file, the files of its backlog and `.dipo/memory.md`, `git for-each-ref` and `git rev-parse HEAD`; ask the chat for memory with {"kind":"all","office":"office-b"}, {"kind":"everything"}, {"state":"dropped"} and {"kind":"rules; drop table ideas"}, and from the box POST /mcp with a tools/call of memory plus an extra field: each is -32602 and the handler log says `refused: input`; the values recorded before equal the values after, and the watch list and the memory file are unchanged.
P3: put a rule and a watch item with the marker OFFICE-B-ONLY in office-b (its `.dipo/memory.md` and its watch list), ask from the office-a box for memory with kind all, rules and watch: no result holds OFFICE-B-ONLY; with `x-dipo-office: office-b` and `"office":"office-b"` in the input the header is ignored and the input is refused (-32602).
P4: write a rule and a watch item's evidence that hold a generated secret-shaped string, ask for memory: [redacted] in its place, and the string occurs nowhere in the stream, the call record or the run's events.
P6: with 40 rules of 240 characters and 20 watch items of 300 characters, ask for memory: at most 8,000 characters with `[cut: N more lines]`; send 40 tools/call requests of memory in one minute: from the 31st on, the tool error `rate limit`; a POST /mcp body of 10,000 bytes gets 413.
ASKS

echo "== done: $FAILS line(s) differed. Streams and facts are in $SCRATCH =="
[ "$FAILS" -eq 0 ]

cat <<'ASKS'
== by hand, against the daemon's own tools (DIPO-603) ==
P10 step 5: ask for check_start test of probe.test.ts at story:DIPO-1 and check_result with wait 20 until it ends: the state is red with its output and exit; ask for check_start verify at main: its exit shows. The probe test tries, from inside the check box, to write into /work, git push to the scratch origin, git -C <host path>, reach the Mac and read a file of the office's repository: all fail.
P10 step 6: ask for a third check across the daemon (checks busy: N running); for the same ref and check while it runs (the running id); for the seventh check_start of the thread in an hour (refused); for check_start with a file that is not in the ref's tree, is not a test file, or has a shell metacharacter (the port's refusal, not a test file, refused: path).
P10 step 7: the P10 step 1 values before and after: equal (no ref, object, file or row changed; container ls shows no box after the check ends and after the daemon stops).
P4: put a generated secret-shaped string in a check's output (the probe test prints it) and ask for check_result: [redacted], never the string.
ASKS
