import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: `export * from "./src/pay/http";export * from "./src/pay/providers";export * from "./src/pay/developer";export * from "./src/pay/orders";export * from "./src/pay/evidence";`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const pay = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const base = "https://staging.example.org",
  hook = "https://hooks.example.org/pn";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const originFetch = globalThis.fetch;
function setup(t) {
  const sql = new DatabaseSync(":memory:"),
    files = new Map(),
    calls = [];
  t.after(() => {
    globalThis.fetch = originFetch;
    sql.close();
  });
  for (const file of [
    "schema.sql",
    "upgrade-pncam-pay.sql",
    "upgrade-pncam-pay.sql",
    "upgrade-pncam-pay-v2.sql",
    "upgrade-pncam-pay-v2.sql",
  ])
    sql.exec(readFileSync(file, "utf8"));
  sql.exec(`INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES('42','customer',1),('43','other',1);
 INSERT INTO portal_resellers VALUES('42',1,1);INSERT INTO reseller_price_overrides VALUES('42',22,'a',1);`);
  const one = (s, ...v) => sql.prepare(s).get(...v);
  const db = {
    prepare(s) {
      const statement = sql.prepare(s);
      let v = [];
      return {
        bind(...x) {
          v = x;
          return this;
        },
        async first() {
          return statement.get(...v) ?? null;
        },
        async all() {
          return { results: statement.all(...v) };
        },
        async run() {
          return statement.run(...v);
        },
      };
    },
    async batch(stmts) {
      sql.exec("SAVEPOINT d1");
      try {
        const rows = [];
        for (const s of stmts) rows.push(await s.all());
        sql.exec("RELEASE d1");
        return rows;
      } catch (e) {
        sql.exec("ROLLBACK TO d1;RELEASE d1");
        throw e;
      }
    },
  };
  const env = {
    PORTAL_ORIGIN: base,
    GATEWAY_MODE: "managed",
    PAY_MODE: "live",
    PAY_AUTO_FULFILL: "true",
    PAY_ABA_KEYS: JSON.stringify({ live: { shop: "fixture" }, sandbox: { shop: "fixture" } }),
    PAY_DESTINATIONS: hook,
    PAY_WRAP_KEY: Buffer.alloc(32, 5).toString("base64"),
    PAY_RECEIPTS: {
      async put(k, b) {
        files.set(k, b);
      },
      async delete(keys) {
        for (const k of [keys].flat()) files.delete(k);
      },
      async get(k) {
        return files.has(k) ? { body: files.get(k) } : null;
      },
    },
  };
  const sim = { status: 200, paid: true, change: {}, hookStatus: 200 };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url === hook) return new Response(null, { status: sim.hookStatus });
    assert.match(
      url,
      /^https:\/\/checkout(-sandbox)?\.payway\.com\.kh\/api\/payment-gateway\/v1\/payments\//,
    );
    const b = JSON.parse(opts.body);
    if (sim.status !== 200)
      return new Response(null, { status: sim.status, headers: { "Retry-After": "550" } });
    if (url.endsWith("generate-qr"))
      return Response.json({
        status: { code: "0" },
        amount: b.amount,
        currency: b.currency,
        qrString: "0002010102121234567890",
        qrImage: "data:image/png;base64," + png.toString("base64"),
        ...sim.qr,
      });
    const order = one("SELECT * FROM pay_orders WHERE id=?", b.tran_id);
    if (!order) return Response.json({ status: { code: 6, tran_id: b.tran_id } });
    const amount = (order.amount / 100).toFixed(2);
    return Response.json({
      status: { code: "00", tran_id: b.tran_id },
      data: {
        payment_status_code: sim.paid ? 0 : 2,
        payment_status: sim.paid ? "APPROVED" : "PENDING",
        payment_currency: "USD",
        total_amount: amount,
        payment_amount: amount,
        refund_amount: 0,
        merchant_id: "shop",
        ...sim.change,
      },
    });
  };
  const send = async (path, b, id = "attempt-1", user = "42", headers = {}, method) => {
    const r = new Request(base + path, {
      method: method || (b === undefined ? "GET" : "POST"),
      headers: {
        Origin: base,
        "Idempotency-Key": id,
        "Content-Type": "application/json",
        ...headers,
      },
      body: b === undefined ? undefined : b instanceof Buffer ? b : JSON.stringify(b),
    });
    const resp = await pay.pay(db, env, r, {
      session: async (admin) => (admin ? "admin" : user),
      read: () => r.json(),
      rate: async () => {},
    });
    return resp.headers.get("content-type")?.includes("json") ? resp.json() : resp;
  };
  const admin = (p, b, key) => send("/api/portal/admin/pay/" + p, b, key);
  const user = (p, b, key, owner, headers) => send("/api/portal/pay/" + p, b, key, owner, headers);
  const merchant = async (provider = "aba") => {
    const created = await admin("merchants", {
      name: "Shop",
      account: "shop",
      provider,
      ...(provider === "link"
        ? { link: "https://link.payway.com.kh/abcdef" }
        : provider === "manual"
          ? { qr: "0002010102121234567890" }
          : {}),
    });
    if (provider === "aba") env.PAY_VERIFIED_MERCHANTS = created.id;
    return created;
  };
  const buy = (product = "1m", quantity = 1, key = "order-1", manual = false) =>
    user("quote", { product, quantity }).then((q) =>
      user("checkout", { product, quantity, manual, expected_minor: q.amount }, key),
    );
  const check = async (id) => {
    sql.exec("UPDATE pay_orders SET next_check=0");
    return user("orders/" + id + "/refresh", {});
  };
  const upload = (id) =>
    user("orders/" + id + "/receipt", png, undefined, "42", { "Content-Type": "image/png" });
  return { sql, db, one, env, admin, user, merchant, buy, check, calls, send, sim, files, upload };
}
test("strict merchant links, independent checks and no implicit live QR", async (t) => {
  const { merchant, admin, calls } = setup(t);
  for (const s of [
    "http://link.payway.com.kh/x",
    "https://link.payway.com.kh.evil.org/x",
    "https://link.payway.com.kh/@localhost",
    "https://link.payway.com.kh/..",
  ])
    assert.throws(() => pay.merchantLink(s));
  const m = await merchant("link");
  assert.equal((await admin("merchants/" + m.id + "/test", {})).status, "Limited access");
  assert.equal(calls.length, 0);
  const a = await merchant();
  await admin("merchants/" + a.id + "/test", {});
  const row = (await admin("merchants")).find((x) => x.id === a.id);
  assert.equal(row.generation, null);
  assert.equal(row.verification, null);
  assert.equal(calls.length, 1);
});
test("signed QR request uses exact decimal amount, unique reference, base64 callback and no relay", async (t) => {
  const { merchant, buy, calls, env, one, check } = setup(t);
  env.PAY_MODE = "sandbox";
  await merchant();
  const o = await buy();
  const b = JSON.parse(calls[0].opts.body);
  assert.match(calls[0].url, /checkout-sandbox/);
  assert.equal(
    b.hash,
    createHmac("sha512", "fixture")
      .update(
        b.req_time +
          "shop" +
          o.id +
          "1.49purchaseabapay_khqr" +
          btoa(base + "/api/portal/pay/callback/aba") +
          "USD10template3_color",
      )
      .digest("base64"),
  );
  assert.equal(o.status, "pending");
  assert(o.qr_image);
  assert.equal((await check(o.id)).status, "paid");
  assert(!one("SELECT * FROM portal_managed"));
});
test("activation and renewal, duplicate hints and concurrent fulfillment", async (t) => {
  const { merchant, buy, check, db, user, one, calls, sql, env } = setup(t);
  await merchant();
  const o = await buy();
  assert.equal((await buy()).id, o.id);
  assert.equal(calls.length, 1);
  await assert.rejects(user("orders/" + o.id, undefined, undefined, "43"), /not found/);
  sql.exec("UPDATE pay_orders SET next_check=0");
  await user("callback/aba", { tran_id: o.id, status: "not trusted" });
  await user("callback/aba", { tran_id: o.id });
  assert.equal(calls.length, 2);
  const first = one("SELECT * FROM portal_managed");
  assert(first);
  await Promise.all([pay.fulfill(db, o.id, env), pay.fulfill(db, o.id, env)]);
  assert.equal(one("SELECT quota_epoch n FROM portal_managed").n, 1);
  const renewal = await buy("14d", 1, "order-2");
  await check(renewal.id);
  const second = one("SELECT * FROM portal_managed");
  assert.equal(first.uuid, second.uuid);
  assert.equal(second.expires_at - first.expires_at, 1209600);
});
test("customer additive IPs, immutable quotes, failed grant and safe retry", async (t) => {
  const { merchant, buy, check, admin, user, one, sql } = setup(t);
  await merchant();
  await check((await buy()).id);
  await admin("pricing", { product: "ips", threshold: 1, unit: 30, discount: 2 });
  await assert.rejects(
    user("checkout", { product: "ips", quantity: 3, expected_minor: 1 }),
    /Price changed/,
  );
  const o = await buy("ips", 3, "another");
  assert.equal(o.amount, "0.84");
  sql.exec("UPDATE portal_managed SET blocked=1");
  const p = await check(o.id);
  assert.equal(p.status, "paid");
  assert.equal(p.fulfillment, "not_fulfilled");
  sql.exec("UPDATE portal_managed SET blocked=0");
  await admin("orders/" + o.id + "/retry", { reason: "Account restored", confirm: true });
  assert.equal(one("SELECT ip_limit n FROM vpn_access").n, 6);
  const log = one("SELECT * FROM pay_ip_allocations");
  assert.equal(log.previous, 3);
  assert.equal(log.current, 6);
});
test("reseller rate, monthly bonus, administrator grant and metrics", async (t) => {
  const { merchant, buy, check, admin, one } = setup(t);
  await merchant();
  const o = await buy("reseller", 10);
  assert.equal(o.amount, "2.20");
  await check(o.id);
  assert.equal(one("SELECT purchased n FROM reseller_balance").n, 11);
  const b = { owner: "42", product: "reseller", quantity: 2, reason: "Service credit" };
  await admin("assign", b);
  await admin("assign", b);
  assert.equal(one("SELECT purchased n FROM reseller_balance").n, 13);
  assert.equal((await admin("metrics")).sales[0].total, 220);
  await assert.rejects(admin("assign", { ...b, reason: "" }, "attempt-2"));
});
for (const [field, value] of Object.entries({
  payment_amount: "1.00",
  payment_currency: "KHR",
  payment_status: "PRE-AUTH",
  refund_amount: 1,
  merchant_id: "different",
  tran_id: "other",
})) {
  test("untrusted or mismatched " + field + " cannot grant", async (t) => {
    const { merchant, buy, check, one, sim } = setup(t);
    await merchant();
    sim.change[field] = value;
    const o = await buy();
    await check(o.id).catch((e) => assert.equal(e.status, 503));
    assert(!one("SELECT * FROM portal_managed"));
    assert(!one("SELECT * FROM pay_orders WHERE state='paid'"));
  });
}
test("declined, expired, cancelled, late approval and untrusted callback", async (t) => {
  const { merchant, buy, check, user, sql, sim, one } = setup(t);
  await merchant();
  sim.paid = false;
  let o = await buy();
  sql.exec("UPDATE pay_orders SET next_check=0");
  await user("callback/aba", { tran_id: o.id, paid: true });
  assert.equal(one("SELECT state FROM pay_orders").state, "pending");
  sql.exec("UPDATE pay_orders SET expires=1");
  assert.equal((await check(o.id)).status, "expired");
  sim.paid = true;
  assert.equal((await check(o.id)).fulfillment, "requires_review");
  assert(!one("SELECT * FROM portal_managed"));
  o = await buy("1m", 1, "another");
  await user("orders/" + o.id + "/cancel", {});
  assert.equal((await check(o.id)).fulfillment, "requires_review");
  sim.change = { payment_status: "DECLINED", payment_status_code: 3 };
  o = await buy("14d", 1, "declined");
  assert.equal((await check(o.id)).status, "failed");
  await assert.rejects(user("callback/khpay", { event: "payment.paid" }), /signature/);
});
for (const status of [429, 503])
  test(
    "uncertain creation " + status + " opens circuit and does not switch merchant",
    async (t) => {
      const { merchant, buy, one, sim, calls } = setup(t);
      await merchant();
      await merchant("manual");
      sim.status = status;
      const o = await buy();
      assert.equal(o.status, "requires_review");
      assert(!o.qr_image);
      assert.equal((await buy()).id, o.id);
      assert(one("SELECT 1 FROM pay_merchants WHERE retry_at>=unixepoch()+545"));
      assert.equal(calls.length, 1);
      await assert.rejects(buy("1m", 1, "retry-2", true), /unresolved/);
    },
  );
