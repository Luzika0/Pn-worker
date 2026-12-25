import { TRIAL } from "./subscriptions";
import { horizon } from "./horizon";

const plane = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.5 3.3 2.3 10.8c-1.4.5-1.4 1.3-.25 1.65l4.95 1.5 11.45-7.2c.5-.28.94-.12.56.22L9.7 15.4l-.35 4.91c.51 0 .76-.24 1.04-.51l2.48-2.4 5.14 3.8c.94.52 1.6.24 1.83-.87l3.08-15.51c.32-1.38-.5-1.98-1.42-1.52Z"/></svg>`;

export const signInStyles = `
body.guest{background:#091740}
.guest header{position:relative;background:white;border:0}
.guest nav{width:min(1140px,88%);height:82px;gap:24px}
.guest .brand{font-size:23px;color:#0b1e46;letter-spacing:-1px}
.guest .brand svg{width:35px;height:38px}
.guest .brand path:first-child{fill:#245cff}
.guest #lang{color:#0b1e46;font-weight:600;background:transparent;gap:7px;padding:4px}
.guest #lang svg{width:18px;fill:none;stroke:currentColor;stroke-width:1.8}
#viewPlans{display:none} .guest #viewPlans{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:7px 18px;background:#ecf3ff;color:#194fcf;border-radius:12px}
.guest #viewPlans:hover{background:#dbeaff}
.guest main{width:100%;margin:0;padding:0;isolation:isolate;position:relative;display:grid;min-height:calc(100vh - 82px);min-height:calc(100svh - 82px)}
body:not(.guest) main>.horizon{display:none}
.guest main>.horizon{z-index:-1;background:radial-gradient(ellipse 50% 92% at 24% 52%,#1649bead,transparent 86%),radial-gradient(ellipse 55% 57% at 98% 96%,#461b8c,transparent),linear-gradient(145deg,#050f33,#101954 65%,#11103a)}
.guest main>.horizon .planet{left:calc(50% - min(21vw,296px));top:50%;width:min(61vw,95vh,900px)}
.guest #loading{margin:auto;color:#fff;font-weight:550}
.guest #notice{position:absolute;top:12px;left:50%;transform:translateX(-50%);background:white;color:#9f2632;box-shadow:0 4px 24px #06133328;width:min(80%,500px);text-align:center}
#signin{width:min(1140px,88%);margin:auto;display:flex;justify-content:flex-end;align-items:center;padding:50px 0}
.sign-card{max-width:446px;width:45%;padding:35px 36px 31px;border:1px solid #ffffffd6;border-radius:28px;text-align:center;
background:linear-gradient(155deg,#eef5ff,#fff 42%);box-shadow:0 25px 78px #04093261,0 1px 1px #fff7 inset;color:#0b1e46}
.plane-orbit{width:88px;height:88px;border-radius:50%;display:grid;place-items:center;position:relative;margin:0 auto 20px;
background:#d6efffa3;box-shadow:0 0 0 9px #e4f3ff82}
.plane-orbit svg{width:70px;height:70px;padding:15px 19px 17px 14px;box-sizing:border-box;overflow:visible;display:block;color:white;border-radius:50%;
background:linear-gradient(150deg,#49cbff,#047fc7);box-shadow:inset 0 2px 3px #ffffff75,0 7px 16px #267bc53d}
.plane-orbit:before,.plane-orbit:after{content:"";width:17px;aspect-ratio:1;background:#6d96fa;position:absolute;left:-24px;top:16px;clip-path:polygon(50% 0,61% 37%,100% 50%,61% 63%,50% 100%,39% 63%,0 50%,39% 37%)}
.plane-orbit:after{left:auto;right:-20px;top:54px;width:13px}
#signin h1{font-size:clamp(26px,2.4vw,32px);font-weight:760;letter-spacing:-1.2px}
#signin p{line-height:1.55;color:#546784;font-size:16px;margin:10px auto 24px;max-width:330px;text-wrap:balance}
.offer{border:1px solid #dce6f8;padding:14px 16px;background:#f5f8ff;border-radius:16px;display:flex;align-items:center;gap:12px;text-align:left}
.offer svg{flex:0 0 34px;color:#325de6;width:34px}
.offer strong,.offer small{display:block;line-height:1.5}
.offer strong{font-size:16px;color:#182b5b}
.offer a{color:#1d53d9;margin-left:auto;font-size:14px;padding-block:7px}
.offer a:hover{text-decoration:underline}
#signin .btn{width:100%;min-height:55px;font-size:16px;margin:20px 0 18px;gap:10px;
background:linear-gradient(110deg,#007cbd,#1464b9);box-shadow:0 6px 16px #1a79cc30;border-radius:14px}
#signin .btn svg{width:21px;height:21px}
.sign-help{border-top:1px solid #e5ecf8;padding-top:17px;color:#526484;display:block;line-height:1.6;text-wrap:balance}
html:lang(km) #signin h1{letter-spacing:0;font-size:26px;line-height:1.6}
html:lang(km) #signin p,html:lang(km) #signin small{line-height:1.85}
@media(prefers-reduced-motion:no-preference){
  @keyframes arrive{from{opacity:0;transform:translateY(9px)}}
  .sign-card{animation:arrive .35s ease-out}
  #signin .btn{transition:transform .2s,box-shadow .2s}
  #signin .btn:hover{transform:translateY(-2px);box-shadow:0 8px 22px #1a79cc4a}
}
@media(max-width:1060px){
  #signin{width:92%}
  .sign-card{padding-inline:24px;width:47%}
  .guest nav{width:92%}
}
@media(max-width:820px){
  .guest nav{height:68px;gap:12px}
  .guest main{min-height:calc(100vh - 68px);min-height:calc(100svh - 68px)}
  .guest .brand{font-size:19px;gap:6px}
  .guest .brand svg{width:28px;height:32px}
  #signin{justify-content:center;padding:clamp(146px,24svh,225px) 0 34px}
  .sign-card{width:100%;padding:26px 24px 24px}
  .guest main>.horizon .planet{left:50%;width:clamp(420px,100vw,620px);top:clamp(210px,50vw,310px)}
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
@media(max-height:620px) and (max-width:820px){#signin{padding-top:92px}}
`;

