import { HttpError } from "../portal/accounts";
import { base64, hex } from "../portal/crypto";
export interface PayEnv {
  PAY_MODE?: string;
  PAY_AUTO_FULFILL?: string;
  PAY_VERIFIED_MERCHANTS?: string;
  PAY_MANUAL_ENABLED?: string;
  PAY_KHPAY_FALLBACK?: string;
  PAY_ABA_KEYS?: string;
  PAY_WRAP_KEY?: string;
  PAY_DESTINATIONS?: string;
  PAY_RECEIPTS?: R2Bucket;
  PORTAL_ORIGIN?: string;
  GATEWAY_MODE?: string;
  KHPAY_API_KEY?: string;
  KHPAY_WEBHOOK_SECRET?: string;
  KHPAY_MODE?: string;
}
export type Body = Record<string, unknown>;
export type Merchant = {
  id: string;
  name: string;
  account: string;
  provider: "aba" | "manual" | "link" | "khpay";
  link: string;
  qr: string;
  currencies: string;
  min_minor: number;
  max_minor: number;
  priority: number;
  preferred: number;
  enabled: number;
  health: string;
  retry_at: number;
  failures: number;
  qr_ok: number | null;
  check_ok: number | null;
  callback_seen: number | null;
};
export type Order = {
  id: string;
  client_order: string | null;
  owner: string;
  merchant: string;
  provider: string;
  state: string;
  fulfillment: string;
  mode: string;
  product: string;
  quantity: number;
  unit: number;
  discount: number;
  amount: number;
  currency: string;
  description: string;
  created: number;
  expires: number;
  tx: string | null;
  image: string | null;
  href: string | null;
  payload: string | null;
  paid: number | null;
  completed: number | null;
  fingerprint: string;
  checks: number;
  next_check: number;
  bank_ref: string | null;
  reason: string | null;
};
export const now = () => Math.floor(Date.now() / 1000);
export function ensure(ok: unknown, message = "Invalid payment request", status = 400): asserts ok {
  if (!ok) throw new HttpError(status, message);
}
export function str(x: unknown, max = 100, re?: RegExp) {
  ensure(typeof x === "string" && x.trim().length > 0 && x.length <= max && (!re || re.test(x)));
  return x.trim();
}
export function num(x: unknown, min = 1, max = 1000000000) {
  ensure(typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max);
  return x;
}
export const flag = (x: unknown) => {
  ensure(typeof x === "boolean");
  return Number(x);
};
export const text = new TextEncoder();
export function money(n: number, c: string) {
  return c === "KHR" ? String(n) : Math.trunc(n / 100) + "." + String(n % 100).padStart(2, "0");
}
export function minor(value: unknown, c: string) {
  if (typeof value !== "string" && typeof value !== "number") return -1;
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value));
  return !m
    ? -1
    : c === "KHR"
      ? Number(m[2] || 0) === 0
        ? Number(m[1])
        : -1
      : Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
}
export async function sign(key: string, body: string, sha512 = false) {
  const k = await crypto.subtle.importKey(
    "raw",
    text.encode(key),
    { name: "HMAC", hash: sha512 ? "SHA-512" : "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", k, text.encode(body)));
  return sha512 ? base64(bytes) : hex(bytes);
}
export function audit(db: D1Database, actor: string, action: string, target: string, reason = "") {
  return db
    .prepare("INSERT INTO pay_audit_logs(actor,action,target,reason) VALUES(?,?,?,?)")
    .bind(actor, action, target, reason);
}
export function delay(tries: number, retry: string | null = null) {
  const seconds =
    retry && /^\d+$/.test(retry)
      ? Number(retry)
      : retry
        ? Math.ceil(Date.parse(retry) / 1000) - now()
        : 0;
  return Math.max(
    Math.min(86400, seconds || 0),
    Math.min(3600, 15 * 2 ** Math.min(tries, 8)) + Math.floor(Math.random() * 12),
  );
}
export async function measure(db: D1Database, op: string, start: number, ok: boolean) {
  await db
    .prepare("INSERT INTO pay_samples(operation,elapsed,ok) VALUES(?,?,?)")
    .bind(op, Date.now() - start, Number(ok))
    .run()
    .catch(() => {});
}
export const reply = (x: unknown, status = 200) =>
  Response.json(x, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
export async function limited(r: Request | Response, max: number) {
  const reader = r.body?.getReader();
  ensure(reader);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new HttpError(413, "Upload too large");
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let i = 0;
  for (const chunk of chunks) {
    data.set(chunk, i);
    i += chunk.length;
  }
  return data;
}
