import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { createServer, type Server } from "node:http";
import http2 from "node:http2";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

const calls: Array<{ url: string; auth?: string }> = [];
type Response = { status?: number; body: unknown };
let responder: ((url: string) => Response | Promise<Response>) | undefined;

const server: Server = createServer(async (req, res) => {
	const url = req.url ?? "/";
	calls.push({ url, auth: req.headers.authorization });
	const r = await responder?.(url);
	if (!r) {
		res.writeHead(500, { "content-type": "application/json" });
		res.end(JSON.stringify({ message: `no stub for ${url}` }));
		return;
	}
	res.writeHead(r.status ?? 200, { "content-type": "application/json" });
	res.end(JSON.stringify(r.body));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const addr = server.address();
assert.ok(addr && typeof addr === "object");
process.env.FIREWORKS_API_BASE = `http://127.0.0.1:${addr.port}`;

const {
	fetchQuotas,
	fetchSpendUsd,
	fetchTokenUsage,
	resolveAccount,
} = await import("../src/fireworks-rest");

after(() => {
	server.close();
});
afterEach(() => {
	calls.length = 0;
	responder = undefined;
});

const range = {
	start: new Date("2026-10-01T00:00:00Z"),
	end: new Date("2026-10-31T00:00:00Z"),
	startIso: "2026-10-01",
	endIso: "2026-10-31",
};

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(done => { resolve = done; });
	return { resolve, promise };
}

it("reads actual USD credits from GetBalance, not the monthly quota", { timeout: 4000 }, async t => {
	const gateway = http2.createServer();
	await new Promise<void>(done => gateway.listen(0, "127.0.0.1", done));
	t.after(() => gateway.close());
	const address = gateway.address();
	assert.ok(address && typeof address === "object");
	const connect = http2.connect;
	t.mock.method(http2, "connect", (host: string) => {
		assert.equal(host, "https://gateway.fireworks.ai");
		return connect(`http://127.0.0.1:${address.port}`);
	});
	let response = "000000000e0a0c0a03555344100c1880e59a77"; // USD 12.25
	let status = "0";
	const received = deferred<void>();
	gateway.on("stream", (stream: http2.ServerHttp2Stream, headers: http2.IncomingHttpHeaders) => {
		assert.equal(headers[":path"], "/gateway.Gateway/GetBalance");
		assert.equal(headers["x-api-key"], "synthetic");
		assert.equal(headers["content-type"], "application/grpc");
		const chunks: Buffer[] = [];
		stream.on("data", b => chunks.push(Buffer.from(b)));
		stream.on("end", () => {
			assert.equal(Buffer.concat(chunks).toString("hex"), "000000000c0a0a6163636f756e74732f61");
			if (status === "pending") return received.resolve();
			stream.respond({ ":status": 200, "content-type": "application/grpc" }, { waitForTrailers: true });
			stream.on("wantTrailers", () => stream.sendTrailers({ "grpc-status": status }));
			stream.end(Buffer.from(response, "hex"));
		});
	});
	// Import with the default base without changing the loopback REST client's configuration.
	const base = process.env.FIREWORKS_API_BASE!;
	delete process.env.FIREWORKS_API_BASE;
	const modulePath = "../src/fireworks-rest.ts?default-base";
	const official: typeof import("../src/fireworks-rest") = await import(modulePath)
		.finally(() => { process.env.FIREWORKS_API_BASE = base; });
	const read = (signal?: AbortSignal) => official.fetchBalanceUsd("synthetic", "accounts/a", signal);
	assert.equal(await read(), 12.25);
	response = "00000000070a050a03555344";
	assert.equal(await read(), 0);
	status = "7";
	assert.equal(await read(), null);
	status = "0";
	for (response of ["", "00000000020a00", "00000000070a050a03455552", "00000000070a05"]) assert.equal(await read(), null);
	status = "pending";
	const controller = new AbortController();
	const pending = read(controller.signal);
	await received.promise;
	controller.abort();
	assert.equal(await pending, null);
	assert.equal(calls.length, 0);
	const proxy = await import("../src/fireworks-rest");
	responder = () => ({ body: { money: { units: 8 } } });
	assert.equal(await proxy.fetchBalanceUsd("proxy-key", "accounts/a"), 8);
	assert.deepEqual(calls, [{ url: "/v1/accounts/a:getBalance", auth: "Bearer proxy-key" }]);
});
describe("rest control plane", () => {
	it("resolves the account via GET /v1/accounts with Bearer auth", async () => {
		responder = () => ({
			body: {
				accounts: [
					{ name: "accounts/test-acc", email: "a@b.c", state: "READY" },
				],
			},
		});
		const acc = await resolveAccount("fw_key_111111");
		assert.equal(acc.name, "accounts/test-acc");
		assert.equal(acc.id, "test-acc");
		assert.equal(acc.email, "a@b.c");
		assert.equal(calls[0]?.url, "/v1/accounts");
		assert.equal(calls[0]?.auth, "Bearer fw_key_111111");
	});

	it("sums daily billingUsage buckets per model", async () => {
		responder = (url) => {
			assert.ok(url.includes("/billingUsage"));
			assert.ok(url.includes("usageType=SERVERLESS"));
			assert.ok(url.includes("groupBy=model_name"));
			return {
				body: {
					serverlessCosts: [
						{
							modelName: "accounts/fireworks/models/glm-5p3",
							group: {
								model_name: "accounts/fireworks/models/glm-5p3",
							},
							promptTokens: "100",
							completionTokens: "10",
							cachedPromptTokens: "5",
							uncachedPromptTokens: "95",
						},
						{
							modelName: "accounts/fireworks/models/glm-5p3",
							promptTokens: "50",
							completionTokens: "5",
							cachedPromptTokens: "0",
							uncachedPromptTokens: "50",
						},
					],
				},
			};
		};
		const usage = await fetchTokenUsage(
			"fw_key_222222",
			"accounts/test-acc",
			range,
		);
		assert.equal(usage.byModel.length, 1);
		assert.equal(usage.promptTokens, 150);
		assert.equal(usage.completionTokens, 15);
		assert.equal(usage.cachedPromptTokens, 5);
		assert.equal(usage.totalTokens, 165);
	});

	it("follows quota pageToken pagination", async () => {
		responder = (url) =>
			url.includes("pageToken=t2")
				? {
						body: {
							quotas: [
								{
									name: "accounts/test-acc/quotas/b",
									value: "5",
									maxValue: "9",
									usage: 1,
								},
							],
						},
					}
				: {
						body: {
							quotas: [
								{
									name: "accounts/test-acc/quotas/a",
									value: "100",
									maxValue: "200",
									usage: 3,
								},
							],
							nextPageToken: "t2",
						},
					};
		const quotas = await fetchQuotas("fw_key_333333", "accounts/test-acc");
		assert.equal(quotas.size, 2);
		assert.deepEqual(quotas.get("a"), { usage: 3, value: 100, max: 200 });
		assert.deepEqual(quotas.get("b"), { usage: 1, value: 5, max: 9 });
	});

	it("prefers model_bucket rows in billing summary", async () => {
		responder = () => ({
			body: {
				lineItems: [
					{
						groupingKey: "model_bucket",
						groupingValue: "GLM 5.3",
						totalCost: { units: "0", nanos: 594773920 },
					},
					{
						groupingKey: "rollup",
						groupingValue: "total",
						totalCost: { units: "1", nanos: 0 },
					},
				],
			},
		});
		const spend = await fetchSpendUsd(
			"fw_key_444444",
			"accounts/test-acc",
			range,
		);
		assert.equal(spend.totalUsd, 0.594773920);
		assert.deepEqual([...spend.byModel.keys()], ["GLM 5.3"]);
	});

	it("maps empty gateway error bodies to an HTTP message", async () => {
		responder = () => ({ status: 500, body: { code: 13, message: "" } });
		await assert.rejects(
			resolveAccount("fw_key_555555"),
			/Fireworks API error \(HTTP 500\)/,
		);
	});

	it("marks 4xx errors as permanent", async () => {
		responder = () => ({ status: 403, body: { code: 7, message: "" } });
		await assert.rejects(
			resolveAccount("fw_key_666666"),
			(err: Error & { permanent?: boolean }) => err.permanent === true,
		);
	});
	it("isolates accounts even when credentials share a suffix", async () => {
		responder = () => ({ body: { accounts: [{ name: `accounts/${calls.length}` }] } });
		await resolveAccount("first-12345678");
		assert.equal((await resolveAccount("second-12345678")).id, "2");
	});

	for (const denied of [false, true]) it(`combines bounded yearly windows (denied billing: ${denied})`, async () => {
		const { fetchPeriodUsage } = await import("../src/fireworks-api");
		let bills = 0;
		responder = url => {
			if (url.includes("billingUsage")) return { body: { serverlessCosts: [
				{ modelName: "a/glm", promptTokens: "8" }, { modelName: "b/glm", promptTokens: 3 },
				{ modelName: "c/kimi", completionTokens: 1 },
			] } };
			if (denied && ++bills === 2) return { status: 403, body: {} };
			return { body: { lineItems: ["glm", "kimi"].map(groupingValue => ({
				groupingKey: "model_bucket", groupingValue, totalCost: { units: 1 },
			})) } };
		};
		const result = await fetchPeriodUsage("test", "accounts/a", "365d", undefined, new Date("2026-12-31"));
		assert.ok(result.success);
		const windows = calls.filter(c => c.url.includes("billingUsage")).map(c => new URL(c.url, "http://localhost").searchParams);
		assert.equal(windows.length, 12);
		let cursor = Date.parse("2026-01-01");
		for (const w of windows.sort((a,b) => a.get("startTime")!.localeCompare(b.get("startTime")!))) {
			assert.equal(Date.parse(w.get("startTime")!), cursor);
			const next = Date.parse(w.get("endTime")!);
			assert.ok(next > cursor && next - cursor <= 31 * 86400000);
			cursor = next;
		}
		assert.equal(cursor, Date.parse("2027-01-01"));
		assert.equal(result.data.totalTokens, 144);
		assert.equal(result.data.spendUsd, denied ? null : 24);
		assert.deepEqual(result.data.byModel.map(m => m.spendUsd), [null, null, denied ? null : 12]);
	});
	it("renders before billing, reuses pending and settled periods, suppresses late results", { timeout: 3000 }, async t => {
		const { loadDashboard } = await import("../src/fireworks-api");
		assert.equal(typeof loadDashboard, "function");
		const controller = new AbortController();
		const bill = deferred<Response>();
		const started = deferred<void>();
		const ready = deferred<void>();
		const finished = deferred<void>();
		t.after(() => { controller.abort(); bill.resolve({ body: {} }); });
		responder = url => {
			if (url === "/v1/accounts") return { body: { accounts: [{ name: "accounts/a" }] } };
			if (url.includes("billing/summary")) { started.resolve(); return bill.promise; }
			if (url.includes("billingUsage")) return { body: { serverlessCosts: [{ promptTokens: 42 }] } };
			return { status: 403, body: {} };
		};
		let updates = 0;
		const select = loadDashboard("test", controller.signal, state => {
			updates++;
			if (state.report?.tokens?.totalTokens === 42 && state.balanceUsd === null && state.monthBudgetUsd === null) ready.resolve();
			if (state.report?.spendUsd === 3) finished.resolve();
		});
		await Promise.all([started.promise, ready.promise]);
		assert.equal(calls.length, 5);
		select("month");
		bill.resolve({ body: { lineItems: [{ totalCost: { units: 3 } }] } });
		await finished.promise;
		select("month");
		assert.equal(calls.length, 5);
		select("week");
		controller.abort();
		const count = updates;
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(updates, count);
	});
	it("retries only the transient billing window, never a permanent denial", async () => {
		responder = () => calls.length === 1 ? { status: 503, body: {} } : { body: { lineItems: [] } };
		assert.equal((await fetchSpendUsd("test", "accounts/a", range)).totalUsd, 0);
		assert.equal(calls.length, 2);
		responder = () => ({ status: 403, body: {} });
		await assert.rejects(fetchSpendUsd("test", "accounts/a", range));
		assert.equal(calls.length, 3);
	});
	it("does not leak an echoed credential through an error", async () => {
		responder = () => ({ status: 401, body: { message: "invalid fw_secret_123" } });
		await assert.rejects(resolveAccount("fw_secret_123"), e => e instanceof Error && !e.message.includes("fw_secret_123"));
	});
	it("isolates late errors, shares in-flight periods and skips superseded long-range selections", { timeout: 3000 }, async t => {
		const { loadDashboard } = await import("../src/fireworks-api");
		const controller = new AbortController();
		const pending = deferred<Response>(), started = deferred<void>(), loaded = deferred<void>();
		const returned = deferred<void>();
		t.after(() => { controller.abort(); pending.resolve({ body: {} }); });
		let tokenCalls = 0, displayed = "";
		responder = url => {
			if (url === "/v1/accounts") return { body: { accounts: [{ name: "accounts/a" }] } };
			if (!url.includes("billingUsage")) return { body: {} };
			if (++tokenCalls === 1) return { body: { serverlessCosts: [{ promptTokens: 42 }] } };
			started.resolve();
			return pending.promise;
		};
		const select = loadDashboard("test", controller.signal, ({ report }) => {
			displayed = report?.error ?? String(report?.tokens?.totalTokens);
			if (displayed === "42") loaded.resolve();
			if (displayed === "week failed") returned.resolve();
		});
		await loaded.promise;
		select("90d"); select("365d"); select("week");
		await started.promise;
		select("month"); select("week"); select("month");
		pending.resolve({ status: 403, body: { message: "week failed" } });
		await resolveAccount("barrier"); // a full loopback round trip after releasing the response
		assert.equal(displayed, "42");
		select("week");
		await returned.promise;
		select("month");
		assert.equal(displayed, "42");
		assert.equal(tokenCalls, 2);
	});
});

const { registerQuotasCommand } = await import("../extensions/command");
const commands = new Map<string, Parameters<ExtensionAPI["registerCommand"]>[1]>();
registerQuotasCommand({ registerCommand(name, command) { commands.set(name, command); } } as ExtensionAPI);

it("registers only /fw and filters labeled completions after Space", async () => {
	assert.deepEqual([...commands.keys()], ["fw"]);
	const complete = commands.get("fw")!.getArgumentCompletions!;
	for (const prefix of ["", "te", " test-k"]) {
		const items = await complete(prefix);
		assert.equal(items?.[0].value, "test-key");
		assert.match(items![0].label, /test-key/);
		assert.match(items![0].description!, /key/i);
	}
	for (const prefix of ["quota", "test-key fw_secret"]) assert.equal(await complete(prefix), null);
});

it("uses the configured, prompted or scripted key without changing credentials", async () => {
	responder = url => ({ body: url === "/v1/accounts" ? { accounts: [{ name: "accounts/example" }] } : {} });
	let active = "fw_configured", prompted = "fw_prompted", notification = "";
	const ctx = {
		modelRegistry: { getApiKeyForProvider: (provider: string) => provider === "fireworks" && active },
		ui: { custom: () => undefined, input: () => prompted, notify: (s: string) => { notification = s; } },
	} as unknown as ExtensionCommandContext;
	const run = (args: string) => commands.get("fw")!.handler(args, ctx);
	for (const [args, key] of [["", active], ["test-key", prompted], ["test-key fw_inline", "fw_inline"]]) {
		await run(args);
		assert.equal(calls.length, 5);
		assert.ok(calls.every(c => c.auth === `Bearer ${key}`));
		assert.equal(JSON.parse(notification).account.id, "example");
		assert.ok(!notification.includes(key));
		calls.length = 0;
	}
	active = prompted = "";
	await run(""); assert.match(notification, /FIREWORKS_API_KEY/);
	await run("test-key"); assert.match(notification, /Cancelled/);
	await run("bad"); assert.match(notification, /Usage: \/fw/);
	assert.equal(calls.length, 0);
});
