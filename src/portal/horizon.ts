import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";
import shield from "./art/shield.svg?raw";

// The plans illustration uses the header control. Portal panels include their own.
export const motionToggle = `<button type="button" class="motion-toggle" hidden>
    <span class="stop"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4h3v12H5zm7 0h3v12h-3z"/></svg><span data-km="ផ្អាកចលនា">Pause animation</span></span>
    <span class="play"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3l10 7-10 7z"/></svg><span data-km="បន្តចលនា">Play animation</span></span>
  </button>`;

export const networkScene = (control = motionToggle) => `<div class="horizon">
  <div class="network" aria-hidden="true"><canvas></canvas><div class="shield"></div></div>
  ${control}
</div>`;
export const horizon = networkScene();

export const horizonStyles = `
@font-face{font-family:Manrope;src:url("${manrope}") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:"Noto Sans Khmer";src:url("${khmer}") format("woff2");font-weight:100 900;font-display:swap;unicode-range:U+1780-17FF,U+19E0-19FF,U+200B-200D,U+25CC}
:root{--glass:url("data:image/svg+xml,${encodeURIComponent(shield)}");--azure:#F0FFFF;--orange:#FF9000;--ink:#102e38;--accent:#a54600;--font:Manrope,"Noto Sans Khmer",system-ui,sans-serif}
.horizon{position:absolute;inset:0;overflow:hidden;pointer-events:none;isolation:isolate;background:var(--azure)}
.horizon:before{position:absolute;inset:0;content:"";background:radial-gradient(#45959f36 .85px,transparent 1px) 50% 50%/19px 19px;mask-image:linear-gradient(90deg,#0005,transparent 42%,#000)}
.network{position:absolute;aspect-ratio:3.6;height:100%;left:50%;top:50%;transform:translate(-50%,-50%);
 background:radial-gradient(ellipse 35% 50%,#85e6f477,transparent)}
.network canvas{position:absolute;inset:0;width:100%;height:100%;mask-image:linear-gradient(90deg,transparent,#000 32%,#000 68%,transparent)}
.shield{position:absolute;height:100%;aspect-ratio:1;left:50%;translate:-50% 0;background:var(--glass) center/contain no-repeat;overflow:hidden}
.shield:after{content:"";position:absolute;inset:0;
 background:linear-gradient(112deg,transparent 30%,#ffffff8c 47%,#fff3 49%,transparent 67%);transform:translateX(-110%)}
@media(prefers-reduced-motion:no-preference){
 @keyframes float-shield{from{transform:translateY(-1.45%)}to{transform:translateY(1.45%)}}
 @keyframes sweep-shield{0%{transform:translateX(-110%)}32%,100%{transform:translateX(110%)}}
 .shield{mask:var(--glass) center/contain no-repeat;animation:float-shield 1.9s ease-in-out infinite alternate paused}
 .shield:after{animation:sweep-shield 6s linear infinite paused}
 .horizon.moving .shield,.horizon.moving .shield:after{animation-play-state:running}
}
.motion-toggle{pointer-events:auto;position:absolute;z-index:3;top:18px;right:18px;display:grid;place-items:center;cursor:pointer;border-radius:50%;padding:0;min-height:0;width:38px;height:38px;color:var(--ink);background:#ffffffbf;border:1px solid #b0d7db}
.motion-toggle:hover{color:var(--accent);background:white}
.motion-toggle[hidden],.motion-toggle .play,.motion-toggle.paused .stop{display:none}
.motion-toggle.paused .play,.motion-toggle .stop{display:flex}
.motion-toggle svg{width:17px;height:17px;fill:currentColor}
.motion-toggle span span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(prefers-reduced-motion:reduce){.motion-toggle{display:none}}
@media(max-width:600px){.motion-toggle{top:10px;right:10px;width:32px;height:32px}}
`;

