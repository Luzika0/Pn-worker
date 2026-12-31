import { randomHex } from "../portal/crypto";
import { type Body, type Merchant, type PayEnv, ensure, str, num, flag, audit, now } from "./core";
import { capabilities, provider, merchantLink, manualImage, tracked } from "./providers";
import { manageKey, manageHook, ping } from "./developer";
import { create, present, review, find } from "./orders";
import { evidence } from "./evidence";

async function save(db: D1Database, actor: string, b: Body, id?: string) {
  const old = id
    ? await db.prepare("SELECT * FROM pay_merchants WHERE id=?").bind(id).first<Merchant>()
    : null;
  if (id) ensure(old, "Unknown merchant", 404);
  ensure(
    !("api_key" in b || "secret" in b || "password" in b),
    "Use Cloudflare Secrets for credentials",
  );
  const key = old?.id ?? randomHex(10),
    name = str(b.name ?? old?.name, 60);
  const kind = old?.provider ?? str(b.provider, 10, /^(aba|khpay|manual|link)$/);
  // Provider identity and payment target are immutable even while orders are open.
  const account = old?.account ?? (kind === "aba" ? str(b.account, 30, /^[\w.-]+$/) : "");
  const link = old?.link ?? (kind === "link" || b.link ? merchantLink(str(b.link, 250)) : "");
  const qr = old?.qr ?? (kind === "manual" ? str(b.qr, 1000) : "");
  if (qr) manualImage(qr);
  const currencies = str(
    b.currencies ?? old?.currencies ?? "USD",
    7,
    kind === "aba" ? /^(USD|KHR|USD,KHR)$/ : /^USD$/,
  );
  const lo = num(b.min_minor ?? old?.min_minor ?? 1),
    hi = num(b.max_minor ?? old?.max_minor ?? 100000000, lo);
  const priority = num(b.priority ?? old?.priority ?? 10, 0, 1000);
  const enabled = b.enabled === undefined ? (old?.enabled ?? 1) : flag(b.enabled);
  const pref = b.preferred === undefined ? (old?.preferred ?? 0) : flag(b.preferred);
  const statements = [];
  if (pref) statements.push(db.prepare("UPDATE pay_merchants SET preferred=0 WHERE preferred=1"));
  statements.push(
    db
      .prepare(`INSERT INTO pay_merchants(id,name,provider,account,link,qr,currencies,enabled,priority,preferred,min_minor,max_minor)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,currencies=excluded.currencies,enabled=excluded.enabled,
 priority=excluded.priority,preferred=excluded.preferred,min_minor=excluded.min_minor,max_minor=excluded.max_minor`)
      .bind(key, name, kind, account, link, qr, currencies, enabled, priority, pref, lo, hi),
    audit(
      db,
      actor,
      "configure merchant",
      key,
      JSON.stringify({ name, kind, currencies, lo, hi, priority, enabled, pref }),
    ),
  );
  await db.batch(statements);
  return { id: key };
}
async function metrics(db: D1Database, env: PayEnv) {
  const [sales, merchants, samples, backlog] = await db.batch<Record<string, number>>([
    db
      .prepare(`WITH sales AS (SELECT *,date(paid,'unixepoch','+7 hours') day FROM pay_orders WHERE state='paid' AND mode=? AND provider!='grant')
 SELECT currency,count(*) payments,sum(amount) total,sum(amount)/count(*) average_minor,
 sum(CASE WHEN day=date('now','+7 hours') THEN amount ELSE 0 END) today,
 sum(CASE WHEN day>=date('now','+7 hours','-6 days','weekday 1') THEN amount ELSE 0 END) week,
 sum(CASE WHEN day>=date('now','+7 hours','start of month') THEN amount ELSE 0 END) month,
 sum(CASE WHEN product='reseller' THEN amount ELSE 0 END) reseller,
 sum(CASE WHEN product NOT IN ('reseller','api') THEN amount ELSE 0 END) customers,
 sum(CASE WHEN product IN ('ips','reseller') THEN quantity ELSE 0 END) slots FROM sales GROUP BY currency`)
      .bind(env.PAY_MODE!),
    db
      .prepare(`SELECT merchant,currency,sum(state='paid') successful,sum(state='failed') failed,
 sum(CASE WHEN date(paid,'unixepoch','+7 hours')=date('now','+7 hours') THEN amount ELSE 0 END) today,
 sum(CASE WHEN date(paid,'unixepoch','+7 hours')>=date('now','+7 hours','start of month') THEN amount ELSE 0 END) month
 FROM pay_orders WHERE mode=? AND provider!='grant' GROUP BY merchant,currency`)
      .bind(env.PAY_MODE!),
    db.prepare(`WITH ranked AS (SELECT operation,ok,elapsed,row_number() OVER(PARTITION BY operation ORDER BY elapsed) n,
 count(*) OVER(PARTITION BY operation) total FROM pay_samples WHERE at>=unixepoch()-86400)
 SELECT operation,count(*) requests,sum(ok) succeeded,min(CASE WHEN n*100>=total*50 THEN elapsed END) p50_ms,
 min(CASE WHEN n*100>=total*95 THEN elapsed END) p95_ms,min(CASE WHEN n*100>=total*99 THEN elapsed END) p99_ms
 FROM ranked GROUP BY operation`),
    db
      .prepare(
        "SELECT sum(state='paid' AND fulfillment!='fulfilled') pending,sum(state='requires_review') review FROM pay_orders WHERE mode=?",
      )
      .bind(env.PAY_MODE!),
  ]);
  return {
    mode: env.PAY_MODE,
    sales: sales.results,
    merchants: merchants.results,
    last24h: samples.results,
    backlog: backlog.results[0],
    worker_cpu_ms: null,
    container_requests: 0,
    container_ms: 0,
    container_fallback_percent: 0,
  };
}
export async function admin(
  db: D1Database,
  env: PayEnv,
  actor: string,
  path: string,
  r: Request,
  b: Body,
) {
  const get = r.method === "GET",
    post = r.method === "POST";
  if (get && path === "metrics") return metrics(db, env);
  if (get && path === "merchants") {
    const rows = await db
      .prepare("SELECT * FROM pay_merchants ORDER BY preferred DESC,priority")
      .all<Merchant>();
    return rows.results.map((m) => ({ ...m, ...capabilities(env, m) }));
  }
  if (post && path === "merchants") return save(db, actor, b);
  const m = path.match(/^merchants\/([a-f0-9]{20})(\/test)?$/);
  if (m && r.method === "PATCH" && !m[2]) return save(db, actor, b, m[1]);
  if (m && post && m[2]) {
    const row = await db
      .prepare("SELECT * FROM pay_merchants WHERE id=?")
      .bind(m[1])
      .first<Merchant>();
    ensure(
      row && row.enabled && row.retry_at <= now() && capabilities(env, row).configured,
      "Disabled, rate limited or missing credentials",
      409,
    );
    await audit(db, actor, "probe", row.id).run();
    return { status: await tracked(db, row, "test", () => provider(env, row).test()) };
  }
  if (post && path === "assign") {
    const o = await create(
      db,
      env,
      str(b.owner, 32, /^\d+$/),
      b,
      "grant:" + str(r.headers.get("Idempotency-Key"), 80),
      actor,
    );
    return present(o);
  }
  const order = path.match(/^orders\/([a-f0-9]{20})\/(approve|reject|retry|receipt)$/);
  if (order && get && order[2] === "receipt") return evidence(db, env, order[1], actor);
  if (order && post && order[2] !== "receipt")
    return present(await review(db, env, await find(db, order[1]), actor, order[2], b));
  if (get && path === "settings") {
    const [prices, keys, hooks, deliveries, audits] = await db.batch([
      db.prepare("SELECT * FROM pay_pricing_rules ORDER BY rowid DESC LIMIT 100"),
      db.prepare("SELECT id,name,scopes,created,revoked FROM pay_api_keys"),
      db.prepare("SELECT id,url,enabled FROM pay_webhooks"),
      db.prepare(
        "SELECT d.*,e.kind FROM pay_webhook_deliveries d JOIN pay_events e ON e.id=d.event ORDER BY d.rowid DESC LIMIT 60",
      ),
      db.prepare("SELECT * FROM pay_audit_logs ORDER BY seq DESC LIMIT 50"),
    ]);
    return {
      prices: prices.results,
      keys: keys.results,
      hooks: hooks.results,
      deliveries: deliveries.results,
      audits: audits.results,
    };
  }
  if (post && path === "pricing") {
    const id = randomHex(10);
    const stmt = b.disable
      ? db.prepare("UPDATE pay_pricing_rules SET enabled=0 WHERE id=?").bind(str(b.disable))
      : db
          .prepare("INSERT INTO pay_pricing_rules VALUES(?,?,?,?,?,?,?,1)")
          .bind(
            id,
            str(b.product, 10, /^(ips|reseller)$/),
            b.owner ? str(b.owner, 32, /^\d+$/) : "",
            num(b.threshold, 1, 10000),
            b.unit ? num(b.unit, 1, 100000) : null,
            num(b.discount, 0, 99999),
            num(b.until_at ?? 0, 0, 9999999999),
          );
    await db.batch([stmt, audit(db, actor, "pricing", b.disable ? str(b.disable) : id)]);
    return { ok: true };
  }
  if (post && path === "keys") return manageKey(db, actor, b);
  if (post && path === "webhooks") return manageHook(db, env, actor, b);
  if (post && path === "webhooks/test") return ping(db, actor, str(b.hook));
  if (post && path === "webhooks/retry") {
    const event = str(b.event),
      hook = str(b.hook);
    const [row] = await db.batch([
      db
        .prepare(`UPDATE pay_webhook_deliveries SET tries=0,due=0 WHERE event=? AND hook=?
 AND delivered IS NULL AND due<=unixepoch() AND tries>=6 RETURNING event`)
        .bind(event, hook),
      audit(db, actor, "retry hook", hook, event),
    ]);
    ensure(row.results.length, "Delivery pending or completed", 409);
    return { queued: event };
  }
  ensure(false, "Unknown payment operation", 404);
}
