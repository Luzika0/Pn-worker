import type { FleetEnv } from "../fleet/model";
import type { TrafficOptions } from "./traffic";

export interface NetworkOptions extends TrafficOptions,FleetEnv {
    VPN_BULK_READS?:string;
    VPN_IPV6_RETRY?:string;
    VPN_PRECONNECT_FALLBACK?:string;
    VPN_MEMORY_PROFILE?:string;
    VPN_TCP_MAX_KIB?:string;
    WORKER_DNS_ENABLED?: string;
    QUIC_POLICY?: string;
    QUIC_TCP_HOSTS?: string;
    FASTEST_IP_ENABLED?: string;
    ADAPTIVE_TCP_ENABLED?: string;
    TCP_READER_PERCENT?: string;
    RELAY_INSTANCE_COUNT?: string;
}

// Non-fleet deployments have no policy table. Keep their reader rollout
// independent of both the TCP dial timing flag and direct VPS profiles.
export function readerPercent(options:NetworkOptions){
    const raw=options.TCP_READER_PERCENT;
    if(raw===undefined)return 5;
    return /^(?:100|[1-9]?\d)$/.test(raw)?Number(raw):0;
}

// Route a member's connections consistently without storing identifiers or
// putting them in DO names. Preserve the existing singleton for bucket zero.
export function relayName(uuid: string, configured?: string,alternate=false) {
    const base = "pn-worker-udp-v1";
    if (!configured || !/^(?:[2-9]|1[0-6])$/.test(configured)) return base;
    let hash = 2166136261;
    for (const char of uuid.toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const bucket = ((hash >>> 0)+(alternate?1:0)) % Number(configured);
    return bucket ? base + "-" + bucket : base;
}

// HTTP/3 is encrypted. Never assume all UDP/443 is web traffic. Only invite
// a TCP retry for explicitly selected domain names and QUIC v1/v2 Initials.
// IP literals, XUDP and incomplete/unknown headers keep normal UDP routing.
export function preferTcp(host:string,port:number,packet:Uint8Array,options:NetworkOptions){
    if(options.QUIC_POLICY!=="prefer-tcp"||port!==443||packet.length<8||
        !host.includes(".")||/^[0-9.]+$/.test(host)||host.includes(":"))return false;
    if(!options.QUIC_TCP_HOSTS?.split(",").some(s=>s.trim().toLowerCase()===host.toLowerCase()))return false;
    const length=packet[0]*256+packet[1];
    if(length<1200||length>65507||packet.length<length+2||packet[7]<8||packet[7]>20)return false;
    const version=new DataView(packet.buffer,packet.byteOffset+3,4).getUint32(0);
    const type=packet[2]&0xf0;
    return (type===0xc0&&version===1)||(type===0xd0&&version===0x6b3343cf);
}
