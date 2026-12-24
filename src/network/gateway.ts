import { connect } from "cloudflare:sockets";
import { classifyVless } from "../vless/hybrid";
import { isAllowedDestination } from "../security/destination";
import { Ledger } from "./ledger";
import { relayTcp, type ByteChannel } from "./relay";
import type { PnRelay } from "../relay-container";

const safeReasons = new Set([
    "blocked", "expired", "ip_mismatch", "quota_exhausted", "connection_limit", "state_changed", "unknown_account",
    "Extensions unsupported", "Incomplete header", "Disable mux for hybrid transport", "Unsupported VLESS version",
    "Destination blocked", "Blocked", "Ambiguous destination", "DNS unavailable", "DNS no A records",
    "Blocked DNS result", "Expired", "Relay unavailable", "Relay listener unavailable", "Socket unavailable",
    "invalid renewal", "lease exhausted", "session closed", "Invalid port", "Unsupported address type",
]);
export function isWorkerEgressBlocked(error: unknown): boolean {
    return error instanceof Error && /worker egress restricted|proxy request failed|cannot connect to the specified address/i.test(error.message);
}
function gatewayErrorDetail(error: unknown): string {
    if (!(error instanceof Error)) return typeof error;
    const message = error.message
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[uuid]")
        .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]")
        .replace(/https?:\/\/\S+/gi, "[url]")
        .slice(0, 160);
    return message ? error.name + ": " + message : error.name;
}
export function gatewayReason(error: unknown) {
    if (!(error instanceof Error)) return "unexpected";
    if (safeReasons.has(error.message)) return error.message;
    if (/D1_ERROR|SQLITE/i.test(error.message)) return "database_error";
    if (isWorkerEgressBlocked(error) || /prohibited|disallowed|forbidden|not allowed/i.test(error.message)) return "egress_restricted";
    if (/refused/i.test(error.message)) return "connection_refused";
    if (/timeout|timed out/i.test(error.name + " " + error.message)) return "timeout";
    if (/reset|connection lost/i.test(error.message)) return "connection_lost";
    return error instanceof TypeError ? "type_error" : "unexpected";
}

