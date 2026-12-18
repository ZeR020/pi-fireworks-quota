import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { QuotasComponent } from "../extensions/components/quotas-display";
import type { DashboardState } from "../src/types";

const theme = {
	fg: (_: string, text: string) => text,
	bg: (_: string, text: string) => `\x1b[7m${text}\x1b[0m`,
	bold: (text: string) => text,
} as unknown as Theme;
const tokens = { promptTokens: 8, completionTokens: 2, cachedPromptTokens: 3, uncachedPromptTokens: 5 };
function sample(count = 1): DashboardState {
	return {
		asOf: new Date("2026-12-17T12:00Z"), keyTail: "…abcd",
		account: { id: "test", email: "test@example.invalid", state: "READY" },
		balanceUsd: 10, monthBudgetUsd: 20, serverlessRpmMax: 60,
		report: { spendUsd: 1, tokens: { ...tokens, totalTokens: 10 * count,
			byModel: Array.from({ length: count }, (_, i) => ({ ...tokens, model: `model-${i}`, spendUsd: 1 })) } },
	};
}
function panel(rows = 30, style = theme) {
	return new QuotasComponent(style, { requestRender() {}, terminal: { rows } }, () => {}, () => {}, () => {});
}
const longError = "billing unavailable: " + "quota exceeded ".repeat(12) + "https://example.com/" + "abc".repeat(45);
const right = "\x1b[C", left = "\x1b[D";

describe("River-style Fireworks dashboard", () => {
	for (const width of [1, 4, 20, 32, 40, 80, 156]) it(`fits ${width} columns in every state`, t => {
		const p = panel();
		t.after(() => p.destroy());
		for (const data of [{ asOf: new Date() }, { ...sample(), error: longError },
			{ ...sample(), report: { error: longError } }, sample(0), sample()]) {
			p.setState(data);
			for (let tab = 0; tab < 4; tab++) {
				const lines = p.render(width);
				assert.ok(lines.length <= 30);
				assert.equal(visibleWidth(lines[0]), width, "top border");
				assert.equal(visibleWidth(lines.at(-1)!), width, "bottom border");
				for (const line of lines.slice(1, -1)) assert.ok(visibleWidth(line) <= Math.min(104, width), line);
				p.handleInput("\t");
			}
		}
	});
	for (const [label, keys] of [
		["Tokens", ["\t", "\x1b[9u"]], ["Account", ["\x1b[Z", "\x1b[9;2u"]],
		["90 Days", [right, "\x1bOC", "\x1b[1;1C"]], ["Week", [left, "\x1bOD", "\x1b[1;1D"]],
	] as const) for (const key of keys) it(`selects ${label} with ${JSON.stringify(key)}`, t => {
		const p = panel();
		t.after(() => p.destroy());
		p.setState(sample());
		assert.ok(p.handleInput(key));
		assert.ok(p.render(104).join("\n").includes(`\x1b[7m ${label} `));
	});
	it("shares six periods, keeps Account period-free and shows only attributable metrics", t => {
		const p = panel();
		t.after(() => p.destroy());
		p.setState({ ...sample(), balanceUsd: null });
		const view = () => p.render(104).join("\n");
		assert.match(view(), /Fireworks AI.*UTC/);
		assert.match(view(), /BALANCE.*SPENT.*MONTHLY LIMIT/);
		assert.doesNotMatch(view(), /\$0\.00/);
		for (const label of ["90 Days", "365 Days", "Today", "Yesterday", "Week", "Month"]) {
			p.handleInput(right);
			assert.ok(view().includes(`\x1b[7m ${label} `));
		}
		p.handleInput(left);
		p.handleInput("\t");
		assert.match(view(), /38%/);
		p.handleInput("\t");
		assert.equal(view().match(/model-0/g)?.length, 1);
		assert.match(view(), /Token share/);
		p.handleInput("\t");
		assert.match(view(), /…abcd/);
		assert.doesNotMatch(view(), /Period|Week/);
		assert.equal(p.handleInput(right), false);
		p.handleInput("\t");
		assert.ok(view().includes("\x1b[7m Week "));
	});
	it("distinguishes pending model prices from unavailable prices", t => {
		const p = panel();
		t.after(() => p.destroy());
		const data = sample();
		data.report!.tokens!.byModel[0].spendUsd = null;
		p.handleInput("\t"); p.handleInput("\t");
		for (const [price, symbol] of [[undefined, "…"], [null, "—"]] as const) {
			data.report!.spendUsd = price;
			p.setState(data);
			for (const w of [42, 90]) assert.ok(p.render(w).find(s => s.includes("model-0"))?.includes(symbol));
		}
	});
	it("prioritizes the error over chrome at one row or two columns", t => {
		for (const [width, rows] of [[80, 1], [2, 6], [1, 1]]) {
			const p = panel(rows);
			t.after(() => p.destroy());
			p.setState({ asOf: new Date(), error: "Denied" });
			const lines = p.render(width);
			assert.ok(lines.length <= rows && lines.every(s => visibleWidth(s) <= width));
			assert.match(lines.join(""), /D/);
		}
	});
	it("formats only visible table rows and resets scroll on navigation", t => {
		let calls = 0;
		const p = panel(20, { ...theme, bold: (s: string) => { calls++; return s; } } as Theme);
		t.after(() => p.destroy());
		p.setState(sample(500));
		p.handleInput("\t"); p.handleInput("\t");
		assert.match(p.render(90).join("\n"), /model-0 /);
		assert.ok(calls < 25, `${calls} styled rows`);
		p.handleInput("\x1b[B");
		assert.doesNotMatch(p.render(90).join("\n"), /model-0 /);
		p.handleInput("\t"); p.handleInput("\x1b[Z");
		assert.match(p.render(90).join("\n"), /model-0 /);
	});
});
