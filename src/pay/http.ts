import {
  type PayEnv,
  type Merchant,
  type Order,
  type Body,
  ensure,
  measure,
  reply,
  str,
} from "./core";
import { sha256 } from "../portal/crypto";
import { HttpError } from "../portal/accounts";
import { sweep } from "../portal/reconciliation";
import { keyAuth, ping, deliver } from "./developer";
import { methods, create, quote, find, refresh, present, fulfill } from "./orders";
import { admin } from "./admin";
import { cleanup, upload } from "./evidence";
import { provider } from "./providers";
import { payPage } from "./page";

export function enabled(env: PayEnv) {
  return env.PAY_MODE === "sandbox" || (env.PAY_MODE === "live" && env.GATEWAY_MODE === "managed");
}
type Auth = {
  session: (admin: boolean) => Promise<string>;
  read: () => Promise<Body>;
  rate: (key: string, max: number, window: number) => Promise<void>;
};
async function route(db: D1Database, env: PayEnv, r: Request, auth: Auth) {
  const url = new URL(r.url),
    p = url.pathname,
    post = r.method === "POST",
    get = r.method === "GET";
  ensure(enabled(env), "Payments unavailable", 404);
  const staff = p.startsWith("/api/portal/admin/pay/"),
    api = p.startsWith("/api/pay/v1/");
  const path = p.slice(
    (staff ? "/api/portal/admin/pay/" : api ? "/api/pay/v1/" : "/api/portal/pay/").length,
  );
  if (get && (p === "/pay" || p === "/admin/pay"))
    return payPage(p === "/admin/pay", env.PAY_MODE!);
  const callback = path.match(/^callback\/(aba|khpay)$/);
  if (api || callback)
    await auth.rate(
      "pay:ip:" + (await sha256(r.headers.get("CF-Connecting-IP") || "unknown")),
      100,
      60,
    );
  if (callback && !staff && !api && post) {
    const kind = callback[1] as "aba" | "khpay";
    const id = await provider(env, { provider: kind } as Merchant)
      .hint(r)
      .catch((error) => {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, "Invalid callback");
      });
    if (id) {
      const o = await db
        .prepare("SELECT * FROM pay_orders WHERE id=? AND provider=? AND mode=? AND state!='paid'")
        .bind(id, kind, env.PAY_MODE!)
        .first<Order>();
      if (o) {
        await db
          .prepare("UPDATE pay_merchants SET callback_seen=unixepoch() WHERE id=?")
          .bind(o.merchant)
          .run();
        if (o.checks === 0) {
          await db
            .prepare("UPDATE pay_orders SET next_check=0 WHERE id=? AND checks=0")
            .bind(o.id)
            .run();
          o.next_check = 0;
        }
        await refresh(db, env, o);
      }
    }
    return reply({ received: true });
  }
  if (!get && !api)
    ensure(r.headers.get("Origin") === env.PORTAL_ORIGIN, "Invalid request origin", 403);
  const owner = api
    ? await keyAuth(
        db,
        r,
        get
          ? "read"
          : path === "webhooks/test"
            ? "test"
            : path.endsWith("/cancel")
              ? "cancel"
              : path.endsWith("/refresh")
                ? "read"
                : "create",
      )
    : await auth.session(staff);
  await auth.rate("pay:" + owner + (get ? ":read" : ":write"), get ? 90 : 25, 60);
  const order = path.match(/^(orders|payments)\/([a-f0-9]{20})(?:\/(cancel|refresh|receipt))?$/);
  if (get && path === "transactions") {
    const before = url.searchParams.get("before") || "9223372036854775807";
    ensure(/^\d{1,19}$/.test(before));
    const rows = await db
      .prepare(`SELECT o.rowid cursor,o.id,o.client_order,o.owner,o.product,o.provider,o.merchant,o.amount,o.currency,o.quantity,
 o.state,o.fulfillment,o.tx,o.created,o.expires,o.paid,o.completed,o.description,o.mode,o.reason,o.reviewer,o.bank_ref,
 a.previous,a.current,m.name merchant_name,r.reference,r.created evidence_at,r.deleted
 FROM pay_orders o LEFT JOIN pay_ip_allocations a ON o.id=a.order_id LEFT JOIN pay_manual_receipts r ON r.order_id=o.id
 LEFT JOIN pay_merchants m ON o.merchant=m.id WHERE o.mode=? AND o.rowid<? AND (?=1 OR o.owner=?)
 ORDER BY o.rowid DESC LIMIT 80`)
      .bind(env.PAY_MODE!, before, Number(staff), owner)
      .all<Record<string, unknown>>();
    return reply(
      staff ? rows.results : rows.results.map(({ reviewer, reason, bank_ref, ...row }) => row),
    );
  }
  if (staff) {
    const out = await admin(db, env, owner, path, r, get ? {} : await auth.read());
    return out instanceof Response ? out : reply(out);
  }
  if (api && path === "webhooks/test" && post)
    return reply(await ping(db, owner, str((await auth.read()).hook)));
  if (!api && get && path === "methods") return reply(await methods(db, env));
  if (!api && path === "quote" && post) return reply(await quote(db, owner, await auth.read()));
  if (post && path === (api ? "payments" : "checkout")) {
    const b = await auth.read();
    const idempotency = r.headers.get("Idempotency-Key") ?? (api ? str(b.order_id, 96) : "");
    const o = await create(db, env, owner, b, idempotency);
    return reply(present(o), o.state === "created" || o.state === "requires_review" ? 202 : 200);
  }
  if (order && order[1] === (api ? "payments" : "orders")) {
    const o = await find(db, order[2], owner);
    ensure(o.mode === env.PAY_MODE, "Unknown order", 404);
    if (get && !order[3]) return reply(present(o));
    if (post && order[3] === "refresh") return reply(present(await refresh(db, env, o)));
    if (post && order[3] === "receipt") return reply(await upload(db, env, o, r));
    if (post && order[3] === "cancel") {
      const row = await db
        .prepare(
          "UPDATE pay_orders SET state='cancelled',image=NULL,href=NULL,payload=NULL WHERE id=? AND owner=? AND state='pending' RETURNING id",
        )
        .bind(o.id, owner)
        .first();
      ensure(row, "Only pending orders can be cancelled", 409);
      return reply(present(await find(db, o.id)));
    }
  }
  throw new HttpError(404, "Payment operation unavailable");
}
export async function pay(db: D1Database, env: PayEnv, r: Request, auth: Auth) {
  const start = Date.now();
  let ok = false;
  try {
    const out = await route(db, env, r, auth);
    ok = out.ok;
    return out;
  } finally {
    if (enabled(env)) await measure(db, "http", start, ok);
  }
}
export async function reconcilePay(db: D1Database, env: PayEnv) {
  if (!enabled(env)) return;
  await db.batch([
    db.prepare(
      "UPDATE pay_orders SET state='expired',image=NULL,href=NULL,payload=NULL WHERE state='pending' AND expires<=unixepoch()",
    ),
    db.prepare(
      "UPDATE pay_orders SET state='requires_review',reason='Creation unconfirmed' WHERE state='created' AND created<unixepoch()-90",
    ),
    db.prepare("DELETE FROM pay_samples WHERE at<unixepoch()-172800"),
  ]);
  const due = await db
    .prepare(`SELECT id FROM pay_orders WHERE mode=? AND next_check<=unixepoch() AND (
 (state='paid' AND mode='live' AND fulfillment='not_fulfilled') OR
 (provider IN ('aba','khpay') AND (tx IS NOT NULL OR provider='aba') AND state IN ('pending','expired','cancelled','requires_review')
 AND checks<24 AND created>unixepoch()-86400)) ORDER BY state='paid' DESC,next_check LIMIT 12`)
    .bind(env.PAY_MODE!)
    .all<{ id: string }>();
  await Promise.all([
    cleanup(db, env),
    deliver(db, env),
    sweep(due.results, async ({ id }) => {
      const o = await find(db, id);
      if (o.state === "paid") await fulfill(db, id, env);
      else await refresh(db, env, o);
    }),
  ]);
}
