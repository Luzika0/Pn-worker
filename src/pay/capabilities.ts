import {
  type Body,
  type Merchant,
  type Order,
  type PayEnv,
  ensure,
  audit,
  flag,
  now,
  str,
} from "./core";
import { capabilities, merchantLink, provider, tracked } from "./providers";
import { create, find, present, refresh } from "./orders";
import { mayRelease } from "./release";

type Observed = Merchant & {
  reachable: number | null;
  amount_entry: number | null;
  currency: string | null;
  observed: number | null;
  last_reference: number | null;
  last_confirmation: number | null;
  sandbox_probe: string | null;
};

export async function dashboard(db: D1Database, env: PayEnv) {
  const rows = await db
    .prepare(`SELECT m.*,c.reachable,c.amount_entry,c.currency,c.observed,
 (SELECT max(created) FROM pay_orders WHERE merchant=m.id AND mode=? AND tx IS NOT NULL) last_reference,
 (SELECT max(paid) FROM pay_orders WHERE merchant=m.id AND mode=? AND state='paid' AND provider IN ('aba','khpay') AND tx IS NOT NULL) last_confirmation,
 (SELECT id FROM pay_orders WHERE merchant=m.id AND mode='sandbox' AND owner='key:probe:'||m.id ORDER BY created DESC LIMIT 1) sandbox_probe
 FROM pay_merchants m LEFT JOIN pay_link_checks c ON c.merchant=m.id ORDER BY preferred DESC,priority`)
    .bind(env.PAY_MODE!, env.PAY_MODE!)
    .all<Observed>();
  return rows.results.map((m) => {
    const cap = capabilities(env, m),
      link = m.provider === "link",
      fresh = !!m.observed && m.observed > now() - 86400;
    const available = !!m.enabled && cap.configured && m.retry_at <= now();
    const methodAllowed =
      m.provider === "khpay"
        ? env.PAY_KHPAY_FALLBACK === "true"
        : cap.automatic || env.PAY_MANUAL_ENABLED !== "false";
    const status = !methodAllowed
      ? "Disabled by deployment"
      : m.retry_at > now() && m.enabled
        ? m.health
        : link && fresh && (!m.reachable || !m.amount_entry)
          ? "Temporarily unavailable"
          : cap.status;
    return {
      ...m,
      link: m.link ? merchantLink(m.link) : "",
      ...cap,
      status,
      checks: {
        reachability: !m.link
          ? "No link"
          : !fresh
            ? "Unconfirmed"
            : m.reachable
              ? "Opened by admin"
              : "Unreachable per admin",
        amount: link
          ? fresh && m.amount_entry
            ? "Observed by admin · " + m.currency
            : "Unconfirmed"
          : cap.automatic
            ? "API request"
            : "Customer enters amount",
        qr: link
          ? "Hosted flow unverified"
          : !cap.automatic
            ? "Static KHQR"
            : m.qr_ok
              ? "Generated"
              : "Unconfirmed",
        reference: m.last_reference
          ? "Returned"
          : cap.automatic
            ? "Unconfirmed"
            : "Bank review required",
        verification: !cap.automatic
          ? "Manual only"
          : m.last_confirmation
            ? "Approval verified"
            : m.check_ok
              ? "Status response only"
              : "Unconfirmed",
        release:
          available && mayRelease(env, m)
            ? "Eligible after independent verification"
            : "Administrator review",
        browser: "Off · no automation permission",
        authorization: link
          ? "ABA approval required for automation"
          : cap.configured
            ? "Configured"
            : "Configuration required",
      },
      sandbox: env.PAY_MODE === "sandbox",
    };
  });
}

export async function inspect(
  db: D1Database,
  env: PayEnv,
  actor: string,
  m: Merchant,
  b: Body,
  r: Request,
) {
  const kind = b.kind ?? "connection";
  if (kind === "observation") {
    ensure(m.provider === "link");
    merchantLink(m.link);
    const reachable = flag(b.reachable),
      entry = flag(b.amount_entry);
    ensure(!entry || reachable);
    const currency = entry ? str(b.currency, 3, /^USD$/) : "unknown";
    await db.batch([
      db
        .prepare(`INSERT INTO pay_link_checks VALUES(?,?,?,?,?,unixepoch())
 ON CONFLICT(merchant) DO UPDATE SET reachable=excluded.reachable,amount_entry=excluded.amount_entry,
 currency=excluded.currency,actor=excluded.actor,observed=excluded.observed`)
        .bind(m.id, reachable, entry, currency, actor),
      audit(db, actor, "link observation", m.id, JSON.stringify({ reachable, entry, currency })),
    ]);
    return { observed: true, automatic: false };
  }
  ensure(
    m.enabled && m.retry_at <= now() && capabilities(env, m).configured,
    "Disabled, rate limited or missing credentials",
    409,
  );
  if (kind === "connection") {
    await audit(db, actor, "probe", m.id).run();
    if (m.provider === "link" || m.provider === "manual") {
      return {
        status: await provider(env, m).test(),
        scope: "Local format only",
        network_tested: false,
      };
    }
    return {
      status: await tracked(db, m, "test", () => provider(env, m).test()),
      scope: "Read-only API probe",
    };
  }
  ensure(
    env.PAY_MODE === "sandbox" && m.provider === "aba" && m.currencies.split(",").includes("USD"),
    "These tests require a sandbox ABA USD merchant",
    403,
  );
  const owner = "key:probe:" + m.id;
  let order: Order;
  if (kind === "qr") {
    const key = str(r.headers.get("Idempotency-Key"), 96);
    const pending = await db
      .prepare(
        "SELECT id FROM pay_orders WHERE owner=? AND state IN ('created','pending','requires_review') AND expires>unixepoch() AND idem<>? LIMIT 1",
      )
      .bind(owner, key)
      .first();
    ensure(!pending, "Check the open sandbox probe before requesting another", 409);
    await audit(db, actor, "sandbox QR", m.id).run();
    order = await create(
      db,
      env,
      owner,
      {
        amount: "1.00",
        currency: "USD",
        description: "Sandbox QR test",
        merchant_id: m.id,
        method: "auto",
      },
      key,
    );
  } else {
    ensure(kind === "verify");
    const original = await find(db, str(b.order_id, 20), owner);
    ensure(
      original.merchant === m.id && original.mode === "sandbox" && original.provider === "aba",
      "Probe mismatch",
      409,
    );
    await audit(db, actor, "sandbox verification", original.id).run();
    order = await refresh(db, env, original);
  }
  return {
    ...present(order),
    scope: "Sandbox only",
    checked: order.checks,
    verified: order.state === "paid",
  };
}
