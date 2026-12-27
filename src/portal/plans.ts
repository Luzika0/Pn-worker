export const PLANS = [
  { id: "14d", label: "14 days", days: 14, cents: 89 },
  { id: "1m", label: "1 month", days: null, months: 1, cents: 149 },
  { id: "3m", label: "3 months", days: 90, cents: 399 },
] as const;
export type Plan = typeof PLANS[number];
export function getPlan(id: unknown): Plan | undefined { return PLANS.find(p => p.id === id); }
export const VPN_ADDRESS = "104.18.36.89";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function vlessLink(uuid: string, host: string, address = VPN_ADDRESS, planId?: string | null, displayName?: string | null): string {
  if (!UUID.test(uuid) || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)) throw new Error("invalid VPN configuration");
  const query = new URLSearchParams({encryption:"none",security:"tls",sni:host,type:"ws",host,path:"/ws"});
  // Display only. Never put Telegram IDs, expiry or a second URL in the link.
  const name=Array.from((displayName??"").replace(/[\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/gu,"")
    .replace(/[\s\u0000-\u001F\u007F-\u009F]+/gu," ").trim()).slice(0,48).join("");
  const plan=getPlan(planId);
  const kind=planId==="trial"?"Free trial":plan?"Paid":"Manual";
  const label=name?kind+" · "+name:plan?.label??kind;
  return "vless://" + uuid.toLowerCase() + "@" + address + ":443?" + query.toString() + "#" + encodeURIComponent("PN-CAM · " + label);
}
