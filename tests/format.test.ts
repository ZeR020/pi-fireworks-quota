import assert from "node:assert/strict";
import { it } from "node:test";
import { formatTokens, formatUsd, keyTail, moneyToNumber, periodRangeUtc } from "../src/format";
import { normModelLabel } from "../src/fireworks-rest";

it("rounds dollars without displaying tiny charges as zero", () => {
	for (const [n, expected] of [[12.5, "$12.50"], [0, "$0.00"], [1.006, "$1.01"], [1.004, "$1.00"],
		[0.004, "<$0.01"], [0.009, "<$0.01"], [0.01, "$0.01"]] as const) assert.equal(formatUsd(n), expected);
});

it("abbreviates token counts at each threshold", () => {
	for (const [n, expected] of [[0, "0"], [999, "999"], [1000, "1.0K"], [12300, "12.3K"],
		[1e6, "1.0M"], [2.5e6, "2.5M"], [1e9, "1.00B"], [1.5e9, "1.50B"]] as const) assert.equal(formatTokens(n), expected);
});

it("never exposes short keys, and shows only the last four characters of long keys", () => {
	assert.equal(keyTail("abc"), "••••");
	assert.equal(keyTail("abcdef"), "••••");
	assert.equal(keyTail("fw-1234567890abcd"), "…abcd");
});

it("combines numeric and string units and nanos without mistaking invalid amounts for zero", () => {
	for (const invalid of [null, undefined, { units: "abc" }, { units: "1", nanos: "xyz" }])
		assert.equal(moneyToNumber(invalid), undefined);
	assert.equal(moneyToNumber({ units: "5", nanos: "500000000" }), 5.5);
	assert.equal(moneyToNumber({ units: 2, nanos: 0 }), 2);
	assert.equal(moneyToNumber({ units: "10" }), 10);
	assert.equal(moneyToNumber({}), 0);
	assert.equal(moneyToNumber({ nanos: "1000000000" }), 1);
});

for (const [period, day, start, end] of [
	["today", "2026-07-15", "2026-07-15", "2026-07-16"],
	["yesterday", "2026-01-01", "2025-12-31", "2026-01-01"],
	["week", "2026-01-01", "2025-12-29", "2026-01-02"],
	["week", "2026-07-13", "2026-07-13", "2026-07-14"],
	["month", "2026-07-15", "2026-07-01", "2026-07-16"],
	["90d", "2024-03-30", "2024-01-01", "2024-03-31"],
	["365d", "2024-12-31", "2024-01-02", "2025-01-01"],
] as const) it(`${period} on ${day} uses exclusive UTC boundaries`, () => {
	const r = periodRangeUtc(period, new Date(`${day}T23:59Z`));
	assert.deepEqual([r.startIso, r.endIso], [start, end]);
});

it("matches display labels to Fireworks model IDs", () => {
	for (const [model, label] of [["Llama-3-70B", "llama370b"], ["llama-v3-8b-instruct", "llama38b"],
		["mixtral-8x7b", "mixtral8x7b"], ["glm-5p2", "glm52"], ["deepseek-coder-v2-lite-instruct", "deepseekcoder2lite"],
		["qwen-2.5-72b", "qwen2572b"]]) assert.equal(normModelLabel(`accounts/fireworks/models/${model}`), label);
});