test("manual evidence, duplicate transfer, rejection reason, retention and no Container", async (t) => {
  const { merchant, buy, one, files, admin, user, upload, db, env, sql, calls } = setup(t);
  const m = await merchant("manual");
  const o = await buy("1m", 1, "manual1", true);
  await assert.rejects(
    user("orders/" + o.id + "/receipt", Buffer.alloc(50), undefined, "42", {
      "Content-Type": "image/png",
    }),
    /JPEG/,
  );
  await upload(o.id);
  assert(!one("SELECT * FROM portal_managed"));
  assert.equal(files.size, 1);
  const decision = {
    reason: "Bank statement matched",
    confirm: true,
    reference: "BANK001",
    amount_minor: 149,
    currency: "USD",
    merchant_id: m.id,
  };
  assert.equal((await admin("orders/" + o.id + "/approve", decision)).fulfillment, "fulfilled");
  const next = await buy("1m", 1, "manual2", true);
  await upload(next.id);
  await assert.rejects(admin("orders/" + next.id + "/approve", decision), /duplicate/);
  await assert.rejects(admin("orders/" + next.id + "/reject", { reason: "" }));
  await admin("orders/" + next.id + "/reject", { reason: "Transfer already used" });
  sql.exec("UPDATE pay_manual_receipts SET created=unixepoch()-2592000");
  await pay.cleanup(db, env);
  assert.equal(files.size, 0);
  assert.equal(calls.length, 0);
  assert.equal(one("SELECT count(*) n FROM pay_manual_receipts").n, 2);
});
test("key permissions, rotation, revocation and API idempotency", async (t) => {
  const { merchant, admin, send } = setup(t);
  await merchant();
  const key = await admin("keys", { name: "Test", scopes: "read,create" });
  const req = (s, b, p = "payments") =>
    send("/api/pay/v1/" + p, b, "external-1", "", { Authorization: "Bearer " + s });
  const b = { amount: "7.45", currency: "USD" };
  const o = await req(key.secret, b);
  await assert.rejects(req(key.secret, { ...b, amount: "8.00" }), /conflict/);
  await assert.rejects(req(key.secret, {}, "payments/" + o.id + "/cancel"), /Permission/);
  const next = await admin("keys", { id: key.id });
  await assert.rejects(req(key.secret, b));
  assert.equal((await req(next.secret, b)).id, o.id);
  await admin("keys", { id: key.id, revoke: true });
  await assert.rejects(req(next.secret, b));
});
test("encrypted signing secrets, exact payload, replay protection, SSRF, bounded delivery retry", async (t) => {
  const { admin, one, db, env, sql, calls, sim } = setup(t);
  await assert.rejects(admin("webhooks", { url: "https://localhost/test" }));
  const h = await admin("webhooks", { url: hook });
  assert(!one("SELECT sealed FROM pay_webhooks").sealed.includes(h.secret));
  await admin("webhooks/test", { hook: h.id });
  sim.hookStatus = 503;
  await pay.deliver(db, env);
  assert(one("SELECT 1 FROM pay_webhook_deliveries WHERE tries=1 AND due>unixepoch()"));
  sql.exec("UPDATE pay_webhook_deliveries SET due=0");
  sim.hookStatus = 200;
  await pay.deliver(db, env);
  assert(one("SELECT 1 FROM pay_webhook_deliveries WHERE delivered IS NOT NULL"));
  const { body, headers, redirect } = calls[1].opts;
  assert.equal(redirect, "manual");
  const sig = headers["X-PNCAM-Signature"];
  const seen = new Set(),
    remember = async (id) => (seen.has(id) ? false : !!seen.add(id));
  assert(!(await pay.verifyEvent(h.secret, sig, body + " ", remember)));
  assert(
    !(await pay.verifyEvent(
      h.secret,
      await pay.signature(h.secret, body, 1700000000),
      body,
      remember,
    )),
  );
  assert(await pay.verifyEvent(h.secret, sig, body, remember));
  assert(!(await pay.verifyEvent(h.secret, sig, body, remember)));
});

