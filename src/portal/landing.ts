import { supportLink, supportStyles } from "./support";
import { brandIcon, favicon } from "./brand";
import { PLANS } from "./plans";
import { defaultOffer, escapeCopy, type TrialOffer } from "./trial-offer";
import { randomHex } from "./crypto";
import { networkScene, motionToggle, horizonStyles, horizonScript } from "./horizon";
import { pageStyles, pageScript } from "./landing-style";

// All copy comes from the site and plan definitions. No account data or session is needed.
function label(en: string, km: string) {
  return `<span data-km="${km}">${en}</span>`;
}
const paths = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  down: "M12 4v16m-7-7 7 7 7-7",
  globe: "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  check: "m5 12 4 4L19 6",
  plane:"M21 3 3 10l7 3 4 8 7-18ZM10 13 21 3",
  gift:"M3 9h18v4H3z M5 13v8h14v-8 M12 9v12 M12 9C11 2 6 1 6 5.7 6 8 9 9 12 9ZM12 9C13 2 18 1 18 5.7 18 8 15 9 12 9Z",
  clock:"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6.5V12l4 2.5",
  calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7.5 2.5v5m9-5v5M3 10h18M8.5 15.4l2.4 2.4 4.8-4.8",
  crown:"M2 6l5.4 4.5L12 4l4.6 6.5L22 6l-2.6 11H4.6L2 6ZM6 20.5h12",
  bolt:"M14 2 4 14h7l-1 8 10-12h-7l1-8Z",
  menu:"M3 6h18M3 12h18M3 18h18",
  plus:"M5 12h14M12 5v14",
  profile:"M6 21H5a2 2 0 0 1-2-2v-3m0-8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 12l3 3 5-6"
};
function icon(name: keyof typeof paths) {
  return `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
const brand = `<a href="#home" class="brand" aria-label="PN-CAM">${brandIcon}PN-CAM</a>`;
const navLinks = `<a href="#home">${label("Home","ទំព័រដើម")}</a>
  <a href="#plan">${label("Plans","គម្រោង")}</a>
  <a href="#setup">${label("How it works","របៀបប្រើ")}</a>
  <a href="#faq">${label("FAQ","សំណួរញឹកញាប់")}</a>`;
const daysText=(n:number)=>n+(n===1?" day":" days");
const durations = {"14d":"១៤ ថ្ងៃ", "1m":"១ ខែ", "3m":"៣ ខែ"};
const planIcons = {trial:"gift","14d":"clock","1m":"calendar","3m":"crown"} as const;
function pricing(portal:string,offer:TrialOffer|null) {
  const gb=(offer?.bytes??0)/1e9;
  const trialPlan={id:"trial",label:"Free trial",days:offer?.days??0,cents:0} as const;
  return [...(offer?[trialPlan]:[]),...PLANS].map(plan => {
    const trial=plan.id==="trial", best=plan.id==="3m";
    const title=label(plan.label, plan.id==="trial"?"ឥតគិតថ្លៃ":durations[plan.id]);
    const data=trial?label(`${gb} GB of data`,`ទិន្នន័យ ${gb} GB`):label("Unlimited data","ទិន្នន័យគ្មានកំណត់");
    const time=plan.id==="1m"?label("Valid for 1 calendar month","ប្រើបាន ១ ខែតាមប្រតិទិន"):
      label(`Valid for ${daysText(plan.days)}`,`ប្រើបាន ${plan.days} ថ្ងៃ`);
    return `<article class="tier${best?" featured":""}">
      ${best?`<div class="ribbon">${label("Best value","ចំណេញបំផុត")}</div>`:""}
      <h3 id="title-${plan.id}">${icon(planIcons[plan.id])}${title}</h3>
      <div class="price">$${trial?"0":(plan.cents/100).toFixed(2)} <small>USD</small></div>
      <ul><li>${icon("check")}${time}</li><li>${icon("check")}${data}</li>
      <li>${icon("check")}${trial?label("1 IP at a time","IP មួយក្នុងពេលតែមួយ"):label("3 IPs at a time","IP បីក្នុងពេលតែមួយ")}</li></ul>
      <a href="${portal}?plan=${plan.id}" class="button ${best?"primary":"secondary"}" aria-labelledby="action-${plan.id} title-${plan.id}">
        <span id="action-${plan.id}">${trial?label("Start free trial","ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ"):label("Choose plan","ជ្រើសគម្រោង")}</span>${icon("arrow")}
      </a>
    </article>`;
  }).join("");
}
const setup = (visible:boolean) => [
  ["plane","Sign in with Telegram","ចូលតាម Telegram",
    "Use your Telegram account to open your personal PN-CAM dashboard.",
    "ប្រើគណនី Telegram របស់អ្នកដើម្បីបើកផ្ទាំងគ្រប់គ្រងផ្ទាល់ខ្លួននៅ PN-CAM។"],
  ["bolt","Activate a plan","បើកដំណើរការគម្រោង",
    visible?"Start your free trial or buy a plan. Your VPN link appears in your account right away.":"Choose a plan. Your VPN link appears after payment.",
    visible?"ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ ឬទិញគម្រោង។ តំណ VPN នឹងបង្ហាញភ្លាមៗក្នុងគណនីរបស់អ្នក។":"ជ្រើសរើសគម្រោង។ តំណ VPN របស់អ្នកនឹងបង្ហាញបន្ទាប់ពីបង់ប្រាក់។"],
  ["profile","Import and connect","នាំចូល និងភ្ជាប់",
    "Choose your VPN app in the dashboard. Follow its import steps, select PN-CAM and connect.",
    "ជ្រើសកម្មវិធី VPN ក្នុងផ្ទាំងគណនី។ ធ្វើតាមជំហាននាំចូល រួចជ្រើស PN-CAM និងភ្ជាប់។"]
] as const;
const questions = (offer:TrialOffer|null) => [
  ["Who provides this VPN?","តើអ្នកណាផ្តល់សេវា VPN នេះ?",
    "PN-CAM runs the VPN and manages your account. We use Cloudflare Workers for web traffic and a Cloudflare Container for UDP traffic such as calls. Some TCP connections also use the container.",
    "PN-CAM ផ្តល់សេវា VPN និងគ្រប់គ្រងគណនីរបស់អ្នក។ យើងប្រើ Cloudflare Workers សម្រាប់ចរាចរណ៍វេប និង Cloudflare Container សម្រាប់ចរាចរណ៍ UDP ដូចជាការហៅទូរសព្ទ និងការភ្ជាប់ TCP មួយចំនួន។"],
  ["Which devices can I use?","តើខ្ញុំអាចប្រើឧបករណ៍អ្វីខ្លះ?",
    "For iPhone or iPad, try Happ, V2Box, V2Box Pro or Shadowrocket. On Android, use v2rayNG, V2Box or NetMod. For Windows, macOS or Linux, use v2rayN. Other VLESS apps can use the private link if they support WebSocket and TLS.",
    "លើ iPhone ឬ iPad ប្រើ Happ, V2Box, V2Box Pro ឬ Shadowrocket។ លើ Android ប្រើ v2rayNG, V2Box ឬ NetMod។ លើ Windows, macOS ឬ Linux ប្រើ v2rayN។ កម្មវិធី VLESS ផ្សេងទៀតអាចប្រើតំណឯកជនបាន បើគាំទ្រ WebSocket និង TLS។"],
  ["How many devices can I use?","តើខ្ញុំអាចប្រើបានប៉ុន្មានឧបករណ៍?",
    "Paid plans include three public IPs at once. Devices sharing a public IP count as one. To request more, select Ask admin for more IPs in your account.",
    "គម្រោងបង់ប្រាក់អនុញ្ញាតឱ្យប្រើ IP សាធារណៈបីក្នុងពេលតែមួយ។ ឧបករណ៍ដែលមាន IP ដូចគ្នារាប់តែមួយ។ អ្នកអាចស្នើសុំបន្ថែម IP ពីគណនីរបស់អ្នក។"],
  ...(offer?[["How does the free trial work?","តើគម្រោងសាកល្បងដំណើរការយ៉ាងដូចម្តេច?",
    `Sign in with Telegram and tap Start free trial to get your VPN link instantly. Get ${offer.bytes/1e9} GB for ${daysText(offer.days)} with one public IP at a time. ${offer.cooldownDays?"Start another trial "+daysText(offer.cooldownDays)+" after expiry.":"You can start another trial immediately after expiry."}`,
    `ចូលតាម Telegram រួចចុច ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ ដើម្បីទទួលបានតំណ VPN ភ្លាមៗ។ ទទួលបាន ${offer.bytes/1e9} GB សម្រាប់ ${offer.days} ថ្ងៃ ដោយប្រើ IP សាធារណៈមួយក្នុងពេលតែមួយ។ ${offer.cooldownDays?"អាចសាកល្បងម្ដងទៀត "+offer.cooldownDays+" ថ្ងៃក្រោយផុតកំណត់។":"អាចសាកល្បងម្ដងទៀតភ្លាមៗក្រោយផុតកំណត់។"}`]]:[]),
  ["When will I be charged?","តើខ្ញុំត្រូវបង់ប្រាក់នៅពេលណា?",
    "Viewing plans and signing in are free. A paid plan requires a separate checkout with KHPAY (ABA KHQR) when available. You can check payment status in your dashboard.",
    "ការមើលគម្រោង និងការចូលគណនីមិនគិតថ្លៃទេ។ គម្រោងបង់ប្រាក់ត្រូវការការទូទាត់តាម KHPAY (ABA KHQR) នៅពេលអាចប្រើបាន។ អ្នកអាចពិនិត្យស្ថានភាពទូទាត់ក្នុងផ្ទាំងគណនី។"],
  ["What should I keep private?","តើខ្ញុំត្រូវរក្សាអ្វីជាសម្ងាត់?",
    "Your VPN link and QR code give access to your plan. Only import them on devices you trust. PN-CAM uses your public IP and traffic totals to enforce plan limits.",
    "តំណ VPN និងកូដ QR ផ្តល់សិទ្ធិប្រើគម្រោងរបស់អ្នក។ នាំចូលតែលើឧបករណ៍ដែលអ្នកទុកចិត្ត។ PN-CAM ប្រើ IP សាធារណៈ និងបរិមាណទិន្នន័យ ដើម្បីគ្រប់គ្រងកម្រិតប្រើប្រាស់។"]
];

// A Worker can also be reached through a secondary hostname. Sign in on the
// configured origin so the host-only Telegram session cookie stays there.
function portalURL(origin?:string) {
  if (origin) {
    try {
      const url = new URL(origin);
      if (url.protocol==="https:" && /^[a-z0-9.-]+$/.test(url.hostname)) return url.origin+"/portal";
    } catch { /* The portal will report any configuration error. */ }
  }
  return "/portal";
}
export function landingPage(origin?: string, head=false,offer:TrialOffer|null=defaultOffer) {
  const intro=label("Browse, stream and make calls with PN‑CAM VPN on your phone or computer.","រុករកវេប មើលវីដេអូ និងហៅទូរសព្ទជាមួយ PN-CAM VPN លើទូរសព្ទ ឬកុំព្យូទ័រ។");
  const promotion=offer&&(offer.headline||offer.headlineKm)
    ?label(escapeCopy(offer.headline||"Free trial"),escapeCopy(offer.headlineKm||offer.headline)):"";
  const nonce=randomHex(24);
  const portal=portalURL(origin);
  const html=head?null:`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">${favicon}<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PN-CAM VPN · Plans${offer?" and free trial":""}</title>
<meta name="description" content="Explore PN-CAM VPN for your phone or computer. Compare plans and connect with a VLESS app.">
<style nonce="${nonce}">${horizonStyles}${pageStyles}${supportStyles}</style></head>
<body id="home">
<header><div class="wrap top">
  ${brand}
  <nav id="nav">${navLinks}</nav>
  <div class="tools">${motionToggle}<button id="language" aria-label="Switch language" type="button">${icon("globe")}<span lang="km">ខ្មែរ</span></button>
    <a class="button primary login" href="${portal}">${icon("plane")}${label("Sign in","ចូលគណនី")}</a>
    <button id="menu" aria-label="Menu" aria-expanded="false" aria-controls="nav" type="button">${icon("menu")}</button>
  </div>
</div></header>
<main><section class="wrap hero">
  <div class="hero-art" aria-hidden="true"></div>
  <div class="intro">
    <a class="built" href="#provider"><svg viewBox="0 0 40 22" aria-hidden="true"><path fill="#f6821f" d="M1 20q-1-6 5-7a5 5 0 0 1 7-5 10 10 0 0 1 19 4l-3 7H1"/><path fill="#ffaf46" d="M30 20l3-8q7 0 7 8Z"/><path d="M8 16h18q4 0 6-4" fill="none" stroke="white" stroke-width="1.2"/></svg>${label("Built on Cloudflare","ដំណើរការលើ Cloudflare")}</a>
    <h1>${label("Your everyday","សេវា VPN")}<br><em>${label("VPN, simplified.","ងាយស្រួលប្រើ")}</em></h1>
    <p>${intro} ${offer?label(`Try ${offer.bytes/1e9} GB free for ${daysText(offer.days)}.`,`សាកល្បងឥតគិតថ្លៃ ${offer.bytes/1e9} GB រយៈពេល ${offer.days} ថ្ងៃ។`):""}</p>
    <div class="actions">${offer?`<a class="button primary" href="${portal}?plan=trial">${label("Start free trial","ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ")}${icon("arrow")}</a>`:""}
    <a class="button secondary" href="#plan">${label("View plans","មើលគម្រោង")}${icon("down")}</a></div>
    <div class="note">${icon("check")}${label("No credit card required","មិនតម្រូវឱ្យមានកាតឥណទាន")}</div>
  </div>
</section>
<section id="plan" class="section" aria-labelledby="plans-heading">
  <div class="wrap">
  <div class="plan-intro">
    ${networkScene("")}
    <h2 id="plans-heading">${label("Choose your VPN plan","ជ្រើសរើសគម្រោង VPN")}</h2>
  <p>${label("Pay once, with no auto-renewal.","បង់ប្រាក់តែម្ដង ដោយគ្មានការបន្តស្វ័យប្រវត្តិ។")}</p>
  ${supportLink}
  </div>
  ${offer&&promotion?`<a class="promo" href="${portal}?plan=trial">${icon("gift")}<div><strong>${promotion}</strong><small>${offer.bytes/1e9} GB · ${label(daysText(offer.days),offer.days+" ថ្ងៃ")} · ${label("Start instantly","ចាប់ផ្ដើមភ្លាមៗ")}</small></div>${icon("arrow")}</a>`:""}
  <div class="tiers${offer?"":" paid-only"}">${pricing(portal,offer)}</div>
  <a class="guide-link" href="#setup">${label("How to get connected","របៀបភ្ជាប់ VPN")}${icon("down")}</a>
  </div>
</section>
<section id="setup" class="section">
  <div class="wrap"><h2>${label("How it works","របៀបប្រើប្រាស់")}</h2>
  <ol>${setup(!!offer).map(([key,en,km,detail,translation])=>`<li><div class="symbol">${icon(key)}</div>
  <h3>${label(en,km)}</h3><p>${label(detail,translation)}</p></li>`).join("")}</ol>
  <a class="button primary" href="${portal}">${icon("plane")}${label("Continue with Telegram","បន្តតាម Telegram")}</a></div>
</section>
<section id="faq" class="wrap section">
  <h2>${label("Frequently asked questions","សំណួរដែលសួរញឹកញាប់")}</h2>
  ${questions(offer).map(([en,km,answer,translation],i)=>`<details${i===0?' id="provider" open':""}><summary>${label(en,km)}${icon("plus")}</summary><p>${label(answer,translation)}</p></details>`).join("")}
  ${supportLink}
</section>
</main>
<footer><div class="wrap">${brand}<a href="#plan">${label("Plans","គម្រោង")}</a><a href="#faq">${label("FAQ","សំណួរញឹកញាប់")}</a>
  <a href="${portal}">${label("My account","គណនីរបស់ខ្ញុំ")}</a></div></footer>
<script nonce="${nonce}">${pageScript}\n${horizonScript}</script></body></html>`;
  return new Response(html,{headers:{
    "Content-Type":"text/html; charset=utf-8",
    "Cache-Control":"public, max-age=0, must-revalidate",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; font-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  }});
}
