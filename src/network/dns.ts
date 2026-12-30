import type { NetworkOptions } from "./tuning";
import { canonicalIp, destinationDenial, isAllowedDestination } from "../security/destination";

type RecordData = {type:number; data:string; TTL?:number};
type DnsReply = {Status?:number; TC?:boolean; Answer?:RecordData[]; Authority?:RecordData[]};
type NegativeReason = "dns_nxdomain" | "dns_no_address";
export class NegativeAnswer extends Error {
    constructor(readonly reason:NegativeReason, readonly cached=false) { super(reason); }
}

// Only plain public answers can be reused. No per-request promises, fetch
// objects, client identity or admission state can cross Worker requests.
type Answer = { until:number; ips:string[]; ports?:Map<number,{ip:string;ms:number}> };
const cache = new Map<string, Answer>();
const MAX_NAMES = 512;
const negatives = new Map<string,{until:number;reason:NegativeReason}>();

function lifetime(records: RecordData[], headers: Headers) {
    const policy = headers.get("cache-control") ?? "";
    if (/no-store|no-cache|private/i.test(policy)) return 0;
    const age = Number(headers.get("age") ?? 0);
    if (!Number.isSafeInteger(age) || age < 0) return 0;
    let ttl = 30;
    for (const limit of policy.matchAll(/(?:s-maxage|max-age)\s*=\s*"?([0-9]+)/gi))
        ttl = Math.min(ttl,Number(limit[1]));
    // Respect the shortest TTL in the entire chain, including CNAMEs.
    for (const record of records) {
        if (!Number.isSafeInteger(record.TTL) || !record.TTL || record.TTL < 0) return 0;
        ttl = Math.min(ttl,record.TTL);
    }
    return Math.max(0,ttl-age)*1000;
}

// RFC 2308. Missing SOA, TTL or MINIMUM means no reuse. Bound a negative
// answer by the CNAME chain, HTTP freshness and five seconds in this isolate.
function negativeLifetime(data:DnsReply, headers:Headers) {
    const soa=data.Authority?.find(x=>x.type===6);
    if (!soa || typeof soa.data!=="string") return 0;
    const fields=soa.data.trim().split(/\s+/);
    if (fields.length!==7 || !/^\d+$/.test(fields[6])) return 0;
    return Math.min(5000,lifetime([...(data.Answer??[]),soa,{...soa,TTL:Number(fields[6])}],headers));
}

export async function addresses(host: string, port: number,
    lookup: typeof fetch = (input, init) => fetch(input, init), family?: "ipv6"): Promise<string[]> {
    const denied = destinationDenial(host, port);
    if (denied) throw Error(denied);
    const ip = canonicalIp(host);
    if (ip) {
        if (family === "ipv6" && !ip.includes(":")) throw new NegativeAnswer("dns_no_address");
        return [ip];
    }
    // Exact keys here have passed URL validation on insertion. Keep the
    // per-port checks even on hits, without rebuilding a URL on every dial.
    const name=host.toLowerCase()+(family === "ipv6" ? "\0ipv6" : "");
    const saved=cache.get(name);
    if(saved){
        if(saved.until>Date.now()&&saved.ips.every(value=>isAllowedDestination(value,port))){
            if(cache.size>=MAX_NAMES){cache.delete(name);cache.set(name,saved)}
            return saved.ips.slice();
        }
        cache.delete(name);
    }
    try {
        if (new URL("https://" + host).hostname !== host.toLowerCase()) throw Error();
    } catch { throw Error("Ambiguous destination"); }


    const negative=negatives.get(name);
    if (negative) {
        if (negative.until>Date.now()) throw new NegativeAnswer(negative.reason,true);
        negatives.delete(name);
    }
    let reason:NegativeReason="dns_no_address", validUntil=Infinity;
    // Keep IPv4 first, and use AAAA only for names without A records.
    for (const type of family === "ipv6" ? [28] : [1,28]) {
        const started = Date.now();
        const r = await lookup("https://cloudflare-dns.com/dns-query?type=" +
            (type === 1 ? "A" : "AAAA") + "&name=" + encodeURIComponent(host), {
            headers: {accept:"application/dns-json"}, redirect:"manual", signal:AbortSignal.timeout(5000)
        });
        if (!r.ok) throw Error("DNS unavailable");
        const data = await r.json() as DnsReply;
        if (!data || data.TC || (data.Status!==0 && data.Status!==3 &&
            !(data.Status===undefined && Array.isArray(data.Answer)))) throw Error("DNS unavailable");
        const records = data.Answer?.filter(x=>x.type === type) ?? [];
        if (data.Status===3 || !records.length) {
            validUntil=Math.min(validUntil,started+negativeLifetime(data,r.headers));
            if (data.Status===3) { reason="dns_nxdomain"; break; }
            continue;
        }
        const ips = new Set<string>();
        for (const {data} of records) {
            if (typeof data !== "string" || (type === 28) !== data.includes(":")) continue;
            const ip = canonicalIp(data);
            if (ip && isAllowedDestination(ip,port)) ips.add(ip);
        }
        if (!ips.size) throw Error("Blocked DNS result");
        const selected = [...ips].slice(0,3);
        negatives.delete(name);
        // An IPv6 answer also depends on the earlier A NODATA proof.
        // Missing SOA, no-store, or an expired chain precludes reuse.
        const until = Math.min(validUntil,started+lifetime(data.Answer!,r.headers));
        if (until > Date.now()) {
            if (cache.size >= MAX_NAMES) cache.delete(cache.keys().next().value!);
            cache.set(name,{until,ips:[...selected]});
        }
        return selected;
    }
    if (validUntil>Date.now() && !cache.has(name)) {
        if (negatives.size>=128) negatives.delete(negatives.keys().next().value!);
        negatives.set(name,{until:validUntil,reason});
    }
    throw new NegativeAnswer(reason);
}

// A single public IPv4 dial failed before any customer bytes were sent.
// Do not turn provider restrictions, security denials or multi-address
// ambiguous outcomes into a second-family or Container retry.
export function safePreconnectRetry(host:string,ips:string[],reason:string){
    return !canonicalIp(host) && ips.length===1 && !ips[0].includes(":") &&
      (reason==="timeout"||reason==="connection_refused"||reason==="connection_lost");
}

export type DialPlan = { ips:string[]; delay:number; won(ip:string,ms:number):void };

// Learn from the first successful handshake. A delayed loser or a late
// completion for an expired/replaced DNS answer must never update the next one.
export function planDial(host:string,port:number,ips:string[],options:NetworkOptions):DialPlan|undefined {
    const prefer = options.FASTEST_IP_ENABLED === "true" || (options.FASTEST_IP_ENABLED===undefined && !!options.FLEET_KEY);
    const adaptive = options.ADAPTIVE_TCP_ENABLED === "true";
    if ((!prefer && !adaptive) || ips.length < 2) return;
    const name = host.toLowerCase();
    const answer = cache.get(name);
    if (!answer || answer.until <= Date.now() || answer.ips.length!==ips.length || !answer.ips.every((ip,i)=>ip===ips[i])) return;
    const previous = answer.ports?.get(port);
    return {
        ips: prefer && previous ? [previous.ip,...ips.filter(ip=>ip!==previous.ip)] : ips,
        delay: adaptive && previous ? Math.max(100,Math.min(250,2*previous.ms)) : 250,
        won(ip,ms) {
            if (answer.until <= Date.now() || cache.get(name)!==answer || !answer.ips.includes(ip)) return;
            const ports = answer.ports ??= new Map<number,{ip:string;ms:number}>();
            if (ports.size >= 8 && !ports.has(port)) ports.delete(ports.keys().next().value!);
            ports.set(port,{ip,ms:Math.max(1,ms)});
        }
    };
}
