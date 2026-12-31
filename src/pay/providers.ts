import qr from "qrcode-generator";
import * as legacy from "../portal/khpay";
import { HttpError } from "../portal/accounts";
import { randomHex } from "../portal/crypto";
import {
  type PayEnv,
  type Order,
  type Merchant,
  ensure,
  minor,
  money,
  sign,
  now,
  delay,
  limited,
  measure,
} from "./core";

export function merchantLink(s: string) {
  ensure(
    /^https:\/\/link\.payway\.com\.kh\/[A-Za-z0-9_-]{1,180}$/.test(s),
    "Use the original HTTPS PayWay link",
  );
  return s;
}
export function manualImage(s: string) {
  ensure(/^000201[ -~]{12,1000}$/.test(s), "Enter the bank-issued KHQR payload");
  const code = qr(0, "M");
  code.addData(s);
  code.make();
  return code.createDataURL(5, 20);
}
function credential(env: PayEnv, m: Merchant) {
  try {
    const keys = JSON.parse(env.PAY_ABA_KEYS || "{}");
    const key = keys[env.PAY_MODE!][m.account];
    return typeof key === "string" && key.length > 0 ? key : "";
  } catch {
    return "";
  }
}
export function capabilities(env: PayEnv, m: Merchant) {
  const configured =
    m.provider === "aba"
      ? !!credential(env, m)
      : m.provider === "khpay"
        ? !!(
            env.PAY_MODE === "live" &&
            env.KHPAY_MODE === "live" &&
            env.KHPAY_API_KEY &&
            env.KHPAY_WEBHOOK_SECRET
          )
        : !!env.PAY_RECEIPTS && (m.provider === "manual" ? !!m.qr : !!m.link);
  const status = !m.enabled
    ? "Disabled"
    : !configured
      ? m.provider === "aba" || m.provider === "khpay"
        ? "API credentials required"
        : "Not configured"
      : m.provider === "manual" || m.provider === "link"
        ? "Limited access"
        : m.health;
  return {
    configured,
    status,
    automatic: m.provider === "aba" || m.provider === "khpay",
    generation: m.provider === "link" || m.provider === "manual" ? null : m.qr_ok,
    verification: m.check_ok,
    callbackHint: m.callback_seen,
    linkFormat: !!m.link,
  };
}
type Created = {
  tx: string | null;
  image?: string;
  payload?: string;
  href?: string;
  seconds: number;
};
type Verdict = "pending" | "paid" | "expired" | "cancelled" | "failed" | "requires_review";
interface Provider {
  test(): Promise<string>;
  create(o: Order): Promise<Created>;
  check(o: Order): Promise<Verdict>;
  hint(r: Request): Promise<string | null>;
}
class Outage extends Error {
  constructor(
    public status: number,
    public wait: string | null,
  ) {
    super("Provider unavailable");
  }
}
export async function abaRequest(
  account: string,
  id: string,
  key: string,
  o?: Order,
  base?: string,
) {
  const core = {
    req_time: new Date().toISOString().replace(/\D/g, "").slice(0, 14),
    merchant_id: account,
    tran_id: id,
  };
  // The optional fields omitted here contribute empty strings in PayWay's order.
  const fields = o
    ? {
        ...core,
        amount: money(o.amount, o.currency),
        purchase_type: "purchase",
        payment_option: "abapay_khqr",
        callback_url: btoa(base + "/api/portal/pay/callback/aba"),
        currency: o.currency,
        lifetime: 10,
        qr_image_template: "template3_color",
      }
    : core;
  return { ...fields, hash: await sign(key, Object.values(fields).join(""), true) };
}
async function aba(env: PayEnv, m: Merchant, id: string, o?: Order) {
  const key = credential(env, m);
  ensure(key, "Merchant credentials required", 503);
  const root =
    env.PAY_MODE === "live"
      ? "https://checkout.payway.com.kh"
      : "https://checkout-sandbox.payway.com.kh";
  const body = await abaRequest(m.account, id, key, o, env.PORTAL_ORIGIN);
  const res = await fetch(
    root + "/api/payment-gateway/v1/payments/" + (o ? "generate-qr" : "check-transaction-2"),
    {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(7500),
    },
  );
  if (!res.ok) {
    await res.body?.cancel();
    throw new Outage(res.status, res.headers.get("Retry-After"));
  }
  const result = JSON.parse(new TextDecoder().decode(await limited(res, 850000)));
  if (String(result?.status?.code) === "429") throw new Outage(429, res.headers.get("Retry-After"));
  ensure(
    result?.status && result.test_mode !== true && !result.dry_run && result.source !== "test",
    "Unexpected provider response",
    502,
  );
  for (const x of [result, result.data, result.status]) {
    if (x?.merchant_id !== undefined) ensure(x.merchant_id === m.account, "Merchant mismatch", 502);
    if (x?.tran_id !== undefined) ensure(x.tran_id === id, "Transaction mismatch", 502);
  }
  return result;
}
export function verdict(
  o: Order,
  result: { status: { code: string; tran_id: string }; data: Record<string, unknown> },
): Verdict {
  const { status, data: d } = result;
  ensure(status.code === "00" && status.tran_id === o.id && d, "Unconfirmed transaction", 502);
  if (d.payment_status === "PENDING" && d.payment_status_code === 2) return "pending";
  if (d.payment_status === "DECLINED" && d.payment_status_code === 3) return "failed";
  if (d.payment_status === "CANCELLED" && d.payment_status_code === 7) return "cancelled";
  if (
    d.payment_status !== "APPROVED" ||
    d.payment_status_code !== 0 ||
    d.payment_currency !== o.currency ||
    minor(d.payment_amount, o.currency) !== o.amount ||
    minor(d.total_amount, o.currency) !== o.amount ||
    minor(d.refund_amount, o.currency) !== 0 ||
    (d.original_amount !== undefined && minor(d.original_amount, o.currency) !== o.amount)
  )
    return "requires_review";
  return "paid";
}
export function provider(env: PayEnv, m: Merchant): Provider {
  if (m.provider === "aba")
    return {
      async test() {
        const id = randomHex(10),
          r = await aba(env, m, id);
        ensure(
          String(r.status.code) === "6" && r.status.tran_id === id,
          "Inconclusive status probe",
          502,
        );
        return "Limited access";
      },
      async create(o) {
        const r = await aba(env, m, o.id, o);
        ensure(
          r.status.code === "0" &&
            r.currency === o.currency &&
            minor(r.amount, o.currency) === o.amount &&
            typeof r.qrString === "string" &&
            /^000201[ -~]{12,1024}$/.test(r.qrString) &&
            typeof r.qrImage === "string" &&
            /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(r.qrImage),
          "QR not confirmed",
          502,
        );
        // Never keep the QR visible past the requested lifetime or an earlier explicit expiry.
        let seconds = 600;
        if (r.expires_in !== undefined) {
          ensure(
            Number.isSafeInteger(r.expires_in) && r.expires_in > 0,
            "Invalid QR lifetime",
            502,
          );
          seconds = Math.min(seconds, r.expires_in);
        }
        if (r.expires_at !== undefined) {
          const at =
            typeof r.expires_at === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(r.expires_at)
              ? Date.parse(r.expires_at) / 1000
              : r.expires_at;
          ensure(
            Number.isSafeInteger(at) && at > now() && at < 10000000000,
            "Invalid QR expiry",
            502,
          );
          seconds = Math.min(seconds, at - o.created);
        }
        ensure(o.created + seconds > now(), "QR expired", 502);
        return { tx: o.id, image: r.qrImage, payload: r.qrString, seconds };
      },
      async check(o) {
        const result = await aba(env, m, o.id);
        const state = verdict(o, result);
        if (
          state === "paid" &&
          ![result, result.data, result.status].some((x) => x?.merchant_id === m.account)
        )
          return "requires_review";
        return state;
      },
      async hint(req) {
        // Untrusted notification only. It cannot write payment state.
        const raw = new TextDecoder().decode(await limited(req, 16384));
        const id = req.headers.get("Content-Type")?.includes("application/json")
          ? JSON.parse(raw)?.tran_id
          : new URLSearchParams(raw).get("tran_id");
        ensure(typeof id === "string" && /^[a-f0-9]{20}$/.test(id));
        return id;
      },
    };
  if (m.provider === "khpay") {
    const key = { key: env.KHPAY_API_KEY || "" };
    return {
      async test() {
        const info = await legacy.accountStatus(key);
        return info.aba_available && info.payway_link_set
          ? "Limited access"
          : "Temporarily unavailable";
      },
      async create(o) {
        const data = await legacy.generate(
          key,
          env.PORTAL_ORIGIN!,
          o.id,
          { label: "Payment", cents: o.amount },
          "/pay",
          "/api/portal/pay/callback/khpay",
        );
        return {
          tx: data.transaction_id,
          image: data.qrImage,
          href: data.payment_url,
          seconds: data.expires_in,
        };
      },
      async check(o) {
        ensure(o.tx);
        return legacy.check(key, o.tx, o.id, o.amount, true);
      },
      async hint(req) {
        return (
          (
            await legacy.signedEvent(
              req.headers,
              await limited(req, 16384),
              env.KHPAY_WEBHOOK_SECRET || "",
            )
          )?.id ?? null
        );
      },
    };
  }
  return {
    async test() {
      if (m.provider === "manual") manualImage(m.qr);
      else merchantLink(m.link);
      return "Limited access";
    },
    async create() {
      return m.provider === "manual"
        ? { tx: null, image: manualImage(m.qr), seconds: 1800 }
        : { tx: null, href: merchantLink(m.link), seconds: 1800 };
    },
    async check() {
      return "requires_review";
    },
    async hint() {
      return null;
    },
  };
}
export class Busy extends HttpError {
  constructor() {
    super(429, "Merchant is busy. Retry later.");
  }
}
export async function tracked<T>(
  db: D1Database,
  m: Merchant,
  op: "create" | "check" | "test",
  fn: () => Promise<T>,
) {
  const start = Date.now(),
    lease = randomHex(12),
    external = m.provider === "aba" || m.provider === "khpay";
  if (external) {
    const [, claim] = await db.batch([
      db.prepare("DELETE FROM pay_inflight WHERE merchant=? AND expires<=unixepoch()").bind(m.id),
      db
        .prepare(`INSERT INTO pay_inflight SELECT ?,id,unixepoch()+15 FROM pay_merchants
 WHERE id=? AND retry_at<=unixepoch() AND (enabled=1 OR ?='check')
 AND (SELECT count(*) FROM pay_inflight WHERE merchant=?)<4 RETURNING id`)
        .bind(lease, m.id, op, m.id),
    ]);
    if (!claim.results.length) throw new Busy();
  }
  try {
    const result = await fn();
    const ok =
      op === "test"
        ? String(result)
        : op === "check" && result === "requires_review"
          ? "Limited access"
          : "Connected";
    await db
      .prepare(`UPDATE pay_merchants SET failures=0,retry_at=0,health=?,last_ok=unixepoch(),last_error=NULL,
 requests=requests+1,elapsed=elapsed+?,qr_ok=CASE WHEN ?='create' THEN unixepoch() ELSE qr_ok END,
 check_ok=CASE WHEN ?='check' AND ?='Connected' THEN unixepoch() ELSE check_ok END WHERE id=?`)
      .bind(ok, Date.now() - start, external ? op : "manual", op, ok, m.id)
      .run();
    await measure(db, op, start, result !== "requires_review");
    if (op === "check") await measure(db, "payment_confirmed", start, result === "paid");
    return result;
  } catch (e) {
    const status = e instanceof Outage || e instanceof HttpError ? e.status : 503;
    const reason =
      status === 429
        ? "Rate limited"
        : status === 401 || status === 403
          ? "API credentials required"
          : "Temporarily unavailable";
    const wait = delay(m.failures, e instanceof Outage ? e.wait : null);
    await db
      .prepare(`UPDATE pay_merchants SET failures=failures+1,health=?,last_error=?,requests=requests+1,elapsed=elapsed+?,
 retry_at=max(retry_at,?) WHERE id=?`)
      .bind(reason, op + " · " + reason, Date.now() - start, now() + wait, m.id)
      .run();
    await measure(db, op, start, false);
    throw new HttpError(status === 429 ? 429 : 503, reason);
  } finally {
    if (external)
      await db
        .prepare("DELETE FROM pay_inflight WHERE id=?")
        .bind(lease)
        .run()
        .catch(() => {});
  }
}