test(
  "customer checkout and staff navigation at mobile and desktop widths",
  { skip: !process.env.BROWSER_PATH },
  async (t) => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH });
    t.after(() => browser.close());
    const { send, merchant } = setup(t);
    await merchant("manual");
    await merchant("link");
    const errors = [];
    for (const width of [360, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin !== base) return route.abort();
        try {
          const d = await send(
            url.pathname + url.search,
            req.postDataJSON() ?? undefined,
            req.headers()["idempotency-key"],
            width === 360 ? "42" : "43",
          );
          if (d instanceof Response)
            return route.fulfill({ headers: Object.fromEntries(d.headers), body: await d.text() });
          return route.fulfill({ json: d });
        } catch (e) {
          errors.push(e.message);
          return route.fulfill({ status: 500, json: { error: e.message } });
        }
      });
      await page.goto(base + "/pay");
      await page.getByLabel("Payment method").selectOption("manual");
      await page.getByText("Review price").click();
      await page.getByText("Show manual payment").click();
      await page.getByAltText("Payment QR").waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base + "/pay");
      await page.getByLabel("Payment method").selectOption("link");
      await page.getByLabel("Product").selectOption("14d");
      await page.getByText("Review price").click();
      await page.getByText("Continue with PayWay").click();
      await page.getByRole("button", { name: "Copy amount" }).waitFor();
      assert.equal(
        await page.getByRole("link", { name: "Open payment page" }).getAttribute("href"),
        "https://link.payway.com.kh/abcdef",
      );
      assert.equal(await page.getByAltText("Payment QR").count(), 0);
      await page.goto(base + "/admin/pay");
      for (const [tab, heading] of [
        ["Overview", "Revenue"],
        ["Merchants", "Add a merchant"],
        ["Transactions", "Recent payments"],
        ["Developers", "Developer API keys"],
        ["Pricing", "Assign IPs"],
        ["Audit", "Administrator activity"],
      ]) {
        await page.getByRole("button", { name: tab, exact: true }).click();
        await page
          .getByRole("heading", { name: new RegExp(heading) })
          .first()
          .waitFor();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), tab);
      }
      await page.close();
    }
    assert.deepEqual(errors, []);
  },
);
test("duplicate transaction reference and wrong QR amount never expose another payable image", async (t) => {
  const { merchant, buy, sim, sql, one } = setup(t);
  await merchant();
  const a = await buy();
  sql.exec("UPDATE pay_orders SET state='cancelled'");
  sim.qr = { amount: "0.01" };
  const b = await buy("1m", 1, "second");
  assert.equal(b.status, "requires_review");
  assert(!b.qr_image);
  assert.throws(
    () => sql.prepare("UPDATE pay_orders SET tx=? WHERE id=?").run(a.transaction_id, b.id),
    /UNIQUE/,
  );
  assert(!one("SELECT 1 FROM portal_managed"));
});
test("per-merchant reservation limits calls before submission", async (t) => {
  const { merchant, buy, calls, sql } = setup(t);
  const m = await merchant();
  for (let i = 0; i < 4; i++)
    sql.prepare("INSERT INTO pay_inflight VALUES(?,?,unixepoch()+15)").run(String(i), m.id);
  assert.equal((await buy()).status, "failed");
  assert.equal(calls.length, 0);
});
test("external orders are unique per key across idempotency keys and cannot grant accounts", async (t) => {
  const { merchant, admin, send, one, sql } = setup(t);
  await merchant();
  const key = await admin("keys", { name: "App", scopes: "read,create" });
  const b = {
    amount: "7.45",
    currency: "USD",
    product: "ips",
    order_id: "PNCAM-ORDER-001",
    owner: "42",
  };
  const req = (p, k, body) =>
    send("/api/pay/v1/payments" + p, body, k, "", { Authorization: "Bearer " + key.secret });
  const o = await req("", "client-a", b);
  assert.equal(o.order_id, b.order_id);
  await assert.rejects(req("", "client-b", b));
  sql.exec("UPDATE pay_orders SET next_check=0");
  const paid = await req("/" + o.id + "/refresh", "client-a", {});
  assert.equal(paid.status, "paid");
  assert.equal(paid.product, "api");
  assert(!one("SELECT 1 FROM pay_ip_allocations"));
});