export const signInPanel = `
${horizon}
<section id="signin" hidden aria-labelledby="signHeading">
  <div class="sign-card">
    <div class="plane-orbit">${plane}</div>
    <h1 id="signHeading" data-km="ចូលគណនី PN-CAM">Sign in to PN-CAM</h1>
    <p data-km="យកតំណ VPN ពិនិត្យការប្រើប្រាស់ និងគ្រប់គ្រងគម្រោងរបស់អ្នក។">Get your VPN link, check usage and manage your plan.</p>
    <div id="offer" class="offer" hidden>
      <svg viewBox="0 0 36 38" aria-hidden="true"><path d="M18 1 34 7v10q0 11-16 20Q2 28 2 17V7Z" fill="#deebff"/><path d="M18 4 31 9v8q0 9-13 16Q5 26 5 17V9Z" fill="currentColor"/><path fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8" d="m12 18 4 4 8-9"/></svg>
      <div><small id="passTitle" data-km="សាកល្បងឥតគិតថ្លៃ">Free trial</small>
        <strong id="passTerms" data-km="${TRIAL.days} ថ្ងៃ · ${TRIAL.bytes/1e9} GB">${TRIAL.days} days · ${TRIAL.bytes/1e9} GB</strong>
      </div>
      <a href="/#plan" data-km="ប្ដូរគម្រោង">Change</a>
    </div>
    <a class="btn" href="/api/portal/login/telegram">${plane}<span data-km="បន្តតាម Telegram">Continue with Telegram</span></a>
    <small class="sign-help" data-km="បើមានគម្រោងរួចហើយ សូមប្រើគណនី Telegram ដដែល។">Already have a plan? Use the same Telegram account you signed up with.</small>
  </div>
</section>`;
