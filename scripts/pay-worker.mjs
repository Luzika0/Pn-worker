// The Worker runs locally with isolated Miniflare D1/R2 and no network or relay.
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";

const folder = ".cloudflare/output/v1/workers/default/";
const cfg = JSON.parse(readFileSync(folder + "worker.config.json", "utf8"));
assert.equal(cfg.name, "pn-worker-pay-stage");
assert.equal(cfg.env.PORTAL_DB.name, "pn-pay-stage");
assert.equal(cfg.env.PAY_MODE.value, "sandbox");
assert(!cfg.exports.PnRelay.container);
const base = "https://stage.example.com";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        modules: true,
        scriptPath: folder + "bundle/index.js",
        compatibilityDate: cfg.compatibilityDate,
        d1Databases: ["PORTAL_DB"],
        r2Buckets: ["PAY_RECEIPTS"],
        bindings: { PORTAL_ORIGIN: base, PAY_MODE: "live", GATEWAY_MODE: "managed" },
        outboundService: () => {
          throw Error("Unexpected outbound payment or Container call");
        },
      },
    ],
  }),
);
try {
  const db = await mf.getD1Database("PORTAL_DB"),
    parser = new DatabaseSync(":memory:");
  for (const file of ["schema.sql", "upgrade-pncam-pay.sql", "upgrade-pncam-pay.sql"]) {
    let sql = readFileSync(file, "utf8").trim();
    const batch = [];
    while (sql) {
      const stmt = parser.prepare(sql);
      const source = stmt.sourceSQL;
      stmt.run();
      batch.push(db.prepare(source));
      sql = sql.slice(source.length).trim();
    }
    for (let i = 0; i < batch.length; i += 30) await db.batch(batch.slice(i, i + 30));
  }
  parser.close();
  await db
    .prepare(
      "INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES('42','Test',1),('43','Other',1)",
    )
    .run();
  const tokens = {};
  for (const [role, subject] of [
    ["admin", "administrator"],
    ["user", "42"],
    ["user", "43"],
  ]) {
    const token = randomBytes(32).toString("hex");
    tokens[subject] = (role === "admin" ? "__Host-pn_admin" : "__Host-pn_session") + "=" + token;
    await db
      .prepare("INSERT INTO portal_sessions VALUES(?,?,?,unixepoch()+3600)")
      .bind(createHash("sha256").update(token).digest("hex"), role, subject)
      .run();
  }
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  let requests = 0;
  async function send(subject, path, b, status = 200, origin = base, idem = "example-1") {
    const res = await mf.dispatchFetch(base + "/api/portal/" + path, {
      method: b === undefined ? "GET" : "POST",
      headers: {
        Cookie: tokens[subject] || "",
        Origin: origin,
        "Content-Type": b === png ? "image/png" : "application/json",
        "Idempotency-Key": idem,
      },
      body: b === png ? png : JSON.stringify(b),
    });
    requests++;
    if (res.status !== status)
      assert.fail(path + " " + res.status + " expected " + status + " " + (await res.text()));
    if (res.headers.get("content-type") === "image/png")
      return Buffer.from(await res.arrayBuffer());
    return res.json();
  }
  const staff = (path, b, status) => send("administrator", "admin/pay/" + path, b, status);
  await send("42", "admin/pay/metrics", undefined, 401);
  await send("unknown", "pay/transactions", undefined, 401);
  await send("42", "pay/quote", { product: "1m" }, 403, "https://other.example.org");
  const m = await staff("merchants", {
    provider: "manual",
    name: "Local test",
    qr: "0002010102121234567890",
  });
  const q = await send("42", "pay/quote", { product: "1m" });
  const o = await send("42", "pay/checkout", {
    product: "1m",
    expected_minor: q.amount,
    manual: true,
  });
  assert.equal(o.status, "pending");
  const p = "orders/" + o.id;
  await send("43", "pay/" + p, undefined, 404);
  await send("42", "pay/" + p + "/receipt", png);
  assert.deepEqual(await staff(p + "/receipt"), png);
  const b = {
    reference: "MANUAL001",
    reason: "Simulated bank record",
    amount_minor: 149,
    currency: "USD",
    merchant_id: m.id,
    confirm: true,
  };
  assert.equal((await staff(p + "/approve", b)).fulfillment, "fulfilled");
  await staff(p + "/approve", b, 409);
  const grant = { owner: "42", product: "ips", quantity: 2, reason: "Local concurrency test" };
  await Promise.all([staff("assign", grant), staff("assign", grant)]);
  assert.equal(await db.prepare("SELECT ip_limit FROM vpn_access").first("ip_limit"), 5);
  assert.equal((await staff("metrics")).sales[0].total, 149);
  for (let i = 0; i < 24; i++) await send("43", "pay/quote", { product: "1m" });
  await send("43", "pay/quote", { product: "1m" });
  await send("43", "pay/quote", { product: "1m" }, 429);
  console.log({ requests, localOnly: true, stats: (await staff("metrics")).last24h });
} finally {
  await mf.dispose();
}
