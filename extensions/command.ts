import { join } from "node:path";
import {
	type ExtensionAPI,
	type ExtensionCommandContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { fetchFireworksQuota, loadDashboard } from "../src/fireworks-api";
import type { UsagePeriod } from "../src/format";
import { QuotasComponent } from "./components/quotas-display";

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
	const testKey = { value: "test-key", label: "test-key", description: "Check another Fireworks API key without saving it" };
	pi.registerCommand("fw", {
		description: "Show Fireworks AI quota, spending, token usage and limits",
		getArgumentCompletions(prefix) {
			return testKey.value.startsWith(prefix.trimStart()) ? [testKey] : null;
		},
		async handler(args, ctx) {
			const [action, supplied, extra] = args.trim().split(/\s+/);
			if (action && (action !== testKey.value || extra)) {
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
