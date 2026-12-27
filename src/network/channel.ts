import { ProtocolError } from "../vless/protocol";
import { PeerClosed, type ByteChannel } from "./relay";

const RECEIVE_BYTES = 1024 * 1024;
const BLOCK = 16 * 1024;
const SEND_HIGH = 1024 * 1024;
const SEND_LOW = SEND_HIGH / 2;
const DRAIN_TIMEOUT = 2000;

export class SocketFault extends Error {
    constructor(reason: "receive_limit" | "write_backpressure" | "websocket_error" | "relay_closed_early",
                readonly side: "client" | "container" | "vps", readonly code?: number) {
        super(reason);
    }
}

// VLESS is a byte stream. UDP packets carry their own length prefix, independent
// of WebSocket frame boundaries. Keep normal traffic zero-copy. When a burst
// builds up, pack the small frames into blocks so 128 tiny messages don't kill
// the session. Never drop a prefix or payload to make room for the next one.
class ReceiveQueue {
    private blocks: Uint8Array[] = [];
    private size = 0;
    private tail?: Uint8Array;
    private length = 0;

    get empty() { return this.size === 0; }

    enqueue(bytes: Uint8Array, first = false) {
        if (!bytes.length) return true;
        if (this.size + bytes.length > RECEIVE_BYTES) return false;
        this.size += bytes.length;
        if (first) {
            this.blocks.unshift(bytes);
        } else if (this.blocks.length < 16 || bytes.length >= BLOCK) {
            this.tail = undefined;
            this.blocks.push(bytes);
        } else {
            if (!this.tail || this.length + bytes.length > BLOCK) {
                this.tail = new Uint8Array(BLOCK);
                this.length = 0;
                this.blocks.push(this.tail);
            }
            this.tail.set(bytes, this.length);
            this.length += bytes.length;
            this.blocks[this.blocks.length - 1] = this.tail.subarray(0, this.length);
        }
        return true;
    }

    shift() {
        const bytes = this.blocks.shift()!;
        if (!this.blocks.length) this.tail = undefined;
        this.size -= bytes.length;
        return bytes;
    }
}

export function webChannel(ws: WebSocket, upstream = false, backend:"vps"|"container"="container") {
    const q = new ReceiveQueue();
    const side = upstream ? backend : "client";
    const stop = new AbortController();
    const {signal} = stop;
    let received = false, wake: undefined | (() => void);
    const finish = (code: number, reason: Error = new PeerClosed()) => {
        if (signal.aborted) return;
        stop.abort(reason);
        wake?.();
        try { ws.close(code, code === 1000 ? "closed" : "Unavailable"); } catch { }
    };
    const close = () => finish(1000);
    const ensureOpen = () => {
        signal.throwIfAborted();
        if (ws.readyState !== 1) {
            if (upstream && !received) throw new SocketFault("relay_closed_early", side);
            throw new PeerClosed();
        }
    };
    ws.binaryType = "arraybuffer";
    ws.addEventListener("close", event => {
        if (upstream && !received) return finish(1011, new SocketFault("relay_closed_early", side, event.code));
        if (![1000,1001,1005].includes(event.code)) return finish(1011, new SocketFault("websocket_error", side, event.code));
        close();
    });
    ws.addEventListener("error", () => finish(1011, new SocketFault("websocket_error", side)));
    ws.addEventListener("message", e => {
        if (signal.aborted) return;
        if (!(e.data instanceof ArrayBuffer)) return finish(1003, new ProtocolError("binary_required"));
        if (!e.data.byteLength) return;
        if (!q.enqueue(new Uint8Array(e.data))) return finish(1009, new SocketFault("receive_limit", side));
        received = true;
        wake?.();
    });
    ws.accept();
    return {
        close, fail: finish, signal,
        prepend(b: Uint8Array) {
            if (!q.enqueue(b, true)) throw new SocketFault("receive_limit", side);
        },
        async read() {
            while (!signal.aborted && q.empty) await new Promise<void>(r => { wake = r; });
            if (signal.aborted) {
                if (!(signal.reason instanceof PeerClosed)) throw signal.reason;
                if (!upstream || q.empty) return null;
            }
            return q.shift();
        },
        async write(b: Uint8Array) {
            ensureOpen();
            // Workers WebSockets have no drain event. Wait for a low-water
            // mark on short stalls and keep a hard cap on a non-reading peer.
            if (ws.bufferedAmount + b.byteLength > SEND_HIGH) {
                const deadline = Date.now() + DRAIN_TIMEOUT;
                let delay = 4;
                while (ws.bufferedAmount > SEND_LOW || ws.bufferedAmount + b.byteLength > SEND_HIGH) {
                    const remaining = deadline - Date.now();
                    if (remaining <= 0) throw new SocketFault("write_backpressure", side);
                    const before = ws.bufferedAmount;
                    await new Promise<void>(resolve => {
                        const resume = () => {
                            clearTimeout(timer);
                            signal.removeEventListener("abort",resume);
                            resolve();
                        };
                        const timer = setTimeout(resume, Math.min(delay, remaining));
                        signal.addEventListener("abort",resume,{once:true});
                    });
                    ensureOpen();
                    // React quickly to a draining peer, back off only while stalled.
                    delay = ws.bufferedAmount < before ? 4 : Math.min(32, delay * 2);
                }
            }
            try { ws.send(b); } catch (error) {
                ensureOpen();
                throw error;
            }
        }
    } satisfies ByteChannel & {signal:AbortSignal; fail: typeof finish; prepend(b:Uint8Array):void};
}
