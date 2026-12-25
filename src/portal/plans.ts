export const PLANS = [
  { id: "14d", label: "14 days", days: 14, cents: 89 },
  { id: "1m", label: "1 month", days: 30, cents: 149 },
  { id: "3m", label: "3 months", days: 90, cents: 399 },
] as const;
export type Plan = typeof PLANS[number];
export function getPlan(id: unknown): Plan | undefined { return PLANS.find(p => p.id === id); }
export const VPN_ADDRESS = "104.18.36.89";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function vlessLink(uuid: string, host: string, address = VPN_ADDRESS, planId?: string | null): string {
  if (!UUID.test(uuid) || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)) throw new Error("invalid VPN configuration");
  const query = new URLSearchParams({encryption:"none",security:"tls",sni:host,type:"ws",host,path:"/ws"});
  const label = planId === "trial" ? "Free trial" : getPlan(planId)?.label ?? "Manual";
  return "vless://" + uuid.toLowerCase() + "@" + address + ":443?" + query.toString() + "#" + encodeURIComponent("PN-CAM · " + label);
}
