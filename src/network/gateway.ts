import { connect } from "cloudflare:sockets";
import { classifyVless } from "../vless/hybrid";
import { ProtocolError } from "../vless/protocol";
import { canonicalIp, destinationDenial, ipv4Bytes, ipv6Words, isAllowedDestination } from "../security/destination";
import { Ledger } from "./ledger";
import { PeerClosed, relayTcp, type ByteChannel } from "./relay";
import type { PnRelay } from "../relay-container";

const policy = new Set([
    "blocked", "expired", "ip_mismatch", "quota_exhausted", "connection_limit", "state_changed", "unknown_account",
    "non_public_ipv4", "non_public_ipv6", "local_or_reserved_name", "invalid_name", "invalid_ipv6", "blocked_port",
    "Ambiguous destination", "Blocked DNS result", "lease exhausted", "lease expired",
]);
const safeReasons = new Set([
    ...policy, "Extensions unsupported", "Incomplete header", "Disable mux for hybrid transport", "Unsupported VLESS version",
    "Unsupported VLESS command", "Invalid domain encoding", "Invalid domain length", "Invalid early data",
    "DNS unavailable", "DNS no A records", "Relay unavailable", "Relay listener unavailable",
    "invalid renewal", "Invalid port", "Unsupported address type", "header_timeout",
    "binary_required", "receive_limit", "write_backpressure", "websocket_error", "relay_closed_early",
]);
export function isWorkerEgressBlocked(error: unknown): boolean {
    return error instanceof Error && /worker egress restricted|proxy request failed|cannot connect to the specified address/i.test(error.message);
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

export function webChannel(ws: WebSocket, upstream = false) {
    const q: Uint8Array[] = [];
    const stop = new AbortController();
    const {signal} = stop;
    let size = 0, received = false, wake: undefined | (() => void);
    const finish = (code: number, reason: Error = new PeerClosed()) => {
        if (signal.aborted) return;
        stop.abort(reason);
        wake?.();
        try { ws.close(code, code === 1000 ? "closed" : "Unavailable"); } catch { }
    };
    const close = () => finish(1000);
    ws.binaryType = "arraybuffer";
    ws.addEventListener("close", event => {
        if (upstream && !received) return finish(1011, Error("relay_closed_early"));
        if (upstream && ![1000,1001,1005].includes(event.code)) return finish(1011, Error("websocket_error"));
        close();
    });
    ws.addEventListener("error", () => finish(1011, Error("websocket_error")));
    ws.addEventListener("message", e => {
        if (signal.aborted) return;
        if (!(e.data instanceof ArrayBuffer)) return finish(1003, new ProtocolError("binary_required"));
        if (size + e.data.byteLength > 1048576 || q.length >= 128) return finish(1009, Error("receive_limit"));
        if (e.data.byteLength) {
            received = true;
            q.push(new Uint8Array(e.data)); size += e.data.byteLength; wake?.();
        }
    });
    ws.accept();
    return {
        close, fail: finish, signal,
        prepend(b: Uint8Array) {
            if (b.length) {
                if (size + b.length > 1048576 || q.length >= 128) throw Error("receive_limit");
                q.unshift(b); size += b.length;
            }
        },
        async read() {
            while (!signal.aborted && !q.length) await new Promise<void>(r => { wake = r; });
            if (signal.aborted) {
                if (!(signal.reason instanceof PeerClosed)) throw signal.reason;
                if (!upstream || !q.length) return null;
            }
            const b = q.shift()!; size -= b.length; return b;
        },
        async write(b: Uint8Array) {
            signal.throwIfAborted();
            if (ws.readyState !== 1) {
                if (upstream && !received) throw Error("relay_closed_early");
                throw new PeerClosed();
            }
            const buffered = (ws as unknown as {bufferedAmount?:number}).bufferedAmount ?? 0;
            if (buffered > 1048576) throw Error("write_backpressure");
            try { ws.send(b); } catch (error) {
                if (ws.readyState !== 1 && (!upstream || received)) throw new PeerClosed();
                throw error;
            }
        }
    } satisfies ByteChannel & {signal:AbortSignal; fail: typeof finish; prepend(b:Uint8Array):void};
}

// Some VLESS clients put the first binary bytes in a single base64url
// WebSocket subprotocol. Never log or reflect this credential-bearing value.
export function earlyData(protocol:string):Uint8Array {
    if (protocol.length > 8192 || !/^[A-Za-z0-9_-]+={0,2}$/.test(protocol)) throw new ProtocolError("Invalid early data");
    try {
        const raw = atob(protocol.replace(/-/g,"+").replace(/_/g,"/"));
        if (raw.charCodeAt(0) !== 0) throw new Error();
        return Uint8Array.from(raw, c=>c.charCodeAt(0));
    } catch { throw new ProtocolError("Invalid early data"); }
}

export async function header(client: ByteChannel) {
    let first = new Uint8Array(0);
    for (let i = 0; i < 280; i++) {
        const bytes = await client.read();
        if (!bytes) {
            if (!first.length) throw new PeerClosed();
            throw new ProtocolError("Incomplete header");
        }
        const joined = new Uint8Array(first.length + bytes.length);
        joined.set(first); joined.set(bytes,first.length); first = joined;
        if (first[0] !== 0) throw new ProtocolError("Unsupported VLESS version");
        if (first.length < 19) continue;
        if (first[17] !== 0) throw new ProtocolError("Extensions unsupported");
        // Mux has no ordinary destination. Do not parse its substream as an IP.
        if (first[18] === 3) throw new ProtocolError("Disable mux for hybrid transport");
        if (first[18] !== 1 && first[18] !== 2) throw new ProtocolError("Unsupported VLESS command");
        if (first.length < 22) continue;
        if (first[21] === 2 && first.length < 23) continue;
        if (first[21] === 2 && first[22] === 0) throw new ProtocolError("Invalid domain length");
        const length = first[21] === 1 ? 26 : first[21] === 2 ? 23+first[22] : first[21] === 3 ? 38 : 0;
        if (!length) throw new ProtocolError("Unsupported address type");
        if (first.length >= length) return classifyVless(first);
    }
    throw new ProtocolError("Incomplete header");
}

export async function destination(host: string, port: number): Promise<string> {
    return (await addresses(host, port))[0];
}
export async function addresses(host: string, port: number,
    lookup: typeof fetch = (input, init) => fetch(input, init)): Promise<string[]> {
    const denied = destinationDenial(host, port);
    if (denied) throw Error(denied);
    const ip = canonicalIp(host);
    if (ip) return [ip];
    try {
        if (new URL("https://" + host).hostname !== host.toLowerCase()) throw Error();
    } catch { throw Error("Ambiguous destination"); }

    // Keep IPv4 first, and use AAAA only for names without A records.
    for (const type of [1,28]) {
        const r = await lookup("https://cloudflare-dns.com/dns-query?type=" +
            (type === 1 ? "A" : "AAAA") + "&name=" + encodeURIComponent(host), {
            headers: {accept:"application/dns-json"}, redirect:"manual", signal:AbortSignal.timeout(5000)
        });
        if (!r.ok) throw Error("DNS unavailable");
        const data = await r.json() as { Status?: number; Answer?: {type:number;data:string}[] };
        if (data.Status === 3) break;
        if (data.Status) throw Error("DNS unavailable");
        const records = data.Answer?.filter(x=>x.type === type) ?? [];
        if (!records.length) continue;
        const ips = new Set<string>();
        for (const {data} of records) {
            if (typeof data !== "string" || (type === 28) !== data.includes(":")) continue;
            const ip = canonicalIp(data);
            if (ip && isAllowedDestination(ip,port)) ips.add(ip);
        }
        if (!ips.size) throw Error("Blocked DNS result");
        return [...ips].slice(0,2);
    }
    throw Error("DNS no A records");
}
async function connectTcp(ips: string[], port: number, signal: AbortSignal) {
    let lastError: unknown, egressBlocked = false;
    for (const ip of ips) {
        signal.throwIfAborted();
        try { return await tcp(ip, port, signal); }
        catch (error) {
            signal.throwIfAborted();
            lastError = error;
            if (isWorkerEgressBlocked(error)) egressBlocked = true;
        }
    }
    if (egressBlocked) throw Error("Worker egress restricted");
    throw lastError ?? Error("TCP connect failed");
}
async function tcp(hostname: string, port: number, signal: AbortSignal): Promise<ByteChannel> {
    const socket = connect(hostname.includes(":") ? "["+hostname+"]:"+port : { hostname, port });
    void socket.closed.catch(() => { });
    const close = () => { void socket.close().catch(() => { }); };
    const timer = setTimeout(close, 8000);
    signal.addEventListener("abort",close,{once:true});
    try {
        await socket.opened;
        signal.throwIfAborted();
    } catch (e) { close(); throw e; }
    finally { clearTimeout(timer); signal.removeEventListener("abort",close); }
    const reader = socket.readable.getReader(), writer = socket.writable.getWriter();
    return { async read() { const r = await reader.read(); return r.done ? null : r.value; }, async write(b) { await writer.write(b); }, close };
}

export function relayFrame(key: string, ip: string, port: number, command: 1 | 2) {
    const v4 = ipv4Bytes(ip), v6 = ipv6Words(ip);
    if ((!v4 && !v6) || !isAllowedDestination(ip,port)) throw Error("Blocked DNS result");
    const frame = new Uint8Array(v4 ? 26 : 38);
    frame.set(key.match(/../g)!.map(v => parseInt(v,16)),1);
    frame.set([command,port>>8,port&255,v4 ? 1 : 3],18);
    frame.set(v4 ?? v6!.flatMap(word=>[word>>8,word&255]),22);
    return frame;
}
async function containerRelay(stub: DurableObjectStub<PnRelay>, ip: string, port: number, command: 1 | 2, signal:AbortSignal) {
    const r = await stub.fetch("https://relay.invalid/udp", { headers: { Upgrade:"websocket" }, signal });
    if (r.status === 503) throw Error("Relay listener unavailable");
    const key = r.headers.get("X-Relay-Key");
    if (!r.webSocket || !key || !/^[a-f0-9]{32}$/.test(key)) throw Error("Relay unavailable");
    const channel = webChannel(r.webSocket,true);
    try {
        signal.throwIfAborted();
        await channel.write(relayFrame(key,ip,port,command));
    } catch (e) { channel.close(); throw e; }
    return channel;
}

export async function serve(ws: WebSocket, db: D1Database, ip: string, relay: () => DurableObjectStub<PnRelay>, protocol?: string|null) {
    const client = webChannel(ws);
    const {signal} = client;
    const timeout = setTimeout(()=>client.fail(1008,new ProtocolError("header_timeout")),10000);
    let stage = "header";
    try {
        if (protocol && protocol !== "binary" && protocol !== "vless") client.prepend(earlyData(protocol));
        const {route, request:v} = await header(client);
        clearTimeout(timeout);
        stage = "admission";
        const ledger = new Ledger(db,v.uuid,ip,crypto.randomUUID());
        const lease = await ledger.admit(signal);
        let upstream: ByteChannel | undefined, started = false, direct = false;
        try {
            // Releasing a slot must not wait for DNS, a cold container or TCP
            // timeout. Abort transports and close late arrivals before use.
            const open = async ():Promise<ByteChannel> => {
                signal.throwIfAborted();
                stage = "destination";
                const ips = await addresses(v.address,v.port,(input,init)=>fetch(input,{
                    ...init,signal:AbortSignal.any([signal,init!.signal!])
                }));
                signal.throwIfAborted();
                if (lease.expiresAt*1000 <= Date.now()) throw Error("lease expired");
                if (route === "container") {
                    stage = "udp-connect";
                    return containerRelay(relay(),ips[0],v.port,2,signal);
                }
                stage = "tcp-connect";
                try {
                    const channel = await connectTcp(ips,v.port,signal);
                    direct = true;
                    return channel;
                }
                catch (error) {
                    signal.throwIfAborted();
                    if (!isWorkerEgressBlocked(error)) throw error;
                    stage = "tcp-fallback";
                    console.info("[VPN Gateway] tcp-fallback","egress_restricted");
                    return containerRelay(relay(),ips[0],v.port,1,signal);
                }
            };
            const pending = open();
            let cancel!:()=>void;
            const cancelled = new Promise<never>((_,reject)=>{
                cancel=()=>reject(signal.reason);
                signal.addEventListener("abort",cancel,{once:true});
                if (signal.aborted) cancel();
            });
            try { upstream = await Promise.race([pending,cancelled]); }
            catch (error) {
                if (signal.aborted) {
                    void pending.then(channel=>channel.close()).catch(()=>{});
                    throw signal.reason;
                }
                throw error;
            } finally { signal.removeEventListener("abort",cancel); }
            signal.throwIfAborted();
            if (lease.expiresAt*1000 <= Date.now()) throw Error("lease expired");
            stage = "response";
            if (direct) await client.write(new Uint8Array([0,0]));
            client.prepend(v.payload);
            started = true;
            stage = "relay";
            await relayTcp(client,upstream,lease,ledger,{signal});
        } finally {
            if (!started) {
                try { await upstream?.close(); }
                finally { await ledger.release(lease,{uploadedBytes:0,downloadedBytes:0}); }
            }
        }
    } catch (error) {
        if (error instanceof PeerClosed) return;
        const reason = gatewayReason(error);
        if (policy.has(reason)) {
            console.info("[VPN Policy]",stage,reason);
            client.fail(1008);
            return;
        }
        if (error instanceof ProtocolError) {
            console.warn("[VPN Client]",stage,reason);
            client.fail(1008);
            return;
        }
        console.error("[VPN Gateway]",stage,reason);
        client.fail(1011);
        throw error;
    } finally { clearTimeout(timeout); client.close(); }
}
