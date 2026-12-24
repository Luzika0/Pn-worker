// Fail closed for IP literals and reject ambiguous DNS names. Cloudflare also applies its own socket restrictions.
export function isAllowedDestination(host: string, port: number): boolean {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 25) return false;
  if (host.length < 1 || host.length > 253 || /[^a-zA-Z0-9.:-]/.test(host)) return false;
  const name = host.toLowerCase().replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local") || name.endsWith(".internal")) return false;
  if (name.startsWith("[") || name.includes(":")) return false; // IPv6 blocked until safe classification added.
  const ipv4Like = /^(?:\d+\.){3}\d+$/.test(name);
  if (ipv4Like) {
    const x = name.split(".").map(Number);
    if (x.some(v=>v<0||v>255)) return false;
    const [a,b] = x;
    if (a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===198&&(b===18||b===19)||a===198&&b===51||a===203&&b===0) return false;
    return true;
  }
  if (/^\d+(?:\.\d+)*$/.test(name) || /^0x/i.test(name)) return false;
  if (!name.includes(".") || name.endsWith(".test") || name.endsWith(".example") || name.endsWith(".invalid")) return false;
  return name.split(".").every(label=>label.length>0 && label.length<=63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
}
