import { randomHex, sha256 } from "../portal/crypto";
import { getPlan } from "../portal/plans";
import {
  type PayEnv,
  type Merchant,
  type Order,
  type Body,
  now,
  ensure,
  str,
  num,
  minor,
  money,
  audit,
  delay,
} from "./core";
import { mayRelease } from "./release";
import { provider, capabilities, tracked, Busy, merchantLink } from "./providers";

export async function quote(db: D1Database, owner: string, b: Body, grant = false) {
  if (owner.startsWith("key:")) {
    const currency = str(b.currency, 3, /^(USD|KHR)$/);
    const amount = num(minor(str(b.amount, 14), currency), currency === "KHR" ? 100 : 1);
    return { product: "api", quantity: 1, unit: amount, discount: 0, amount, currency };
  }
  const product = str(b.product, 10, /^(14d|1m|3m|ips|reseller)$/);
  const plan = getPlan(product);
  const quantity = num(b.quantity ?? 1, 1, plan ? 1 : 10000);
  let base = 0;
  if (product === "reseller") {
    const rate = await db
      .prepare("SELECT cents FROM reseller_rates WHERE owner=? AND enabled=1")
      .bind(owner)
      .first<{ cents: number }>();
    ensure(rate, "An active reseller account is required", 403);
    base = rate.cents;
  } else {
    const member = await db
      .prepare(`SELECT p.plan_id,p.expires_at,coalesce(c.paid_ip_limit,3) AS slots
 FROM portal_members m LEFT JOIN portal_managed p USING(telegram_sub) LEFT JOIN portal_member_controls c USING(telegram_sub)
 WHERE m.telegram_sub=? AND m.vpn_uuid IS NULL AND coalesce(p.blocked,0)=0`)
      .bind(owner)
      .first<{ plan_id: string; expires_at: number; slots: number }>();
    ensure(member, "Managed membership required", 403);
    if (!plan)
      ensure(
        member.plan_id &&
          member.plan_id !== "trial" &&
          member.expires_at > now() &&
          member.slots + quantity <= 65535,
        "An active paid account with available IP capacity is required",
        409,
      );
  }
  if (grant) {
    ensure(!plan);
    return { product, quantity, unit: 0, discount: 0, amount: 0, currency: "USD" };
  }
  const rule = plan
    ? null
    : await db
        .prepare(`SELECT unit,discount FROM pay_pricing_rules WHERE product=? AND owner IN ('',?) AND threshold<=?
 AND enabled=1 AND (until_at=0 OR until_at>unixepoch()) ORDER BY owner DESC,threshold DESC,rowid DESC LIMIT 1`)
        .bind(product, owner, quantity)
        .first<{ unit: number | null; discount: number }>();
  const unit = plan?.cents ?? rule?.unit ?? base,
    discount = (rule?.discount ?? 0) * quantity;
  ensure(unit > 0 && unit * quantity > discount, "No valid price configured for these IPs", 409);
  return { product, quantity, unit, discount, amount: unit * quantity - discount, currency: "USD" };
}
export async function find(db: D1Database, id: string, owner?: string) {
  const row = await db
    .prepare("SELECT * FROM pay_orders WHERE id=? AND (? IS NULL OR owner=?)")
    .bind(id, owner ?? null, owner ?? null)
    .first<Order>();
  ensure(row, "Order not found", 404);
  return row;
}
export function present(o: Order, show = true) {
  const pending = o.state === "pending" && o.expires > now();
  return {
    id: o.id,
    payment_id: o.id,
    verification_method: ["link", "manual"].includes(o.provider)
      ? "bank_review"
      : o.provider === "grant"
        ? "admin"
        : "provider_check",
    ...(o.provider === "link"
      ? { amount_to_enter: money(o.amount, o.currency), expires_scope: "local_order" }
      : {}),
    order_id: o.client_order ?? o.id,
    transaction_id: o.tx,
    product: o.product,
    description: o.description,
    quantity: o.quantity,
    unit: o.unit,
    discount: o.discount,
    amount: money(o.amount, o.currency),
    amount_minor: o.amount,
    currency: o.currency,
    provider: o.provider,
    merchant_id: o.merchant,
    status: o.state === "pending" && !pending ? "expired" : o.state,
    fulfillment: o.fulfillment,
    created_at: o.created,
    expires_at: o.expires,
    paid_at: o.paid,
    completed_at: o.completed,
    mode: o.mode,
    ...(show && pending
      ? {
          qr_image: o.image,
          qr_code: o.payload,
          payment_url: o.provider === "link" && o.href ? merchantLink(o.href) : o.href,
        }
      : {}),
    ...(o.state === "paid" && o.provider !== "grant" ? { receipt: "PN-" + o.id } : {}),
  };
}
export async function methods(db: D1Database, env: PayEnv) {
  const rows = await db
    .prepare(`SELECT * FROM pay_merchants WHERE enabled=1 AND retry_at<=unixepoch()
 AND NOT EXISTS(SELECT 1 FROM pay_link_checks c WHERE c.merchant=pay_merchants.id AND c.observed>unixepoch()-86400 AND (c.reachable=0 OR c.amount_entry=0))
 ORDER BY preferred DESC,priority,id`)
    .all<Merchant>();
  return [
    ...new Set(
      rows.results
        .filter((m) => eligible(env, m, "USD"))
        .map((m) => (m.provider === "link" || m.provider === "manual" ? m.provider : "auto")),
    ),
  ];
}
function eligible(env: PayEnv, m: Merchant, currency: string) {
  return (
    m.currencies.split(",").includes(currency) &&
    capabilities(env, m).configured &&
    (m.provider !== "khpay" || env.PAY_KHPAY_FALLBACK === "true") &&
    (!["manual", "link"].includes(m.provider) || env.PAY_MANUAL_ENABLED !== "false")
  );
}
export async function choose(
  db: D1Database,
  env: PayEnv,
  amount: number,
  currency: string,
  want: unknown,
  manual: boolean,
  method?: string,
) {
  const merchants = await db
    .prepare(`SELECT * FROM pay_merchants WHERE enabled=1 AND retry_at<=unixepoch()
 AND NOT EXISTS (SELECT 1 FROM pay_link_checks c WHERE c.merchant=pay_merchants.id AND c.observed>unixepoch()-86400 AND (c.reachable=0 OR c.amount_entry=0))
 AND ? BETWEEN min_minor AND max_minor ORDER BY preferred DESC,priority,id`)
    .bind(amount)
    .all<Merchant>();
  const match = merchants.results.filter(
    (m) => eligible(env, m, currency) && (!want || want === "default" || m.id === want),
  );
  const m = match.find((m) =>
    method === "link" || method === "manual"
      ? m.provider === method
      : manual !== capabilities(env, m).automatic,
  );
  ensure(
    m,
    !manual && match.some((m) => !capabilities(env, m).automatic)
      ? "Automatic checkout unavailable. Select manual payment."
      : "No eligible merchant available",
    503,
  );
  return m;
}
export async function create(
  db: D1Database,
  env: PayEnv,
  owner: string,
  b: Body,
  key: string,
  admin?: string,
) {
  const idem = str(key, 96, /^[A-Za-z0-9_.:-]{6,96}$/);
  const external =
    owner.startsWith("key:") && b.order_id !== undefined
      ? str(b.order_id, 96, /^[A-Za-z0-9_.:-]{1,96}$/)
      : null;
  const fingerprint = await sha256(
    JSON.stringify([
      external,
      b.product,
      b.quantity,
      b.amount,
      b.currency,
      b.merchant_id,
      b.description,
      b.manual,
      b.method,
      b.reason,
      b.expected_minor,
      admin,
    ]),
  );
  const lookup = () =>
    db
      .prepare("SELECT * FROM pay_orders WHERE owner=? AND idem=?")
      .bind(owner, idem)
      .first<Order>();
  const replay = (old: Order) => {
    ensure(
      old.fingerprint === fingerprint && old.mode === env.PAY_MODE,
      "Idempotency conflict",
      409,
    );
    return old;
  };
  const old = await lookup();
  if (old) return replay(old);
  const q = await quote(db, owner, b, !!admin);
  if ((q.product !== "api" || owner.startsWith("key:probe:")) && !admin) {
    await db
      .prepare(
        "UPDATE pay_orders SET state='expired',image=NULL,payload=NULL,href=NULL WHERE owner=? AND product=? AND expires<=unixepoch() AND state='pending'",
      )
      .bind(owner, q.product)
      .run();
  }
  if (!admin && q.product !== "api")
    ensure(b.expected_minor === q.amount, "Price changed. Review the current quote", 409);
  const reason = admin ? str(b.reason, 250) : null;
  const method = b.method === undefined ? undefined : str(b.method, 8, /^(link|manual|auto)$/);
  if (b.manual !== undefined)
    ensure(
      typeof b.manual === "boolean" && (!method || b.manual === (method !== "auto")),
      "Conflicting payment method",
    );
  const m = admin
    ? null
    : await choose(
        db,
        env,
        q.amount,
        q.currency,
        b.merchant_id,
        method ? method !== "auto" : b.manual === true,
        method,
      );
  const id = randomHex(10),
    created = now();
  const description = q.product === "api" ? str(b.description ?? "Payment", 100) : q.product;
  const inserted = await db
    .prepare(`INSERT INTO pay_orders(id,owner,client_order,idem,fingerprint,mode,merchant,provider,product,description,
 quantity,unit,discount,amount,currency,created,expires,candidate,reviewer,reason,next_check)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`)
    .bind(
      id,
      owner,
      external,
      idem,
      fingerprint,
      env.PAY_MODE!,
      m?.id ?? null,
      m?.provider ?? "grant",
      q.product,
      description,
      q.quantity,
      q.unit,
      q.discount,
      q.amount,
      q.currency,
      created,
      created + 600,
      crypto.randomUUID(),
      admin ?? null,
      reason,
      created + 60,
    )
    .first();
  if (!inserted) {
    const raced = await lookup();
    ensure(raced, "An unresolved payment exists. Open payment history", 409);
    return replay(raced);
  }
  const o = await find(db, id);
  if (!m) {
    await db.batch([
      audit(db, admin!, "assign", id, reason!),
      db
        .prepare(
          "UPDATE pay_orders SET state='paid',bank_ref=?,paid=unixepoch() WHERE id=? AND state='created'",
        )
        .bind("grant:" + id, id),
    ]);
    await fulfill(db, id, env);
    return find(db, id);
  }
  try {
    const result = await tracked(db, m, "create", () => provider(env, m).create(o));
    await db
      .prepare(`UPDATE pay_orders SET state='pending',tx=?,image=?,href=?,payload=?,expires=?,next_check=unixepoch()+15
 WHERE id=? AND state='created'`)
      .bind(
        result.tx,
        result.image ?? null,
        result.href ?? null,
        result.payload ?? null,
        created + result.seconds,
        id,
      )
      .run();
  } catch (error) {
    if (error instanceof Busy) {
      await db
        .prepare(
          "UPDATE pay_orders SET state='failed',reason='Capacity limit before submission' WHERE id=? AND state='created'",
        )
        .bind(id)
        .run();
      return find(db, id);
    }
    // The upstream side effect may already have occurred. Do not recreate it.
    await db
      .prepare(
        "UPDATE pay_orders SET state='requires_review',reason='Creation unconfirmed' WHERE id=? AND state='created'",
      )
      .bind(id)
      .run();
  }
  return find(db, id);
}
export async function fulfill(db: D1Database, id: string, env: PayEnv, retry = false) {
  if (env.PAY_MODE !== "live") return;
  // Repeat the deployment gate for deferred grants, including V1 rows in flight.
  if (!retry) {
    const row = await db
      .prepare(
        "SELECT o.provider,m.id,m.enabled FROM pay_orders o LEFT JOIN pay_merchants m ON o.merchant=m.id WHERE o.id=? AND o.state='paid' AND o.fulfillment='not_fulfilled'",
      )
      .bind(id)
      .first<Merchant>();
    if (!row) return;
    if (!["grant", "manual", "link"].includes(row.provider) && !mayRelease(env, row)) {
      await db
        .prepare(
          "UPDATE pay_orders SET fulfillment='requires_review' WHERE id=? AND state='paid' AND fulfillment='not_fulfilled'",
        )
        .bind(id)
        .run();
      return;
    }
  }
  try {
    await db
      .prepare(`UPDATE pay_orders SET fulfillment='processing' WHERE id=? AND state='paid' AND mode='live'
 AND (fulfillment='not_fulfilled' OR (?=1 AND fulfillment='requires_review'))`)
      .bind(id, Number(retry))
      .run();
  } catch {
    await db
      .prepare(`UPDATE pay_orders SET attempts=attempts+1,next_check=unixepoch()+300,
 fulfillment=CASE WHEN attempts>=2 THEN 'requires_review' ELSE fulfillment END
 WHERE id=? AND state='paid' AND fulfillment!='fulfilled'`)
      .bind(id)
      .run();
  }
}
export async function refresh(db: D1Database, env: PayEnv, o: Order) {
  if (o.mode !== env.PAY_MODE || o.state === "paid" || o.provider === "grant") return o;
  if (o.state === "pending" && o.expires <= now()) {
    await db
      .prepare(
        "UPDATE pay_orders SET state='expired',image=NULL,payload=NULL,href=NULL WHERE id=? AND state='pending'",
      )
      .bind(o.id)
      .run();
    o = await find(db, o.id);
  }
  if (
    !["aba", "khpay"].includes(o.provider) ||
    o.state === "created" ||
    o.state === "failed" ||
    o.next_check > now() ||
    o.checks >= 24 ||
    o.created < now() - 86400 ||
    (!o.tx && o.provider === "khpay")
  )
    return o;
  const m = await db
    .prepare("SELECT * FROM pay_merchants WHERE id=?")
    .bind(o.merchant)
    .first<Merchant>();
  if (!m || m.retry_at > now() || !capabilities(env, m).configured) {
    await db
      .prepare("UPDATE pay_orders SET next_check=? WHERE id=? AND state!='paid'")
      .bind(Math.max(now() + 60, m?.retry_at ?? 0), o.id)
      .run();
    return o;
  }
  const claim = await db
    .prepare(`UPDATE pay_orders SET checks=checks+1,next_check=unixepoch()+?
 WHERE id=? AND checks=? AND next_check<=unixepoch() AND state!='paid' RETURNING id`)
    .bind(Math.min(3600, delay(o.checks)), o.id, o.checks)
    .first();
  if (!claim) return find(db, o.id);
  const status = await tracked(db, m, "check", () => provider(env, m).check(o));
  if (status === "paid") {
    // Verify via the credential bound to the immutable merchant and transaction.
    const ref = (o.tx || o.id).toUpperCase();
    const changed = await db
      .prepare(`UPDATE pay_orders SET state='paid',bank_ref=?,paid=unixepoch(),tx=coalesce(tx,id),
 fulfillment=CASE WHEN mode='sandbox' THEN 'not_fulfilled' WHEN ?=0 OR expires<=unixepoch() OR state!='pending' THEN 'requires_review' ELSE 'not_fulfilled' END,
 image=NULL,payload=NULL,href=NULL,next_check=0 WHERE id=? AND state!='paid' RETURNING id`)
      .bind(ref, Number(mayRelease(env, m)), o.id)
      .first();
    if (changed && o.mode === "live") await fulfill(db, o.id, env);
  } else if (status !== "pending") {
    await db
      .prepare(
        `UPDATE pay_orders SET state=?,image=NULL,payload=NULL,href=NULL WHERE id=? AND state='pending'`,
      )
      .bind(status, o.id)
      .run();
  }
  return find(db, o.id);
}
export async function review(
  db: D1Database,
  env: PayEnv,
  o: Order,
  actor: string,
  action: string,
  b: Body,
) {
  ensure(o.mode === env.PAY_MODE, "Wrong environment", 409);
  const reason = str(b.reason, 250);
  if (action === "retry") {
    ensure(
      o.state === "paid" &&
        o.mode === "live" &&
        o.fulfillment !== "fulfilled" &&
        b.confirm === true,
      "Verify payment and entitlement first",
      409,
    );
    await audit(db, actor, "retry", o.id, reason).run();
    await fulfill(db, o.id, env, true);
    return find(db, o.id);
  }
  const approve = action === "approve";
  ensure(
    o.state === "requires_review" && (!approve || ["manual", "link"].includes(o.provider)),
    "Cannot manually settle this order",
    409,
  );
  const ref = approve ? str(b.reference, 80, /^[A-Za-z0-9_-]{6,80}$/).toUpperCase() : null;
  if (approve)
    ensure(
      b.confirm === true &&
        b.amount_minor === o.amount &&
        b.currency === o.currency &&
        b.merchant_id === o.merchant,
      "Check the merchant, bank reference, amount and currency",
      409,
    );
  const [changed] = await db.batch([
    db
      .prepare(`UPDATE pay_orders SET state=?,reviewer=?,reason=?,bank_ref=?,paid=CASE WHEN ?=1 THEN unixepoch() END,
 image=NULL,payload=NULL,href=NULL WHERE id=? AND state='requires_review'
 AND (?=0 OR EXISTS(SELECT 1 FROM pay_manual_receipts WHERE order_id=pay_orders.id))
 AND NOT EXISTS(SELECT 1 FROM pay_orders WHERE bank_ref=? OR upper(tx)=? OR upper(id)=?)
 AND NOT EXISTS(SELECT 1 FROM portal_khpay WHERE upper(transaction_id)=?)
 AND NOT EXISTS(SELECT 1 FROM reseller_orders WHERE upper(transaction_id)=?) RETURNING id`)
      .bind(
        approve ? "paid" : "failed",
        actor,
        reason,
        ref,
        Number(approve),
        o.id,
        Number(approve),
        ref,
        ref,
        ref,
        ref,
        ref,
      ),
    audit(db, actor, action + " attempt", o.id, reason),
  ]);
  ensure(
    changed.results.length,
    "Already reviewed, missing evidence or duplicate bank reference",
    409,
  );
  if (approve && o.mode === "live") await fulfill(db, o.id, env);
  return find(db, o.id);
}
