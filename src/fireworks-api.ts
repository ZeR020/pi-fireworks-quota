import { attachSpendToModels, fetchBalanceUsd, fetchQuotas, fetchSpendUsd, fetchTokenUsage, resolveAccount } from "./fireworks-rest";
import { keyTail, periodRangeUtc, type UsagePeriod } from "./format";
import type { DashboardState, FetchErrorKind, PeriodUsage, QuotaResult, Report } from "./types";

type Failure = Extract<QuotaResult, { success: false }>;
type PeriodResult = { success: true; data: PeriodUsage } | Failure;

function deadline(signal?: AbortSignal) {
	const timeout = AbortSignal.timeout(30_000);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function fail(err: unknown, signal: AbortSignal): Failure {
	let kind: FetchErrorKind = "http";
	let message = err instanceof Error ? err.message : "Unknown error";
	if (signal.aborted) {
		kind = signal.reason?.name === "TimeoutError" ? "timeout" : "cancelled";
		message = kind === "timeout" ? "Request timed out" : "Request cancelled";
	}
	return { success: false, error: { message, kind } };
}

// Send each metric as soon as it settles. Only join prices to rows once both arrive.
export async function fetchPeriodUsage(
	key: string, name: string, period: UsagePeriod, signal?: AbortSignal, now = new Date(),
	publish?: (patch: Report) => void,
): Promise<PeriodResult> {
	const scope = deadline(signal);
	const range = periodRangeUtc(period, now);
	const tokens = fetchTokenUsage(key, name, range, scope).then(
		data => { publish?.({ tokens: data }); return data; },
		err => {
			const failure = fail(err, scope);
			publish?.({ error: failure.error.message });
			return failure;
		},
	);
	const billing = fetchSpendUsd(key, name, range, scope).catch(() => null).then(data => {
		publish?.({ spendUsd: data?.totalUsd ?? null });
		return data;
	});
	const [usage, spend] = await Promise.all([tokens, billing]);
	if ("error" in usage) return usage;
	if (signal?.aborted) return fail(signal.reason, signal);
	if (spend?.byModel.size) {
		usage.byModel = attachSpendToModels(usage.byModel, spend.byModel);
		publish?.({ tokens: usage });
	}
	return { success: true, data: { ...usage, period, spendUsd: spend?.totalUsd ?? null } };
}

async function details(key: string, name: string, signal: AbortSignal, publish?: (patch: DashboardStateFields) => void) {
	const balance = fetchBalanceUsd(key, name, signal).catch(() => null).then(balanceUsd => {
		publish?.({ balanceUsd });
		return balanceUsd;
	});
	const quotas = fetchQuotas(key, name, signal).catch(() => null).then(values => {
		const rpm = values?.get("serverless-inference-rpm");
		const budget = values?.get("monthly-spend-usd")?.value ?? 0;
		const limits = {
			monthBudgetUsd: budget > 0 && budget < 1_000_000 ? budget : null,
			serverlessRpmMax: rpm && rpm.value > 0 ? rpm.value : rpm?.max || null,
		};
		publish?.(limits);
		return limits;
	});
	return { balanceUsd: await balance, ...await quotas };
}

type DashboardStateFields = Partial<DashboardState>;

export function loadDashboard(
	key: string, signal: AbortSignal, update: (state: DashboardState) => void, initial: UsagePeriod = "month",
) {
	const state: DashboardState = { asOf: new Date(), keyTail: keyTail(key) };
	const reports = new Map<UsagePeriod, Report>();
	let active = initial;
	function emit(patch: DashboardStateFields) {
		if (!signal.aborted) update(Object.assign(state, patch));
	}
	let pending: ReturnType<typeof setTimeout> | undefined;
	signal.addEventListener("abort", () => clearTimeout(pending), { once: true });
	function select(period: UsagePeriod) {
		clearTimeout(pending);
		active = period;
		const name = state.accountName;
		if (!name || signal.aborted) return;
		const cached = reports.get(period);
		if (cached) return emit({ report: cached });
		const report: Report = {};
		emit({ report });
		const start = () => {
			reports.set(period, report);
			void fetchPeriodUsage(key, name, period, signal, state.asOf, patch => {
				Object.assign(report, patch);
				if (period === active) emit({ report });
			});
		};
		// Arrowing through 365 Days should not start 24 requests.
		if (period === "90d" || period === "365d") pending = setTimeout(start, 150);
		else start();
	}
	emit({});
	const scope = deadline(signal);
	void resolveAccount(key, scope).then(({ name, ...account }) => {
		if (signal.aborted) return;
		emit({ accountName: name, account });
		select(active);
		void details(key, name, scope, emit);
	}, err => emit({ error: fail(err, scope).error.message }));
	return select;
}

// Noninteractive output and the manual smoke check need a complete snapshot.
export async function fetchFireworksQuota(key: string, signal?: AbortSignal): Promise<QuotaResult> {
	if (!key) return { success: false, error: { message: "No API key provided", kind: "config" } };
	const scope = deadline(signal);
	try {
		const { name, ...account } = await resolveAccount(key, scope);
		const [limits, month] = await Promise.all([details(key, name, scope), fetchPeriodUsage(key, name, "month", scope)]);
		if (!month.success) return month;
		return { success: true, data: { ...limits, account, accountName: name, keyTail: keyTail(key), models: { month: month.data } } };
	} catch (err) {
		return fail(err, scope);
	}
}
