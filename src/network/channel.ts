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

    // Make the one view we need when a block is sealed, instead of allocating
    // a new subarray for every tiny frame written to the same block.
    private seal() {
        if (!this.tail) return;
        this.blocks[this.blocks.length - 1] = this.tail.subarray(0, this.length);
        this.tail = undefined;
    }
    enqueue(bytes: Uint8Array, first = false) {
        if (!bytes.length) return true;
        if (this.size + bytes.length > RECEIVE_BYTES) return false;
        this.size += bytes.length;
        if (first) {
            this.blocks.unshift(bytes);
        } else if (bytes.length >= BLOCK || (!this.tail && this.blocks.length < 3)) {
            this.seal();
            this.blocks.push(bytes);
        } else {
            if (!this.tail || this.length + bytes.length > BLOCK) {
                this.seal();
                this.tail = new Uint8Array(BLOCK);
                this.length = 0;
                this.blocks.push(this.tail);
            }
            this.tail.set(bytes, this.length);
            this.length += bytes.length;
        }
        return true;
    }

    shift() {
        if (this.blocks.length === 1) this.seal();
        const bytes = this.blocks.shift()!;
        this.size -= bytes.length;
        return bytes;
    }
}

export function webChannel(ws: WebSocket, upstream = false, backend:"vps"|"container"="container") {
    const q = new ReceiveQueue();
    const side = upstream ? backend : "client";
    const stop = new AbortController();
    const {signal} = stop;
    let receivedBytes = 0;
    // One pump reads each channel. Deliver a waiting read directly instead of
    // enqueueing, scheduling another continuation, then shifting every frame.
    let pending:PromiseWithResolvers<Uint8Array|null>|undefined;
    const finish = (code: number, reason?:Error, retryAfter?:number) => {
        if (signal.aborted) return;
        reason??=new PeerClosed();
        stop.abort(reason);
        if (pending) {
            if (reason instanceof PeerClosed) pending.resolve(null);
            else pending.reject(reason);
            pending=undefined;
        }
        if (ws.readyState===3) return;
        try { ws.close(code, retryAfter ? "Retry in "+retryAfter+"s" : code === 1000 ? "closed" : "Unavailable"); } catch { }
    };
    const close = (code:1000|1011=1000) => finish(code);
    const ensureOpen = () => {
        signal.throwIfAborted();
        if (ws.readyState !== 1) {
            if (upstream && !receivedBytes) throw new SocketFault("relay_closed_early", side);
            throw new PeerClosed();
        }
    };
    function send(b:Uint8Array) {
        try { ws.send(b); } catch (error) {
            ensureOpen();
            throw error;
        }
    }
    // Workers WebSockets have no drain event. Only a backlogged writer
    // needs a timer or a Promise. Preserve the hard timeout and byte limits.
    async function drain(b:Uint8Array) {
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
            delay = ws.bufferedAmount < before ? 4 : Math.min(32, delay * 2);
        }
        send(b);
    }
    ws.binaryType = "arraybuffer";
    ws.addEventListener("close", event => {
        if (upstream && !receivedBytes) return finish(1011, new SocketFault("relay_closed_early", side, event.code));
        if (![1000,1001,1005].includes(event.code)) return finish(1011, new SocketFault("websocket_error", side, event.code));
        close();
    });
    ws.addEventListener("error", () => finish(1011, new SocketFault("websocket_error", side)));
    ws.addEventListener("message", e => {
        if (signal.aborted) return;
        if (!(e.data instanceof ArrayBuffer)) return finish(1003, new ProtocolError("binary_required"));
        if (!e.data.byteLength) return;
        if (e.data.byteLength>RECEIVE_BYTES) return finish(1009,new SocketFault("receive_limit",side));
        const bytes=new Uint8Array(e.data);
        receivedBytes += bytes.byteLength;
        if (pending) {
            pending.resolve(bytes);
            pending=undefined;
        } else if (!q.enqueue(bytes)) return finish(1009,new SocketFault("receive_limit",side));
    });
    ws.accept();
    return {
        close, fail: finish, signal,
        get receivedBytes() { return receivedBytes; },
        prepend(b: Uint8Array) {
            if (pending && b.byteLength) {
                if (b.byteLength>RECEIVE_BYTES) throw new SocketFault("receive_limit",side);
                pending.resolve(b);
                pending=undefined;
                return;
            }
            if (!q.enqueue(b, true)) throw new SocketFault("receive_limit", side);
        },
        read():Promise<Uint8Array|null> {
            if (signal.aborted) {
                // Preserve complete upstream frames queued before a transport
                // loss. Surface the fault on the following read. Never flush
                // client data after disconnect, overflow or a protocol error.
                const fault=signal.reason;
                if (!(fault instanceof PeerClosed) &&
                    !(upstream && !q.empty && fault instanceof SocketFault && fault.message==="websocket_error")) return Promise.reject(fault);
                if (!upstream || q.empty) return Promise.resolve(null);
            }
            if (!q.empty) return Promise.resolve(q.shift());
            if (pending) return Promise.reject(Error("Concurrent channel read"));
            pending=Promise.withResolvers<Uint8Array|null>();
            return pending.promise;
        },
        write(b: Uint8Array) {
            ensureOpen();
            if (ws.bufferedAmount + b.byteLength > SEND_HIGH) return drain(b);
            send(b);
        }
    } satisfies ByteChannel & {signal:AbortSignal; readonly receivedBytes:number; fail: typeof finish; prepend(b:Uint8Array):void};
}
