import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CombinedAutocompleteProvider, type AutocompleteProvider } from "@earendil-works/pi-tui";
import registerExtension from "../extensions";

function setup() {
	const commands = new Map<string, Record<string, unknown>>();
	const handlers = new Map<string, (...args: any[]) => unknown>();
	const pi = {
		registerCommand(name: string, command: Record<string, unknown>) {
			commands.set(name, { name, ...command });
		},
		on(event: string, handler: (...args: any[]) => unknown) {
			handlers.set(event, handler);
		},
	} as unknown as ExtensionAPI;
	registerExtension(pi);
	const factories: Array<(current: AutocompleteProvider) => AutocompleteProvider> = [];
	const ctx = {
		hasUI: true,
		ui: { addAutocompleteProvider(factory: (current: AutocompleteProvider) => AutocompleteProvider) {
			factories.push(factory);
		} },
	} as unknown as ExtensionContext;
	handlers.get("session_start")!({ type: "session_start" }, ctx);
	const builtin = new CombinedAutocompleteProvider([...commands.values()] as never, process.cwd());
	return { commands, factories, provider: factories[0](builtin), builtin };
}

async function suggest(provider: AutocompleteProvider, line: string) {
	return provider.getSuggestions([line], 0, line.length, { signal: new AbortController().signal });
}

describe("legacy command autocomplete", () => {
	it("registers suggestions without registering old commands", () => {
		const { commands, factories } = setup();
		assert.deepEqual([...commands.keys()], ["fw"]);
		assert.equal(factories.length, 1);
	});

	it("suggests the current command for typed legacy prefixes", async () => {
		const { provider } = setup();
		for (const [line, values] of [
			["/fireworks", ["fw", "fw test-key"]],
			["/fireworks:quota", ["fw"]],
			["/fireworks:test-key", ["fw test-key"]],
			["/fire", ["fw", "fw test-key"]],
		] as const) {
			const result = await suggest(provider, line);
			assert.deepEqual(result?.items.map((item) => item.value), values, line);
			assert.equal(result?.prefix, line);
		}
	});

	it("selects the replacement command without losing its trailing space", async () => {
		const { provider } = setup();
		const quota = await suggest(provider, "/fireworks");
		assert.ok(quota);
		const applied = provider.applyCompletion(["/fireworks"], 0, 10, quota.items[0], quota.prefix);
		assert.deepEqual(applied, { lines: ["/fw "], cursorLine: 0, cursorCol: 4 });
		const legacyTestKey = "/fireworks:test-key";
		const testKey = await suggest(provider, legacyTestKey);
		assert.ok(testKey);
		const appliedTestKey = provider.applyCompletion(
			[legacyTestKey], 0, legacyTestKey.length, testKey.items[0], testKey.prefix,
		);
		assert.deepEqual(appliedTestKey, { lines: ["/fw test-key "], cursorLine: 0, cursorCol: 13 });
	});

	it("leaves normal command and argument autocomplete unchanged", async () => {
		const { provider } = setup();
		const fw = await suggest(provider, "/fw");
		assert.deepEqual(fw?.items.map((item) => item.value), ["fw"]);
		const arg = await suggest(provider, "/fw ");
		assert.deepEqual(arg?.items.map((item) => item.value), ["test-key"]);
	});
});
