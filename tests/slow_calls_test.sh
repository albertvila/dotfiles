#!/usr/bin/env bash
set -eo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT
export HOME="$ROOT"
export SLOW_CALLS_PMSET_LOG="$ROOT/pmset.log"
: >"$SLOW_CALLS_PMSET_LOG"

now=$(node -e 'console.log(new Date().toISOString())')
sessions="$HOME/.bb/plugins/provider-pi/bridge-data/sessions"
mkdir -p "$sessions" "$HOME/.pi/agent/sessions/--x--"

call() { printf '{"type":"message","timestamp":"%s","message":{"role":"assistant","content":[{"type":"toolCall","id":"%s","name":"bash","arguments":{"command":"%s"}}]}}\n' "$now" "$1" "$2"; }
call_with_timeout() { printf '{"type":"message","timestamp":"%s","message":{"role":"assistant","content":[{"type":"toolCall","id":"%s","name":"bash","arguments":{"command":"%s","timeout":%s}}]}}\n' "$now" "$1" "$2" "$3"; }
result() { printf '{"type":"message","timestamp":"%s","message":{"role":"toolResult","toolCallId":"%s","toolName":"bash","durationMs":%s}}\n' "$now" "$1" "$2"; }

{
  printf '{"type":"session","cwd":"/w/thr_a-1/DEN-tachyon"}\n'
  call c1 "make check-spark"; result c1 660000
  call c2 "gh run watch 9"; result c2 900000
  call c3 "pytest -q"; result c3 10000
  call_with_timeout c4 "git fetch origin main" 120; result c4 2160000
  printf '{"type":"custom_message","customType":"slow-call-retro","timestamp":"%s","content":"x"}\n' "$now"
  printf '{"type":"message","timestamp":"%s","message":{"role":"assistant","content":[{"type":"text","text":"Spark start-up dominates; added a cached target."}]}}\n' "$now"
} >"$sessions/pi_one.jsonl"
{
  printf '{"type":"session","cwd":"/Users/me/personal_workspace/mission"}\n'
  call c1 "python3 -m unittest tests.test_gate"; result c1 600000
} >"$HOME/.pi/agent/sessions/--x--/two.jsonl"

out=$("$REPO/home/.agents/scripts/slow-calls" 7)
printf '%s\n' "$out"

failed=0
check() {
  if grep -qF -- "$2" <<<"$out"; then echo "ok   - $1"; else echo "FAIL - $1: missing $2"; failed=1; fi
}
refute() {
  if grep -qF -- "$2" <<<"$out"; then echo "FAIL - $1: found $2"; failed=1; else echo "ok   - $1"; fi
}
check "counts slow non-passive calls from pi and bb sessions" "2 bash calls of 10.0+ min"
check "counts the retro" "1 retros fired"
check "groups by project" "| DEN-tachyon | 1 | 0.18 |"
check "groups by command family" "| DEN-tachyon · make check-spark | 1 | 0.18 |"
check "groups the unittest batch by its first module" "| mission · unittest tests.test_gate | 1 | 0.17 |"
check "drops a call that outran the timeout it asked for" "Dropped 1 call(s) that ran past the timeout they asked for (0.60 h"
check "says which limit the dropped call set" "against the 2.0 min timeout it set"
refute "the dropped call stays out of the slowest table" "| 36.0 | DEN-tachyon |"
check "reads the retro as a fix" "**fixed** — DEN-tachyon"
check "marks the call whose session ran a retro" "| 11.0 | DEN-tachyon | \`make check-spark\` | yes |"
check "marks the call whose session did not" "| 10.0 | mission | \`python3 -m unittest tests.test_gate\` | no |"
check "quotes the text after the note" "Spark start-up dominates"
refute "skips a passive wait" "gh run watch"
refute "skips a short call" "pytest -q"

rm "$sessions/pi_one.jsonl" "$HOME/.pi/agent/sessions/--x--/two.jsonl"
out=$("$REPO/home/.agents/scripts/slow-calls" 7)
check "says so when the week is clean" "No bash call ran 10.0+ minutes"
exit "$failed"
