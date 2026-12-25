export const pageStyles = `
:root{--bar:83px;color-scheme:light;--ink:#0b1e46;--blue:#235bfc;--muted:#4c5e7a;--line:#dde6f4}
*{box-sizing:border-box}
#plan,#setup,#faq{scroll-margin-top:var(--bar)}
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
header{position:sticky;top:0;z-index:3;border-bottom:1px solid #275dc410;background:#fffffff5;backdrop-filter:blur(18px)}
.top,.brand,nav,.tools,#language,.actions,.note,.button,.built,footer .wrap{display:flex;align-items:center}
.top{height:82px;justify-content:space-between}
.brand{gap:9px;font-size:23px;font-weight:850;letter-spacing:-1px;white-space:nowrap}
nav{gap:36px;font-size:15px;font-weight:550;color:#3a4b67}
nav a{position:relative;padding:9px 0}
nav a[aria-current]{color:var(--blue)}
nav a:after{content:"";position:absolute;bottom:0;left:0;right:0;transform:scaleX(0);border-radius:5px;height:3px;background:var(--blue)}
nav a[aria-current]:after{transform:scaleX(1)}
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
#plan{position:relative;isolation:isolate;overflow:clip;background:#f4f8ff;padding:clamp(50px,7vh,84px) 0 42px}
.horizon{position:absolute;inset:0 0 auto;z-index:-1;height:clamp(390px,33vw,520px);background:radial-gradient(circle clamp(81px,11vw,169px) at var(--sun-x,82.5%) 29.5%,#fff3c9 22%,#ffd1a4dc 23%,#f8a9a674 46%,transparent),linear-gradient(180deg,#182e87 0%,#415fc9 21%,#8da8f3 39%,#ffc5c7 51%,#f4f8ff 85%)}
.horizon svg{width:100%;height:100%;display:block}
.horizon:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,#f4f8ff 0%,#e5efffcf 19%,#d9ebff00 53%),radial-gradient(ellipse 33% 51% at 50% 21%,#1a3eacbd 0%,#1a3eac70 51%,transparent 99%)}
#plan h2{font-size:clamp(36px,4.1vw,58px);color:#fff;text-shadow:0 2px 16px #19378333}
#plan .wrap>p{color:white;font-size:17px;font-weight:450;margin:13px auto 0;text-shadow:0 1px 7px #142c92}
.tiers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;text-align:left;margin:clamp(46px,6.3vh,72px) auto 0}
.tier{position:relative;border:1px solid white;box-shadow:0 18px 44px -18px #132c713b,0 3px 9px #23347308;background:linear-gradient(165deg,#f5f9ff 0%,#fff 45%);border-radius:24px;padding:23px;display:flex;flex-direction:column}
.tier h3,.tier li{display:flex;align-items:center;gap:10px}
h3{font-size:20px;letter-spacing:-.025em}
.tier h3{font-size:clamp(19px,1.6vw,23px)}
.tier img{width:clamp(48px,4.5vw,66px);height:auto;filter:drop-shadow(0 6px 6px #243f9225);margin-left:-4px}
.symbol{display:grid;place-items:center;color:var(--blue)}
.price{font-size:clamp(39px,3.6vw,50px);letter-spacing:-.05em;font-weight:750;line-height:1.2;margin:15px 0 18px}
.price small{font-size:14px;letter-spacing:0;font-weight:500;color:#5b6c89}
.tier ul{list-style:none;border-top:1px solid var(--line);padding-top:12px;margin-bottom:18px}
.tier li{margin:10px 0;color:#344e72;font-size:15px}
.tier .button{margin-top:auto;font-size:15px;min-height:48px;padding:10px 8px;gap:8px}
.tier .button:after{position:absolute;content:"";inset:0;border-radius:24px}
.tier .button:hover{transform:none}
.tier .secondary{background:#eef4ff;color:#184cda;border-color:#dee9ff}
.tier:focus-within{outline:3px solid #ffb947;outline-offset:4px}
.tier:focus-within .secondary{border-color:#2966fc}
.featured{background:linear-gradient(155deg,#e2efff,#f9fbff 60%);box-shadow:0 0 0 2px #2665ff,0 15px 32px -10px #2561ef4d}
.ribbon{background:linear-gradient(105deg,#2678ff,#214af1);color:white;border-radius:24px;position:absolute;top:0;left:50%;transform:translate(-50%,-50%);box-shadow:0 5px 12px #244aff26;font-size:13px;font-weight:660;padding:5px 16px;white-space:nowrap}
.guide-link{display:inline-flex;align-items:center;gap:8px;margin-top:32px;padding:8px 12px;color:#254eae;font-size:15px;font-weight:600}
.guide-link .icon{width:17px}
.tint,footer{background:#f5f9ff}
ol{display:grid;grid-template-columns:repeat(3,1fr);gap:42px;list-style:none;margin:40px 0}
.symbol{margin:0 auto 20px;background:white;box-shadow:0 8px 24px #22568b12;width:62px;height:62px;border-radius:18px}
.symbol .icon{width:28px;height:28px}
ol p{margin:12px auto 0;max-width:335px}
.tint .button{display:inline-flex}
#faq{max-width:820px}#faq h2{margin-bottom:35px}
details{scroll-margin-top:calc(var(--bar) + 16px);text-align:left;border-bottom:1px solid var(--line)}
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
  nav.open{display:grid}nav a{padding:14px 6%}nav a:after{display:none}
  .hero{grid-template-columns:1fr;text-align:center;padding:42px 0 24px}
  .stage{width:min(98%,465px);margin:12px auto 0}
  .intro p{margin:auto}.actions,.note{justify-content:center}.built{margin:auto;font-size:13px}
  h1{font-size:clamp(40px,9.9vw,59px);margin:18px 0 15px}
  .actions{margin:22px 0 13px;gap:10px}.actions .button,.login{padding:11px 15px;font-size:15px;min-height:48px;gap:9px}
  .login{min-height:42px;padding:8px 14px}
  .sky{background:radial-gradient(ellipse 90% 43% at 53% 76%,#c2dcff,transparent),linear-gradient(160deg,#fafcff,#eaf3ff)}
  .section{padding:48px 0}
  ol{grid-template-columns:1fr;gap:28px;margin:32px 0}.symbol{margin:0 auto 14px}
  summary{font-size:16px}details p{padding-right:0}
}
@media(max-width:540px){
  .tools{gap:10px}#language{gap:4px}.login{font-size:14px;padding:8px 12px}.brand{font-size:18px}.note{font-size:13px}
  footer .wrap{justify-content:center;gap:18px}footer .brand{width:100%;justify-content:center}
}
@media(max-width:390px){.tools{gap:8px}#language .icon,.login .plane{display:none}.actions .button{font-size:14px;padding:10px;gap:6px}.actions .icon{width:16px}html:lang(km) h1{font-size:33px}html:lang(km) h2{font-size:24px}}
@media(max-width:800px){
  :root{--bar:69px}
  #plan{padding:40px 0 28px}
  #plan h2{font-size:clamp(27px,5.2vw,36px)}
  #plan .wrap>p{font-size:15px;margin:10px auto 0;max-width:75%;text-wrap:balance}
  .horizon{height:350px}
  .horizon svg{width:106%;margin-inline:-3%}
  .tiers{margin-top:38px;gap:24px 15px}
  .guide-link{margin-top:24px}
}
@media(max-width:600px){
  #plan{padding-top:30px}
  #plan .wrap{width:93%}
  #plan .wrap>p{max-width:73%;font-size:14px;line-height:1.45}
  .horizon{height:300px;--sun-x:85%}
  .horizon svg{position:absolute;top:23px;height:calc(100% - 23px);width:100%;margin:0}
  .horizon svg>g:nth-of-type(2){display:none}
  .horizon:after{background:linear-gradient(0deg,#f4f8ff 1%,#e5efffcf 21%,#d9ebff00 56%),radial-gradient(ellipse 43% 58% at 50% 22%,#203faac9 0%,#203faa60 55%,transparent 100%)}
  .tiers{gap:21px 11px;margin-top:31px}
  .tier{padding:13px 12px 12px;border-radius:18px}
  .tier h3{gap:6px;font-size:17px;letter-spacing:-.03em}
  .tier img{width:36px;margin-left:-2px}
  .price{margin:7px 0;font-size:31px}
  .price small{font-size:11px}
  .tier ul{margin-bottom:8px;padding-top:5px}
  .tier li{gap:5px;font-size:13px;line-height:1.37;margin:7px 0}
  .tier .check{width:14px;height:14px;padding:0}
  .tier .button{min-height:44px;font-size:14px;padding:9px 4px;border-radius:10px}
  .tier .button .icon{display:none}
  .ribbon{font-size:11px;padding:3px 10px}
  html:lang(km) .tier h3{font-size:14px}
  html:lang(km) #plan .wrap>p{font-size:13px;line-height:1.7}
  html:lang(km) .tier li{font-size:12px}
  html:lang(km) #plan h2{font-size:24px}
}
@media(max-width:370px){
  .tier{padding:12px 8px 10px}
  .horizon{--sun-x:87%}
  .tier h3{font-size:15px}
  .tier img{width:30px}
  .tier li{font-size:12px;gap:4px}
  .tier .button{font-size:13px}
  .price{font-size:28px}
  .price small{display:none}
  html:lang(km) .tier h3{font-size:13px}
  #plan h2{font-size:24px}
  #plan .wrap>p{font-size:13px}
  html:lang(km) .tier li{font-size:11px}
}
@media(max-width:310px){.tiers{grid-template-columns:1fr}}
@media(hover:hover) and (pointer:fine){
  .tier:hover .secondary{border-color:#2866ff}
}
@media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
  .tier:hover{transform:translateY(-6px);box-shadow:0 25px 42px -17px #27479252,0 0 0 2px #5385ff}
  .tier:hover img{transform:translateY(-3px) rotate(-7deg) scale(1.1)}
}
@media(prefers-reduced-motion:no-preference){
  html.ready{scroll-behavior:smooth}
  @keyframes enter{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
  nav a:after{transition:transform .25s ease}
  .tier{animation:enter .45s cubic-bezier(.2,.7,.2,1) backwards;transition:transform .28s ease,box-shadow .28s}
  .tier:nth-child(2){animation-delay:.045s}
  .tier:nth-child(3){animation-delay:.09s}
  .tier:nth-child(4){animation-delay:.135s}
  .tier img{transition:transform .4s cubic-bezier(.22,.7,.28,1)}
  nav.open{animation:enter .19s ease-out}
  .tier:active{transform:scale(.985)}
  @keyframes float{50%{translate:0 -3%}}
  .shield,.cloud-front,.cloud-back,.bead{animation:float 5s ease-in-out infinite}
  .cloud-front{animation-delay:-1.6s}.cloud-back{animation-delay:-3s}.bead{animation-duration:3.5s}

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
// URL fragments stay in the browser. Replace the current history entry so a
// bare visit neither reloads the Worker nor leaves an extra stop for Back.
const plan=document.getElementById("plan");
const bar=document.querySelector("header");
const links=Array.from(nav.querySelectorAll("a"));
const sections=links.map(link=>document.getElementById(link.hash.slice(1)));
function updateNavigation(){
  const edge=bar.offsetHeight+Math.min(innerHeight*.27,180);
  let active=0;
  sections.forEach((section,index)=>{
    if(section.getBoundingClientRect().top<=edge)active=index;
  });
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-2)active=links.length-1;
  links.forEach((link,index)=>{
    if(index===active && !link.hasAttribute("aria-current"))link.setAttribute("aria-current","location");
    else if(index!==active)link.removeAttribute("aria-current");
  });
}
function openPlans(){
  if(location.hash && location.hash!=="#plans")return;
  history.replaceState(history.state,"","#plan");
  plan.scrollIntoView({behavior:"instant"});
}
openPlans();
window.addEventListener("hashchange",openPlans);
updateNavigation();
let frame=0;
function queueNavigation(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;updateNavigation()});
}
window.addEventListener("scroll",queueNavigation,{passive:true});
window.addEventListener("resize",queueNavigation);
window.addEventListener("pageshow",queueNavigation);
requestAnimationFrame(()=>requestAnimationFrame(()=>document.documentElement.classList.add("ready")));
language.onclick=()=>{
  const anchored=sections.find(el=>Math.abs(el.getBoundingClientRect().top-bar.offsetHeight)<2);
  translate(document.documentElement.lang!=="km");
  if(anchored)anchored.scrollIntoView({behavior:"instant"});
  queueNavigation();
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
