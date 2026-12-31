import { randomHex, sha256, base64 } from "../portal/crypto";
import { type PayEnv, type Body, sign, delay, ensure, str, text, now, audit, money } from "./core";

export async function keyAuth(db: D1Database, r: Request, scope: string) {
  const token = r.headers.get("Authorization")?.match(/^Bearer (pn_[a-f0-9]{64})$/)?.[1];
  ensure(token, "API key required", 401);
  const key = await db
    .prepare("SELECT id,scopes FROM pay_api_keys WHERE digest=? AND revoked IS NULL")
    .bind(await sha256(token))
    .first<{ id: string; scopes: string }>();
  ensure(key, "Invalid API key", 401);
  ensure(key.scopes.split(",").includes(scope), "Permission denied", 403);
  return "key:" + key.id;
}
export async function manageKey(db: D1Database, actor: string, b: Body) {
  const id = b.id ? str(b.id) : randomHex(10);
  const existing = await db
    .prepare("SELECT name,scopes FROM pay_api_keys WHERE id=? AND revoked IS NULL")
    .bind(id)
    .first<{ name: string; scopes: string }>();
  if (b.id) ensure(existing, "Unknown or revoked key", 404);
  if (existing && b.revoke === true) {
    await db.batch([
      db.prepare("UPDATE pay_api_keys SET revoked=unixepoch() WHERE id=?").bind(id),
      audit(db, actor, "revoke", id),
    ]);
    return { id, revoked: true };
  }
  const name = existing?.name ?? str(b.name, 50),
    scopes =
      existing?.scopes ??
      str(b.scopes, 60, /^(read|create|cancel|test)(,(read|create|cancel|test))*$/);
  const secret = "pn_" + randomHex(),
    digest = await sha256(secret);
  const [result] = await db.batch([
    existing
      ? db
          .prepare("UPDATE pay_api_keys SET digest=? WHERE id=? AND revoked IS NULL RETURNING id")
          .bind(digest, id)
      : db
          .prepare(
            "INSERT INTO pay_api_keys(id,name,digest,scopes,created) VALUES(?,?,?,?,unixepoch()) RETURNING id",
          )
          .bind(id, name, digest, scopes),
    audit(db, actor, existing ? "rotate key" : "create key", id, scopes),
  ]);
  ensure(result.results.length, "Key unavailable", 409);
  return { id, secret };
}
export function destination(env: PayEnv, raw: string) {
  ensure(
    (env.PAY_DESTINATIONS || "").split(",").includes(raw),
    "Destination must be approved in deployment settings",
  );
  const u = new URL(raw);
  ensure(
    u.href === raw &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(u.hostname) &&
      !/(^|\.)(local|internal|localhost|arpa|lan)$/.test(u.hostname) &&
      u.origin !== env.PORTAL_ORIGIN,
    "Invalid webhook destination",
  );
  return raw;
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function wrap(env: PayEnv, url: string, value: string, decrypt = false) {
  ensure(env.PAY_WRAP_KEY, "Set a signing secret encryption key", 503);
  const key = await crypto.subtle.importKey("raw", bytes(env.PAY_WRAP_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  const [nonce, data] = value.split(".");
  const iv = decrypt ? bytes(nonce) : crypto.getRandomValues(new Uint8Array(12));
  const alg = { name: "AES-GCM", iv, additionalData: text.encode(url) };
  if (decrypt) return new TextDecoder().decode(await crypto.subtle.decrypt(alg, key, bytes(data)));
  return (
    base64(iv) +
    "." +
    base64(new Uint8Array(await crypto.subtle.encrypt(alg, key, text.encode(value))))
  );
}
export async function manageHook(db: D1Database, env: PayEnv, actor: string, b: Body) {
  if (b.disable === true) {
    const id = str(b.id);
    await db.batch([
      db.prepare("UPDATE pay_webhooks SET enabled=0 WHERE id=?").bind(id),
      audit(db, actor, "disable hook", id),
    ]);
    return { id, disabled: true };
  }
  const url = destination(env, str(b.url, 300)),
    secret = "wh_" + randomHex();
  const [row] = await db.batch<{ id: string }>([
    db
      .prepare(`INSERT INTO pay_webhooks VALUES(?,?,?,1)
 ON CONFLICT(url) DO UPDATE SET sealed=excluded.sealed,enabled=1 RETURNING id`)
      .bind(randomHex(10), url, await wrap(env, url, secret)),
    audit(db, actor, "add or rotate hook", url),
  ]);
  return { id: row.results[0].id, secret };
}
export async function ping(db: D1Database, actor: string, hook: string) {
  const id = randomHex(16);
  const [, sent] = await db.batch([
    db.prepare("INSERT INTO pay_events(id,kind) VALUES(?,'test.ping')").bind(id),
    db
      .prepare(
        "INSERT INTO pay_webhook_deliveries(event,hook) SELECT ?,id FROM pay_webhooks WHERE id=? AND enabled=1 RETURNING hook",
      )
      .bind(id, hook),
    audit(db, actor, "test", hook),
  ]);
  ensure(sent.results.length, "Unknown hook", 404);
  return { queued: id };
}
export async function signature(secret: string, raw: string, t = now()) {
  return "t=" + t + ",v1=" + (await sign(secret, t + "." + raw));
}
// Receiver helper. remember() must reserve the event ID atomically with consumer work.
export async function verifyEvent(
  secret: string,
  header: string,
  raw: string,
  remember: (id: string) => Promise<boolean>,
) {
  const m = /^t=(\d{10}),v1=([a-f0-9]{64})$/.exec(header);
  if (!m || Math.abs(now() - Number(m[1])) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const sig = Uint8Array.from(m[2].match(/../g)!, (x) => parseInt(x, 16));
  if (!(await crypto.subtle.verify("HMAC", key, sig, text.encode(m[1] + "." + raw)))) return false;
  const id = JSON.parse(raw)?.id;
  return typeof id === "string" && /^[0-9a-f]{32}$/.test(id) && (await remember(id));
}
export async function deliver(db: D1Database, env: PayEnv) {
  const rows = await db
    .prepare(`SELECT d.event,d.hook,d.tries,h.url,h.sealed,e.kind,e.created,o.id,o.client_order,o.tx,o.amount,o.currency,o.merchant,o.mode
 FROM pay_webhook_deliveries d JOIN pay_webhooks h ON d.hook=h.id JOIN pay_events e ON d.event=e.id
 LEFT JOIN pay_orders o ON o.id=e.order_id WHERE d.delivered IS NULL AND d.tries<6 AND d.due<=unixepoch() AND h.enabled=1
 AND (o.mode=? OR e.kind='test.ping') ORDER BY d.due,d.rowid LIMIT 8`)
    .bind(env.PAY_MODE!)
    .all<{
      event: string;
      hook: string;
      tries: number;
      url: string;
      sealed: string;
      kind: string;
      created: number;
      id: string | null;
      client_order: string | null;
      tx: string;
      amount: number;
      currency: string;
      merchant: string;
      mode: string;
    }>();
  for (const x of rows.results) {
    const lock = await db
      .prepare(`UPDATE pay_webhook_deliveries SET due=unixepoch()+90,tries=tries+1
 WHERE event=? AND hook=? AND delivered IS NULL AND tries=? AND due<=unixepoch() RETURNING tries`)
      .bind(x.event, x.hook, x.tries)
      .first();
    if (!lock) continue;
    let status = 0,
      retry = null;
    try {
      const url = destination(env, x.url),
        secret = await wrap(env, url, x.sealed, true);
      const raw = JSON.stringify({
        id: x.event,
        event: x.kind,
        created: x.created,
        data: x.id
          ? {
              id: x.id,
              order_id: x.client_order ?? x.id,
              transaction_id: x.tx,
              amount: money(x.amount, x.currency),
              currency: x.currency,
              merchant_id: x.merchant,
              mode: x.mode,
            }
          : { test: true },
      });
      const res = await fetch(url, {
        method: "POST",
        redirect: "manual",
        headers: {
          "Content-Type": "application/json",
          "X-PNCAM-Signature": await signature(secret, raw),
        },
        body: raw,
        signal: AbortSignal.timeout(3500),
      });
      status = res.status;
      retry = res.headers.get("Retry-After");
      await res.body?.cancel();
    } catch {
      /* Never persist destination bodies or secret-bearing errors. */
    }
    await db
      .prepare(
        `UPDATE pay_webhook_deliveries SET status=?,due=?,delivered=? WHERE event=? AND hook=? AND tries=?`,
      )
      .bind(
        status,
        now() + delay(x.tries, retry),
        status >= 200 && status < 300 ? now() : null,
        x.event,
        x.hook,
        x.tries + 1,
      )
      .run();
  }
}
