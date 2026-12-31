// The Worker runs locally with isolated Miniflare D1/R2 and no network or relay.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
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
  for (const file of [
    "schema.sql",
    "upgrade-pncam-pay.sql",
    "upgrade-pncam-pay.sql",
    "upgrade-pncam-pay-v2.sql",
    "upgrade-pncam-pay-v2.sql",
  ]) {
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
  // Local aggregate only. Includes Miniflare's D1 and R2 emulation in the same workerd.
  const hz = process.platform === "linux" ? Number(execFileSync("getconf", ["CLK_TCK"])) : 0;
  function workerdTime() {
    if (!hz) return null;
    const procs = [];
    for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
      try {
        const row = readFileSync("/proc/" + pid + "/stat", "utf8");
        if (!row.includes("(workerd)")) continue;
        const s = row.slice(row.lastIndexOf(")") + 2).split(" ");
        if (Number(s[1]) === process.pid) procs.push(Number(s[11]) + Number(s[12]));
      } catch {
        /* An unrelated process exited. */
      }
    }
    return procs.length === 1 ? (procs[0] * 1000) / hz : null;
  }
  const startingCPU = workerdTime();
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
  const link = await staff("merchants", {
    provider: "link",
    name: "Test only",
    link: "https://link.payway.com.kh/fixture",
  });
  await staff("merchants/" + link.id + "/test", {
    kind: "observation",
    reachable: true,
    amount_entry: true,
    currency: "USD",
  });
  assert((await send("42", "pay/methods")).includes("link"));
  assert.equal(
    (await staff("merchants")).find((x) => x.id === link.id).checks.verification,
    "Manual only",
  );
  const q = await send("42", "pay/quote", { product: "1m" });
  const o = await send("42", "pay/checkout", {
    product: "1m",
    expected_minor: q.amount,
    method: "manual",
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
  await staff(p + "/approve", { ...b, merchant_id: link.id }, 409);
  assert.equal((await staff(p + "/approve", b)).fulfillment, "fulfilled");
  await staff(p + "/approve", b, 409);
  const grant = { owner: "42", product: "ips", quantity: 2, reason: "Local concurrency test" };
  await Promise.all([staff("assign", grant), staff("assign", grant)]);
  assert.equal(await db.prepare("SELECT ip_limit FROM vpn_access").first("ip_limit"), 5);
  assert.equal((await staff("metrics")).sales[0].total, 149);
  for (let i = 0; i < 24; i++) await send("43", "pay/quote", { product: "1m" });
  await send("43", "pay/quote", { product: "1m" });
  await send("43", "pay/quote", { product: "1m" }, 429);
  const finalCPU = workerdTime();
  console.log({
    requests,
    localWorkerdCpuMs: startingCPU === null || finalCPU === null ? null : finalCPU - startingCPU,
    localOnly: true,
    stats: (await staff("metrics")).last24h,
  });
  // ABBA order reduces bias from a warming local emulator. No real customer traffic.
  const bundled = await build({
    entryPoints: ["src/network/ledger.ts"],
    format: "esm",
    platform: "node",
    bundle: true,
    write: false,
  });
  const { Ledger } = await import(
    "data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].contents).toString("base64")
  );
  const uuid = await db
    .prepare("SELECT uuid FROM portal_managed WHERE telegram_sub='42'")
    .first("uuid");
  const timings = [[], []];
  let index = 0;
  const transfer = async (condition) => {
    const ledger = new Ledger(db, uuid, "192.0.2.20", "sim-" + ++index);
    const start = performance.now();
    const lease = await ledger.issue();
    if (condition >= 0) timings[condition].push(performance.now() - start);
    await ledger.release(lease, { uploadedBytes: 10, downloadedBytes: 20 });
  };
  for (let i = 0; i < 4; i++) await transfer(-1);
  for (const condition of [0, 1, 1, 0]) {
    for (let i = 0; i < 15; i++) {
      await Promise.all([
        transfer(condition),
        condition ? send("42", i % 2 === 0 ? "pay/methods" : "pay/transactions") : null,
      ]);
    }
  }
  assert.equal(
    await db.prepare("SELECT count(*) n FROM vpn_leases WHERE spent IS NULL").first("n"),
    0,
  );
  assert.equal(
    await db.prepare("SELECT used FROM vpn_meter WHERE uuid=?").bind(uuid).first("used"),
    index * 30,
  );
  console.log(
    timings.map((list, k) => {
      list.sort((a, b) => a - b);
      return {
        concurrentPaymentReads: !!k,
        admissions: list.length,
        errors: 0,
        p50_ms: list[14].toFixed(2),
        p95_ms: list[28].toFixed(2),
      };
    }),
  );
} finally {
  await mf.dispose();
}
