export const pageStyles = `
:root{color-scheme:light;--ink:#0b1e46;--blue:#235bfc;--muted:#4c5e7a;--line:#dde6f4}
*{box-sizing:border-box}
body{margin:0;font:16px/1.6 "Inter","Segoe UI",system-ui,"Noto Sans Khmer",sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased}
a,button{color:inherit;cursor:pointer;text-decoration:none;font:inherit}
button{background:none;border:0;padding:0}a:hover,button:hover{color:var(--blue)}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #138969;outline-offset:5px}
h1,h2,h3,p,ol,ul{margin:0;padding:0}
h1,h2,h3{font-weight:730;line-height:1.13}
p{color:var(--muted)}.wrap{width:min(1140px,88%);margin-inline:auto}
.icon{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.85;stroke-linejoin:round;stroke-linecap:round;flex-shrink:0}
.icon.plane{fill:currentColor;stroke-width:1.5}
.sky{background:radial-gradient(ellipse 53% 87% at 76% 51%,#c1dcff 0%,#e2eeff 52%,transparent 100%),linear-gradient(120deg,#f8fbff 20%,#edf6ff 90%);overflow:clip}
header{position:relative;z-index:3;border-bottom:1px solid #275dc410;background:#ffffffa6}
.top,.brand,nav,.tools,#language,.actions,.note,.button,.built,footer .wrap{display:flex;align-items:center}
.top{height:82px;justify-content:space-between}
.brand{gap:9px;font-size:23px;font-weight:850;letter-spacing:-1px;white-space:nowrap}
nav{gap:36px;font-size:15px;font-weight:550;color:#3a4b67}
nav a:first-child{color:var(--blue)}
.tools{gap:25px}#language{gap:7px;font-weight:600;font-size:14px;min-height:44px}
#language .icon{width:18px}#menu{display:none}
.button{justify-content:center;gap:12px;font-size:16px;font-weight:650;min-height:54px;padding:12px 25px;border-radius:14px;border:1px solid transparent;line-height:1.4;transition:transform .2s,box-shadow .2s}
.button:hover{transform:translateY(-2px)}
.primary{color:#fff;background:linear-gradient(120deg,#2869ff,#214ef1);box-shadow:0 7px 18px #205dee30,inset 0 1px #ffffff39}
.primary:hover{color:white;box-shadow:0 8px 22px #205dee50}
.login{min-height:44px;padding:10px 20px;font-size:15px;gap:9px;border-radius:12px}
.secondary{background:#ffffffb8;border-color:#cdd9ef;color:#142b54}
.secondary:hover{border-color:var(--blue)}
.hero{display:grid;align-items:center;grid-template-columns:51% 49%;padding:clamp(52px,5.2vw,76px) 0 clamp(58px,5.5vw,85px)}
.intro{isolation:isolate;z-index:1}
.built{gap:8px;font-size:14px;font-weight:600;line-height:1.2;width:fit-content;border-radius:50px;border:1px solid #d7e4f9;background:#ffffffcc;padding:8px 14px;color:#294372}
.built:hover{border-color:#8bb0f5}.built svg{width:25px}
h1{font-size:clamp(43px,5.3vw,74px);letter-spacing:-.051em;line-height:1.055;margin:22px 0 20px;font-weight:780}
em{font-style:normal;color:var(--blue)}
.intro p{max-width:480px;width:94%;font-size:clamp(16px,1.36vw,19px);line-height:1.61}
.actions{gap:14px;flex-wrap:wrap;margin:30px 0 16px}
.note{gap:8px;font-size:14px;color:#526684}
.note .icon,.tier .check{color:#008762;background:#dcf9f0;border-radius:50%;width:18px;height:18px;stroke-width:2.6;padding:1px}
/* The two renders sit at different depths. The orbit is split at the shield. */
.stage{position:relative;aspect-ratio:1.21;margin:-5% -5% -5% -4%;perspective:1100px;pointer-events:none}
.scene{position:absolute;inset:0;transform-style:preserve-3d;transition:transform .35s ease-out}
.scene>*{position:absolute;display:block;pointer-events:none;user-select:none}
.shield{width:68%;left:13%;top:3%;filter:drop-shadow(2px 24px 25px #155aff37);transform:translateZ(32px)}
.halo{inset:4% 8%;background:radial-gradient(closest-side,#6fa9ff78,transparent)}
.shadow{width:52%;left:23%;bottom:0;height:9%;background:radial-gradient(ellipse closest-side,#345fc943,transparent);filter:blur(9px)}
.cloud-back{width:30%;right:1%;top:12%;transform:translateZ(-60px) rotate(9deg);filter:drop-shadow(1px 12px 14px #7397e137)}
.cloud-front{width:28%;left:0%;bottom:13%;filter:drop-shadow(2px 18px 16px #2d63cb33);transform:translateZ(80px) rotate(-8deg)}
.orbit{width:101%;height:36%;top:34%;left:-1%;border:2px solid #fff;border-radius:50%;transform:translateZ(-15px) rotate(-21deg);box-shadow:0 0 12px #fff9,inset 0 0 14px #fff8}
.orbit-b{transform:translateZ(-40px) rotate(24deg);border:1.5px solid #91baff;box-shadow:none;width:98%;height:46%;top:26%;left:1%}
.orbit-front{clip-path:inset(51% -3% -5% -3%);transform:translateZ(49px) rotate(-21deg);border-width:2px;width:95%;left:2%;height:34%;top:35%}
.orbit b,.bead{position:absolute;width:5%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 35% 23%,white,#92d4ff 11%,#488eff 30%,#154ecd 64%,#86d4ff 93%);box-shadow:1px 7px 10px #216bf22b}
.orbit-a b{right:3.8%;top:68%}.orbit-b b{left:7%;top:15%;width:3.4%}
.bead{right:15%;bottom:16%;width:7.3%;transform:translateZ(55px)}
.spark{width:5%;aspect-ratio:1;clip-path:polygon(50% 0,60% 32%,68% 40%,100% 50%,68% 60%,60% 68%,50% 100%,40% 68%,32% 60%,0 50%,32% 40%,40% 32%);background:white}
.one{left:21%;top:9%;width:6%}.two{right:4%;bottom:30%}.three{right:27%;top:6%;width:3%;background:#558cff}
.section{text-align:center;padding:72px 0 82px}
h2{font-size:clamp(30px,3.2vw,44px);letter-spacing:-.045em}
.section>p{margin-top:13px;font-size:17px}
#plans{padding-top:60px}
.tiers{display:grid;grid-template-columns:repeat(4,1fr);gap:17px;text-align:left;margin-top:44px}
.tier{position:relative;background:#fff;border:1px solid var(--line);border-radius:22px;padding:25px 22px;box-shadow:0 10px 30px #173a7009;display:flex;flex-direction:column}
.tier h3,.tier li{display:flex;align-items:center;gap:10px}
h3{font-size:20px;letter-spacing:-.025em}
.tier i,.symbol{display:grid;place-items:center;background:#e9f1ff;color:var(--blue);width:38px;height:38px;border-radius:12px}
.tier:first-child i{color:#078469;background:#dcf9f0}
.tier:nth-child(3) i{color:#824bd6;background:#f3ebff}
.price{font-size:41px;letter-spacing:-.05em;font-weight:740;line-height:1.3;margin:20px 0 18px}
.price small{font-size:13px;letter-spacing:0;font-weight:550;color:#5b6c89}
.tier ul{list-style:none;border-top:1px solid var(--line);padding-top:12px;margin-bottom:18px}
.tier li{margin:9px 0;color:#465977;font-size:14px}
.tier .button{margin-top:auto;font-size:15px;min-height:47px;padding:9px 12px}
.featured{border-color:var(--blue);background:linear-gradient(#ecf3ff,white);box-shadow:0 0 0 1px var(--blue),0 10px 30px #173a7012}
.ribbon{background:var(--blue);color:white;border-radius:24px;position:absolute;top:0;right:17px;transform:translateY(-50%);font-size:13px;font-weight:600;padding:4px 12px}
.tint,footer{background:#f5f9ff}
ol{display:grid;grid-template-columns:repeat(3,1fr);gap:42px;list-style:none;margin:40px 0}
.symbol{margin:0 auto 20px;background:white;box-shadow:0 8px 24px #22568b12;width:62px;height:62px;border-radius:18px}
.symbol .icon{width:28px;height:28px}
ol p{margin:12px auto 0;max-width:335px}
.tint .button{display:inline-flex}
#faq{max-width:820px}#faq h2{margin-bottom:35px}
details{scroll-margin:90px;text-align:left;border-bottom:1px solid var(--line)}
summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:14px;padding:20px 0;font-size:18px;font-weight:630}
summary::-webkit-details-marker{display:none}
details[open] .plus{transform:rotate(45deg)}.plus{color:var(--blue)}
details p{padding:0 35px 22px 0}
footer .wrap{gap:28px;padding:28px 0;flex-wrap:wrap;font-weight:550;font-size:14px}
footer .brand{margin-right:auto}
html:lang(km) :is(h1,h2,h3,.built,.button,.tier li,summary){letter-spacing:0;line-height:1.65}
html:lang(km) h1{font-size:clamp(38px,4.25vw,58px);line-height:1.48}
@media(min-width:801px) and (max-width:1070px){.wrap{width:91%}nav{gap:18px}.tools{gap:15px}.brand{font-size:20px}.actions .button{padding:11px 17px;font-size:15px}.tier{padding:22px 14px}.tiers{gap:12px}.tier li{font-size:13px}}
@media(max-width:940px){.tiers{grid-template-columns:repeat(2,1fr);row-gap:25px}}
@media(max-width:800px){
  .wrap{width:min(91%,650px)}.top{height:68px}.tools{gap:14px}.brand{font-size:20px;gap:6px}.brand svg{width:28px}
  #menu{display:grid;place-items:center;width:32px;height:44px}#menu .icon{width:24px;height:24px}
  nav{display:none;background:white;position:absolute;top:100%;width:100%;left:0;gap:0;box-shadow:0 20px 25px #173a7011}
  nav.open{display:grid}nav a{padding:14px 6%}
  .hero{grid-template-columns:1fr;text-align:center;padding:42px 0 24px}
  .stage{width:min(98%,465px);margin:12px auto 0}
  .intro p{margin:auto}.actions,.note{justify-content:center}.built{margin:auto;font-size:13px}
  h1{font-size:clamp(40px,9.9vw,59px);margin:18px 0 15px}
  .actions{margin:22px 0 13px;gap:10px}.actions .button,.login{padding:11px 15px;font-size:15px;min-height:48px;gap:9px}
  .login{min-height:42px;padding:8px 14px}
  .sky{background:radial-gradient(ellipse 90% 43% at 53% 76%,#c2dcff,transparent),linear-gradient(160deg,#fafcff,#eaf3ff)}
  .section,#plans{padding:48px 0}.section>p{font-size:16px}
  ol{grid-template-columns:1fr;gap:28px;margin:32px 0}.symbol{margin:0 auto 14px}
  summary{font-size:16px}details p{padding-right:0}
}
@media(max-width:540px){
  .tools{gap:10px}#language{gap:4px}.login{font-size:14px;padding:8px 12px}.brand{font-size:18px}.note{font-size:13px}
  .tier{padding:22px}.tiers{grid-template-columns:1fr;margin:30px auto 0;max-width:400px}
  .tier h3{font-size:18px}.price{position:absolute;right:21px;top:23px;font-size:27px;margin:0}.price small{display:none}
  .tier ul{margin-top:15px;padding-top:6px;margin-bottom:10px}.tier li{margin:7px 0}
  footer .wrap{justify-content:center;gap:18px}footer .brand{width:100%;justify-content:center}
}
@media(max-width:390px){.tools{gap:8px}#language .icon,.login .plane{display:none}.actions .button{font-size:14px;padding:10px;gap:6px}.actions .icon{width:16px}html:lang(km) h1{font-size:33px}html:lang(km) h2{font-size:24px}.tier{padding-inline:14px}.price{right:14px}.tier h3{gap:6px;font-size:16px}}
@media(prefers-reduced-motion:no-preference){
  html{scroll-behavior:smooth}
  @keyframes float{50%{translate:0 -3%}}
  .shield,.cloud-front,.cloud-back,.bead{animation:float 5s ease-in-out infinite}
  .cloud-front{animation-delay:-1.6s}.cloud-back{animation-delay:-3s}.bead{animation-duration:3.5s}
  .tier{transition:transform .25s}.tier:hover{transform:translateY(-5px)}
}
@media(prefers-reduced-motion:reduce){.button,.scene{transition:none}.button:hover{transform:none}}
`;