export function webChannel(ws: WebSocket): ByteChannel & { prepend(b: Uint8Array): void; fail(code: number): void } {
    const q: Uint8Array[] = [];
    let size = 0, ended = false, wake: undefined | (() => void);
    const finish = (code: number) => { if (ended) return; ended = true; wake?.(); try { ws.close(code, code === 1000 ? "closed" : "Unavailable"); } catch { } };
    const close = () => finish(1000);
    ws.binaryType = "arraybuffer";
    ws.addEventListener("close", close);
    ws.addEventListener("error", close);
    ws.addEventListener("message", e => {
        if (ended) return;
        if (!(e.data instanceof ArrayBuffer) || e.data.byteLength > 262144 || size + e.data.byteLength > 1048576 || q.length >= 128) return close();
        if (e.data.byteLength) { q.push(new Uint8Array(e.data)); size += e.data.byteLength; wake?.(); }
    });
    ws.accept();
    return {
        close, fail: finish, prepend(b) { if (b.length) { q.unshift(b); size += b.length; } },
        async read() {
            while (!ended && !q.length) await new Promise<void>(r => { wake = r; });
            if (ended) return null; const b = q.shift()!; size -= b.length; return b;
        },
        async write(b) { if (ended || ws.readyState !== 1 || (ws as unknown as { bufferedAmount?: number }).bufferedAmount! > 1048576) throw Error("Socket unavailable"); ws.send(b); }
    };
}
export async function header(client: ByteChannel) {
    let first = new Uint8Array(0);
    for (let i = 0; i < 280; i++) {
        const bytes = await client.read(); if (!bytes) break;
        const joined = new Uint8Array(first.length + bytes.length); joined.set(first); joined.set(bytes, first.length); first = joined;
        if (first.length < 23) continue;
        if (first[17] !== 0) throw Error("Extensions unsupported");
        const length = first[21] === 1 ? 26 : first[21] === 2 ? 23 + first[22] : first[21] === 3 ? 38 : 0;
        if (first.length >= length) return classifyVless(first);
    }
    throw Error("Incomplete header");
}
function literal(host: string) { return /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host); }
export async function destination(host: string, port: number): Promise<string> {
    return (await addresses(host, port))[0];
}
export async function addresses(
    host: string,
    port: number,
    lookup: typeof fetch = (input, init) => fetch(input, init)
): Promise<string[]> {
    if (!isAllowedDestination(host, port)) {
        throw Error("Blocked");
    }

    if (literal(host)) {
        return [host];
    }

    if (
        /^[\d.]+$/.test(host) ||
        new URL("https://" + host).hostname !== host.toLowerCase()
    ) {
        throw Error("Ambiguous destination");
    }

    const r = await lookup(
        "https://cloudflare-dns.com/dns-query?type=A&name=" +
        encodeURIComponent(host),
        {
            headers: {
                accept: "application/dns-json"
            },
            redirect: "manual",
            signal: AbortSignal.timeout(5000)
        }
    );

    if (!r.ok) {
        throw Error("DNS unavailable");
    }

    const data = await r.json() as {
        Answer?: {
            type: number;
            data: string;
        }[];
    };

    const records = data.Answer?.filter(x => x.type === 1) ?? [];

    if (!records.length) {
        throw Error("DNS no A records");
    }

    const ips = records
        .map(x => x.data)
        .filter(ip => literal(ip) && isAllowedDestination(ip, port));

    if (!ips.length) {
        throw Error("Blocked DNS result");
    }

    return [...new Set(ips)].slice(0, 2);
}
async function connectTcp(ips: string[], port: number) {
    let lastError: unknown, egressBlocked = false;
    for (const ip of ips) {
        try { return await tcp(ip, port); }
        catch (error) {
            lastError = error;
            if (isWorkerEgressBlocked(error)) egressBlocked = true;
        }
    }
    if (egressBlocked) throw Error("Worker egress restricted");
    throw lastError ?? Error("TCP connect failed");
}
async function tcp(hostname: string, port: number): Promise<ByteChannel> {
    const socket = connect({ hostname, port });
    void socket.closed.catch(() => { });
    const reader = socket.readable.getReader(), writer = socket.writable.getWriter();
    const close = () => { void socket.close().catch(() => { }); };
    const timer = setTimeout(close, 8000);
    try { await socket.opened; } catch (e) { close(); throw e; } finally { clearTimeout(timer); }
    return { async read() { const r = await reader.read(); return r.done ? null : r.value; }, async write(b) { await writer.write(b); }, close };
}
async function containerRelay(stub: DurableObjectStub<PnRelay>, ip: string, port: number, command: 1 | 2) {
    const r = await stub.fetch("https://relay.invalid/udp", { headers: { Upgrade: "websocket" } });
    if (r.status === 503) throw Error("Relay listener unavailable");
    const key = r.headers.get("X-Relay-Key");
    if (!r.webSocket || !key || !/^[a-f0-9]{32}$/.test(key)) throw Error("Relay unavailable");
    const channel = webChannel(r.webSocket);
    const frame = new Uint8Array(26);
    frame.set(key.match(/../g)!.map(v => parseInt(v, 16)), 1);
    frame.set([command, port >> 8, port & 255, 1, ...ip.split(".").map(Number)], 18);
    try { await channel.write(frame); } catch (e) { channel.close(); throw e; }
    return channel;
}
export async function serve(ws: WebSocket, db: D1Database, ip: string, relay: () => DurableObjectStub<PnRelay>) {
    const client = webChannel(ws);
    const timeout = setTimeout(() => client.close(), 10000);
    let stage = "header";
    try {
        const { route, request: v } = await header(client);
        stage = "admission";
        clearTimeout(timeout);
        const ledger = new Ledger(db, v.uuid, ip, crypto.randomUUID());
        const lease = await ledger.issue();
        let upstream: ByteChannel | undefined, started = false, containerTcpFallback = false;
        try {
            stage = "destination";
            const ips = await addresses(v.address, v.port);
            if (lease.expiresAt * 1000 <= Date.now() || ws.readyState !== 1) throw Error("Expired");
            stage = route === "worker" ? "tcp-connect" : "udp-connect";
            if (route === "worker") {
                try { upstream = await connectTcp(ips, v.port); }
                catch (error) {
                    if (!isWorkerEgressBlocked(error)) throw error;
                    stage = "tcp-fallback";
                    containerTcpFallback = true;
                    console.warn("[VPN Gateway] tcp-fallback", "egress_restricted");
                    upstream = await containerRelay(relay(), ips[0], v.port, 1);
                }
            } else {
                upstream = await containerRelay(relay(), ips[0], v.port, 2);
            }
            if (lease.expiresAt * 1000 <= Date.now() || ws.readyState !== 1) throw Error("Expired");
            stage = "response";
            if (route === "worker" && !containerTcpFallback) await client.write(new Uint8Array([0, 0]));
            client.prepend(v.payload);
            started = true;
            stage = "relay";
            await relayTcp(client, upstream, lease, ledger);
        } finally {
            if (!started) { try { await upstream?.close(); } finally { await ledger.release(lease, { uploadedBytes: 0, downloadedBytes: 0 }); } }
        }
    } catch (e) {
        const reason = gatewayReason(e);
        console.error("[VPN Gateway]", stage, reason);

        if (reason === "type_error" || reason === "unexpected") {
            console.error("[VPN Gateway Detail]", stage, gatewayErrorDetail(e));
        }
        client.fail(stage === "header" || stage === "admission" && reason !== "database_error" ? 1008 : 1011);
        throw e;
    } finally { clearTimeout(timeout); client.close(); }
}
