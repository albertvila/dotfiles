#!/usr/bin/env bash
set -eo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RETRO_FILE="$REPO/home/.pi/agent/extensions/slow-call-retro.ts"
export RETRO_FILE

grep -q "SLOW_CALL_MS = 600_000" "$RETRO_FILE"

node --input-type=module <<'EOF'
import { pathToFileURL } from "node:url";

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SLOW_CALLS_PMSET_LOG = join(tmpdir(), "slow-call-retro-pmset.log");
writeFileSync(process.env.SLOW_CALLS_PMSET_LOG, "");

const { default: register, isPassive } = await import(pathToFileURL(process.env.RETRO_FILE).href);

let failed = 0;
const check = (label, actual, expected) => {
  if (actual === expected) {
    console.log(`ok   - ${label}`);
  } else {
    console.log(`FAIL - expected ${expected}, got ${actual}: ${label}`);
    failed = 1;
  }
};

const passive = [
  "sleep 600",
  "FOO=1 sleep 30",
  "gh run watch 123 --exit-status",
  "gh pr checks 5 --watch",
  "tail -f /tmp/x.log",
  "kubectl logs -f pod-1",
  "bb thread wait thr_abc",
  "while ! test -f done; do sleep 30; done",
  "cd repo && nohup sleep 5",
  "cd /tmp/wt/mission && RUNDIR=/tmp/run mission run /tmp/run 2>&1",
  "timeout 900 gh pr checks 362 --watch --interval 20 2>&1 | tail -15",
  "timeout 100 gh run watch 123",
];
for (const command of passive) check(`passive: ${command}`, isPassive(command), true);

const active = [
  "pytest -q",
  "make test 2>&1 | tail -40",
  'echo "sleep 600"',
  "cat <<'EOF2' > notes.md\nsleep 600\nEOF2\nmake test",
  "grep -r watch .",
  "timeout 900 make check-spark",
  "mission land /tmp/run",
  "timeout 900 python3 -m unittest tests.test_poller",
];
for (const command of active) check(`active: ${command}`, isPassive(command), false);

const session = () => {
  const handlers = {};
  register({ on: (name, fn) => { handlers[name] = fn; } });
  let id = 0;
  return {
    start: (messageType = "user", hasUI = true) => handlers.before_agent_start({ messageType }, { hasUI }),
    call: async (toolName, command, durationMs) => {
      const toolCallId = `call-${id++}`;
      await handlers.tool_execution_start({ toolCallId, toolName, args: { command } });
      await handlers.tool_execution_end({ toolCallId, toolName, durationMs });
    },
    settle: () => handlers.agent_before_settle({ entries: [{ type: "custom", customType: "earlier" }] }),
  };
};

let s = session();
await s.start();
await s.call("bash", "make test", 601_000);
let result = await s.settle();
check("a 10-minute bash call does not force another answer", result?.continue ?? false, false);
check("earlier proposed entries are kept", result?.entries[0]?.customType, "earlier");
check("the note is displayed", result?.entries[1]?.display, true);
check("the retro names the command", result?.entries[1]?.content.includes("`make test`"), true);
check("a second settle in the same run does not fire again", await s.settle(), undefined);

await s.start();
await s.call("bash", "pytest", 700_000);
check("the next human run fires again", (await s.settle())?.entries.length, 2);

s = session();
await s.start();
await s.call("bash", "make test", 599_000);
check("a call under 10 minutes does not fire", await s.settle(), undefined);

s = session();
await s.start();
await s.call("bash", "gh run watch 1", 900_000);
check("a passive wait does not fire", await s.settle(), undefined);

s = session();
await s.start();
await s.call("Agent", undefined, 900_000);
check("a non-bash tool does not fire", await s.settle(), undefined);

s = session();
await s.start("custom");
await s.call("bash", "make test", 900_000);
check("a run started by a custom message does not fire", await s.settle(), undefined);

s = session();
await s.start("user", false);
await s.call("bash", "make test", 900_000);
check("a session without UI (a subagent) does not fire", await s.settle(), undefined);

const stamp = (ms) => {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${sign}${pad(Math.floor(Math.abs(offset) / 60))}${pad(Math.abs(offset) % 60)}`;
};
const now = Date.now();
writeFileSync(
  process.env.SLOW_CALLS_PMSET_LOG,
  `${stamp(now - 35 * 60_000)} Sleep  Entering Sleep state due to 'Maintenance Sleep'\n${stamp(now - 6 * 60_000)} Wake  Wake from Deep Idle [CDNVA]\n`,
);

s = session();
await s.start();
await s.call("bash", "make check", 30 * 60_000);
check("a call the machine slept through does not fire", await s.settle(), undefined);

s = session();
await s.start();
await s.call("bash", "make check", 60 * 60_000);
result = await s.settle();
check("a call still slow once sleep is subtracted does fire", result?.entries?.[1]?.customType, "slow-call-retro");
check("the note says how much of it was asleep", result?.entries?.[1]?.content.includes("(+29.0 min asleep)"), true);

process.exit(failed);
EOF
