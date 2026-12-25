import { escapeCopy, type TrialOffer } from "./trial-offer";
import { horizon } from "./horizon";

const plane = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.5 3.3 2.3 10.8c-1.4.5-1.4 1.3-.25 1.65l4.95 1.5 11.45-7.2c.5-.28.94-.12.56.22L9.7 15.4l-.35 4.91c.51 0 .76-.24 1.04-.51l2.48-2.4 5.14 3.8c.94.52 1.6.24 1.83-.87l3.08-15.51c.32-1.38-.5-1.98-1.42-1.52Z"/></svg>`;

export const signInStyles = `
body.guest{background:var(--azure)}
.guest header{position:relative;background:white;border:0}
.guest nav{width:min(1140px,88%);min-height:82px;height:auto;gap:24px;padding-block:8px}
.guest .brand{font-size:23px;color:var(--ink);letter-spacing:-1px}
.guest .brand svg{width:35px;height:38px}

.guest #lang{color:var(--ink);font-weight:600;background:transparent;gap:7px;padding:4px}
.guest #lang svg{width:18px;fill:none;stroke:currentColor;stroke-width:1.8}
#viewPlans{display:none} .guest #viewPlans{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:7px 18px;background:#fff4dd;color:var(--accent);border-radius:12px}
.guest #viewPlans:hover{background:#ffebcb}
.guest main{width:100%;margin:0;padding:0;isolation:isolate;position:relative;display:grid;min-height:calc(100vh - 82px);min-height:calc(100svh - 82px)}
body:not(.guest) main>.horizon{display:none}
.guest main>.horizon{z-index:-1}
.guest main>.horizon .network{left:calc(50% - min(22vw,296px));height:min(49vw,73svh,590px)}
.guest #loading{margin:auto;color:var(--ink);font-weight:550}
.guest #notice{position:absolute;top:12px;left:50%;transform:translateX(-50%);background:white;color:#9f2632;box-shadow:0 4px 24px #06133328;width:min(80%,500px);text-align:center}
#signin{pointer-events:none;width:min(1140px,88%);margin:auto;display:flex;justify-content:flex-end;align-items:center;padding:50px 0}
.sign-card{pointer-events:auto;max-width:446px;width:45%;padding:35px 36px 31px;border:1px solid #c7e1e3;border-radius:28px;text-align:center;
background:white;box-shadow:0 20px 60px #0b565a16;color:var(--ink)}
.plane-orbit{width:88px;height:88px;border-radius:50%;display:grid;place-items:center;position:relative;margin:0 auto 20px;
background:#fff0d6;box-shadow:0 0 0 9px #ffedd785}
.plane-orbit svg{width:70px;height:70px;padding:15px 19px 17px 14px;box-sizing:border-box;overflow:visible;display:block;color:white;border-radius:50%;
background:linear-gradient(150deg,#ffae32,#ef7100);box-shadow:inset 0 2px 3px #ffffff75,0 7px 16px #d46e0026}
.plane-orbit:before,.plane-orbit:after{content:"";width:17px;aspect-ratio:1;background:#ffae2d;position:absolute;left:-24px;top:16px;clip-path:polygon(50% 0,61% 37%,100% 50%,61% 63%,50% 100%,39% 63%,0 50%,39% 37%)}
.plane-orbit:after{left:auto;right:-20px;top:54px;width:13px}
#signin h1{font-size:clamp(26px,2.4vw,32px);font-weight:760;letter-spacing:-1.2px}
#signin p{line-height:1.55;color:#425e69;font-size:16px;margin:10px auto 24px;max-width:330px;text-wrap:balance}
.offer{border:1px solid #cae3e5;padding:14px 16px;background:#f4ffff;border-radius:16px;display:flex;align-items:center;gap:12px;text-align:left}
.offer svg{flex:0 0 34px;color:#eb7800;width:34px}
.offer div{min-width:0;overflow-wrap:anywhere}
.offer strong,.offer small{display:block;line-height:1.5}
.offer strong{font-size:16px;color:var(--ink)}
.offer a{color:var(--accent);margin-left:auto;font-size:14px;padding-block:7px}
.offer a:hover{text-decoration:underline}
#signin .btn{width:100%;min-height:55px;font-size:16px;margin:20px 0 18px;gap:10px;
background:var(--orange);color:#291a07;box-shadow:0 6px 16px #c76b001c;border-radius:14px}
#signin .btn svg{width:21px;height:21px}
.sign-help{border-top:1px solid #d8ebec;padding-top:17px;color:#485f67;display:block;line-height:1.6;text-wrap:balance}
html:lang(km) #signin h1{letter-spacing:0;font-size:26px;line-height:1.6}
html:lang(km) #signin p,html:lang(km) #signin small{line-height:1.85}
@media(prefers-reduced-motion:no-preference){
  @keyframes arrive{from{opacity:0;transform:translateY(9px)}}
  .sign-card{animation:arrive .35s ease-out}
  #signin .btn{transition:transform .2s,box-shadow .2s}
  #signin .btn:hover{transform:translateY(-2px);box-shadow:0 8px 22px #e17e002e}
}
@media(max-width:1060px){
  #signin{width:92%}
  .sign-card{padding-inline:24px;width:47%}
  .guest nav{width:92%}
}
@media(max-width:820px){
  .guest nav{min-height:68px;gap:12px}
  .guest main{min-height:calc(100vh - 68px);min-height:calc(100svh - 68px)}
  .guest .brand{font-size:19px;gap:6px}
  .guest .brand svg{width:28px;height:32px}
  .guest main{--scene:clamp(148px,26svh,295px)}
  #signin{justify-content:center;padding:calc(var(--scene) + 16px) 0 34px}
  .sign-card{width:100%;padding:26px 24px 24px}
  .guest main>.horizon .network{left:50%;top:calc(var(--scene)*.5 + 6px);height:var(--scene)}
  .plane-orbit{height:68px;width:68px;margin-bottom:15px}
  .plane-orbit svg{width:54px;height:54px;padding:11px 14px 12px 10px}
  #signin p{font-size:15px;margin:7px auto 19px}
  #signin .btn{margin:16px 0}
}
@media(max-width:480px){
  .guest nav{gap:10px}
  .guest #viewPlans{min-height:39px;padding:7px 11px;font-size:13px}
  .guest #lang{font-size:13px}
  .guest .brand{font-size:18px}
  .sign-card{padding-inline:19px;border-radius:22px}
  .offer{gap:9px;padding:12px}
  .offer strong{font-size:15px}
  #signin .btn{font-size:15px}
}
@media(max-width:380px){
  .guest #lang svg,.offer svg{display:none}
  .guest nav{gap:7px}
  .guest .brand{font-size:17px}
  #signin h1,html:lang(km) #signin h1{font-size:22px}
  .sign-card{padding-inline:14px}
  html:lang(km) #signin .offer strong{font-size:13px}
}
@media(max-width:460px) and (max-height:740px){
  .guest main{--scene:clamp(112px,20svh,148px)}
  .sign-card{padding-block:18px}
  .plane-orbit{height:54px;width:54px;margin-bottom:12px}
  .plane-orbit svg{width:46px;height:46px}
  #signin p{margin-bottom:12px}
  #signin .btn{min-height:48px;margin:12px 0}
  .sign-help{padding-top:12px}
}
@media(max-width:319px){
  .guest .brand{font-size:0;gap:0}
  .offer{flex-wrap:wrap}
}
@media(max-height:620px) and (orientation:landscape){
  .guest nav{min-height:54px;padding-block:5px}
  .guest main{min-height:calc(100svh - 54px);--scene:0px}
  #signin{width:94%;padding:10px 0 16px;justify-content:flex-end}
  .sign-card{width:min(62%,430px);padding:13px 18px;border-radius:18px}
  .guest main>.horizon .network{left:18%;top:48%;height:min(35vw,64svh)}
  .guest .motion-toggle{top:8px;left:8px;right:auto}
  .plane-orbit{display:none}
  #signin h1,html:lang(km) #signin h1{font-size:21px;line-height:1.4}
  #signin p,html:lang(km) #signin p{font-size:14px;line-height:1.45;margin:5px auto 9px}
  #signin .btn{font-size:14px;min-height:44px;margin:9px 0;padding:8px 6px}
  .offer{padding:6px 10px;gap:8px}.offer svg{display:none}
  .offer strong,.offer a{font-size:14px}
  .sign-help{padding-top:8px}
}
@media(max-height:620px) and (max-width:509px) and (orientation:landscape){
  .guest main>.horizon{display:none}
  #signin{justify-content:center}.sign-card{width:100%}
  .guest .motion-toggle{display:none}
}
`;

