// Adapted from ZeR020/pi-river's river-dashboard.ts (MIT, © 2026 ZeR020).
import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { calendarPeriods, formatTokens, formatUsd, PERIOD_LABEL, periodRangeUtc, shortModelName, type UsagePeriod } from "../../src/format";
import type { DashboardState, Report } from "../../src/types";

export const tabs = ["Overview", "Tokens", "Models", "Account"] as const;
const periods = calendarPeriods.map(p => PERIOD_LABEL[p]);
const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const money = (n?: number | null) => n === undefined ? "…" : n === null ? "—" : formatUsd(n);
const pct = (n: number) => Number.isFinite(n) ? `${Math.round(n)}%` : "—";

function navigation(theme: Theme, items: readonly string[], current: string, width: number) {
	const active = theme.bg("selectedBg", theme.fg("accent", theme.bold(` ${current} `)));
	const line = items.map(item => item === current ? active : theme.fg("muted", ` ${item} `)).join("  ");
	return visibleWidth(line) <= width ? line : `‹ ${active} ›`;
}

function bar(theme: Theme, percentage: number, size: number, color: "accent" | "success") {
	const filled = Math.max(0, Math.min(size, Math.round(size * percentage / 100)));
	return theme.fg(color, "█".repeat(filled)) + theme.fg("dim", "░".repeat(size - filled));
}

// Fixed-height rows let us format only the visible slice, even on narrow terminals.
function modelTable(theme: Theme, usage: NonNullable<Report["tokens"]>, width: number, pricing: boolean) {
	const numbers = (input: string, output: string, cache: string, spend: string) =>
		`${input.padStart(8)}  ${output.padStart(8)}  ${cache.padStart(5)}  ${spend.padStart(10)}`;
	const labels = numbers("Input", "Output", "Cache", "Spend");
	const nameWidth = Math.min(34, width - labels.length - 16);
	const stacked = nameWidth < 13;
	const size = Math.min(16, width - nameWidth - labels.length - 9);
	const header = stacked ? [] : [theme.fg("muted", `${"Model".padEnd(nameWidth)}  ${labels}  Token share`), theme.fg("dim", "─".repeat(width))];
	const stride = !stacked ? 1 : width >= 32 ? 4 : 6;
	const rows = usage.byModel;
	function slice(start: number, room: number) {
		const body: string[] = [];
		for (let i = Math.floor(start / stride); i < rows.length && i * stride < start + room; i++) {
			const row = rows[i];
			const name = shortModelName(row.model);
			const amount = pricing ? "…" : money(row.spendUsd);
			const input = formatTokens(row.promptTokens), output = formatTokens(row.completionTokens);
			const cache = pct(100 * row.cachedPromptTokens / row.promptTokens);
			const share = usage.totalTokens ? 100 * (row.promptTokens + row.completionTokens) / usage.totalTokens : 0;
			if (stacked) {
				const space = Math.max(1, width - amount.length - 1);
				body.push(`${theme.bold(truncateToWidth(name, space, "…", true))} ${amount}`);
				const details = [`In ${input}`, `Out ${output}`, `Cache ${cache}`, `Share ${pct(share)}`];
				const lines = stride === 6 ? details : [details.slice(0, 2).join("  "), details.slice(2).join("  ")];
				body.push(...lines.map(s => theme.fg("muted", s)), "");
			} else {
				const label = theme.bold(truncateToWidth(name, nameWidth, "…", true));
				body.push(`${label}  ${numbers(input, output, cache, amount)}  ${bar(theme, share, size, "accent")} ${pct(share).padStart(4)}`);
			}
		}
		return body.slice(start % stride, start % stride + room);
	}
	return { header, length: rows.length * stride, slice };
}

