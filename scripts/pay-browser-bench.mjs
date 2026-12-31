// Linux-only offline feasibility test. No bank URLs, credentials, remote ports or VPN calls.
import { chromium } from "playwright";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import qr from "qrcode-generator";
import assert from "node:assert/strict";

const hz = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }));
function sample() {
  const procs = new Map();
  for (const p of readdirSync("/proc").filter((x) => /^\d+$/.test(x))) {
    try {
      const stat = readFileSync("/proc/" + p + "/stat", "utf8");
      const s = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      procs.set(Number(p), { parent: Number(s[1]), ticks: Number(s[11]) + Number(s[12]) });
    } catch {
      /* Short-lived child exited. */
    }
  }
  let rss = 0,
    pss = 0,
    ticks = 0,
    n = 0,
    pssCount = 0;
  for (const [pid, p] of procs) {
    let a = p.parent;
    while (a > 1 && a !== process.pid && procs.has(a)) a = procs.get(a).parent;
    if (a !== process.pid) continue;
    ticks += p.ticks;
    n++;
    try {
      rss += Number(
        readFileSync("/proc/" + pid + "/status", "utf8").match(/VmRSS:\s+(\d+)/)?.[1] || 0,
      );
      const value = readFileSync("/proc/" + pid + "/smaps_rollup", "utf8").match(/^Pss:\s+(\d+)/m);
      if (value) {
        pss += Number(value[1]);
        pssCount++;
      }
    } catch {
      /* PSS may be restricted by the local kernel. */
    }
  }
  return {
    processes: n,
    rssMiB: Math.round(rss / 1024),
    pssMiB: pssCount === n ? Math.round(pss / 1024) : null,
    cpuMs: Math.round((1000 * ticks) / hz),
  };
}
const code = qr(0, "M");
code.addData("NOT-A-PAYMENT");
code.make();
for (let i = 0; i < 5; i++) {
  const start = performance.now();
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH,
    headless: true,
    timeout: 10000,
  });
  try {
    const coldMs = Math.round(performance.now() - start);
    const ctx = await browser.newContext({ offline: true, serviceWorkers: "block" });
    await ctx.route("**/*", (r) => r.abort());
    const page = await ctx.newPage();
    await page.setContent(
      '<main><label>Sample amount <input type="number"></label><img alt="Fixture" src="' +
        code.createDataURL(4, 16) +
        '"></main>',
    );
    await page.getByLabel("Sample amount").fill("7.45");
    assert.equal(await page.getByLabel("Sample amount").inputValue(), "7.45");
    await page.getByAltText("Fixture").screenshot({ timeout: 3000 });
    const elapsedMs = Math.round(performance.now() - start);
    const resources = sample();
    console.log(
      JSON.stringify({ run: i + 1, version: browser.version(), coldMs, elapsedMs, ...resources }),
    );
    await ctx.close();
  } finally {
    await browser.close();
  }
}
