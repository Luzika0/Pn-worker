export const pageStyles = `
:root{
  --bar:78px;--showcase:clamp(242px,32svh,340px);--line:#c8e0e2;--muted:#436169;
  font-family:var(--font);color-scheme:light;
}
*{box-sizing:border-box}
#plan,#setup,#faq{scroll-margin-top:var(--bar)}
body{margin:0;font-size:1.0625rem;line-height:1.55;color:var(--ink);font-weight:500;background:var(--azure);isolation:isolate;-webkit-font-smoothing:antialiased}
body>.horizon{position:fixed;z-index:-1}
body>.horizon .network{height:calc(var(--showcase)*.88);left:calc(50% + min(25vw,330px));top:calc(var(--bar) + var(--showcase)*.49);
 mask-image:linear-gradient(90deg,transparent 23%,#000 37%)}
body:has(nav a[href="#home"][aria-current]) .network{
  height:min(44vw,590px,70svh);top:calc(50% + var(--bar)/2);left:calc(50% + min(26vw,340px));mask-image:linear-gradient(90deg,transparent 34%,#000 42%)}
body:has(nav a[href="#setup"][aria-current]) .network{height:146px;top:calc(var(--bar) + 82px)}
a,button{color:inherit;cursor:pointer;text-decoration:none;font:inherit}
button{background:none;border:0;padding:0}a:hover,button:hover{color:var(--accent)}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #a54a00;outline-offset:5px}
h1,h2,h3,p,ol,ul{margin:0;padding:0}
h1,h2,h3{font-weight:780;line-height:1.16;text-wrap:balance}
h1,h2{letter-spacing:-.047em}
h2{font-size:clamp(2.15rem,3.75vw,3.25rem)}
h3{font-size:1.375rem;letter-spacing:-.023em}
p{color:var(--muted);text-wrap:pretty}
.wrap{width:min(1192px,90%);margin-inline:auto}
.icon{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;flex-shrink:0}
header{position:sticky;top:0;z-index:3;border-bottom:1px solid var(--line);background:#f0ffffee;backdrop-filter:blur(16px)}
.top,.brand,nav,.tools,#language,.actions,.note,.button,.built,footer .wrap{display:flex;align-items:center}
.top{height:calc(var(--bar) - 1px);justify-content:space-between}
.brand{gap:10px;font-size:1.45rem;font-weight:800;letter-spacing:-.035em;white-space:nowrap}
nav{gap:clamp(22px,3vw,42px);font-size:1rem;font-weight:620;color:#354e55}
nav a{position:relative;padding:10px 0}
nav a[aria-current]{color:var(--accent)}
nav a:after{content:"";position:absolute;bottom:0;left:0;right:0;transform:scaleX(0);border-radius:5px;height:2px;background:var(--orange)}
nav a[aria-current]:after{transform:scaleX(1)}
.tools{gap:20px}
.tools .motion-toggle{position:static;background:transparent;border:1px solid var(--line);width:38px;height:38px}
.tools .motion-toggle:hover{background:#fff}
#language{gap:7px;font-weight:600;font-size:1rem;min-height:44px}
#language .icon{width:19px}#menu{display:none}
.button{justify-content:center;gap:11px;font-size:1.0625rem;font-weight:700;min-height:54px;padding:12px 24px;border-radius:13px;border:1px solid transparent;line-height:1.45}
.primary,.ribbon{color:#291a07;background:var(--orange)}
.primary{box-shadow:inset 0 1px #ffffff52,0 4px 12px #de71001a}
.primary:hover{background:#ffac3b;color:#291a07}
.login{min-height:45px;padding:9px 20px;font-size:1rem;gap:9px;border-radius:12px}
.secondary{background:#fff;border-color:#9fc5c9;color:var(--ink)}
.secondary:hover{border-color:var(--orange);background:#fff9ef;color:var(--ink)}
.hero{display:flex;align-items:center;min-height:calc(100svh - var(--bar));padding:68px 0}
.intro{max-width:57%}
.built{gap:8px;font-size:1rem;font-weight:650;width:fit-content;color:#36555d}
.built svg{width:29px}
h1{font-size:clamp(3rem,5.35vw,4.75rem);line-height:1.1;margin:20px 0}
em{font-style:normal;color:#ae4a00}
.intro p{max-width:530px;font-size:clamp(1.1rem,1.4vw,1.25rem);line-height:1.65}
.actions{gap:14px;flex-wrap:wrap;margin:30px 0 18px}
.note{gap:8px;font-size:1rem;color:var(--muted)}
.note .icon,.tier .check{color:#057e75;width:19px;height:19px;stroke-width:2.4}
.section{padding:72px 0}
#plan{min-height:calc(100svh - var(--bar));padding:0 0 36px}
.plan-intro{min-height:var(--showcase);display:flex;flex-direction:column;justify-content:center;padding:24px 0 30px;width:62%}
#plan h2{font-size:clamp(2.625rem,4.35vw,3.875rem)}
.plan-intro p{font-size:clamp(1.125rem,1.45vw,1.25rem);margin:14px 0 0}
.tiers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;text-align:left;margin:0 auto}
.tier{position:relative;border:1px solid #bedadd;border-radius:21px;padding:27px 24px 24px;background:#ffffff;box-shadow:0 16px 32px #174d5710;display:flex;flex-direction:column}
.tier h3,.tier li{display:flex;align-items:center;gap:10px}
.tier h3{font-size:clamp(1.3rem,1.7vw,1.5rem);font-weight:720;gap:13px}
.tier h3 .icon{width:29px;height:29px;color:#cd5900;stroke-width:1.65}
.price{font-size:clamp(2.65rem,3.65vw,3.25rem);letter-spacing:-.049em;font-weight:780;line-height:1.22;margin:22px 0}
.price small{font-size:.9375rem;letter-spacing:.035em;font-weight:600;color:#516974}
.tier ul{list-style:none;border-top:1px solid var(--line);padding-top:11px;margin-bottom:18px}
.tier li{margin:11px 0;color:#294a52;font-size:1rem;line-height:1.48;gap:9px}
.tier .button{margin-top:auto;font-size:1rem;min-height:49px;padding:11px 8px;gap:9px}
.tier .button:after{position:absolute;content:"";inset:0;border-radius:21px}
.tier:focus-within{outline:3px solid #a54a00;outline-offset:4px}
.tier .button:focus-visible{outline:none}
.featured{border-color:var(--orange);box-shadow:0 0 0 1px var(--orange),0 12px 32px #af520015}
.ribbon{border-radius:20px;position:absolute;top:0;left:50%;transform:translate(-50%,-50%);font-size:.9375rem;font-weight:760;padding:5px 16px;white-space:nowrap}
.guide-link{display:flex;width:fit-content;align-items:center;gap:9px;margin:clamp(30px,5vh,52px) auto 0;padding:8px 12px;color:#2d525c;font-size:1.0625rem;font-weight:650}
.guide-link .icon{width:19px}
#setup .wrap,#faq{border-top:1px solid var(--line);padding-top:65px}
#setup{padding-top:0}
#setup .button{display:inline-flex}
ol{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;list-style:none;margin:40px 0}
ol li{background:#ffffff;border:1px solid var(--line);border-radius:21px;padding:30px}
.symbol{color:#cd5900;display:flex;margin-bottom:19px}
.symbol .icon{width:31px;height:31px}
ol p{margin:12px 0 0;line-height:1.65}
#faq h2{margin-bottom:30px}
details{scroll-margin-top:calc(var(--bar) + 16px);max-width:min(53%,680px);border-bottom:1px solid var(--line)}
summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:14px;padding:20px 0;font-size:1.1875rem;font-weight:670}
summary::-webkit-details-marker{display:none}
details[open] .plus{transform:rotate(45deg)}.plus{color:var(--accent)}
details p{padding:0 28px 22px 0;line-height:1.7}
footer .wrap{border-top:1px solid var(--line);gap:28px;padding:30px 0;flex-wrap:wrap;font-weight:600;font-size:1rem}
footer .brand{margin-right:auto}
html:lang(km) :is(h1,h2,h3,.built,.button,.tier li,summary,.ribbon){letter-spacing:0;line-height:1.6}
html:lang(km) h1{font-size:clamp(2.5rem,4.5vw,3.75rem);line-height:1.48}
html:lang(km) p{line-height:1.8}
html:lang(km) #plan h2{font-size:clamp(2rem,3.65vw,3.25rem)}
@media(min-width:901px) and (max-width:1120px){
 .wrap{width:94%}nav{gap:20px}.tools{gap:13px}.brand{font-size:1.25rem}
 .tiers{gap:12px}.tier{padding:23px 15px 17px}.tier li{font-size:.95rem;gap:6px}
 .tier .button{font-size:.96rem}.tier h3{gap:9px}
}
@media(max-width:1020px){
 .tiers{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:26px}
 html:lang(km) nav{gap:13px;font-size:.9375rem}
}
@media(max-width:900px){
 :root{--bar:70px}
 .wrap{width:92%}.top{gap:15px}.tools{gap:14px}.brand{font-size:1.25rem;gap:7px}.brand svg{width:30px}
 :root{--showcase:clamp(210px,30vw,244px)}
 body>.horizon .network{left:78%}
 body:has(nav a[href="#home"][aria-current]) .network{left:80%;height:37vw}
 body:has(nav a[href="#faq"][aria-current]) .network{opacity:.13}
 #menu{display:grid;place-items:center;width:32px;height:44px}#menu .icon{width:25px;height:25px}
 nav{display:none;background:var(--azure);position:absolute;top:100%;width:100%;left:0;gap:0;box-shadow:0 20px 25px #163f461a}
 nav.open{display:grid}nav a{padding:14px 6%}nav a:after{display:none}
 .hero{padding:48px 0}.intro{max-width:61%}.intro p{max-width:95%}
 .actions{margin:24px 0 16px;gap:12px}
 .login{min-height:44px;padding:8px 16px;gap:8px}
 .section{padding:50px 0}
 #plan{padding-bottom:32px}
 #plan h2{font-size:clamp(2.125rem,5.2vw,2.625rem)}
 .plan-intro p{font-size:1.1rem;margin:12px 0 0;text-wrap:pretty}
 .tiers{gap:24px 15px}
 ol{grid-template-columns:1fr;gap:16px;margin:30px 0}
 ol li{padding:22px}.symbol{margin-bottom:12px}
 details{max-width:100%;padding:0 16px;background:#ffffffea}
 details:first-of-type{border-radius:16px 16px 0 0}
 details:last-of-type{border-radius:0 0 16px 16px;border-bottom:0}
 #faq h2{font-size:2rem}
}
@media(max-width:640px){
 .top{gap:6px}.tools{gap:9px}.tools .motion-toggle{width:34px;height:34px}
 #language{font-size:.9375rem;gap:4px}.login{padding:8px 13px;font-size:.9375rem}
 :root{--showcase:clamp(200px,44vw,228px)}
 body>.horizon .network{height:min(41vw,205px);left:79%;mask-image:linear-gradient(90deg,transparent 30%,#000 40%)}
 body:has(nav a[href="#home"][aria-current]) .network{height:clamp(188px,35svh,300px);left:50%;top:calc(var(--bar) + clamp(94px,17.5svh,150px));mask-image:none}
 body:has(nav a[href="#setup"][aria-current]) .network{height:min(33vw,119px);left:82%;top:calc(var(--bar) + 70px)}
 body:has(nav a[href="#home"][aria-current]) .network{translate:0 var(--lift,0px)}
 .hero{align-items:flex-start;padding-top:calc(clamp(188px,35svh,300px) + 24px)}
 .intro{max-width:100%}.intro p{font-size:1.0625rem;max-width:90%}
 h1{font-size:clamp(2.1rem,9.4vw,3rem)}
 .actions .button{padding:11px 14px;gap:8px;font-size:1rem;min-height:48px}
 #plan{padding-bottom:28px}
 .plan-intro{width:60%;padding:22px 0 30px}
 #plan .wrap{width:93%}
 #plan h2{font-size:clamp(1.6rem,6.9vw,2.15rem)}
 .plan-intro p{font-size:1rem;margin-top:9px;line-height:1.5;text-wrap:pretty}
 .tiers{gap:23px 11px}
 .tier{padding:20px 13px 13px;border-radius:17px}
 .tier h3{gap:7px;font-size:1.125rem;letter-spacing:-.02em}
 .tier h3 .icon{width:22px;height:22px;stroke-width:1.8}
 .price{margin:12px 0;font-size:2rem}
 .price small{font-size:.8125rem}
 .tier ul{padding-top:5px;margin-bottom:10px}
 .tier li{gap:5px;font-size:.9rem;line-height:1.45;margin:7px 0}
 .tier .check{width:15px;height:15px}
 .tier .button{min-height:45px;font-size:.95rem;padding:9px 3px;border-radius:11px}
 .tier .button .icon{display:none}
 .ribbon{font-size:.8125rem;padding:3px 12px}
 .guide-link{margin-top:21px;font-size:1rem}
 html:lang(km) .tier h3{font-size:1.0625rem}
 html:lang(km) .plan-intro p{font-size:.98rem;line-height:1.68}
 html:lang(km) #plan h2{font-size:1.43rem}
 html:lang(km) h1{font-size:2rem}
 html:lang(km) .tier li,html:lang(km) .tier .button{font-size:.875rem}
 .section h3{overflow-wrap:anywhere}
 summary{font-size:1.0625rem}#faq h2{font-size:1.7rem}
 footer .wrap{justify-content:center;gap:18px}footer .brand{width:100%;justify-content:center}
}
@media(max-width:470px){
 .brand{font-size:1.12rem;gap:5px}.brand svg{width:26px}
 #language .icon,.login .plane{display:none}
 #menu{width:28px}.tools{gap:10px}
}
@media(max-width:374px){
 .top{gap:4px}.tools{gap:6px}.brand{font-size:1rem}.brand svg{width:23px}
 .tools .motion-toggle{width:31px;height:31px}
 .login{padding:7px 10px;font-size:.875rem}#language{font-size:.875rem}
 .tier{padding:19px 9px 10px}.tier h3{font-size:1.02rem;gap:5px}
 .tier li{font-size:.875rem;gap:4px}
 .tier .button{font-size:.875rem}.price small{display:none}
 .tier h3 .icon{width:20px;height:20px}
 html:lang(km) .tier h3{font-size:.98rem}
 #plan h2{font-size:1.49rem}
 html:lang(km) #plan h2{font-size:1.4rem}
}
@media(max-width:339px){
 .tiers{grid-template-columns:1fr}
 .tier{padding:19px}.tier h3{font-size:1.25rem}
 .price{position:absolute;right:17px;top:16px;font-size:1.65rem;margin:0}
 .tier ul{margin-top:13px}.tier li{font-size:.95rem}
 #menu{width:24px}.login{padding-inline:7px}
}
@media(hover:hover) and (pointer:fine){
 .tier:hover{border-color:var(--orange)}
 .tier:hover .secondary{border-color:var(--orange)}
}
@media(prefers-reduced-motion:no-preference){
 html.ready{scroll-behavior:smooth}
 @keyframes enter{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
 nav a:after{transition:transform .25s ease}
 html.ready .network{transition:height .44s ease,top .44s ease,left .44s ease,opacity .32s ease}
 @media(max-width:640px){html.ready .network{transition:opacity .32s ease}}
 .tier{animation:enter .4s ease-out backwards;transition:transform .24s ease,border-color .2s}
 .tier:nth-child(2){animation-delay:.045s}
 .tier:nth-child(3){animation-delay:.09s}
 .tier:nth-child(4){animation-delay:.135s}
 nav.open{animation:enter .19s ease-out}
 .tier:active{transform:scale(.985)}
 .button{transition:background-color .2s,border-color .2s}
}
@media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
 .tier:hover{transform:translateY(-5px)}
}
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
const scene=document.querySelector(".network");
const stacked=matchMedia("(max-width:640px)");
const links=Array.from(nav.querySelectorAll("a"));
const sections=links.map(link=>document.getElementById(link.hash.slice(1)));
function updateNavigation(){
  const edge=bar.offsetHeight+Math.min(innerHeight*.27,180);
  let active=0;
  sections.forEach((section,index)=>{
    if(section.getBoundingClientRect().top<=edge)active=index;
  });
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-2)active=links.length-1;
  // On narrow screens the heading scrolls underneath the art unless they move together.
  if(stacked.matches && active===0)scene.style.setProperty("--lift",-Math.max(scrollY,0)+"px");
  links.forEach((link,index)=>{
    if(index===active && !link.hasAttribute("aria-current"))link.setAttribute("aria-current","location");
    else if(index!==active)link.removeAttribute("aria-current");
  });
}
function openPlans(){
  if(location.hash && !["#plans","#plann"].includes(location.hash))return;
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
`;
