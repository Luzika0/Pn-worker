import {tracing} from "cloudflare:workers";
import {config,readerModeFor,guarded,RelayBusy,warmConfig,policyReady} from "./serverless";
import {metadata} from "./metadata.ts";
import {reportQuality,sharedLoss} from "../fleet/quality";
import {classifyHost,paymentHost,type Profile} from "../fleet/profiles";
import {consumeTicket,isTicket,autoAllowed} from "../fleet/hybrid";
import {directAccount,proveDirect,superviseDirect,type DirectSession} from "../fleet/direct";
import {pressureHeader} from "../fleet/payment";
import {canonicalIp} from "../security/destination";
import {pendingWithGrace,pendingScope,releasePending,checkRetry,recordTimeout,recovered,retryToken,waitForRetry} from "./tcp-retry";
import {timeoutHint,rememberEmptyTcp,severeBurst,retryBurst,hybridEligible,choose,routingTable,freshRoute,warmRoute,signedOpen,learnRoute,learnedRoute,profileFor,tcpPreference,udp443Preference,RelayUnavailable,inRollout} from "../fleet/routing";
import {canRetryDial,fallbackReason,recoveryHints} from "./recovery";
import {countDialFailure,countLookupFailure,countEvent,sampleDiagnostic} from "./diagnostics";
import {bufferStats,memoryPlan,tcpReader} from "./tcp-reader";
import {configured,type Policy} from "../fleet/model";
import { connect } from "cloudflare:sockets";
import { classifyVless, type RouteDecision } from "../vless/hybrid";
import { ipTarget, xudpChannel, xudpHeader, XUDP_HEADER_LIMIT } from "../vless/xudp";
import { ProtocolError } from "../vless/protocol";
import { preferTcp, relayName, readerPercent, type NetworkOptions } from "./tuning";
import { dnsChannel, dohEndpoint } from "./worker-dns";
import { routeFor, type Transport } from "./traffic";
import { addresses, NegativeAnswer, planDial, type DialPlan } from "./dns";
export { addresses } from "./dns";
import { databaseReason } from "./database";
import { SocketFault, webChannel, queueStats } from "./channel";
export { webChannel } from "./channel";
import { Ledger,type Shard } from "./ledger";
import { PeerClosed, relayTcp, type RelayOptions, type ByteChannel } from "./relay";
import type { PnRelay } from "../relay-container";

const policy = new Set([
    "blocked", "expired", "ip_mismatch", "quota_exhausted", "prefer_tcp", "state_changed", "unknown_account",
    "non_public_ipv4", "non_public_ipv6", "local_or_reserved_name", "invalid_name", "invalid_ipv6", "blocked_port",
    "Ambiguous destination", "Blocked DNS result", "lease exhausted", "lease expired",
]);
const safeReasons = new Set([
    ...policy, "Extensions unsupported", "Incomplete header", "Disable mux for hybrid transport", "Unsupported VLESS version",
    "Unsupported VLESS command", "Invalid domain encoding", "Invalid domain length", "Invalid early data",
    "No eligible relay", "DNS unavailable", "Relay unavailable", "Relay listener unavailable",
    "invalid renewal", "receipt_timeout", "missing_receipt", "Invalid port", "Unsupported address type", "header_timeout",
    "Invalid XUDP datagram", "Incomplete XUDP frame", "XUDP target limit",
    "binary_required", "receive_limit", "write_backpressure", "websocket_error", "relay_closed_early",
]);
export function isWorkerEgressBlocked(error: unknown): boolean {
    return error instanceof Error && /worker egress restricted|proxy request failed|cannot connect to the specified address/i.test(error.message);
}
export function gatewayReason(error: unknown) {
    if (!(error instanceof Error)) return "unexpected";
    if (error instanceof NegativeAnswer) return error.reason;
    if (safeReasons.has(error.message)) return error.message;
    if (/D1_|SQLITE/i.test(error.message)) return databaseReason(error);
    if (isWorkerEgressBlocked(error) || /prohibited|disallowed|forbidden|not allowed/i.test(error.message)) return "egress_restricted";
    if (/refused/i.test(error.message)) return "connection_refused";
    if (/timeout|timed out/i.test(error.name + " " + error.message)) return "timeout";
    if (/reset|connection lost/i.test(error.message)) return "connection_lost";
    return error instanceof TypeError ? "type_error" : "unexpected";
}

// Some VLESS clients put the first binary bytes in a single base64url
// WebSocket subprotocol. Never log or reflect this credential-bearing value.
export function earlyData(protocol:string):Uint8Array {
    if (protocol.length > 8192 || !/^[A-Za-z0-9_-]+={0,2}$/.test(protocol)) throw new ProtocolError("Invalid early data");
    try {
        const raw = atob(protocol.replace(/-/g,"+").replace(/_/g,"/"));
        if (raw.charCodeAt(0) !== 0) throw new Error();
        const bytes = new Uint8Array(raw.length);
        for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
        return bytes;
    } catch { throw new ProtocolError("Invalid early data"); }
}

