import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const SLOW_CALL_MS = 300_000;

export type Call = { command: string; durationMs: number };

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
const PREFIX = /^(?:\w+=\S*\s+|(?:sudo|env|command|time|nohup|nice|do|then|else)\s+)+/;
const HEREDOC = /<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1[ \t]*(?=\n|$)/g;
const QUOTED = /'[^']*'|"(?:\\.|[^"\\])*"/g;

export function isPassive(command: string): boolean {
	const text = command.replace(HEREDOC, "").replace(QUOTED, "''");
	return text.split(/[;|&\n]/).some((segment) => {
		const bare = segment.trim().replace(PREFIX, "");
		return PASSIVE.some((p) => p.test(bare));
	});
}

export function slowCalls(calls: Call[]): Call[] {
	return calls.filter((c) => c.durationMs >= SLOW_CALL_MS && !isPassive(c.command)).sort((a, b) => b.durationMs - a.durationMs);
}

const minutes = (ms: number) => `${(ms / 60_000).toFixed(1)} min`;
const shown = (command: string) => (command.length > 200 ? `${command.slice(0, 200)}…` : command);

export function retroPrompt(slow: Call[]): string {
	const list = slow.slice(0, 3).map((c) => `- ${minutes(c.durationMs)}: \`${shown(c.command)}\``).join("\n");
	return [
		`Slow call retro: ${slow.length} command(s) in this turn ran ${minutes(SLOW_CALL_MS)} or longer.`,
		list,
		"Slowness is a bug: diagnose it instead of waiting it out. Name why the worst one was slow.",
		"If the slow default path is in code this task touches, fix it and say what changed. If it lives elsewhere, record a follow-up instead of fixing it here.",
		"If the time was a human's answer, a provider stall, or a sleeping machine (a closed lid counts in the duration), or it cannot get faster without losing accuracy, verification or scope, say so in one sentence and change nothing.",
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
		if (command !== undefined && event.durationMs !== undefined) calls.push({ command, durationMs: event.durationMs });
	});

	pi.on("agent_before_settle", async (event) => {
		if (!armed || fired) return undefined;
		const slow = slowCalls(calls);
		if (slow.length === 0) return undefined;
		fired = true;
		return {
			entries: [...event.entries, { type: "custom_message", customType: "slow-call-retro", content: retroPrompt(slow), display: true }],
			continue: true,
		};
	});
}
