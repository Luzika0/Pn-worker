// Accept only explicit literals. Never let a URL parser reinterpret an octal,
// integer, short or hexadecimal IPv4 address as another endpoint.
export function ipv4Bytes(host: string): number[] | null {
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host)) return null;
  const bytes = host.split(".").map(Number);
  return bytes.every(n => n <= 255) ? bytes : null;
}

export function ipv6Words(host: string): number[] | null {
  if (host.length > 45 || !host.includes(":")) return null;
  if (host.includes(".")) {
    const i = host.lastIndexOf(":") + 1;
    const v4 = ipv4Bytes(host.slice(i));
    if (!v4) return null;
    host = host.slice(0, i) + (v4[0]*256 + v4[1]).toString(16) + ":" + (v4[2]*256 + v4[3]).toString(16);
  }
  const halves = host.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const gap = 8 - left.length - right.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  if (![...left, ...right].every(x => /^[a-f0-9]{1,4}$/i.test(x))) return null;
  return [...left, ...Array<string>(gap).fill("0"), ...right].map(x => parseInt(x,16));
}

// Treat a mapped IPv4 address as the same IP for both policy and admission.
export function canonicalIp(host: string): string | null {
  if (!host.includes(":")) return ipv4Bytes(host) ? host : null;
  const words = ipv6Words(host);
  if (!words) return null;
  if (words.slice(0,5).every(x=>!x) && words[5]===0xffff)
    return [words[6]>>8, words[6]&255, words[7]>>8, words[7]&255].join(".");
  const expanded = words.map(n => n.toString(16)).join(":");
  return new URL("https://[" + expanded + "]/").hostname.slice(1,-1);
}

export function destinationDenial(host: string, port: number): string | null {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 25) return "blocked_port";
  if (host.includes(":")) {
    const ip = canonicalIp(host);
    if (!ip) return "invalid_ipv6";
    if (!ip.includes(":")) return destinationDenial(ip,port);
    // Only native global unicast. Exclude special-use, documentation and
    // transition prefixes, including Teredo, 6to4 and NAT64.
    const [a,b,c] = ipv6Words(ip)!;
    if (a<0x2000 || a>0x3fff || (a===0x2001 && (b<0x200 || b===0xdb8)) ||
        a===0x2002 || (a===0x3fff && b<0x1000) ||
        (a===0x2620 && b===0x4f && c===0x8000)) return "non_public_ipv6";
    return null;
  }
  if (host.length < 1 || host.length > 253 || /[^a-zA-Z0-9.-]/.test(host)) return "invalid_name";
  const name = host.toLowerCase().replace(/\.$/, "");
  const v4 = ipv4Bytes(host);
  if (v4) {
    const [a,b,c] = v4;
    if (a===0 || a===10 || a===127 || a>=224 || a===169&&b===254 ||
        a===172&&b>=16&&b<=31 || a===192&&b===168 || a===100&&b>=64&&b<=127 ||
        a===192&&b===0&&(c===0||c===2) || a===192&&b===88&&c===99 ||
        a===198&&(b===18||b===19) || a===198&&b===51&&c===100 || a===203&&b===0&&c===113)
      return "non_public_ipv4";
    return null;
  }
  if (!name.includes(".") || /\.(localhost|local|internal|test|example|invalid)$/.test(name))
    return "local_or_reserved_name";
  if (/^(?:\d+|0x[a-f0-9]+)(?:\.(?:\d+|0x[a-f0-9]+))*$/.test(name) ||
      !name.split(".").every(label=>label.length<=63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)))
    return "invalid_name";
  return null;
}

export function isAllowedDestination(host: string, port: number): boolean {
  return destinationDenial(host, port) === null;
}
