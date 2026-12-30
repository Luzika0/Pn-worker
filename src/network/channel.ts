import { ProtocolError } from "../vless/protocol";
import { PeerClosed, type ByteChannel } from "./relay";

const RECEIVE_BYTES = 1024 * 1024;
const QUEUE_LIMIT=16*RECEIVE_BYTES;
let queued=0,high=0,overflows=0,drains=0;
export const queueStats=()=>({queued,high,overflows,drains});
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
    peak = 0;
    private tail?: Uint8Array;
    private length = 0;

    discard(){
        queued-=this.size;
        this.size=0;this.tail=undefined;this.blocks.length=0;
    }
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
        if (this.size + bytes.length > RECEIVE_BYTES || queued+bytes.length>QUEUE_LIMIT) {
            overflows++;return false;
        }
        queued+=bytes.length;high=Math.max(high,queued);
        this.size += bytes.length;
        if(this.size>this.peak)this.peak=this.size;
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

    shift(pack: boolean) {
        // Only pack TCP bytes already waiting behind a write. No timer,
        // speculative read, or extra copy for a single or a large message.
        if (pack && this.blocks.length > 1 && this.blocks[0].length < BLOCK) {
            // The tail can be partially filled. Seal only when it fits
            // together with the preceding queued blocks in one TCP write.
            if(this.tail&&this.size<=BLOCK)this.seal();
            const blocks = this.blocks;
            let count = 1, length = blocks[0].length;
            while (count < blocks.length && length + blocks[count].length <= BLOCK) {
                length += blocks[count++].length;
            }
            // An unsealed tail always has capacity BLOCK and cannot be included.
            if (count > 1) {
                const joined = new Uint8Array(length);
                for (let i = 0, at = 0; i < count; i++) {
                    const part = blocks.shift()!;
                    joined.set(part, at);
                    at += part.length;
                }
                this.size -= length;queued-=length;
                return joined;
            }
        }
        if (this.blocks.length === 1) this.seal();
        const bytes = this.blocks.shift()!;
        this.size -= bytes.length;queued-=bytes.length;
        return bytes;
    }
}

export function webChannel(ws: WebSocket, upstream = false, backend:"vps"|"container"="container") {
    let q: ReceiveQueue | undefined, pack = false;
    const side = upstream ? backend : "client";
    const stop = new AbortController();
    const {signal} = stop;
    let receivedBytes = 0,localDrains=0,peakBacklog=0,peerCode=0;
    // One pump reads each channel. Deliver a waiting read directly instead of
    // enqueueing, scheduling another continuation, then shifting every frame.
    let deliver: ((data: Uint8Array|null) => void) | undefined;
    let rejectRead: ((error: Error) => void) | undefined;
    let ended: Error | undefined;
    // One executor per socket. Avoid a PromiseWithResolvers wrapper per message.
    function wait(resolve: (data: Uint8Array|null) => void, reject: (error: Error) => void) {
        deliver = resolve;
        rejectRead = reject;
    }
    function receive(bytes: Uint8Array, first = false) {
        if (deliver) {
            deliver(bytes);
            deliver = rejectRead = undefined;
            return true;
        }
        return (q ??= new ReceiveQueue()).enqueue(bytes, first);
    }
    const finish = (code: number, reason?:Error, retryAfter?:number) => {
        if (ended) return;
        ended = reason ?? new PeerClosed();
        if(!upstream)q?.discard();
        stop.abort(ended);
        if (deliver) {
            if (ended instanceof PeerClosed) deliver(null);
            else rejectRead!(ended);
            deliver = rejectRead = undefined;
        }
        if (ws.readyState===3) return;
        try { ws.close(code, retryAfter ? "Retry in "+retryAfter+"s" : code === 1000 ? "closed" : "Unavailable"); } catch { }
    };
    const close = (code:1000|1011=1000) => {q?.discard();finish(code)};
    const ensureOpen = () => {
        if (ended) throw ended;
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
        drains++;localDrains++;
        peakBacklog=Math.max(peakBacklog,ws.bufferedAmount);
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
        peerCode=event.code;
        if (ended) return;
        if (upstream && !receivedBytes) return finish(1011, new SocketFault("relay_closed_early", side, event.code));
        if (event.code!==1000 && event.code!==1001 && event.code!==1005) return finish(1011, new SocketFault("websocket_error", side, event.code));
        finish(1000);
    });
    ws.addEventListener("error", () => finish(1011, new SocketFault("websocket_error", side)));
    ws.addEventListener("message", e => {
        if (ended) return;
        const data=e.data;
        if (!(data instanceof ArrayBuffer)) return finish(1003, new ProtocolError("binary_required"));
        if (!data.byteLength) return;
        if (data.byteLength>RECEIVE_BYTES) return finish(1009,new SocketFault("receive_limit",side));
        receivedBytes += data.byteLength;
        if (!receive(new Uint8Array(data))) return finish(1009,new SocketFault("receive_limit",side));
    });
    ws.accept();
    return {
        close, fail: finish, signal,
        packQueuedTcp() { pack = true; },
        diagnostics(){return {queuedPeak:q?.peak??0,drains:localDrains,peakBacklog,peerCode}},
        get receivedBytes() { return receivedBytes; },
        prepend(b: Uint8Array) {
            if (!b.byteLength) return;
            if (b.byteLength>RECEIVE_BYTES || !receive(b,true)) throw new SocketFault("receive_limit", side);
        },
        read():Promise<Uint8Array|null> {
            if (ended) {
                // Preserve complete upstream frames queued before a transport
                // loss. Surface the fault on the following read. Never flush
                // client data after disconnect, overflow or a protocol error.
                if (!(ended instanceof PeerClosed) &&
                    !(upstream && q && !q.empty && ended instanceof SocketFault && ended.message==="websocket_error")) return Promise.reject(ended);
                if (!upstream || !q || q.empty) return Promise.resolve(null);
            }
            if (q && !q.empty) return Promise.resolve(q.shift(pack));
            if (deliver) return Promise.reject(Error("Concurrent channel read"));
            return new Promise<Uint8Array|null>(wait);
        },
        write(b: Uint8Array) {
            ensureOpen();
            if (ws.bufferedAmount + b.byteLength > SEND_HIGH) return drain(b);
            send(b);
        }
    } satisfies ByteChannel & {signal:AbortSignal; readonly receivedBytes:number; diagnostics():{queuedPeak:number;drains:number;peakBacklog:number;peerCode:number}; fail: typeof finish; prepend(b:Uint8Array):void; packQueuedTcp():void};
}
