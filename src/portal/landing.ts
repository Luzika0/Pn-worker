import { PLANS } from "./plans";
import { TRIAL } from "./subscriptions";
import { randomHex } from "./crypto";
import shield from "./art/shield.webp?inline";
import cloud from "./art/cloud.webp?inline";
import aqua from "./art/aqua.webp?inline";
import bolt from "./art/bolt.webp?inline";
import violet from "./art/violet.webp?inline";
import crystal from "./art/crystal.webp?inline";
import { horizon, horizonStyles, horizonScript } from "./horizon";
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
  plane: "M21.7 3 2 11l6.4 2.1L17 7l-6.3 7.4 7.6 5.5L21.7 3Z",
  bolt:"M14 2 4 14h7l-1 8 10-12h-7l1-8Z",
  menu:"M3 6h18M3 12h18M3 18h18",
  plus:"M5 12h14M12 5v14",
  profile:"M6 21H5a2 2 0 0 1-2-2v-3m0-8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 12l3 3 5-6"
};
function icon(name: keyof typeof paths) {
  return `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
const brand = `<a href="#home" class="brand" aria-label="PN-CAM"><svg width="35" height="38" viewBox="0 0 32 36" aria-hidden="true">
  <path fill="#245cff" d="M16 0 31 6V16Q30 28 16 36 2 28 1 16V6Z"/><path fill="white" d="M6 22 15 8 26 22H21L15 15 11 22Z"/></svg>PN-CAM</a>`;
const navLinks = `<a href="#home">${label("Home","ទំព័រដើម")}</a>
  <a href="#plan">${label("Plans","គម្រោង")}</a>
  <a href="#setup">${label("How it works","របៀបប្រើ")}</a>
  <a href="#faq">${label("FAQ","សំណួរញឹកញាប់")}</a>`;
const gb = TRIAL.bytes / 1e9;
const durations = {"14d":"១៤ ថ្ងៃ", "1m":"១ ខែ", "3m":"៣ ខែ"};
const planIcons = {trial:aqua,"14d":bolt,"1m":violet,"3m":crystal};
function pricing(portal: string) {
  return [{...TRIAL,cents:0}, ...PLANS].map(plan => {
    const trial=plan.id==="trial", best=plan.id==="3m";
    const title=label(plan.label, plan.id==="trial"?"ឥតគិតថ្លៃ":durations[plan.id]);
    const data=trial?label(`${gb} GB of data`,`ទិន្នន័យ ${gb} GB`):label("Unlimited data","ទិន្នន័យគ្មានកំណត់");
    const time=label(`${plan.days} days of access`,`ប្រើបាន ${plan.days} ថ្ងៃ`);
    return `<article class="tier${best?" featured":""}">
      ${best?`<div class="ribbon">${label("Best value","ចំណេញបំផុត")}</div>`:""}
      <h3 id="title-${plan.id}"><img alt="" width="70" height="70" src="${planIcons[plan.id]}">${title}</h3>
      <div class="price">$${trial?"0":(plan.cents/100).toFixed(2)} <small>USD</small></div>
      <ul><li>${icon("check")}${time}</li><li>${icon("check")}${data}</li>
      <li>${icon("check")}${trial?label("1 IP at a time","IP មួយក្នុងពេលតែមួយ"):label("One-time payment","ទូទាត់តែម្តង")}</li></ul>
      <a href="${portal}?plan=${plan.id}" class="button ${best?"primary":"secondary"}" aria-labelledby="action-${plan.id} title-${plan.id}">
        <span id="action-${plan.id}">${trial?label("Start free trial","សាកល្បងឥតគិតថ្លៃ"):label("Choose plan","ជ្រើសគម្រោង")}</span>${icon("arrow")}
      </a>
    </article>`;
  }).join("");
}
const artwork = `<div class="stage" aria-hidden="true"><div class="scene">
  <div class="halo"></div><div class="shadow"></div>
  <div class="orbit orbit-a"><b></b></div><div class="orbit orbit-b"><b></b></div>
  <img class="cloud-back" src="${cloud}" alt="">
  <img class="shield" src="${shield}" alt="" fetchpriority="high">
  <div class="orbit orbit-front"></div>
  <img class="cloud-front" src="${cloud}" alt="">
  <b class="bead"></b><i class="spark one"></i><i class="spark two"></i><i class="spark three"></i>
</div></div>`;

const setup = [
  ["plane","Sign in with Telegram","ចូលតាម Telegram",
    "Use your Telegram account to open your personal PN-CAM dashboard.",
    "ប្រើគណនី Telegram របស់អ្នកដើម្បីបើកផ្ទាំងគ្រប់គ្រងផ្ទាល់ខ្លួននៅ PN-CAM។"],
  ["bolt","Activate a plan","បើកដំណើរការគម្រោង",
    "Start a free trial if eligible or buy a plan. Your VPN link appears automatically.",
    "ចាប់ផ្ដើមសាកល្បងបើអ្នកមានសិទ្ធិ ឬទូទាត់ប្រាក់។ តំណ VPN របស់អ្នកនឹងបង្ហាញដោយស្វ័យប្រវត្តិ។"],
  ["profile","Import and connect","នាំចូល និងភ្ជាប់",
    "Copy your link or scan the QR code in a VLESS app. Select PN-CAM and tap Connect.",
    "ចម្លងតំណ ឬស្កេនកូដ QR ក្នុងកម្មវិធី VLESS។ ជ្រើស PN-CAM រួចចុចភ្ជាប់។"]
] as const;
const questions = [
  ["Who provides this VPN?","តើអ្នកណាផ្តល់សេវា VPN នេះ?",
    "PN-CAM runs the VPN and manages your account. We use Cloudflare Workers for web traffic and a Cloudflare Container for UDP traffic such as calls. Some TCP connections also use the container.",
    "PN-CAM ផ្តល់សេវា VPN និងគ្រប់គ្រងគណនីរបស់អ្នក។ យើងប្រើ Cloudflare Workers សម្រាប់ចរាចរណ៍វេប និង Cloudflare Container សម្រាប់ចរាចរណ៍ UDP ដូចជាការហៅទូរសព្ទ និងការភ្ជាប់ TCP មួយចំនួន។"],
  ["Which devices can I use?","តើខ្ញុំអាចប្រើឧបករណ៍អ្វីខ្លះ?",
    "Use a VLESS app that supports WebSocket and TLS on your phone or computer. For example, import your link in v2rayNG on Android or v2rayN on Windows.",
    "ប្រើកម្មវិធី VLESS ដែលគាំទ្រ WebSocket និង TLS លើទូរសព្ទ ឬកុំព្យូទ័រ។ ឧទាហរណ៍ នាំចូលតំណក្នុង v2rayNG លើ Android ឬ v2rayN លើ Windows។"],
  ["How does the free trial work?","តើគម្រោងសាកល្បងដំណើរការយ៉ាងដូចម្តេច?",
    `Get ${gb} GB for ${TRIAL.days} days with one public IP at a time. Disconnect before switching networks. You can claim another trial ${TRIAL.cooldownDays} days after it expires if your account is eligible.`,
    `ទទួលបាន ${gb} GB សម្រាប់ ${TRIAL.days} ថ្ងៃ ដោយប្រើ IP សាធារណៈមួយក្នុងពេលតែមួយ។ សូមផ្ដាច់មុនប្ដូរបណ្ដាញ។ បើមានសិទ្ធិ អ្នកអាចសាកល្បងម្ដងទៀតក្រោយផុតកំណត់ ${TRIAL.cooldownDays} ថ្ងៃ។`],
  ["When will I be charged?","តើខ្ញុំត្រូវបង់ប្រាក់នៅពេលណា?",
    "Viewing plans and signing in are free. A paid plan requires a separate checkout with ABA PayWay when available. You can check payment status in your dashboard.",
    "ការមើលគម្រោង និងការចូលគណនីមិនគិតថ្លៃទេ។ គម្រោងបង់ប្រាក់ត្រូវការការទូទាត់តាម ABA PayWay នៅពេលអាចប្រើបាន។ អ្នកអាចពិនិត្យស្ថានភាពទូទាត់ក្នុងផ្ទាំងគណនី។"],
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
export function landingPage(origin?: string, head=false) {
  const nonce=randomHex(24);
  const portal=portalURL(origin);
  const html=head?null:`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PN-CAM VPN · Plans and free trial</title>
<meta name="description" content="Explore PN-CAM VPN for your phone or computer. Compare plans, try ${gb} GB free for ${TRIAL.days} days and connect with a VLESS app.">
<style nonce="${nonce}">${horizonStyles}${pageStyles}</style></head>
<body id="home">
<header><div class="wrap top">
  ${brand}
  <nav id="nav">${navLinks}</nav>
  <div class="tools"><button id="language" aria-label="Switch language" type="button">${icon("globe")}<span lang="km">ខ្មែរ</span></button>
    <a class="button primary login" href="${portal}">${icon("plane")}${label("Sign in","ចូលគណនី")}</a>
    <button id="menu" aria-label="Menu" aria-expanded="false" aria-controls="nav" type="button">${icon("menu")}</button>
  </div>
</div></header>
<main><div class="sky"><section class="wrap hero">
  <div class="intro">
    <a class="built" href="#provider"><svg viewBox="0 0 40 22" aria-hidden="true"><path fill="#f6821f" d="M1 20q-1-6 5-7a5 5 0 0 1 7-5 10 10 0 0 1 19 4l-3 7H1"/><path fill="#ffaf46" d="M30 20l3-8q7 0 7 8Z"/><path d="M8 16h18q4 0 6-4" fill="none" stroke="white" stroke-width="1.2"/></svg>${label("Built on Cloudflare","ដំណើរការលើ Cloudflare")}</a>
    <h1>${label("Your everyday","សេវា VPN")}<br><em>${label("VPN, simplified.","ងាយស្រួលប្រើ")}</em></h1>
    <p>${label(`Browse, stream and make calls with PN‑CAM VPN on your phone or computer. Try ${gb} GB free for ${TRIAL.days} days.`,`រុករកវេប មើលវីដេអូ និងហៅទូរសព្ទជាមួយ PN-CAM VPN លើទូរសព្ទ ឬកុំព្យូទ័រ។ សាកល្បងឥតគិតថ្លៃ ${gb} GB រយៈពេល ${TRIAL.days} ថ្ងៃ។`)}</p>
    <div class="actions"><a class="button primary" href="${portal}?plan=trial">${label("Start free trial","សាកល្បងឥតគិតថ្លៃ")}${icon("arrow")}</a>
    <a class="button secondary" href="#plan">${label("View plans","មើលគម្រោង")}${icon("down")}</a></div>
    <div class="note">${icon("check")}${label("No credit card required","មិនតម្រូវឱ្យមានកាតឥណទាន")}</div>
  </div>
  ${artwork}
</section></div>
<section id="plan" class="section" aria-labelledby="plans-heading">
  ${horizon}
  <div class="wrap">
  <h2 id="plans-heading">${label("Choose your VPN plan","ជ្រើសរើសគម្រោង VPN")}</h2>
  <p>${label("Start free or go unlimited. Pay once, with no auto-renewal.","សាកល្បងឥតគិតថ្លៃ ឬបង់ប្រាក់តែម្ដង ដោយគ្មានការបន្តស្វ័យប្រវត្តិ។")}</p>
  <div class="tiers">${pricing(portal)}</div>
  <a class="guide-link" href="#setup">${label("How to get connected","របៀបភ្ជាប់ VPN")}${icon("down")}</a>
  </div>
</section>
<section id="setup" class="tint section">
  <div class="wrap"><h2>${label("How it works","របៀបប្រើប្រាស់")}</h2>
  <ol>${setup.map(([key,en,km,detail,translation])=>`<li><div class="symbol">${icon(key)}</div>
  <h3>${label(en,km)}</h3><p>${label(detail,translation)}</p></li>`).join("")}</ol>
  <a class="button primary" href="${portal}">${icon("plane")}${label("Continue with Telegram","បន្តតាម Telegram")}</a></div>
</section>
<section id="faq" class="wrap section">
  <h2>${label("Frequently asked questions","សំណួរដែលសួរញឹកញាប់")}</h2>
  ${questions.map(([en,km,answer,translation],i)=>`<details${i===0?' id="provider" open':""}><summary>${label(en,km)}${icon("plus")}</summary><p>${label(answer,translation)}</p></details>`).join("")}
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
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  }});
}
