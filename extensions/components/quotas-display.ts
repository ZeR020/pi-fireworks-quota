import { DynamicBorder, type Theme } from "@earendil-works/pi-coding-agent";
import { Loader, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { calendarPeriods, type UsagePeriod } from "../../src/format";
import type { DashboardState } from "../../src/types";
import { dashboard, tabs } from "./quota-tabs";

type Host = { requestRender(): void; terminal: { rows: number } };

export class QuotasComponent {
	private state: DashboardState = { asOf: new Date() };
	private tab: typeof tabs[number] = "Overview";
	private period: UsagePeriod = "month";
	private scroll = 0;
	private maxScroll = 0;
	private loader?: Loader;
	private readonly border: DynamicBorder;

	constructor(private theme: Theme, private tui: Host, private close: () => void,
		private refresh: (period: UsagePeriod) => void, private select: (period: UsagePeriod) => void) {
		this.border = new DynamicBorder(s => theme.fg("border", s));
	}

	setState(state: DashboardState) {
		this.state = state;
		const { report, account, error } = state;
		const pending = !error && (!account || (this.tab !== "Account" && !report?.tokens && !report?.error &&
			!(this.tab === "Overview" && (state.balanceUsd != null || report?.spendUsd != null || state.monthBudgetUsd != null))));
		if (pending) this.loader ??= new Loader(this.tui as TUI, s => this.theme.fg("accent", s),
			s => this.theme.fg("muted", s), "Fetching Fireworks reports…");
		else this.destroy();
		this.tui.requestRender();
	}

	destroy() {
		this.loader?.stop();
		this.loader = undefined;
	}

	handleInput(data: string): boolean {
		if (data === "q" || matchesKey(data, "escape")) { this.close(); return true; }
		if (matchesKey(data, "up") || matchesKey(data, "down")) {
			this.scroll = Math.min(this.maxScroll, Math.max(0, this.scroll + (matchesKey(data, "down") ? 1 : -1)));
			this.tui.requestRender();
			return true;
		}
		if (data === "r") this.refresh(this.period);
		else if (matchesKey(data, "tab") || matchesKey(data, "shift+tab")) {
			const step = matchesKey(data, "tab") ? 1 : -1;
			this.tab = tabs[(tabs.indexOf(this.tab) + step + tabs.length) % tabs.length];
		} else if (this.tab !== "Account" && (matchesKey(data, "left") || matchesKey(data, "right"))) {
			const step = matchesKey(data, "right") ? 1 : -1;
			const n = calendarPeriods.length;
			this.period = calendarPeriods[(calendarPeriods.indexOf(this.period) + step + n) % n];
			this.select(this.period);
		} else return false;
		this.scroll = 0;
		this.setState(this.state);
		return true;
	}

	render(columns: number) {
		const width = Math.min(columns, 104);
		const rows = this.tui.terminal.rows;
		const border = rows > 3 ? this.border.render(columns) : [];
		const view = dashboard(this.theme, this.state, this.tab, this.period, this.scroll,
			width, rows - 2 * border.length, this.loader?.render(Math.max(1, width - 4)));
		this.maxScroll = view.maxScroll;
		this.scroll = Math.min(this.scroll, this.maxScroll);
		return [...border, ...view.lines, ...border];
	}
}