export const pageScript = `
const language=document.getElementById("language");
const menu=document.getElementById("menu");
const nav=document.getElementById("nav");
function translate(km){
  document.documentElement.lang=km?"km":"en";
  language.lastElementChild.textContent=km?"EN":"ខ្មែរ";
  language.lastElementChild.lang=km?"en":"km";
  language.setAttribute("aria-label",km?"English":"ភាសាខ្មែរ");
  menu.setAttribute("aria-label",km?"ម៉ឺនុយ":"Menu");
  for (const el of document.querySelectorAll("[data-km]")){
    el.dataset.en??=el.textContent;
    el.textContent=km?el.dataset.km:el.dataset.en;
  }
}
try{translate(localStorage.getItem("pn-lang")==="km")}catch{}
language.onclick=()=>{
  translate(document.documentElement.lang!=="km");
  try{localStorage.setItem("pn-lang",document.documentElement.lang)}catch{}
};
document.querySelector(".built").onclick=()=>{document.getElementById("provider").open=true};
function expand(show){
  menu.setAttribute("aria-expanded",String(show));
  nav.classList.toggle("open",show);
}
menu.onclick=()=>expand(!nav.classList.contains("open"));
document.addEventListener("click",event=>{if(!menu.contains(event.target))expand(false)});
document.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&nav.classList.contains("open")){expand(false);menu.focus()}
});
const hero=document.querySelector(".hero");
const scene=document.querySelector(".scene");
const motion=matchMedia("(pointer:fine) and (prefers-reduced-motion:no-preference)");
hero.addEventListener("pointermove",event=>{
  if(!motion.matches)return;
  const rect=hero.getBoundingClientRect();
  const x=(event.clientX-rect.left)/rect.width-.5;
  const y=(event.clientY-rect.top)/rect.height-.5;
  scene.style.transform="rotateX("+(-y*11)+"deg) rotateY("+(x*18)+"deg)";
});
function reset(){scene.style.transform=""}
hero.addEventListener("pointerleave",reset);
motion.addEventListener("change",reset);
`;
