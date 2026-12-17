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
	pi.registerCommand("fireworks:quota", {
		description: "Display Fireworks AI balance, spend, tokens, and limits",
		handler: async (_args, ctx) => {
			const apiKey = await ctx.modelRegistry.getApiKeyForProvider("fireworks");
			if (!apiKey) {
				const authPath = join(getAgentDir(), "auth.json");
				ctx.ui.notify(
					`Fireworks quota requires an API key. Add credentials to ${authPath} or set FIREWORKS_API_KEY.`,
					"warning",
				);
				return;
			}
			await showQuotaUi(ctx, apiKey);
		},
	});

	pi.registerCommand("fireworks:test-key", {
		description:
			"Test a Fireworks API key's balance without switching the active key",
		handler: async (args, ctx) => {
			// Prefer arg when provided (scripts); otherwise prompt so the key
			// doesn't land in the chat transcript as a slash-command arg.
			const fromArgs = args?.trim();
			const key =
				fromArgs ||
				(await ctx.ui.input("Fireworks API key to test (not saved):"))?.trim();
			if (!key) {
				ctx.ui.notify("Cancelled — no key entered.", "info");
				return;
			}
			await showQuotaUi(ctx, key);
		},
	});
}