export function signInPanel(offer:TrialOffer|null){
  const days=offer?.days??0,gb=(offer?.bytes??0)/1e9;
  return `
${horizon}
<section id="signin" hidden aria-labelledby="signHeading">
  <div class="sign-card">
    <div class="plane-orbit">${plane}</div>
    <h1 id="signHeading" data-km="ចូលគណនី PN-CAM">Sign in to PN-CAM</h1>
    <p data-km="យកតំណ VPN ពិនិត្យការប្រើប្រាស់ និងគ្រប់គ្រងគម្រោងរបស់អ្នក។">Get your VPN link, check usage and manage your plan.</p>
    <div id="offer" data-trial="${offer?1:0}" class="offer" hidden>
      <svg viewBox="0 0 36 38" aria-hidden="true"><path d="M18 1 34 7v10q0 11-16 20Q2 28 2 17V7Z" fill="#ffe4ba"/><path d="M18 4 31 9v8q0 9-13 16Q5 26 5 17V9Z" fill="currentColor"/><path fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8" d="m12 18 4 4 8-9"/></svg>
      <div><small id="passTitle" data-km="${escapeCopy(offer?.headlineKm||offer?.headline||"សាកល្បងឥតគិតថ្លៃ")}">${escapeCopy(offer?.headline||"Free trial")}</small>
        <strong id="passTerms" data-km="${days} ថ្ងៃ · ${gb} GB">${days} ${days===1?"day":"days"} · ${gb} GB</strong>
      </div>
      <a href="/#plan" data-km="ប្ដូរគម្រោង">Change</a>
    </div>
    <a class="btn" href="/api/portal/login/telegram">${plane}<span data-km="បន្តតាម Telegram">Continue with Telegram</span></a>
    <small class="sign-help" data-km="បើមានគម្រោងរួចហើយ សូមប្រើគណនី Telegram ដដែល។">Already have a plan? Use the same Telegram account you signed up with.</small>
  </div>
</section>`;
}
