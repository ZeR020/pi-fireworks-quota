import { join } from "node:path";
import {
	type ExtensionAPI,
	type ExtensionCommandContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem, AutocompleteProvider } from "@earendil-works/pi-tui";
import { fetchFireworksQuota, loadDashboard } from "../src/fireworks-api";
import type { UsagePeriod } from "../src/format";
import { QuotasComponent } from "./components/quotas-display";

const fwDescription = "Show Fireworks AI quota, spending, token usage and limits";
const testKeyItem: AutocompleteItem = {
	value: "test-key",
	label: "test-key",
	description: "Check another Fireworks API key without saving it",
};
const legacyAliases: Array<{ item: AutocompleteItem; aliases: readonly string[] }> = [
	{ item: { value: "fw", label: "fw", description: fwDescription }, aliases: ["fireworks", "fireworks:quota"] },
	{ item: { value: "fw test-key", label: "fw test-key", description: testKeyItem.description }, aliases: ["fireworks:test-key"] },
];

function aliasCompletions(prefix: string): AutocompleteItem[] {
	const query = prefix.slice(1);
	if (!query) return [];
	return legacyAliases
		.filter(({ aliases }) => aliases.some((alias) => alias.startsWith(query)))
		.map(({ item }) => item);
}

function withLegacyAliases(current: AutocompleteProvider): AutocompleteProvider {
	const provider: AutocompleteProvider = {
		async getSuggestions(lines, cursorLine, cursorCol, options) {
			const base = await current.getSuggestions(lines, cursorLine, cursorCol, options);
			const match = options.force ? null : (lines[cursorLine] ?? "").slice(0, cursorCol).match(/^\s*\/([^\s/]*)$/);
			const aliases = match ? aliasCompletions(`/${match[1]}`) : [];
			if (!aliases.length) return base;
			const prefix = `/${match![1]}`;
			if (!base) return { prefix, items: aliases };
			if (base.prefix !== prefix) return base;
			const values = new Set(base.items.map((item) => item.value));
			return { ...base, items: [...base.items, ...aliases.filter((item) => !values.has(item.value))] };
		},
		applyCompletion: (lines, cursorLine, cursorCol, item, prefix) =>
			current.applyCompletion(lines, cursorLine, cursorCol, item, prefix),
	};
	if (current.triggerCharacters) provider.triggerCharacters = current.triggerCharacters;
	if (current.shouldTriggerFileCompletion) {
		provider.shouldTriggerFileCompletion = (lines, cursorLine, cursorCol) =>
			current.shouldTriggerFileCompletion!(lines, cursorLine, cursorCol);
	}
	return provider;
}

export function registerQuotaAutocomplete(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		if (ctx.hasUI) ctx.ui.addAutocompleteProvider(withLegacyAliases);
	});
}

async function showQuotaUi(ctx: ExtensionCommandContext, key: string): Promise<void> {
	const result = await ctx.ui.custom<null>((tui, theme, _kb, done) => {
		let controller: AbortController;
		let select: ReturnType<typeof loadDashboard>;
		function refresh(period: UsagePeriod) {
			controller?.abort();
			controller = new AbortController();
			select = loadDashboard(key, controller.signal, state => component.setState(state), period);
		}
		function dispose() {
			controller.abort();
			component.destroy();
		}
		const component = new QuotasComponent(theme, tui, () => { dispose(); done(null); }, refresh, p => select(p));
		refresh("month");
		return {
			render: width => component.render(width),
			invalidate() {},
			handleInput: data => { component.handleInput(data); },
			dispose,
		};
	});
	if (result === undefined) {
		const out = await fetchFireworksQuota(key);
		ctx.ui.notify(
			out.success
				? JSON.stringify(out.data, null, 2)
				: JSON.stringify({ error: out.error.message }),
			out.success ? "info" : "error",
		);
	}
}

export function registerQuotasCommand(pi: ExtensionAPI): void {
	pi.registerCommand("fw", {
		description: fwDescription,
		getArgumentCompletions(prefix) {
			return testKeyItem.value.startsWith(prefix.trimStart()) ? [testKeyItem] : null;
		},
		async handler(args, ctx) {
			const [action, supplied, extra] = args.trim().split(/\s+/);
			if (action && (action !== testKeyItem.value || extra)) {
				ctx.ui.notify("Usage: /fw or /fw test-key [key]", "warning");
				return;
			}
			const key = action
				? supplied || (await ctx.ui.input("Fireworks API key to test (not saved):"))?.trim()
				: await ctx.modelRegistry.getApiKeyForProvider("fireworks");
			if (key) return showQuotaUi(ctx, key);
			if (action) ctx.ui.notify("Cancelled — no key entered.", "info");
			else ctx.ui.notify(`Add Fireworks credentials to ${join(getAgentDir(), "auth.json")} or set FIREWORKS_API_KEY.`, "warning");
		},
	});
}
