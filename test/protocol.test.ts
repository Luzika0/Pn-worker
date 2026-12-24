import { describe,it,expect } from "vite-plus/test";
import { formatUuid, parseVlessRequest } from "../src/vless/protocol";
import { isAllowedDestination } from "../src/security/destination";
const uuid = Uint8Array.from({length:16},(_,i)=>i);
const header = (command=1,kind=2,host="example.com")=>new Uint8Array([0,...uuid,0,command,1,187,kind,host.length,...new TextEncoder().encode(host),71,69,84]);
describe("VLESS parser",()=>{
 it("parses TCP domain with initial payload",()=>{const x=parseVlessRequest(header());expect(x.command).toBe("tcp");expect(x.address).toBe("example.com");expect(x.port).toBe(443);expect(new TextDecoder().decode(x.payload)).toBe("GET");expect(x.uuid).toBe("00010203-0405-0607-0809-0a0b0c0d0e0f")});
 it("identifies UDP for client-side container fallback",()=>expect(parseVlessRequest(header(2)).command).toBe("udp"));
 it("rejects truncated headers",()=>expect(()=>parseVlessRequest(header().slice(0,20))).toThrow());
 it("rejects unknown commands",()=>expect(()=>parseVlessRequest(header(4))).toThrow());
 it("formats UUIDs",()=>expect(formatUuid(uuid)).toMatch(/^[a-f0-9-]{36}$/));
});
describe("Destination restrictions",()=>{
 it("allows public domain and IPv4",()=>{expect(isAllowedDestination("example.com",443)).toBe(true);expect(isAllowedDestination("8.8.8.8",53)).toBe(true)});
 it("blocks private endpoints",()=>{for(const host of ["127.0.0.1","10.1.2.3","172.16.0.1","192.168.0.1","169.254.1.1","localhost","metadata.google.internal","::1","2130706433"])expect(isAllowedDestination(host,443)).toBe(false)});
 it("blocks invalid ports and domains",()=>{expect(isAllowedDestination("example.com",25)).toBe(false);expect(isAllowedDestination("example.com",0)).toBe(false);expect(isAllowedDestination("bad..domain",443)).toBe(false)});
});
