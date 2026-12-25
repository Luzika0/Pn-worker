import { landRuns } from "./art/land";

// One shared scene for the plans, Telegram sign-in and account summary.
export const motionToggle = `<button type="button" class="motion-toggle" hidden>
    <span class="stop"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4h3v12H5zm7 0h3v12h-3z"/></svg><span data-km="ផ្អាកចលនា">Pause animation</span></span>
    <span class="play"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3l10 7-10 7z"/></svg><span data-km="បន្តចលនា">Play animation</span></span>
  </button>`;

// The public page places its control in the navigation. Small account panels keep it inside.
export const globe = (control = motionToggle) => `<div class="horizon">
  <div class="planet" aria-hidden="true"><canvas></canvas></div>
  ${control}
</div>`;
export const horizon = globe();

const specks = Array.from({length:95},(_,i)=>{
  const x=(i*263+57)%683,y=(i*i*61+i*13)%439;
  return `<circle cx="${x}" cy="${y}" r="${.4+(i%5)*.22}" opacity="${.22+i%6*.12}"/>`;
}).join("");

export const horizonStyles = `
.horizon{position:absolute;inset:0;overflow:hidden;pointer-events:none;isolation:isolate;
 background:radial-gradient(ellipse 70% 95% at 75% 34%,#1a66c8a3,transparent 65%),
 radial-gradient(ellipse 50% 110% at 8% 96%,#4532aa,transparent 84%),
 linear-gradient(130deg,#08183e,#112964 56%,#181454)}
.horizon:before{position:absolute;inset:0;content:"";background-image:url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="683" height="439" fill="white">'+specks+'</svg>')}")}
.planet{position:absolute;aspect-ratio:1;transform:translate(-50%,-50%);width:min(62vw,850px);left:78%;top:63%;
 background:radial-gradient(closest-side,#1339ac 15%,#112582 60%,#1c4eae 70%,#1c8fe6 75%,#9de9ff 77%,#77e2ff80 78%,#329cff38 82%,transparent 100%)}
.planet:before,.planet:after{content:"";position:absolute;inset:11%;border-radius:50%}
.planet:before{background:radial-gradient(circle at 85% 20%,#16aaff70,transparent 46%),radial-gradient(circle at 74% 74%,#070827e6,transparent 65%),radial-gradient(circle at 21% 14%,#1f73c9,#113e9d 24%,#101953 62%,#30146b 100%)}
.planet:after{box-shadow:inset 0 0 1px 1px #acfcff,inset 0 0 16px #44eaff,inset 0 0 42px #1684ffc7,0 0 14px #4edcff,0 0 44px #006fff9c}
.planet canvas{position:absolute;inset:0;width:100%;height:100%}
.motion-toggle{pointer-events:auto;position:absolute;z-index:3;top:16px;right:16px;display:grid;place-items:center;cursor:pointer;border-radius:50%;padding:0;min-height:0;width:36px;height:36px;color:white;background:#0d1d507d;border:1px solid #ffffff61}
.motion-toggle:hover{color:white;background:#0c1b50}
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
  const tau=Math.PI*2, sin=Math.sin,cos=Math.cos,rad=Math.PI/180;
  const latitude=21*rad;
  const tilt=sin(latitude),level=cos(latitude);
  // Each row has fewer samples towards the poles to keep the dots evenly spaced.
  const mask=new Uint8Array(540*270),runs=atob("${landRuns}");
  let offset=0;
  for(let n=0;n<runs.length;n++){
    const end=offset+runs.charCodeAt(n);
    if(n%2)mask.fill(1,offset,end);
    offset=end;
  }
  const coast=[];
  for(let row=0;row<270;row++){
    const angle=(.5-(row+.5)/270)*Math.PI, radius=cos(angle);
    const count=Math.round(540*radius);
    for(let col=0;col<count;col++){
      const u=(col+.5)/count;
      if(mask[row*540+Math.floor(u*540)])coast.push(radius*sin(tau*(u-.5)),sin(angle),radius*cos(tau*(u-.5)));
    }
  }
  const land=Float32Array.from(coast);
  function point(lon,lat){
    return [cos(lat*rad)*sin(lon*rad),sin(lat*rad),cos(lat*rad)*cos(lon*rad)];
  }
  // Illustrative routes on the sphere, independent of customer traffic.
  const sites=[[105,12],[139,36],[151,-33],[56,25],[2,49],[37,-1],[115,-31],[103,1],[116,40],
    [-122,38],[-73,41],[-46,-23],[-99,19],[18,-34],[-3,6],[77,28],[30,58]].map(p=>point(...p));
  const routes=[[0,1],[0,3],[0,2],[3,4],[3,5],[5,6],[7,6],[1,9],[8,16],[15,8],[16,4],[9,10],[10,11],[9,12],[11,14],[10,4],[13,14],[14,4],[11,12],[13,3],[6,2]];
  const paths=routes.map(([a,b],i)=>{
    const start=sites[a],end=sites[b];
    return Array.from({length:51},(_,n)=>{
      const t=n/50;
      const v=start.map((x,k)=>x+(end[k]-x)*t);
      const factor=(1+sin(t*Math.PI)*(.16+(i%4)*.035))/Math.hypot(...v);
      return v.map(x=>x*factor);
    });
  });
  function glow(g,x,y,r,color){
    const gradient=g.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0,color);gradient.addColorStop(1,"transparent");
    g.fillStyle=gradient;g.fillRect(x-r,y-r,r*2,r*2);
  }
  function light(g,x,y,r){
    g.beginPath();g.arc(x,y,r,0,tau);g.fillStyle="white";g.fill();
  }
  function draw(g,size,time){
    const center=size/2,R=size*.39;
    g.clearRect(0,0,size,size);
    const rotation=rad*89-time*.018, c=cos(rotation),s=sin(rotation);
    function project(v){
      const d=v[2]*c+v[0]*s;
      return [center+R*(v[0]*c-v[2]*s),center-R*(v[1]*level-d*tilt),v[1]*tilt+d*level];
    }
    // Faint latitude and longitude lines behind the projected land mask.
    g.beginPath();
    for(let i=0;i<12;i++){
      let pen=false;
      for(let n=0;n<=72;n++){
        const p=project(i<6?point(n*5,i*24-60):point(i*30+90,n*5));
        if(p[2]>0){if(pen)g.lineTo(p[0],p[1]);else g.moveTo(p[0],p[1])}
        pen=p[2]>0;
      }
    }
    g.lineWidth=.7;g.strokeStyle="rgba(131,216,255,.19)";g.stroke();
    g.fillStyle="rgba(115,215,255,.84)";
    const step=size<=430?6:3;
    for(let i=0;i<land.length;i+=step){
      const depth=land[i]*s+land[i+2]*c;
      const z=tilt*land[i+1]+level*depth;
      if(z<.035)continue;
      const x=center+R*(land[i]*c-land[i+2]*s);
      const y=center-R*(land[i+1]*level-depth*tilt);
      const dot=(.44+.56*z)*Math.max(1.2,size*.003);
      g.fillRect(x,y,dot,dot);
    }
    paths.forEach((path,index)=>{
      const progress=(time/(3.2+index%5*.55)+index*.309)%1;
      let pen=false;
      g.beginPath();
      for(const v of path){
        const [x,y,z]=project(v);
        const show=z>=0||(x-center)**2+(y-center)**2>R*R;
        if(show){if(pen)g.lineTo(x,y);else g.moveTo(x,y)}
        pen=show;
      }
      g.lineWidth=Math.max(.8,size*.0016);g.strokeStyle=index%3===0?"#bfaaffad":"#7eeaffba";g.stroke();
      const n=Math.min(49,Math.floor(progress*50)),fraction=progress*50-n;
      const a=project(path[n]),b=project(path[n+1]);
      const x=a[0]+fraction*(b[0]-a[0]),y=a[1]+fraction*(b[1]-a[1]);
      if(a[2]>=0||(x-center)**2+(y-center)**2>R*R){
        const r=Math.max(1.2,R*.007);
        glow(g,x,y,r*6,"#63faff");light(g,x,y,r);
      }
    });
    sites.forEach((site,index)=>{
      const [x,y,z]=project(site);
      if(z<=0)return;
      const r=Math.max(R*.009,1.6);
      glow(g,x,y,r*(5+sin(time*2+index)),index%3===0?"#ffb875":"#87ebff");
      light(g,x,y,r);
      g.beginPath();g.arc(x,y,r*2.2,0,tau);g.strokeStyle="#ffffff85";g.lineWidth=1;g.stroke();
    });
  }

  const scenes=[];
  for(const root of document.querySelectorAll(".horizon")){
    const canvas=root.querySelector("canvas"),button=root.querySelector(".motion-toggle") ?? document.querySelector("header .motion-toggle");
    if(!("ResizeObserver" in window) || !("IntersectionObserver" in window))continue;
    const g=canvas.getContext("2d");
    if(!g)continue;
    let size=0,frame=0,elapsed=0,last=0,visible=false;
    function loop(now){
      frame=requestAnimationFrame(loop);
      // At most 30 updates per second on a typical 60 Hz display.
      if(now-last<32)return;
      elapsed+=Math.min(now-last,100)/1000;last=now;
      draw(g,size,elapsed);
    }
    function sync(){
      cancelAnimationFrame(frame);frame=0;
      button.hidden=reduced.matches;
      button.classList.toggle("paused",paused);
      if(!visible||document.hidden)return;
      size=canvas.clientWidth;
      if(!size)return;
      const resolution=Math.min(1152,Math.round(size*Math.min(devicePixelRatio||1,2)));
      if(canvas.width!==resolution||canvas.height!==resolution){
        canvas.width=canvas.height=resolution;
      }
      g.setTransform(resolution/size,0,0,resolution/size,0,0);
      draw(g,size,elapsed);
      if(!paused&&!reduced.matches){last=performance.now();frame=requestAnimationFrame(loop)}
    }
    scenes.push(sync);
    new ResizeObserver(sync).observe(canvas);
    new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync()}).observe(root);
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
