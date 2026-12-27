import type { NetworkOptions } from "./tuning";
import { canonicalIp, destinationDenial, isAllowedDestination } from "../security/destination";

type RecordData = {type:number; data:string; TTL?:number};

// Only plain public answers can be reused. No per-request promises, fetch
// objects, client identity or admission state can cross Worker requests.
type Answer = { until:number; ips:string[]; ports?:Map<number,{ip:string;ms:number}> };
const cache = new Map<string, Answer>();
const MAX_NAMES = 512;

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

export async function addresses(host: string, port: number,
    lookup: typeof fetch = (input, init) => fetch(input, init)): Promise<string[]> {
    const denied = destinationDenial(host, port);
    if (denied) throw Error(denied);
    const ip = canonicalIp(host);
    if (ip) return [ip];
    try {
        if (new URL("https://" + host).hostname !== host.toLowerCase()) throw Error();
    } catch { throw Error("Ambiguous destination"); }

    const name = host.toLowerCase();
    const saved = cache.get(name);
    if (saved) {
        if (saved.until > Date.now() && saved.ips.every(value=>isAllowedDestination(value,port))) return [...saved.ips];
        cache.delete(name);
    }

    // Keep IPv4 first, and use AAAA only for names without A records.
    for (const type of [1,28]) {
        const started = Date.now();
        const r = await lookup("https://cloudflare-dns.com/dns-query?type=" +
            (type === 1 ? "A" : "AAAA") + "&name=" + encodeURIComponent(host), {
            headers: {accept:"application/dns-json"}, redirect:"manual", signal:AbortSignal.timeout(5000)
        });
        if (!r.ok) throw Error("DNS unavailable");
        const data = await r.json() as { Status?: number; Answer?: RecordData[] };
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
        const selected = [...ips].slice(0,3);
        // An IPv6 fallback depends on the preceding empty A reply. Avoid
        // persisting that negative result beyond this request.
        const until = started + (type===1 ? lifetime(data.Answer!,r.headers) : 0);
        if (until > Date.now()) {
            if (cache.size >= MAX_NAMES) cache.delete(cache.keys().next().value!);
            cache.set(name,{until,ips:[...selected]});
        }
        return selected;
    }
    throw Error("DNS no A records");
}

export type DialPlan = { ips:string[]; delay:number; won(ip:string,ms:number):void };

// Learn from the first successful handshake. A delayed loser or a late
// completion for an expired/replaced DNS answer must never update the next one.
export function planDial(host:string,port:number,ips:string[],options:NetworkOptions):DialPlan|undefined {
    const prefer = options.FASTEST_IP_ENABLED === "true";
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