export const horizonScript = `
(()=>{
  const reduced=matchMedia("(prefers-reduced-motion:reduce)");
  let paused=false;
  try{paused=localStorage.getItem("pn-motion")==="paused"}catch{}
  if(!("Path2D" in window) || !("ResizeObserver" in window) || !("IntersectionObserver" in window))return;
  const tau=Math.PI*2,orange="#ff9000",cyan="#15a8bd";
  // Project the two banks of circuit traces onto the plane under the lock.
  const routes=[];
  for(const side of [-1,1]){
    for(let i=0;i<9;i++){
      const lane=i-4, y=320+lane*10, bend=182+lane*13;
      const end=i%3===1?430+lane*26:750;
      const height=90+(i%3)*40+(side===1?0:20);
      const path=new Path2D();
      path.moveTo(0,y);
      path.lineTo(side*bend,y);
      path.lineTo(side*(bend+height),y-height*.69);
      path.lineTo(side*end,y-height*.69);
      routes.push({path,end,y:y-height*.69,side,hot:i===0||i===3||i===7});
    }
  }
  function draw(g,t){
    g.clearRect(-720,0,1440,400);
    g.lineCap="round";
    function dot(x,y,r,color){
      g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,tau);g.fill();
    }
    function ring(r,color,width,start=0,length=tau){
      g.beginPath();g.ellipse(0,329,r,r*.224,0,start,start+length);
      g.lineWidth=width;g.strokeStyle=color;g.stroke();
    }
    // Each packet passes through the gateway in one direction, then repeats.
    routes.forEach(({path,end,y,side,hot},i)=>{
      const color=hot?orange:cyan;
      g.lineWidth=hot?1.7:1.2;
      g.strokeStyle=hot?"#ffad535e":"#48acbf61";g.stroke(path);
      const head=(t*(100+i%4*23)+i*175)%890;
      g.lineDashOffset=-(side<0?890-head:head);
      g.setLineDash([54,1000]);g.lineWidth=2.4;g.strokeStyle=color+"88";g.stroke(path);
      if(side>0)g.lineDashOffset-=48;
      g.setLineDash([6,1000]);g.lineWidth=4;g.strokeStyle=color;g.stroke(path);
      g.setLineDash([]);g.lineDashOffset=0;
      if(end<700){dot(end*side,y,5,color);dot(end*side,y,2.6,"#fff")}
    });
    // Light columns, floating points and slowly turning elliptical rings.
    for(let i=0;i<38;i++){
      const x=(i%2?-1:1)*(98+(i*83)%340);
      const phase=(i*.376+t*(.085+i%5*.015))%1;
      const y=338-phase*310;
      g.globalAlpha=Math.sin(phase*Math.PI);
      const color=i%4===1?orange:cyan;
      if(i%3===0){g.fillStyle=color+"45";g.fillRect(x,y,1,Math.min(65,384-y))}
      if(i%5===0){g.fillStyle=color;g.fillRect(x-2.5,y-2.5,5,5)}
      else dot(x,y,1.25+i%3*.52,color+"a6");
    }
    g.globalAlpha=1;
    g.save();g.translate(0,333);g.scale(1,.22);
    const glow=g.createRadialGradient(0,0,0,0,0,226);
    glow.addColorStop(0,"#07899d91");glow.addColorStop(.58,"#32c9d953");glow.addColorStop(1,"#53d8e400");
    g.fillStyle=glow;g.fillRect(-226,-226,452,452);g.restore();
    const wave=(t*.48)%1;
    g.globalAlpha=(1-wave)*.64;
    ring(118+wave*132,cyan,2);g.globalAlpha=1;
    ring(229,"#409daa52",1.4);
    g.setLineDash([3,8]);ring(215,"#2aa2b488",2);g.setLineDash([]);
    ring(191,"#56bfce",1.8);ring(169,"#ffffffed",8);ring(155,"#0ebacf",2);
    ring(118,"#ffffffd6",3);ring(101,"#ffffff99",1);
    for(let i=0;i<3;i++){
      const a=i*tau/3+t*.55;
      ring(169,orange,5,a,1.34);
      ring(191,"#1398ae",3,-a,.86);
      dot(169*Math.cos(a),329+37.86*Math.sin(a),5,orange);
      dot(169*Math.cos(a),329+37.86*Math.sin(a),2.6,"white");
    }
  }
  const scenes=[];
  for(const root of document.querySelectorAll(".horizon")){
    const canvas=root.querySelector("canvas"),button=root.querySelector(".motion-toggle") ?? document.querySelector("header .motion-toggle");
    const g=canvas.getContext("2d");
    if(!g)continue;
    // Only the packet canvas is painted in JS. CSS handles the floating shield.
    // Retain the frame remainder for an even cadence on 60/90/120 Hz displays.
    const step=1000/30;
    let frame=0,elapsed=0,last=0,visible=false;
    function loop(now){
      frame=requestAnimationFrame(loop);
      const delta=now-last;
      if(delta<step-.5)return;
      const ticks=Math.max(1,Math.floor((delta+.5)/step));
      last+=ticks*step;
      elapsed+=Math.min(ticks,3)*step/1000;
      draw(g,elapsed);
    }
    function paint(){
      if(!visible || document.hidden)return;
      const size=canvas.clientHeight;
      if(!size)return;
      // Cap pixel work on high-density phones and when using a wide desktop.
      const height=Math.min(540,Math.round(size*Math.min(devicePixelRatio||1,1.6)));
      const width=Math.round(height*3.6);
      if(canvas.height!==height || canvas.width!==width){
        canvas.width=width;canvas.height=height;
        g.setTransform(width/1440,0,0,height/400,width/2,0);
      }
      draw(g,elapsed);
    }
    function sync(){
      const play=visible&&!document.hidden&&!paused&&!reduced.matches;
      button.hidden=reduced.matches;
      button.classList.toggle("paused",paused);
      root.classList.toggle("moving",play);
      if(frame&&!play){cancelAnimationFrame(frame);frame=0}
      paint();
      if(play&&!frame){last=performance.now();frame=requestAnimationFrame(loop)}
    }
    scenes.push(sync);
    new ResizeObserver(paint).observe(canvas);
    // Edge contact alone counts as intersecting on some mobile browsers.
    new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;sync();
    },{rootMargin:"-2px 0px"}).observe(root);
    button.onclick=()=>{
      paused=!paused;
      try{localStorage.setItem("pn-motion",paused?"paused":"play")}catch{}
      scenes.forEach(fn=>fn());
    };
  }
  reduced.addEventListener("change",()=>scenes.forEach(fn=>fn()));
  document.addEventListener("visibilitychange",()=>scenes.forEach(fn=>fn()));
})();
`;
