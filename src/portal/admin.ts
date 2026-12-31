import {performancePanel,performanceStyle,performanceClient} from "./performance-ui";
import {businessClient,businessPanel,businessStyle} from "./business-ui";
import {alertsClient,alertsStyle} from "./alerts-ui";
import {brandIcon,favicon} from "./brand";
import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";
import shield from "./art/shield.svg?raw";
import {randomHex} from "./crypto";
import {adminStyles} from "./admin-style";
import {adminScript} from "./admin-client";

const paths={
  shop:"M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM5 13v7h14v-7M10 20v-5h4v5",
  gift:"M3 9h18v4H3z M5 13v8h14v-8 M12 9v12 M12 9C11 2 6 1 6 5.7 6 8 9 9 12 9ZM12 9C13 2 18 1 18 5.7 18 8 15 9 12 9Z",
  users:"M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M9 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8M16 4a4 4 0 0 1 0 7.5M18 14a5 5 0 0 1 4 5v2",
  plane:"M21 3 2 11l7 3 3 7 9-18ZM9 14l7-6",
  inbox:"M3 12 6 4h12l3 8v7H3v-7h5l2 3h4l2-3h5",
  tune:"M3 7h5m6 0h7M3 17h10m6 0h2M8 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0m5 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  logout:"M9 4H4v16h5m0-8h12m-4-4 4 4-4 4",
  plus:"M5 12h14m-7-7v14",search:"M17 17l5 5M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0",
  pulse:"M2 12h5l3-8 4 16 3-8h5",clock:"M12 7v5l4 2M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0",
  refresh:"M20 10a8 8 0 1 0 0 5M20 4v6h-6",close:"m6 6 12 12M6 18 18 6",
  left:"m15 6-6 6 6 6",right:"m9 6 6 6-6 6",
};
function icon(name:keyof typeof paths){
  return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
const brand=`<div class="brand">${brandIcon}<span>PN-CAM</span></div>`;
function list(id:string,labels:string[]){
  return `<section id="${id}View" hidden><table><thead><tr>${labels.map(v=>"<th>"+v+"</th>").join("")}</tr></thead><tbody id="${id}"></tbody></table></section>`;
}
export function adminPage(payEnabled=false){
  const nonce=randomHex(24);
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PN-CAM · Admin</title>${favicon}
<style nonce="${nonce}">
@font-face{font-family:Manrope;src:url("${manrope}") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:Khmer;src:url("${khmer}") format("woff2");font-display:swap}
${adminStyles}${performanceStyle}${businessStyle}${alertsStyle}
@media(min-width:931px) and (max-width:1000px){#views{flex-wrap:wrap}}
@media(min-width:1001px){aside{overflow-y:auto}}
</style></head><body>
<div id="notice" role="status" hidden></div>
<main id="login" hidden><section class="card">${brand}
<img src="data:image/svg+xml,${encodeURIComponent(shield)}" alt="">
<h1>Administrator sign in</h1>
<form id="adminForm">
<label>Username<input id="username" required autocomplete="username" maxlength="128"></label>
<label>Password<input id="password" type="password" required autocomplete="current-password"></label>
<button class="primary">Sign in</button></form></section></main>
<div id="panel" hidden>
<aside>${brand}
<nav id="views" aria-label="Administration">
<button aria-controls="accountsView" aria-pressed="true">${icon("users")}<span>Accounts</span></button>
<button aria-controls="membersView" aria-pressed="false">${icon("plane")}<span>Members</span></button>
<button aria-controls="requestsView" aria-pressed="false">${icon("inbox")}<span>IP requests</span><b id="badge" hidden></b></button>
${payEnabled?'<a href="/admin/pay" class="sellerEntry"><span>PN-CAM Pay</span></a>':""}
<a href="/admin/resellers" class="sellerEntry">${icon("shop")}<span>Resellers</span><b id="sellerBadge" hidden></b></a>
<button aria-controls="trialsView" aria-pressed="false">${icon("gift")}<span>Free trial</span></button>
<button aria-controls="businessView" aria-pressed="false">${icon("pulse")}<span>Business</span></button>
<button aria-controls="performanceView" aria-pressed="false">${icon("pulse")}<span>Performance</span></button>
<a href="/admin/infrastructure" class="sellerEntry">${icon("pulse")}<span>Servers</span></a>
<button aria-controls="settingsView" aria-pressed="false">${icon("tune")}<span>Settings</span></button>
</nav>
<div class="who"><span class="avatar">A</span><div><strong>Administrator</strong><small>PN-CAM VPN</small></div></div>
<button id="logout" aria-label="Sign out">${icon("logout")}<span>Sign out</span></button>
</aside>
<main class="workspace">
<header><div><div id="sync"><i></i><span id="syncText">Loading accounts</span></div><h1 id="title">VPN accounts</h1></div>
<div class="actions"><button id="refresh" aria-label="Refresh dashboard">${icon("refresh")}</button>
<button id="new" aria-label="New account" aria-controls="createView" class="primary">${icon("plus")}<span>New account</span></button></div></header>
<p id="gatewayWarning" hidden>Managed VPN access is off. Enable the gateway before granting trials.</p>
<button id="trafficAlert" hidden></button>
<section id="directory">
<a id="reviewSellers" href="/admin/resellers?view=requests" hidden>${icon("shop")}<strong id="sellerSummary"></strong><span>Review ${icon("right")}</span></a>
<div id="stats">
<button data-filter="all"><span>${icon("users")}</span>Accounts<strong id="total">—</strong></button>
<button data-filter="online"><span>${icon("pulse")}</span>Online now<strong id="online">—</strong></button>
<button data-filter="soon"><span>${icon("clock")}</span>Expires in 7 days<strong id="soon">—</strong></button>
<button data-filter="requests"><span>${icon("inbox")}</span>IP requests<strong id="pending">—</strong></button>
</div>
<div class="card list">
<div class="tools"><label class="search">${icon("search")}<input type="search" id="search" placeholder="Search name, ID, IP or UUID" aria-label="Search by name, Telegram ID, IP or UUID"></label>
<select id="plan" aria-label="Plan"><option value="">All plans</option><option value="trial">Free trial</option><option value="paid">Paid plans</option><option value="14d">14 days</option><option value="1m">1 month</option><option value="3m">3 months</option><option value="manual">Manual</option><option value="none">No plan</option></select>
<select id="filter" aria-label="Status"><option value="">All statuses</option><option value="online">Online</option><option value="offline">Offline</option><option value="soon">Expires in 7 days</option><option value="expired">Expired</option><option value="blocked">Suspended</option><option value="eligible">Trial eligible</option><option value="quota">Quota reached</option></select>
<select id="sort" aria-label="Sort"><option value="new">Newest first</option><option value="name">Name A–Z</option><option value="expiry">Expiry date</option><option value="ips">Most IPs</option></select>
<button id="clear" hidden>Clear</button></div>
${list("accounts",["Account","Plan","Public IPs","Expires","Status","Actions"])}
${list("members",["Telegram member","Plan","Public IPs","Expires","Status","Actions"])}
${list("requests",["Telegram member","Request","Public IPs","Requested","Status","Actions"])}
<div id="empty" hidden><h2 id="emptyText"></h2><p id="emptyHint"></p></div>
<footer><span id="range" aria-live="polite"></span><select id="size" aria-label="Rows per page">${[5,8,10,20,50].map(n=>`<option value="${n}">${n} rows</option>`).join("")}</select>
<div class="actions"><button id="prev" aria-label="Previous page">${icon("left")}</button><select id="page" aria-label="Jump to page"></select><button id="next" aria-label="Next page">${icon("right")}</button></div></footer>
</div></section>
<section id="createView" class="card formCard" hidden>
<h2>Manual account</h2><p>For a customer without a subscription. To grant a free trial, choose a Telegram member instead.</p>
<form id="createForm">
<label>Account name<input id="name" maxlength="64" required placeholder="Customer name"></label>
<label>VPN UUID<span class="actions"><input id="uuid" required autocomplete="off"><button id="generateUuid" type="button">Generate</button></span></label>
<div class="fields">
<label>Public IPs<input type="number" min="0" max="65535" id="clientIpLimit" value="3" required></label>
<label>Days from first use<input type="number" min="0" max="36500" id="validityDays" value="0" required></label>
<label>Data (GB)<input type="number" min="0" max="1000000" step="0.1" id="bandwidthLimitGb" value="0" required></label>
</div><small>Use 0 for unlimited on manual accounts.</small>
<button class="primary">Create account</button></form></section>
<section id="trialsView" hidden>
<form class="card formCard" id="trialEditor">
  <div class="trialHeading"><h2>Trial settings</h2><span id="trialState" class="tag">Loading</span></div>
  <p>Eligible customers can start the published trial instantly. Changes apply only to new trials.</p>
  <fieldset id="trialFields" disabled>
    <div class="trialGrid">
      <label>Duration (days)<input id="trialDays" type="number" required min="1" max="3650"></label>
      <label>Data limit (GB)<input id="trialGb" type="number" required min="0.1" step="0.1" max="1000000"></label>
    </div>
    <label>Days to wait after expiry<input id="trialWait" type="number" required min="0" max="3650"></label>
    <small>Set this to 0 to let customers start another trial as soon as the previous one expires.</small>
    <label>Promotion headline (optional)<input id="trialHeadline" maxlength="80" placeholder="New Year free trial"></label>
    <label>Khmer headline (optional)<input id="trialHeadlineKm" lang="km" maxlength="80" placeholder="សាកល្បងឥតគិតថ្លៃសម្រាប់ឆ្នាំថ្មី"></label>
    <label class="publish"><input type="checkbox" id="trialPublished">Publish on the website and let customers start the trial</label>
    <div class="actions"><button class="primary" id="saveTrial">Save changes</button><button id="reloadTrial" type="button">Reload</button></div>
  </fieldset>
  <p id="trialFeedback" role="status"></p>
</form>
<div class="trialSummary">
  <section class="card formCard">
    <div class="trialHeading"><h2>Customer preview</h2><button type="button" id="previewLang">ខ្មែរ</button></div>
    <article id="trialPreview">
      <span class="giftIcon">${icon("gift")}</span>
      <strong id="previewTitle"></strong><div id="previewQuota"></div>
      <p id="previewTerms"></p><p id="previewRetry"></p>
    </article>
    <p id="trialHint"></p>
    <a href="/#plan" target="_blank" rel="noopener">View published plans</a>
  </section>
  <section class="card formCard"><h3>Give a trial to one member</h3>
    <p>Open Members, choose Manage, then Grant trial. You can grant a trial even when the public offer is hidden.</p>
    <button type="button" id="trialMembers">View eligible members</button>
  </section>
</div>
</section>
${businessPanel}
${performancePanel}
<section id="settingsView" hidden>
<section id="traffic" class="card formCard" aria-labelledby="trafficTitle">
<div class="actions"><h2 id="trafficTitle">Network usage</h2><a class="primary" href="/admin/infrastructure">Infrastructure →</a><button id="reloadTraffic">Refresh</button></div>
<p id="trafficPeriod" role="status">Loading usage…</p>
<div id="trafficBody" hidden>
<div id="trafficTotals"></div>
<progress id="trafficBar" aria-label="Estimated container budget used"></progress>
<p id="budgetNote"></p>
<details><summary>Traffic by route</summary>
<div class="trafficRow"><strong>Route</strong><strong>Upload</strong><strong>Download</strong></div>
<div id="trafficRoutes"></div></details>
<small>Estimates count both directions of settled VPN traffic. XUDP uses the first destination port. Check Cloudflare billing for actual egress.</small>
</div></section>
<form class="card formCard" id="vpnSettings"><h2>VPN settings</h2>
<p>These settings apply to new links and QR codes.</p>
<label>Server address<input id="vpnAddress" required></label>
<label>TLS SNI and WebSocket host<select id="vpnSniHost"></select></label>
<button class="primary" id="saveVpnHost">Save settings</button></form>
<section class="card formCard"><h2>KHPAY · ABA KHQR</h2>
<p>Test QR creation separately from account status. Neither check takes a payment.</p>
<button id="testKhpayQr" class="primary">Test QR API</button><p id="khpayQrStatus" role="status"></p>
<button id="checkKhpay">Test connection</button><p id="khpayStatus" role="status"></p></section>
</section>
</main></div>
<dialog id="drawer" aria-labelledby="detailTitle"><header><h2 id="detailTitle"></h2><button id="close" aria-label="Close details">${icon("close")}</button></header><div id="detail"></div><p id="error" role="alert" hidden></p></dialog>
<dialog id="config" aria-label="VLESS configuration"><header><h2>VLESS configuration</h2><button id="closeConfig" aria-label="Close QR code">${icon("close")}</button></header>
<p id="configName"></p><img id="code" alt="VLESS QR code"><textarea id="link" aria-label="Private VLESS link" rows="4" readonly></textarea>
<div class="actions"><button id="copyConfig" class="primary">Copy VLESS link</button><button id="copyUuid">Copy UUID</button></div>
<p>Keep this link private. Suspended accounts cannot connect.</p><p id="configError" role="status"></p></dialog>
<script nonce="${nonce}">${adminScript}\n${performanceClient}\n${alertsClient}\n${businessClient}</script></body></html>`,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; font-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
  }});
}
