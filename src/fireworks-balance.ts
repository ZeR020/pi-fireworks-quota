import http2 from "node:http2";

// One uncompressed gRPC message: GetBalanceRequest { string name = 1 }.
// Fireworks account resource names fit a one-byte protobuf length.
function requestFrame(name: Buffer) {
	return Buffer.concat([Buffer.from([0, 0, 0, 0, name.length + 2, 10, name.length]), name]);
}

// Balance { Money money = 1 }; Money { string currency_code = 1; int64 units = 2; int32 nanos = 3 }.
// Reject malformed or unexpected data instead of interpreting it as zero credit.
function readBalance(frame: Buffer): number | null {
	if (frame.length < 12 || frame[0] !== 0 || frame.readUInt32BE(1) !== frame.length - 5 ||
		frame[5] !== 10 || frame[6] !== frame.length - 7) return null;
	let pos = 7, usd = false, units = 0, nanos = 0;
	while (pos < frame.length) {
		const tag = frame[pos++];
		if (tag === 10) {
			if (frame[pos++] !== 3 || frame.toString("utf8", pos, pos + 3) !== "USD") return null;
			pos += 3;
			usd = true;
			continue;
		}
		if (tag !== 16 && tag !== 24) return null;
		let value = 0n;
		for (let shift = 0n; ; shift += 7n) {
			if (pos >= frame.length || shift > 63n) return null;
			const byte = frame[pos++];
			value |= BigInt(byte & 127) << shift;
			if (byte < 128) break;
		}
		const signed = Number(BigInt.asIntN(64, value));
		if (tag === 16) units = signed;
		else nanos = signed;
	}
	return usd && Number.isSafeInteger(units) && Math.abs(nanos) < 1e9 ? units + nanos / 1e9 : null;
}

export async function fetchGatewayBalance(key: string, account: string, signal?: AbortSignal): Promise<number | null> {
	const name = Buffer.from(account);
	if (signal?.aborted || !name.length || name.length > 127) return null;
	const client = http2.connect("https://gateway.fireworks.ai");
	try {
		return await new Promise<number | null>(resolve => {
			const unavailable = () => resolve(null);
			client.on("error", unavailable);
			client.setTimeout(8_000, unavailable);
			const stream = client.request({
				":method": "POST", ":path": "/gateway.Gateway/GetBalance",
				"content-type": "application/grpc", te: "trailers", "x-api-key": key,
			}, { signal });
			let ok = false, status: string | undefined;
			const chunks: Buffer[] = [];
			let size = 0;
			stream.on("error", unavailable);
			stream.on("close", unavailable);
			stream.on("response", headers => { ok = headers[":status"] === 200; });
			stream.on("trailers", headers => { status = headers["grpc-status"]?.toString(); });
			stream.on("data", (chunk: Buffer) => {
				size += chunk.length;
				if (size > 128) return unavailable();
				chunks.push(chunk);
			});
			stream.on("end", () => resolve(ok && status === "0" ? readBalance(Buffer.concat(chunks)) : null));
			stream.end(requestFrame(name));
		});
	} finally {
		client.destroy();
	}
}