export async function header(client: ByteChannel): Promise<RouteDecision & {xudp?:boolean}> {
    let first:Uint8Array|undefined, scratch:Uint8Array|undefined;
    for (let i = 0; i < XUDP_HEADER_LIMIT; i++) {
        const bytes = await client.read();
        if (!bytes) {
            if (!first?.length) throw new PeerClosed();
            if (first[18]===3) throw new ProtocolError("Disable mux for hybrid transport");
            throw new ProtocolError("Incomplete header");
        }
        if (!first?.length) first=bytes;
        else {
            // A fragmented header needs one small buffer, even byte by byte.
            // Only the completing frame can contain a larger initial payload.
            const size=first.length+bytes.length;
            if (!scratch || size>scratch.length) {
                scratch=new Uint8Array(Math.max(XUDP_HEADER_LIMIT,size));
                scratch.set(first);
            }
            scratch.set(bytes,first.length);
            first=scratch.subarray(0,size);
        }
        if (first[0] !== 0) throw new ProtocolError("Unsupported VLESS version");
        if (first.length < 19) continue;
        if (first[17] !== 0) throw new ProtocolError("Extensions unsupported");
        if (first[18] === 3) {
            const decision=xudpHeader(first);
            if (decision) return decision;
            continue;
        }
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
// Only race the initial TCP handshakes. No application bytes go to the
// second address unless it wins. A pending or late losing socket is closed.
export async function connectTcp(ips: string[], port: number, signal: AbortSignal, dial = tcp, plan?: DialPlan): Promise<ByteChannel> {
    signal.throwIfAborted();
    if (!ips.length) throw Error("TCP connect failed");
    const result = Promise.withResolvers<ByteChannel>();
    const limit = Math.min(ips.length,3);
    const attempts: AbortController[] = [];
    let done = false, started = 0, failed = 0, restricted = false, timedOut=false;
    let stagger: ReturnType<typeof setTimeout> | null = null;
    let lastChance: ReturnType<typeof setTimeout> | null = null;
    function finish(winner?:number) {
        done = true;
        clearTimeout(stagger);
        clearTimeout(lastChance);
        signal.removeEventListener("abort",cancel);
        attempts.forEach((attempt,i)=>{ if (i!==winner) attempt.abort(); });
    }
    function cancel() {
        finish();
        result.reject(signal.reason);
    }
    async function start() {
        if (done || started>=limit) return;
        const index=started++;
        const attempt=new AbortController();
        attempts.push(attempt);
        try {
            const began = Date.now();
            const channel=await dial(ips[index],port,attempt.signal);
            if (done) { await channel.close(); return; }
            finish(index);
            result.resolve(channel);
            plan?.won(ips[index], Date.now()-began);
        } catch(error) {
            if (done) return;
            restricted ||= isWorkerEgressBlocked(error);
            timedOut ||= gatewayReason(error)==="timeout";
            failed++;
            if (started===1 && ips.length>1) {
                clearTimeout(stagger);
                void start();
            } else if (failed===2 && (restricted||timedOut) && limit===3) {
                // A third public DNS answer can avoid a full relay session.
                // Only after both primary dials failed, before sending any bytes.
                lastChance=setTimeout(()=>{
                    if(done)return;
                    finish();
                    result.reject(Error(restricted?"Worker egress restricted":"TCP connect timeout"));
                },750);
                void start();
            } else if (failed===started) {
                finish();
                result.reject(restricted ? Error("Worker egress restricted") : timedOut ? Error("TCP connect timeout") : error);
            }
        }
    }
    signal.addEventListener("abort",cancel,{once:true});
    if (ips.length>1) stagger=setTimeout(()=>{void start();},plan?.delay ?? 250);
    void start();
    return result.promise;
}

async function tcp(hostname: string, port: number, signal: AbortSignal, adaptive=false,bulk=false,plan?:ReturnType<typeof memoryPlan>): Promise<ByteChannel & {readerMode?:string}> {
    const socket = connect(hostname.includes(":") ? "["+hostname+"]:"+port : { hostname, port });
    void socket.closed.catch(() => { });
    const close = () => { void socket.close().catch(() => { }); };
    const interrupted = Promise.withResolvers<never>();
    const cancel = () => interrupted.reject(signal.reason);
    const timer = setTimeout(()=>interrupted.reject(Error("TCP connect timeout")),8000);
    signal.addEventListener("abort",cancel,{once:true});
    try {
        await Promise.race([socket.opened,interrupted.promise]);
        signal.throwIfAborted();
    } catch (e) { close(); throw e; }
    finally { clearTimeout(timer); signal.removeEventListener("abort",cancel); }
    const writer = socket.writable.getWriter();
    const reader = tcpReader(socket.readable,adaptive,bulk,plan);
    return {readerMode:reader.mode,tryBulk:reader.tryBulk,nativeReader:reader.nativeReader,read:reader.read,write(b){return writer.write(b)},close(){reader.release();close()}};
}

export function relayFrame(key: string, ip: string, port: number, command: 1 | 2 | 3) {
    const target = command === 3 ? new Uint8Array(0) : ipTarget(ip,port);
    const frame = new Uint8Array(19+target.length);
    frame.set(key.match(/../g)!.map(v => parseInt(v,16)),1);
    frame[18]=command;
    frame.set(target,19);
    return frame;
}
async function privateUpgrade(stub:DurableObjectStub<PnRelay>,signal:AbortSignal,policy?:Policy){
    const headers=new Headers({Upgrade:"websocket"});
    if(policy){
        headers.set("X-PN-Pressure",pressureHeader(policy));
    }
    const res=await stub.fetch("https://relay.invalid/udp",{headers,signal});
    if(res.status===503){await res.body?.cancel().catch(()=>{});throw new RelayBusy()}
    const key=res.headers.get("X-Relay-Key");
    if(!res.webSocket||!key||!/^[a-f0-9]{32}$/.test(key)||signal.aborted){
        try{res.webSocket?.accept();res.webSocket?.close(1000,"closed")}catch{}
        throw Error("Relay unavailable")
    }
    return {res,key}
}

export async function serve(ws: WebSocket, db: D1Database, ip: string, relay: (uuid:string,primary?:boolean,alternate?:boolean) => DurableObjectStub<PnRelay>, protocol?: string|null, tuning:NetworkOptions={},colo="unknown",shard?:(uuid:string)=>Promise<Shard>,node?:DirectSession) {
    const client = webChannel(ws);
    const rollout=tuning.SERVERLESS_V3==="true";
    const fleet = configured(tuning)||rollout;
    let standalone:Awaited<ReturnType<typeof config>>["table"]|undefined;
    let selected:Awaited<ReturnType<typeof config>>|undefined;
    const {signal} = client;
    const began=Date.now();
    const timeout = setTimeout(()=>client.fail(1008,new ProtocolError("header_timeout")),10000);
    let stage = "header", transport = "unknown", backend="worker";
    let recoveryKey:string|undefined;
    let relayChannel:ReturnType<typeof webChannel>|undefined;
    let admittedLedger:Ledger|undefined,endReason:string|undefined,handback=false;
    const automatic=!!node&&isTicket(node.ip);
    let admissionMs=-1,setupMs=-1,faultSide="none",readerMode="none",bulkEligible=false;
    let readerConfig:Awaited<ReturnType<typeof config>>["options"]|undefined;
    let stream:RelayOptions|undefined,reports:Promise<void>[]|undefined;
    if(!/^[A-Z]{3}$/.test(colo))colo="unknown";
    try {
        if(node){
            await proveDirect(ws,client,node);
            if(automatic)ip=await consumeTicket(db,node.ip,node.node,node.generation);
        }
        if (protocol && protocol !== "binary" && protocol !== "vless") client.prepend(earlyData(protocol));
        const {route, request:v, xudp} = await header(client);
        clearTimeout(timeout);
        transport = xudp ? "xudp" : route === "container" ? "udp" : "tcp";
        stage = "admission";
        const setupStart = Date.now();
        if(node&&!automatic)v.uuid=await directAccount(db,v.uuid,node);
        const hints=metadata(db),recent=fleet&&hints.recent(v.uuid);
        const preload=recent?(rollout?warmConfig(db):warmRoute(db)):undefined;
        const ledger = new Ledger(db,v.uuid,ip,crypto.randomUUID(),shard?await shard(v.uuid):undefined);
        const admissionStart=Date.now();
        const lease = await ledger.admit(signal);
        admittedLedger=ledger;
        countEvent("admitted");
        function routeTraffic(kind:Transport){
            transport=kind;
            if(tuning.EGRESS_MONITOR_ENABLED!=="false")ledger.transport=kind;
        }
        // Keep admission, DNS policy and XUDP target pinning ahead of every
        // backend. Only the authenticated upgrade is retried. An accepted
        // connection is never migrated and application bytes are never replayed.
        let profile:Profile|undefined;
        async function openRelay(targetIp:string,cmd:1|2|3,kind:Transport){
            const table=selected?.table??standalone??(fleet?freshRoute(db)??await routingTable(db):null);
            signal.throwIfAborted();
            const primary=profile==="payment";
            const containerKey=relayName(v.uuid,primary?undefined:tuning.RELAY_INSTANCE_COUNT);
            const dns=kind==="udp-dns",tracked=cmd===2&&(kind==="udp-443"||dns);
            const udpHint=!selected&&!standalone&&tracked&&!profile&&table&&tuning.FLEET_KEY?
                await sharedLoss(table,tuning.FLEET_KEY,v.uuid,colo,dns).catch(()=>undefined):undefined;
            const preference=selected||standalone?undefined:cmd===1&&table?tcpPreference(table,v.uuid,colo,containerKey,profile):
                tracked&&table?udp443Preference(table,v.uuid,colo,containerKey,profile,udpHint,dns):undefined;
            // Try one distinct private instance only for explicit unavailability,
            // before writing a VLESS header or customer bytes. Checkout stays pinned.
            const privateRoute=async()=>{
                const open=(alternate=false)=>privateUpgrade(relay(v.uuid,primary,alternate),signal,table!.policy);
                try{return await guarded(containerKey,signal,open)}
                catch(error){
                    if(signal.aborted||!(error instanceof RelayBusy))throw error;
                    countEvent("relayBusy");
                    if(primary)throw error;
                    const alternate=relayName(v.uuid,tuning.RELAY_INSTANCE_COUNT,true);
                    if(alternate===containerKey||lease.expiresAt*1000-Date.now()<5000)throw error;
                    const result=await guarded(alternate,signal,()=>open(true));
                    countEvent("alternateOpened");
                    return result;
                }
            };
            const {target,value}=table&&table.policy.mode!=="off"
              ?await choose(table,v.uuid,colo,signal,(node,attempt)=>node
                ?(async()=>{
                    const start=Date.now();
                    try{
                        const result=await signedOpen(tuning,node,"relay",attempt);
                        if(Math.random()<0.01)(reports??=[]).push(reportQuality(db,node,{kind:"setup",upgradeMs:Date.now()-start}));
                        return result;
                    }catch(error){
                        if(!signal.aborted)(reports??=[]).push(reportQuality(db,node,{kind:"failed"}));
                        throw error;
                    }
                })()
                :privateUpgrade(relay(v.uuid,primary),attempt,table.policy),undefined,containerKey,profile,preference)
              :{target:null,value:selected?
                  await privateRoute():
                  await privateUpgrade(relay(v.uuid,primary),signal,primary?table?.policy:undefined)};
            const channel=webChannel(value.res.webSocket!,true,target?"vps":"container");
            relayChannel=channel;
            if(preference){
                const opened=Date.now();
                if(target&&preference.switched(target))(reports??=[]).push(reportQuality(db,target,{kind:"switch"}));
                channel.signal.addEventListener("abort",()=>{
                    const fault=channel.signal.reason;
                    if(signal.aborted||!(fault instanceof SocketFault)||fault.side==="client")return;
                    const early=preference.observe(target,fault.code,channel.receivedBytes,Date.now()-opened);
                    if(early&&tracked&&target&&table&&tuning.FLEET_KEY)
                        (reports??=[]).push(reportQuality(db,target,{kind:"early",table,key:tuning.FLEET_KEY,account:v.uuid,colo,dns}));
                },{once:true});
            }
            try{
                signal.throwIfAborted();
                backend=target?.id??"container";
                routeTraffic(kind);
                if(table&&table.policy.mode!=="off")ledger.transport=target?`vps:${target.id}:${kind}`:kind;
                await channel.write(relayFrame(value.key,targetIp,v.port,cmd));
                if(!target)countEvent(cmd===1?"tcpFallback":"udpOpened");
                return channel
            }catch(e){channel.close();throw e}
        }
        const admitted = Date.now();
        admissionMs=admitted-setupStart;
        let resolved = admitted,policyMs=0,lookupMs=0,policyHit=false;
        async function policyLookup(){
            const start=Date.now();
            if(preload)await preload;
            if(rollout){
                policyHit=!preload&&policyReady(db);
                const state=await config(db).catch(error=>{
                    // An unavailable optional configuration must not take
                    // down a managed legacy deployment with a fleet binding.
                    if(!configured(tuning))throw error;
                    return undefined;
                });
                if(!state)return freshRoute(db)??await routingTable(db);
                readerConfig=state.options;
                if(inRollout("serverless",v.uuid,state.options.rollout)){
                    selected=state;
                    policyMs=Date.now()-start;
                    return state.table;
                }
                // With no legacy secret the original route is native TCP plus
                // private UDP. Keep the security profile, without enabling V3.
                if(!configured(tuning)){
                    standalone={...state.table,policy:{...state.table.policy,tcpRollout:readerPercent(tuning)}};
                    return standalone;
                }
            }
            const hit=freshRoute(db);
            policyHit=!!hit;
            const table=hit??await routingTable(db).catch(()=>undefined);
            policyMs=Date.now()-start;
            return table;
        }
        let upstream: ByteChannel | undefined, started = false, direct = false;
        let source:ByteChannel=client;
        const resolve = (host:string,port:number,family?:"ipv6") => addresses(host,port,(input,init)=>fetch(input,{
            ...init,signal:AbortSignal.any([signal,init!.signal!])
        }),family);
        try {
            // Releasing a slot must not wait for DNS, a cold container or TCP
            // timeout. Abort transports and close late arrivals before use.
            const open = async ():Promise<ByteChannel|{pinned:string;ips:string[];adaptive:boolean}> => {
                signal.throwIfAborted();
                stage = "destination";
                // On a cold policy cache overlap the read with DNS. An unavailable
                // fleet must not take direct TCP or Worker DNS offline. openRelay
                // always obtains a valid policy before choosing an upstream.
                const [ips,table]=fleet?await Promise.all([resolve(v.address,v.port).then(a=>{lookupMs=Date.now()-admitted;return a}),
                    policyLookup()]):[await resolve(v.address,v.port),undefined] as const;
                if(!table&&fleet&&v.port!==53&&paymentHost(v.address))throw Error("No eligible relay");
                if(table&&v.port!==53){
                    profile=selected?classifyHost(table.policy,v.address):profileFor(table,v.uuid,v.address,v.port);
                    if(!profile&&canonicalIp(v.address))profile=learnedRoute(db,table,v.uuid,ips[0],!!selected);
                }
                resolved = Date.now();
                signal.throwIfAborted();
                if (lease.expiresAt*1000 <= Date.now()) throw Error("lease expired");
                if (route === "container") {
                    stage = "udp-connect";
                    const udp=()=>openRelay(ips[0],xudp?3:2,routeFor(v.port,xudp));
                    if (!xudp) {
                        if(!profile&&(!selected||selected.options.allowListedQuic)&&preferTcp(v.address,v.port,v.payload,tuning))throw Error("prefer_tcp");
                        const endpoint=v.port===53&&tuning.WORKER_DNS_ENABLED!=="false"?dohEndpoint(v.address):undefined;
                        // Known short non-DNS packets go straight to UDP.
                        if(endpoint&&(v.payload.length<2||v.payload[0]*256+v.payload[1]>=17)){
                            routeTraffic("doh");
                            return dnsChannel(endpoint,udp,signal,undefined,table&&(table.policy.mode!=="off"||table.policy.paymentContainer||(selected&&table.policy.games!=="off"))?
                                (host,ip,ttl)=>learnRoute(db,table,v.uuid,host,ip,ttl,!!selected):undefined,selected?.options.dns);
                        }
                    }
                    if (xudp) {
                        source=xudpChannel(client,v,ips[0],async(host,port)=>(await resolve(host,port))[0]);
                    }
                    return udp();
                }
                const burst=!!table&&retryBurst(table,ip,v.uuid);
                if(node){
                    // Automatic routing also accepts validated public IPs.
                    // Explicit and learned game/payment routes take precedence.
                    // Imported aliases retain their original hostname-only rule.
                    if(table&&!node.gatewayOnly&&!(automatic&&burst)&&(automatic?await autoAllowed(table.policy,v.uuid):
                      table.revision===node.revision||await hybridEligible(table.policy,v.uuid))&&
                      !profile&&!paymentHost(v.address)&&!classifyHost(table.policy,v.address)&&(automatic||!canonicalIp(v.address))&&v.port!==53&&
                      !v.payload.byteLength)return {pinned:ips[0],ips,adaptive:inRollout("reader",v.uuid,table.policy.tcpRollout)};
                    ws.send('{"kind":"gateway"}');
                }
                if(profile){
                    stage="tcp-profile";
                    return openRelay(ips[0],1,"tcp-fallback");
                }
                stage = "tcp-connect";
                let token:string|undefined,permit:string|undefined,known=false,recoverViaRelay=false;
                // V3 already classified the host and returned for a pinned profile.
                const retryKey=table&&tuning.FLEET_KEY&&v.port!==53&&!paymentHost(v.address)&&
                    (selected||!classifyHost(table.policy,v.address))?tuning.FLEET_KEY:undefined;
                if(table&&retryKey&&(burst||timeoutHint(v.uuid,ip,v.address,v.port))){
                    token=await retryToken(retryKey,v.uuid,ip,v.address,v.port,ips);
                    const state=await checkRetry(db,token).catch(()=>null);
                    signal.throwIfAborted();
                    known=!!state?.known;
                    if(state?.wait&&selected?.options.exceptionalTcp&&tuning.VPN_PRECONNECT_FALLBACK==="true"&&
                       canRetryDial(v.address,ips,v.port,"timeout",lease.expiresAt)){
                        recoverViaRelay=recoveryHints.take(token,selected.version);
                    }
                    if(state?.wait&&!recoverViaRelay){
                        countEvent("retryDelayed");
                        const suppressed=sampleDiagnostic("tcp-retry:"+colo);
                        if(suppressed!==undefined)console.warn("[VPN Retry] repeated TCP timeout",{colo,suppressed});
                        await waitForRetry(state.wait,signal);
                        signal.throwIfAborted();
                        client.fail(1013,undefined,Math.max(1,state.wait-5));
                        throw signal.reason;
                    }
                    if(recoverViaRelay||severeBurst(table,ip,v.uuid)){
                        const scope=await pendingScope(retryKey,v.uuid,ip,v.port);
                        const allowed=await pendingWithGrace(db,scope,lease.id,v.port,signal);
                        if(allowed===false||(!allowed&&recoverViaRelay)){
                            countEvent("pendingLimited");
                            const suppressed=sampleDiagnostic("tcp-capacity:"+colo);
                            if(suppressed!==undefined)console.warn("[VPN Retry] pending TCP limit",{colo,suppressed});
                            await waitForRetry(5,signal);
                            signal.throwIfAborted();
                            client.fail(1013,undefined,3);
                            throw signal.reason;
                        }
                        if(allowed)permit=scope;
                    }
                }
                // A recovery attempt must never fall through into the direct-dial
                // catch block. A failed upgrade cannot trigger another relay.
                if(recoverViaRelay){
                    try{
                        signal.throwIfAborted();
                        if(lease.expiresAt*1000-Date.now()<15000)throw Error("lease expired");
                        stage="tcp-fallback";
                        countEvent("timeoutRecovery");
                        return await openRelay(ips[0],1,"tcp-fallback");
                    }finally{
                        if(permit)void releasePending(db,permit,lease.id).catch(()=>{});
                    }
                }
                try {
                    signal.throwIfAborted();
                    const plan = planDial(v.address,v.port,ips,tuning);
                    const percent=fleet?(table?.policy.tcpRollout??0):readerPercent(tuning);
                    const {adaptive,bulk,v3}=readerModeFor(readerConfig,!!selected,
                        inRollout("reader",v.uuid,percent),inRollout("v3bulk",v.uuid,readerConfig?.adaptive??0),
                        tuning.VPN_BULK_READS==="true",v.port);
                    bulkEligible=v3&&bulk;
                    const memory=v3&&readerConfig?{deferShrink:true,poolLimit:readerConfig.poolMiB*1048576,maximum:readerConfig.maxKiB*1024}:tuning.VPN_MEMORY_PROFILE||tuning.VPN_TCP_MAX_KIB?
                        memoryPlan(tuning.VPN_MEMORY_PROFILE,tuning.VPN_TCP_MAX_KIB):undefined;
                    let channel:ByteChannel;
                    try {
                        channel=ips.length===1
                          ? await tcp(ips[0],v.port,signal,adaptive,bulk,memory)
                          : await connectTcp(plan?.ips ?? ips,v.port,signal,
                              (host,port,abort)=>tcp(host,port,abort,adaptive,bulk,memory),plan);
                    } catch(first) {
                        if(!selected||tuning.VPN_IPV6_RETRY!=="true"||!canRetryDial(v.address,ips,v.port,gatewayReason(first),lease.expiresAt))throw first;
                        signal.throwIfAborted();
                        // Only look up the other family after a known failed initial
                        // dial. Never substitute an address for an accepted stream.
                        countEvent("ipv6Lookup");
                        const alternatives=await resolve(v.address,v.port,"ipv6").catch(error=>{
                            if(!signal.aborted){
                                countEvent("ipv6LookupFailed");
                                countLookupFailure(gatewayReason(error));
                            }
                            return [];
                        });
                        signal.throwIfAborted();
                        if(!alternatives.length||lease.expiresAt*1000-Date.now()<10000)throw first;
                        countEvent("ipv6Dial");
                        try {
                            channel=await tcp(alternatives[0],v.port,signal,adaptive,bulk,memory);
                            countEvent("ipv6Connected");
                        } catch(error) {
                            if(!signal.aborted)countEvent("ipv6Failed");
                            throw error;
                        }
                    }
                    if(known&&token){recoveryHints.clear(token);void recovered(db,token).catch(()=>{});}
                    direct = true;
                    routeTraffic("tcp");
                    return channel;
                }
                catch (error) {
                    signal.throwIfAborted();
                    const reason=gatewayReason(error);
                    countDialFailure(reason);
                    if(retryKey&&reason==="timeout"){
                        timeoutHint(v.uuid,ip,v.address,v.port,undefined,true);
                        token??=await retryToken(retryKey,v.uuid,ip,v.address,v.port,ips).catch(()=>undefined);
                        if(token)await recordTimeout(db,token).catch(()=>{});
                        signal.throwIfAborted();
                    }else if(token)recoveryHints.clear(token);
                    const why=selected?fallbackReason(selected.options.exceptionalTcp,tuning,v.address,ips,v.port,
                        reason,error instanceof Error&&error.name==="NotSupportedError",lease.expiresAt)
                        :undefined;
                    if(!why)throw error;
                    if(why==="preconnect_failure"&&reason==="timeout")recoveryKey=token;
                    stage = "tcp-fallback";
                    routeTraffic("tcp-fallback");
                    // Routine fallback also has full byte counters in D1.
                    const suppressed=sampleDiagnostic("fallback:"+why+":"+colo);
                    if(suppressed!==undefined)console.info("[VPN Gateway] tcp-fallback",why,colo,{suppressed});
                    return await openRelay(ips[0],1,"tcp-fallback");
                }finally{
                    if(permit)void releasePending(db,permit,lease.id).catch(()=>{});
                }
            };
            const pending = open();
            let cancel!:()=>void;
            const cancelled = new Promise<never>((_,reject)=>{
                cancel=()=>reject(signal.reason);
                signal.addEventListener("abort",cancel,{once:true});
                if (signal.aborted) cancel();
            });
            let channel;
            try { channel = await Promise.race([pending,cancelled]); }
            catch (error) {
                if (signal.aborted) {
                    void pending.then(channel=>{if("close" in channel)return channel.close()}).catch(()=>{});
                    throw signal.reason;
                }
                throw error;
            } finally { signal.removeEventListener("abort",cancel); }
            if("pinned" in channel&&node){
                signal.throwIfAborted();
                if(lease.expiresAt*1000<=Date.now())throw Error("lease expired");
                stage="direct";backend=node.node;
                if(tuning.EGRESS_MONITOR_ENABLED!=="false")ledger.transport=`vps:${node.node}:tcp`;
                started=true;
                const decision=await superviseDirect(ws,client,lease,ledger,channel.pinned,v.port);
                if(decision!=="fallback"){endReason="vps_receipt";return}
                handback=true;
                started=false;
                signal.throwIfAborted();
                stage="tcp-connect";backend="worker";direct=true;
                ledger.transport=undefined;
                routeTraffic("tcp");
                // No response or payload yet. For ordinary profiles also
                // try the other Worker-validated answers from the same DNS
                // lookup. Aliases retain their single-address handback.
                ws.send('{"kind":"gateway"}');
                const {pinned,ips,adaptive}=channel;
                channel=automatic&&ips.length>1
                      ?await connectTcp([...ips.slice(1),pinned],v.port,signal,
                        (host,port,abort)=>tcp(host,port,abort,adaptive))
                      :await tcp(pinned,v.port,signal,adaptive);
            }
            if(!("read" in channel))throw Error("Relay unavailable");
            upstream=channel;
            signal.throwIfAborted();
            if (lease.expiresAt*1000 <= Date.now()) throw Error("lease expired");
            const opened = Date.now();
            setupMs=opened-setupStart;
            readerMode="readerMode" in channel&&typeof channel.readerMode==="string"?channel.readerMode:"none";
            const slow=opened-setupStart>=1000;
            const timing=slow?sampleDiagnostic("slow:"+colo+":"+backend+":"+transport):
                (fleet||direct)&&Math.random()<0.01?0:undefined;
            if (timing!==undefined) {
                console.info(slow?"[VPN Timing] slow_setup":"[VPN Timing] sample",{
                    colo, backend, transport, reader:"readerMode" in channel?channel.readerMode:undefined,
                    headerMs:setupStart-began,credentialMs:admissionStart-setupStart,
                    reserveMs:ledger.reserveMs,sqlMs:ledger.sqlMs,dbColo:ledger.dbColo,attempts:ledger.attempts,
                    serverless:!!selected,viaShard:!!shard,recent,policyHit,policyMs,lookupMs,
                    suppressed:timing, admissionMs:admitted-setupStart, dnsMs:resolved-admitted,
                    connectMs:opened-resolved, totalMs:opened-setupStart
                });
            }
            stage = "response";
            if (direct) await client.write(new Uint8Array([0,0]));
            client.prepend(v.payload);
            if (v.command==="tcp" && !profile && v.port!==53) {
                client.packQueuedTcp();
                relayChannel?.packQueuedTcp();
            }
            started = true;
            stage = "relay";
            stream={signal,gameIdle:profile==="game",
                // A private VLESS relay sends a two-byte acknowledgement before data.
                // Worker-native flows and payment sessions keep their existing deadlines.
                awaitPayload:backend==="container"&&profile!=="payment"&&!v.payload.byteLength,
                dnsIdle:v.command==="udp"&&v.port===53};
            await relayTcp(source,upstream,lease,ledger,stream);
            // Both pumps may be between reads when the client disappears.
            if(signal.reason instanceof SocketFault)throw signal.reason;
        } finally {
            if (!started) {
                try { await upstream?.close(); }
                finally { await ledger.release(lease,{uploadedBytes:0,downloadedBytes:0}); }
            }
        }
    } catch (error) {
        if (error instanceof PeerClosed) {endReason="peer_closed";return}
        endReason=gatewayReason(error);
        const reason = endReason;
        const signature=[stage,reason,transport,colo,backend].join(":");
        countLookupFailure(reason);
        if (error instanceof NegativeAnswer) {
            const suppressed=sampleDiagnostic(signature+":"+error.cached);
            if(suppressed!==undefined)console.warn("[VPN DNS]",reason,{stage,transport,colo,cached:error.cached,suppressed});
            client.fail(1011);
            return;
        }
        if (policy.has(reason)) {
            const suppressed=sampleDiagnostic(signature);
            if(suppressed!==undefined)console.info("[VPN Policy]",stage,reason,transport,{suppressed});
            client.fail(1008);
            return;
        }
        if (error instanceof ProtocolError) {
            const suppressed=sampleDiagnostic(signature);
            if(suppressed!==undefined)console.warn("[VPN Client]",stage,reason,{suppressed});
            client.fail(1008);
            return;
        }
        if (error instanceof SocketFault) {
            faultSide=error.side;
            const relayPayload=relayChannel?relayChannel.receivedBytes>2:undefined;
            const suppressed=sampleDiagnostic(signature+":"+error.side+":"+error.code+":"+relayPayload);
            const disconnected=error.side==="client"&&error.code===1006;
            if(suppressed!==undefined){
                const detail={stage,reason,transport,side:error.side,code:error.code??"no_code",colo,backend,
                    elapsedMs:Date.now()-began,clientData:client.receivedBytes>0,relayPayload,suppressed};
                if(disconnected)console.warn("[VPN Disconnect] client 1006",detail);
                else console.error("[VPN Gateway]",stage,reason,detail);
            }
            if(disconnected){countEvent("clientLost");return}
            if(reason==="write_backpressure")countEvent("backpressure");
        } else if(error instanceof RelayUnavailable){
            const suppressed=sampleDiagnostic(signature);
            if(suppressed!==undefined)console.error("[VPN Gateway]",stage,reason,transport,colo,backend,{suppressed,retryAfter:error.retryAfter});
            client.fail(1013,undefined,error.retryAfter);
            throw error;
        } else {
            const suppressed=sampleDiagnostic(signature);
            if(suppressed!==undefined)console.error("[VPN Gateway]",stage,reason,transport,colo,backend,{suppressed});
        }
        client.fail(1011);
        throw error;
    } finally {
        clearTimeout(timeout);client.close();
        const ended=Date.now();
        if(reports)await Promise.allSettled(reports);
        // Attach bounded operational fields to the existing sampled trace.
        // Never record a URL, peer address, raw exception, credential or close reason.
        try{
            const span=tracing.getActiveSpan();
            if(span?.isTraced){
                const c=client.diagnostics(),r=relayChannel?.diagnostics();
                span.setAttributes({
                    "vpn.serverless":!!selected,"vpn.v3_bulk":bulkEligible,"vpn.stage":stage,"vpn.transport":transport,"vpn.backend":backend==="worker"||backend==="container"?backend:"vps",
                    "vpn.end":endReason??stream?.ended??"closed","vpn.side":faultSide,
                    "vpn.client_code":c.peerCode,"vpn.relay_code":r?.peerCode??0,
                    "vpn.client_queue":c.queuedPeak,"vpn.relay_queue":r?.queuedPeak??0,
                    "vpn.drains":c.drains+(r?.drains??0),"vpn.backlog":Math.max(c.peakBacklog,r?.peakBacklog??0),
                    "vpn.reader":readerMode,"vpn.admission_ms":admissionMs,"vpn.setup_ms":setupMs,
                    "vpn.settled":admittedLedger?.finished??false,"vpn.up":admittedLedger?.uploaded??0,
                    "vpn.down":admittedLedger?.downloaded??0
                });
            }
        }catch{/* Diagnostics must not alter transport or settlement. */}
        if(admittedLedger){
            const {uploaded,downloaded,finished}=admittedLedger;
            if(stream?.ended==="idle_timeout")countEvent("idleClosed");
            if(recoveryKey&&selected&&finished&&!endReason&&backend==="container"&&
               (stream?.ended==="client_closed"||stream?.ended==="upstream_closed"))
                recoveryHints.remember(recoveryKey,selected.version,downloaded);
            const durationMs=ended-began;
            const empty=finished&&uploaded+downloaded===0;
            if(automatic&&transport==="tcp"&&finished&&(handback||stage==="direct")&&
               (!empty||durationMs<=5000))rememberEmptyTcp(ip,empty);
            // Bounded operational labels only. Never log IPs, account IDs,
            // destinations, arbitrary error text or control frame contents.
            const reason=endReason??stream?.ended??"closed";
            const sample=Math.random()<0.01;
            const suppressed=sample?0:(!finished||empty||handback)?
              sampleDiagnostic("session:"+stage+":"+reason+":"+colo):undefined;
            if(suppressed!==undefined)console.info("[VPN Session]",{
                sample,serverless:!!selected,colo,transport,stage,backend:backend==="worker"||backend==="container"?backend:"vps",
                ...(sample?{buffers:bufferStats(),queues:queueStats(),metadata:metadata(db).stats()}:{}),
                bulkRead:!!stream?.bulkRead,
                automatic,handback,reason,durationMs,uploaded,downloaded,finished,empty,suppressed
            });
        }
    }
}
