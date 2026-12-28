import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const SLOW_CALL_MS = 600_000;

export type Call = { command: string; durationMs: number; startedAt: number; sleptMs?: number };

const PASSIVE = [
	/^sleep\s+\d/,
	/^gh\s+run\s+watch\b/,
	/^gh\b.*\s--watch\b/,
	/^watch\b/,
	/^tail\b.*\s(-f|-F|--follow)\b/,
	/^(docker|kubectl)\s+logs\b.*\s(-f|--follow)\b/,
	/^journalctl\b.*\s(-f|--follow)\b/,
	/^stern\b/,
	/^bb\s+thread\s+wait\b/,
	/^mission\s+run\b/,
];
const PREFIX = /^(?:\w+=\S*\s+|(?:sudo|env|command|time|nohup|nice|do|then|else)\s+|(?:timeout|gtimeout)\s+\d+[smhd]?\s+)+/;
const HEREDOC = /<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1[ \t]*(?=\n|$)/g;
const QUOTED = /'[^']*'|"(?:\\.|[^"\\])*"/g;

export function segments(command: string): string[] {
	const text = command.replace(HEREDOC, "").replace(QUOTED, "''");
	return text.split(/[;|&\n]/).map((segment) => segment.trim().replace(PREFIX, ""));
}

export function isPassive(command: string): boolean {
	return segments(command).some((bare) => PASSIVE.some((p) => p.test(bare)));
}

// pmset's log carries one line per power event; an interval of sleep runs from a `Sleep` line to the next `Wake` or `DarkWake`.
export function sleepWindows(sinceMs: number): Array<[number, number]> {
	let log: string;
	try {
		log = process.env.SLOW_CALLS_PMSET_LOG
			? readFileSync(process.env.SLOW_CALLS_PMSET_LOG, "utf8")
			: execFileSync("pmset", ["-g", "log"], { encoding: "utf8", maxBuffer: 128 << 20, timeout: 15_000 });
	} catch {
		return [];
	}
	const windows: Array<[number, number]> = [];
	let asleepFrom: number | null = null;
	for (const line of log.split("\n")) {
		const event = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d{4})\s+(DarkWake|Wake|Sleep)\b/.exec(line);
		if (!event) continue;
		const at = Date.parse(event[1].replace(" ", "T").replace(" ", ""));
		if (event[2] === "Sleep") {
			asleepFrom ??= at;
		} else if (asleepFrom !== null) {
			if (at > asleepFrom && asleepFrom >= sinceMs) windows.push([asleepFrom, at]);
			asleepFrom = null;
		}
	}
	return windows;
}

export function activeMs(startMs: number, endMs: number, windows: Array<[number, number]>): number {
	let slept = 0;
	for (const [from, to] of windows) {
		const overlap = Math.min(to, endMs) - Math.max(from, startMs);
		if (overlap > 0) slept += overlap;
	}
	return Math.max(0, endMs - startMs - slept);
}

const awakeMs = (call: Call) => call.durationMs - (call.sleptMs ?? 0);

export function slowCalls(calls: Call[], windows: Array<[number, number]> = []): Call[] {
	return calls
		.map((call) => ({ ...call, sleptMs: call.durationMs - activeMs(call.startedAt, call.startedAt + call.durationMs, windows) }))
		.filter((call) => awakeMs(call) >= SLOW_CALL_MS && !isPassive(call.command))
		.sort((a, b) => awakeMs(b) - awakeMs(a));
}

const minutes = (ms: number) => `${(ms / 60_000).toFixed(1)} min`;
const shown = (command: string) => (command.length > 200 ? `${command.slice(0, 200)}…` : command);
const slept = (call: Call) => ((call.sleptMs ?? 0) >= 60_000 ? ` (+${minutes(call.sleptMs ?? 0)} asleep)` : "");

export function retroPrompt(slow: Call[]): string {
	const list = slow.slice(0, 3).map((call) => `- ${minutes(awakeMs(call))}${slept(call)}: \`${shown(call.command)}\``).join("\n");
	return [
		`Slow call retro: ${slow.length} command(s) in the finished turn ran ${minutes(SLOW_CALL_MS)} or longer.`,
		list,
		"Slowness is a bug: diagnose it instead of waiting it out. Name why the worst one was slow.",
		"If the slow default path is in code this task touches, fix it and say what changed. If it lives elsewhere, record a follow-up instead of fixing it here.",
		"If the time was a human's answer, a provider stall, or it cannot get faster without losing accuracy, verification or scope, say so in one sentence and change nothing.",
	].join("\n");
}

export default function (pi: ExtensionAPI) {
	let armed = false;
	let fired = false;
	const commands = new Map<string, string>();
	let calls: Call[] = [];

	pi.on("before_agent_start", async (event, ctx) => {
		armed = event.messageType === "user" && ctx.hasUI;
		fired = false;
		commands.clear();
		calls = [];
	});

	pi.on("tool_execution_start", async (event) => {
		const command = (event.args as { command?: unknown } | undefined)?.command;
		if (event.toolName === "bash" && typeof command === "string") commands.set(event.toolCallId, command);
	});

	pi.on("tool_execution_end", async (event) => {
		const command = commands.get(event.toolCallId);
		commands.delete(event.toolCallId);
		if (command !== undefined && event.durationMs !== undefined) {
			calls.push({ command, durationMs: event.durationMs, startedAt: Date.now() - event.durationMs });
		}
	});

	pi.on("agent_before_settle", async (event) => {
		if (!armed || fired) return undefined;
		const windows = calls.some((call) => call.durationMs >= SLOW_CALL_MS) ? sleepWindows(Date.now() - 86_400_000) : [];
		const slow = slowCalls(calls, windows);
		if (slow.length === 0) return undefined;
		fired = true;
		return {
			entries: [...event.entries, { type: "custom_message", customType: "slow-call-retro", content: retroPrompt(slow), display: true }],
		};
	});
}