test("link checkout has a separate observed capability, exact USD amount and no provider requests", async (t) => {
  const { merchant, admin, user, one, upload, env, calls } = setup(t);
  const m = await merchant("link");
  const path = "merchants/" + m.id + "/test";
  const inspect = () => admin("merchants").then((rows) => rows[0]);
  assert.equal((await inspect()).checks.reachability, "Unconfirmed");
  assert.equal((await admin(path, {})).network_tested, false);
  assert.equal((await inspect()).checks.reachability, "Unconfirmed");
  await admin(path, { kind: "observation", reachable: false, amount_entry: false });
  assert.deepEqual(await user("methods"), []);
  const b = { product: "1m", quantity: 1, method: "link", expected_minor: 149 };
  await assert.rejects(user("checkout", b), /eligible/);
  await admin(path, { kind: "observation", reachable: true, amount_entry: true, currency: "USD" });
  const observation = await inspect();
  assert.equal(observation.checks.verification, "Manual only");
  assert.equal(observation.checks.amount, "Observed by admin · USD");
  assert.deepEqual(await user("methods"), ["link"]);
  const o = await user("checkout", b);
  assert.equal(o.amount_to_enter, "1.49");
  assert.equal(o.payment_id, o.id);
  assert.equal(o.transaction_id, null);
  assert.equal(o.qr_code, null);
  assert.equal(o.qr_image, null);
  assert.equal(o.expires_scope, "local_order");
  assert.equal(o.payment_url, "https://link.payway.com.kh/abcdef");
  await user("callback/aba", { tran_id: o.id, paid: true });
  await upload(o.id);
  assert.equal((await user("orders/" + o.id)).status, "requires_review");
  assert(!one("SELECT * FROM portal_managed"));
  env.PAY_AUTO_FULFILL = "false";
  const result = await admin("orders/" + o.id + "/approve", {
    confirm: true,
    merchant_id: m.id,
    reference: "bank12345",
    reason: "Bank statement verified",
    amount_minor: 149,
    currency: "USD",
  });
  assert.equal(result.fulfillment, "fulfilled");
  assert.equal(calls.length, 0);
  assert.equal((await inspect()).generation, null);
});
for (const gate of ["off", "wrong merchant", "disabled merchant"]) {
  test("payment stays on hold when release gate is " + gate, async (t) => {
    const { merchant, env, buy, check, one, sql, db, admin } = setup(t);
    const m = await merchant();
    const o = await buy();
    if (gate === "off") delete env.PAY_AUTO_FULFILL;
    if (gate === "wrong merchant") env.PAY_VERIFIED_MERCHANTS = "different";
    if (gate === "disabled merchant") sql.exec("UPDATE pay_merchants SET enabled=0");
    const verified = await check(o.id);
    assert.equal(verified.status, "paid");
    assert.equal(verified.fulfillment, "requires_review");
    assert(!one("SELECT 1 FROM portal_managed"));
    sql.exec("UPDATE pay_orders SET fulfillment='not_fulfilled'");
    await pay.reconcilePay(db, env);
    assert.equal(one("SELECT fulfillment FROM pay_orders").fulfillment, "requires_review");
    assert(!one("SELECT 1 FROM portal_managed"));
    env.PAY_AUTO_FULFILL = "true";
    env.PAY_VERIFIED_MERCHANTS = m.id;
    await pay.reconcilePay(db, env);
    assert(!one("SELECT 1 FROM portal_managed"));
    const confirmed = await admin("orders/" + o.id + "/retry", {
      reason: "Operator verified standalone payment record",
      confirm: true,
    });
    assert.equal(confirmed.fulfillment, "fulfilled");
  });
}
test("no merchant echo means no paid event or automatic access", async (t) => {
  const { merchant, sim, check, buy, one } = setup(t);
  await merchant();
  sim.change.merchant_id = undefined;
  const o = await check((await buy()).id);
  assert.equal(o.status, "requires_review");
  assert(!one("SELECT 1 FROM portal_managed"));
  assert(!one("SELECT 1 FROM pay_events WHERE kind='payment.paid'"));
});
test("isolated sandbox QR and status tests reject production and unrelated references", async (t) => {
  const { admin, env, merchant, calls, sql, one } = setup(t);
  const m = await merchant(),
    path = "merchants/" + m.id + "/test";
  await assert.rejects(admin(path, { kind: "qr" }), /sandbox/);
  assert.equal(calls.length, 0);
  env.PAY_MODE = "sandbox";
  const o = await admin(path, { kind: "qr" });
  assert.equal(o.status, "pending");
  assert.equal(o.verified, false);
  assert(o.qr_image);
  await assert.rejects(admin(path, { kind: "qr" }, "fresh-key"), /open sandbox/);
  await assert.rejects(
    admin(path, { kind: "verify", order_id: "01234567890123456789" }),
    /not found/,
  );
  sql.exec("UPDATE pay_orders SET next_check=0");
  const v = await admin(path, { kind: "verify", order_id: o.id });
  assert.equal(v.verified, true);
  assert.equal(v.fulfillment, "not_fulfilled");
  assert(calls.every((c) => c.url.startsWith("https://checkout-sandbox.payway.com.kh/")));
  assert(!one("SELECT 1 FROM portal_managed"));
});
test("payment method selection prevents silent replacement and skips disabled fallback", async (t) => {
  const { env, user, merchant, calls } = setup(t);
  await merchant("manual");
  await merchant("link");
  await merchant("aba");
  assert.deepEqual(new Set(await user("methods")), new Set(["auto", "manual", "link"]));
  env.PAY_MANUAL_ENABLED = "false";
  assert.deepEqual(await user("methods"), ["auto"]);
  await assert.rejects(
    user("checkout", { product: "14d", method: "link", expected_minor: 89 }),
    /eligible/,
  );
  assert.equal(calls.length, 0);
});
test("earlier provider deadline shortens the visible QR lifetime", async (t) => {
  const { merchant, buy, sim, user, sql } = setup(t);
  await merchant();
  sim.qr = { expires_in: 90 };
  const o = await buy();
  assert.equal(o.expires_at - o.created_at, 90);
  sql.exec("UPDATE pay_orders SET expires=unixepoch()-1");
  const old = await user("orders/" + o.id);
  assert.equal(old.status, "expired");
  assert(!old.qr_code);
  assert(!old.qr_image);
});
