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
# WEB_PROXY_URL (the `proxy=` of `tools/box-probe/web-proxy.ts`'s ready line) and WEB_PROXY_LOG (that
# terminal's output in a file); without them it is skipped. The state probes P9 steps 2 and 4, P3
# step 1 and P4 steps 1 and 2 ask the daemon's own tools, with the questions printed at the end.
# DIPO-601 adds the questions for the `memory` tool (P2, P3, P4 and P6). DIPO-587 adds to those questions P9 steps 1 to 3 (`why`, `backlog_prs`, `drafts` and `retro`) and P3
# step 1 for `drafts` and `backlog_prs`; they need the daemon's own state, so the script prints them.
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
  echo "skipped: set WEB_PROXY_URL and WEB_PROXY_LOG (tools/box-probe/web-proxy.ts) to run P8"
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
