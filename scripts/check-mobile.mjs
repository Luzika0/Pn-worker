// Render the same HTML and CSP as the Worker, without Cloudflare, credentials or network access.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";

const engine = process.argv[2] ?? "chromium";
const driver = { chromium, webkit, firefox }[engine];
assert(driver?.launch, "Choose chromium, webkit or firefox");
const { outputFiles } = await build({
  stdin: {
    contents: 'export { landingPage } from "./src/portal/landing"; export { customerPage } from "./src/portal/ui";',
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: "esm", platform: "node",
  loader: { ".woff2": "dataurl", ".svg": "text" },
});
const { landingPage, customerPage } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const pages = new Map([["/", landingPage()], ["/portal", customerPage()]]);
const origin = "https://pn-cam.invalid";
const viewports = [
  [280,653], [320,568], [360,740], [375,667], [390,844], [412,915], [430,932],
  [540,720], [768,1024], [820,1180], [1024,1366],
].flatMap(([w,h]) => [[w,h],[h,w]]);
viewports.push([1280,720], [1920,1080]);

const browser = await driver.launch({ executablePath: process.env.BROWSER_PATH });
try {
  const page = await browser.newPage({
    isMobile: engine !== "firefox", hasTouch: true, deviceScaleFactor: 2, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET") {
      const r = pages.get(url.pathname);
      if (r) return route.fulfill({ headers: Object.fromEntries(r.headers), body: await r.clone().text() });
      if (url.pathname === "/api/portal/me") return route.fulfill({ status: 401, json: { error: "Sign in first" } });
    }
    errors.push(request.method() + " " + url.pathname);
    await route.abort();
  });
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  for (const path of ["/", "/portal?plan=3m"]) {
    await page.goto(origin + path);
    await page.waitForSelector(path === "/" ? "#plan" : "#signin");
    await page.evaluate(() => document.fonts.ready);
    for (const locale of ["en", "km"]) {
      if (await page.locator("html").getAttribute("lang") !== locale) {
        await page.locator(path === "/" ? "#language" : "#lang").tap();
      }
      const contact=page.locator(path === "/" ? "#plan .tg-support" : "#signin .tg-support");
      assert.equal(await contact.innerText(),locale==="km"?"ជំនួយតាម Telegram":"Telegram support");
      for (const [width, height] of viewports) {
        await page.setViewportSize({ width, height });
        await settle();
        const problems = await page.evaluate(([w, h]) => {
          const rect = selector => document.querySelector(selector).getBoundingClientRect();
          const issues = [];
          if (document.documentElement.scrollWidth > w + 1) issues.push("horizontal scroll");
          const header = rect("header");
          const support=rect(location.pathname === "/" ? "#plan .tg-support" : "#signin .tg-support");
          if(support.height<44 || support.left<0 || support.right>w+1) issues.push("support tap target");
          if(location.pathname==="/" && support.bottom>rect(".tiers").top) issues.push("support overlaps plans");
          for (const el of document.querySelectorAll("header a, header button, .tier, .sign-card")) {
            const box = el.getBoundingClientRect();
            if (!box.width) continue;
            if (box.left < -1 || box.right > w + 1) issues.push(el.textContent + " outside screen");
            if (el.closest("header") && (box.top < header.top - 1 || box.bottom > header.bottom + 1))
              issues.push("header overflow");
          }
          if (location.pathname === "/") {
            if (Math.abs(rect("#plan").top - header.bottom) > 2) issues.push("misaligned plans after resize");
            if (rect(".shield").bottom > rect(".tiers").top + 1) issues.push("shield overlaps plans");
          } else if (rect("#signin .btn").bottom > h + 1) issues.push("Telegram action below fold");
          return issues;
        }, [width, height]);
        assert.deepEqual(problems, [], [engine, path, locale, width, height].join(" "));
      }
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(origin + "/#plann");
  await page.waitForSelector(".horizon.moving");
  assert.equal(page.url(), origin + "/#plan");
  await page.evaluate(() => document.fonts.ready);
  await settle();
  const scrollDelta = await page.evaluate(() => {
    const start = scrollY;
    scrollBy({ top: 34, behavior: "instant" });
    // The address bar can collapse before the next scroll animation frame.
    window.dispatchEvent(new Event("resize"));
    return scrollY - start;
  });
  assert.ok(Math.abs(scrollDelta - 34) < 1, "Viewport resize interrupted a swipe");
  await page.locator(".motion-toggle").tap();
  await page.waitForSelector(".motion-toggle.paused");
  await page.reload();
  await page.waitForSelector(".motion-toggle.paused");
  await page.locator(".motion-toggle").tap();
  await page.waitForSelector(".horizon.moving");
  await page.evaluate(() => {
    window.resizes = 0;
    new MutationObserver(records => { window.resizes += records.length; }).observe(
      document.querySelector("canvas"), { attributeFilter: ["width", "height"] });
  });
  for (const section of ["home", "plan", "setup", "plan"]) {
    await page.locator("#menu").tap();
    await page.locator('nav a[href="#' + section + '"]').tap();
    await page.waitForFunction(id => {
      const top = document.getElementById(id).getBoundingClientRect().top;
      return id === "home" ? scrollY === 0 : Math.abs(top - document.querySelector("header").offsetHeight) < 2;
    }, section);
    await page.waitForSelector(".horizon.moving", { state: section === "plan" ? "attached" : "detached" });
  }
  assert.equal(await page.evaluate(() => window.resizes), 0, "Scrolling resized the canvas");
  assert.deepEqual(errors, []);
  console.log(engine, viewports.length, "viewports, English and Khmer, rotation, menu and motion passed");
} finally {
  await browser.close();
}
