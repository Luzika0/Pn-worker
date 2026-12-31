import { randomHex } from "../portal/crypto";
import { type PayEnv, type Order, limited, ensure, str, now, audit } from "./core";

export async function upload(db: D1Database, env: PayEnv, o: Order, r: Request) {
  const store = env.PAY_RECEIPTS;
  ensure(
    store &&
      o.mode === env.PAY_MODE &&
      ["manual", "link"].includes(o.provider) &&
      ["pending", "expired", "cancelled"].includes(o.state) &&
      o.expires > now() - 86400,
    "Receipt upload unavailable",
    409,
  );
  const ref = r.headers.get("X-Bank-Reference") || "";
  if (ref) str(ref, 80, /^[A-Za-z0-9_-]+$/);
  const mime = r.headers.get("Content-Type"),
    data = await limited(r, 3 * 1024 * 1024);
  const view = new DataView(data.buffer);
  ensure(
    data.length >= 32 &&
      ((mime === "image/png" &&
        view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a &&
        view.getUint32(12) === 0x49484452 &&
        view.getUint32(16) > 0 &&
        view.getUint32(20) > 0 &&
        view.getUint32(16) * view.getUint32(20) <= 24000000 &&
        view.getUint32(data.length - 8) === 0x49454e44) ||
        (mime === "image/jpeg" &&
          view.getUint16(0) === 0xffd8 &&
          data[2] === 255 &&
          view.getUint16(data.length - 2) === 0xffd9)),
    "Choose a JPEG or PNG screenshot up to 3 MiB",
    415,
  );
  const key = "receipts/" + randomHex();
  await store.put(key, data, { httpMetadata: { contentType: mime } });
  const [insert] = await db.batch([
    db
      .prepare(`INSERT INTO pay_manual_receipts(order_id,object_key,mime,reference,created)
 SELECT id,?,?,?,unixepoch() FROM pay_orders WHERE id=? AND state IN ('pending','expired','cancelled')
 ON CONFLICT DO NOTHING RETURNING order_id`)
      .bind(key, mime, ref, o.id),
    db
      .prepare(`UPDATE pay_orders SET state='requires_review',image=NULL,href=NULL
 WHERE id=? AND EXISTS(SELECT 1 FROM pay_manual_receipts WHERE object_key=?)`)
      .bind(o.id, key),
  ]);
  if (!insert.results.length) {
    await store.delete(key);
    ensure(false, "Receipt already submitted", 409);
  }
  return { status: "requires_review" };
}
export async function evidence(db: D1Database, env: PayEnv, id: string, admin: string) {
  const row = await db
    .prepare(
      "SELECT object_key,mime FROM pay_manual_receipts WHERE order_id=? AND deleted IS NULL AND created>unixepoch()-2592000",
    )
    .bind(id)
    .first<{ object_key: string; mime: string }>();
  const file = row && (await env.PAY_RECEIPTS?.get(row.object_key));
  ensure(file && row, "Receipt unavailable", 404);
  await audit(db, admin, "view evidence", id).run();
  return new Response(file.body, {
    headers: {
      "Content-Type": row.mime,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
export async function cleanup(db: D1Database, env: PayEnv) {
  if (!env.PAY_RECEIPTS) return;
  const rows = await db
    .prepare(
      "SELECT object_key FROM pay_manual_receipts WHERE created<=unixepoch()-2592000 AND deleted IS NULL LIMIT 100",
    )
    .all<{ object_key: string }>();
  if (rows.results.length) {
    await env.PAY_RECEIPTS.delete(rows.results.map((r) => r.object_key));
    await db.batch(
      rows.results.map((r) =>
        db
          .prepare("UPDATE pay_manual_receipts SET deleted=unixepoch() WHERE object_key=?")
          .bind(r.object_key),
      ),
    );
  }
}
