import {W,D,sites,customSite,clamp} from './world.js';
const img=new Image();
img.src='media/map.webp';
const line=[sites[0],[25220,11310],[25510,11030],[25662,10602],sites[1],[25920,10160],[26230,9850],sites[2],[26960,8960],[27570,8670],sites[3],[28080,8070],[27990,7840],sites[4]];
export function mapView(canvas,pins,small,select,active){
  const ctx=canvas.getContext('2d');
  const buttons=[];
  let cx=26580,cz=9536,scale=1,zoom=1,w=1,h=1,drag;
  function screen(x,z){return [w/2+(x-cx)*scale,h/2+(z-cz)*scale]}
  function world(x,y){return [cx+(x-w/2)/scale,cz+(y-h/2)/scale]}
  function draw(){
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(!w||!h||!img.naturalWidth)return;
    const dpr=Math.min(2,devicePixelRatio);
    canvas.width=w*dpr;canvas.height=h*dpr;
    ctx.scale(dpr,dpr);
    scale=small?Math.min((w-45)/3950,(h-46)/4000):Math.min(w/W,h/D)*zoom;
    if(!small){
      const bx=Math.min(W/2,w/(2*scale)),bz=Math.min(D/2,h/(2*scale));
      cx=clamp(cx,bx,W-bx);cz=clamp(cz,bz,D-bz);
    }
    const [left,top]=screen(0,0);
    ctx.drawImage(img,left,top,W*scale,D*scale);
    ctx.fillStyle='#00102438';ctx.fillRect(left,top,W*scale,D*scale);
    ctx.beginPath();for(const p of line)ctx.lineTo(...screen(...(Array.isArray(p)?p:[p.x,p.z])));
    ctx.strokeStyle='#0d1722bf';ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle='#ff9b58';ctx.lineWidth=2.5;ctx.stroke();
    const selected=active();
    if(!small && scale<.024){
      ctx.fillStyle='#fff';
      for(const s of sites){
        ctx.beginPath();ctx.arc(...screen(s.x,s.z),3.2,0,2*Math.PI);ctx.fill();
      }
    }
    for(const [i,b]of buttons.entries()){
      const site=sites[i]||selected;
      const [x,y]=screen(site.x,site.z);
      const crowded=!small&&scale<.024;
      b.style.scale=small?'1':String(clamp(scale*20,.58,1));
      b.hidden=(crowded&&i!==5&&site!==selected)||(i===5&&sites.includes(selected))||x<0||y<0||x>w||y>h;
      b.style.left=x+'px';b.style.top=y+'px';
      b.classList.toggle('selected',selected===site);
      b.setAttribute('aria-pressed',String(selected===site));
    }
  }
  for(let i=0;i<=5;i++){
    let pin=document.createElement('button');
    pin.className='pin';pin.textContent=i===5?'✚':i+1;
    pin.setAttribute('aria-label',sites[i]?.name||'Custom launch');
    pin.onclick=()=>select(sites[i]||active());
    pins.append(pin);buttons.push(pin);
  }
  function setZoom(factor,point=[w/2,h/2]){
    const [x,z]=world(...point);
    const old=zoom;
    zoom=clamp(zoom*factor,1,18);
    cx=x-(x-cx)*old/zoom;cz=z-(z-cz)*old/zoom;
    draw();
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,cx,cz};
  };
  canvas.onpointermove=e=>{
    if(!drag||small)return;
    cx=drag.cx+(drag.x-e.clientX)/scale;cz=drag.cz+(drag.y-e.clientY)/scale;
    draw();
  };
  canvas.onpointerup=e=>{
    if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6){
      const [x,z]=world(e.offsetX,e.offsetY);
      if(x>=0&&x<=W&&z>=0&&z<=D)select(customSite(x,z));
    }
    drag=null;
  };
  canvas.onpointercancel=()=>drag=null;
  canvas.onwheel=e=>{if(!small){e.preventDefault();setZoom(Math.exp(-e.deltaY*.002),[e.offsetX,e.offsetY])}};
  img.addEventListener('load',draw);
  new ResizeObserver(draw).observe(canvas);
  return {draw,setZoom,focus(){
    const site=active();
    cx=site.x;cz=site.z;
    const fit=Math.min(canvas.clientWidth/W,canvas.clientHeight/D);
    zoom=canvas.clientWidth<800?Math.min(12,.049/fit):1;
    draw();
  },center(){
    const s=active();
    if(small){
      cx=sites.includes(s)?26580:clamp(s.x,3400,W-3400);
      cz=sites.includes(s)?9536:clamp(s.z,2200,D-2200);
    }else{cx=W/2;cz=D/2;zoom=1}
    draw();
  }};
}