export function dashboard(theme: Theme, state: DashboardState, tab: typeof tabs[number], period: UsagePeriod,
	scroll: number, columns: number, height: number, loading?: string[]) {
	const inset = columns > 4 ? "  " : "";
	const width = Math.max(1, columns - 2 * inset.length);
	const title = (s: string) => theme.fg("accent", theme.bold(s));
	const muted = (s: string) => theme.fg("muted", s);
	const heading = [title("Fireworks AI"), "", navigation(theme, tabs, tab, width)];
	const body: string[] = [];
	const { report, account, asOf } = state;
	const usage = report?.tokens;
	let table: ReturnType<typeof modelTable> | undefined;
	if (tab !== "Account") {
		const { start, end } = periodRangeUtc(period, asOf);
		const dates = date.formatRange(start, new Date(end.getTime() - 1)).replaceAll(" ", " ") + " UTC";
		if (width >= dates.length + 16) heading[0] += " ".repeat(width - dates.length - 12) + muted(dates);
		else if (height >= 14) heading.push(...wrapTextWithAnsi(muted(dates), Math.max(width, 12)));
		if (height >= 21) heading.push("");
		heading.push(navigation(theme, periods, PERIOD_LABEL[period], width));
	}
	heading.push("");
	const field = (name: string, value: string) => {
		const left = name.padEnd(Math.min(24, Math.max(17, Math.floor(width / 3))));
		if (left.length + 2 + visibleWidth(value) <= width) body.push(`${muted(left)}  ${value}`);
		else body.push(muted(name), ...wrapTextWithAnsi(value, width));
	};
	const metrics = (items: [string, string][]) => {
		const size = Math.floor(width / items.length);
		if (items.some(([label, value]) => Math.max(label.length, visibleWidth(value)) + 2 > size)) {
			for (const [label, value] of items) field(label, theme.bold(value));
		} else {
			body.push(muted(items.map(([name]) => name.toUpperCase().padEnd(size)).join("")),
				items.map(([, value]) => theme.bold(value) + " ".repeat(size - visibleWidth(value))).join(""));
		}
		body.push("", theme.fg("dim", "─".repeat(width)), "");
	};
	const error = (s: string) => body.push(...wrapTextWithAnsi(theme.fg("error", s), width));
	if (state.error) error(state.error);
	else if (loading) body.push(...loading);
	else if (tab === "Account" && account) {
		if (account.email) field("Email", account.email);
		field("Account ID", account.id);
		if (account.state) field("Status", theme.fg(account.state === "READY" ? "success" : "warning", `● ${account.state}`));
		body.push("", title("Authentication"));
		field("API key", state.keyTail ?? "—");
		body.push("", title("Limits"));
		field("Requests / minute", state.serverlessRpmMax?.toLocaleString() ?? "—");
	} else if (tab === "Overview") {
		metrics([["Balance", theme.fg("success", money(state.balanceUsd))], ["Spent", theme.fg("warning", money(report?.spendUsd))],
			["Monthly limit", money(state.monthBudgetUsd)]]);
		if (period === "month" && state.monthBudgetUsd && report?.spendUsd != null)
			field("Budget left", money(Math.max(0, state.monthBudgetUsd - report.spendUsd)));
		if (usage) {
			field("Total tokens", formatTokens(usage.totalTokens));
			field("Models used", String(usage.byModel.length));
		}
		if (report?.error) error(report.error);
	} else if (!usage) error(report?.error ?? "Usage unavailable");
	else if (tab === "Tokens") {
		metrics([["Total tokens", formatTokens(usage.totalTokens)], ["Input", formatTokens(usage.promptTokens)], ["Output", formatTokens(usage.completionTokens)]]);
		body.push(title("Cache efficiency"));
		if (!usage.promptTokens) body.push(muted("No input tokens in this period"));
		else {
			const hit = 100 * usage.cachedPromptTokens / usage.promptTokens;
			body.push(`${bar(theme, hit, Math.max(1, Math.min(54, width - 8)), "success")}  ${pct(hit)}`, "");
			field("Cached", formatTokens(usage.cachedPromptTokens));
			field("Uncached", formatTokens(usage.uncachedPromptTokens));
		}
	} else if (!usage.byModel.length) body.push(muted("No usage in this period"));
	else {
		table = modelTable(theme, usage, width, report.spendUsd === undefined);
		heading.push(...table.header);
	}
	if (heading.length + 3 > height) heading.splice(0, heading.length, title(`${tab}  ${tab === "Account" ? "" : PERIOD_LABEL[period]}`));
	if (height === 1 || columns <= 4) heading.length = 0;
	const room = Math.max(1, height - heading.length - 2);
	const maxScroll = Math.max(0, (table?.length ?? body.length) - room);
	const start = Math.min(maxScroll, scroll);
	const controls = ["Tab Switch", ...(tab === "Account" ? [] : ["←/→ Period"]), ...(maxScroll ? ["↑/↓ Scroll"] : []), "R Refresh", "Esc Close"];
	const hint = controls.join("    ");
	const footer = visibleWidth(hint) <= width ? hint : `Tab  ${tab === "Account" ? "" : "←/→  "}${maxScroll ? "↑/↓  " : ""}R  Esc`;
	const stamp = `As of ${time.format(asOf)}`;
	const gap = width - visibleWidth(footer) - visibleWidth(stamp);
	const status = !loading && gap >= 4 ? footer + " ".repeat(gap) + stamp : footer;
	const visible = table ? table.slice(start, room) : body.slice(start, start + room);
	const lines = [...heading, ...visible, "", muted(status)].slice(0, height);
	return { maxScroll, lines: lines.map(line => truncateToWidth(inset + line, columns)) };
}
