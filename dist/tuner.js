import {presets,loadRates,angularRate,throttleOutput} from './rates.js';
const $=id=>document.getElementById(id);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export function profileName(rates){
  const serialized=JSON.stringify(rates);
  return Object.keys(presets).find(k=>JSON.stringify(presets[k])===serialized)||'Custom';
}
export function tuner(opt,save){
  const modal=$('rateDialog'),canvas=$('response'),select=$('profile');
  const tabs=[...modal.querySelectorAll('[data-axis]')];
  let draft,axis='roll',probe=.5,lastPad=null;
  for(const name of [...Object.keys(presets),'Custom'])select.add(new Option(name,name));
  select.lastElementChild.disabled=true;
  function draw(){
    if(!modal.open)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio);
    if(!w||!h)return;
    const c=canvas.getContext('2d');
    canvas.width=w*dpr;canvas.height=h*dpr;
    c.scale(dpr,dpr);
    const throttle=axis==='throttle',a=draft[axis];
    const at=t=>throttle?100*throttleOutput(t,a):angularRate(t,a,draft.deadband);
    const max=throttle?100:Math.ceil(a.max/50)*50;
    const x=t=>41+t*(w-61),y=v=>h-23-v/max*(h-36);
    const unit=throttle?'%':'°/s';
    $('stickRead').textContent=Math.round(probe*100)+'% stick';
    $('commandRead').textContent=Math.round(at(probe))+unit;
    canvas.setAttribute('aria-valuenow',Math.round(probe*100));
    canvas.setAttribute('aria-valuetext',$('stickRead').textContent+' · '+$('commandRead').textContent);
    c.font='12px Arial';c.lineWidth=1;c.fillStyle='#afbfcb';c.strokeStyle='#31404b';
    c.beginPath();
    for(let i=0;i<=4;i++){
      const t=i/4;
      c.moveTo(x(t),y(0));c.lineTo(x(t),y(max));
      c.moveTo(x(0),y(t*max));c.lineTo(x(1),y(t*max));
      c.textAlign='center';c.fillText(t*100+'%',x(t),h-4);
      c.textAlign='right';if(i%2===0)c.fillText(String(t*max),33,y(t*max)+4);
    }
    c.stroke();
    const gradient=c.createLinearGradient(0,10,0,h-20);
    gradient.addColorStop(0,'#ff762e66');gradient.addColorStop(1,'#ff762e08');
    c.beginPath();
    for(let i=0;i<=150;i++)c.lineTo(x(i/150),y(at(i/150)));
    c.strokeStyle='#ff8942';c.lineWidth=2.5;c.stroke();
    c.lineTo(x(1),y(0));c.closePath();c.fillStyle=gradient;c.fill();
    const px=x(probe),py=y(at(probe));
    c.setLineDash([3,3]);c.beginPath();c.moveTo(px,y(0));c.lineTo(px,y(max));c.strokeStyle='#ffffff88';c.lineWidth=1;c.stroke();
    c.setLineDash([]);c.beginPath();c.arc(px,py,4.5,0,2*Math.PI);c.fillStyle='white';c.fill();c.strokeStyle='#ff762e';c.lineWidth=2;c.stroke();
  }
  function sample(t){probe=clamp(t,0,1);draw()}
  function drag(e){const b=canvas.getBoundingClientRect();sample((e.clientX-b.left-41)/(b.width-61))}
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag(e)};
  canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))drag(e)};
  canvas.onkeydown=e=>{
    if(!e.key.startsWith('Arrow'))return;
    e.preventDefault();sample(probe+(['ArrowRight','ArrowUp'].includes(e.key)?.01:-.01));
  };
  new ResizeObserver(draw).observe(canvas);
  function linked(){
    if(draft.linked&&(axis==='roll'||axis==='pitch')){
      draft[axis==='roll'?'pitch':'roll']={...draft[axis]};
    }
    select.value=profileName(draft);
    draw();
  }
  function settings(){
    const a=draft[axis],throttle=axis==='throttle';
    tabs.forEach(b=>b.setAttribute('aria-pressed',String(axis===b.dataset.axis)));
    $('linkPair').hidden=throttle||axis==='yaw';
    $('linked').checked=draft.linked;
    $('rateTip').textContent=throttle?'Hover position sets where the level drone holds altitude. Expo softens the response there.':'Higher expo keeps small turns gentle for longer. Deadband ignores drift on all three axes.';
    $('rateMode').textContent=opt.mode==='Acro'?'Actual rates · Acro':'Applies in Acro mode only';
    const params=throttle?[['mid','Hover position',10,90,'%'],['expo','Throttle expo',0,100,'%']]:
      [['center','Center sensitivity',0,Math.min(a.max,1998),'°/s'],['max','Max rate',10,1998,'°/s'],['expo','Expo',0,100,'%'],['deadband','Deadband',0,20,'%']];
    const root=$('curveInputs');
    root.replaceChildren();
    for(const [key,label,min,max,unit] of params){
      const obj=key==='deadband'?draft:a;
      const el=document.createElement('div');el.className='param';
      el.innerHTML='<label for="r-'+key+'">'+label+'</label><input type="number" inputmode="numeric" id="n-'+key+'" aria-label="'+label+' value"><small>'+unit+'</small><input type="range" id="r-'+key+'">';
      root.append(el);
      const slider=$('r-'+key),input=$('n-'+key);
      for(const f of [slider,input]){f.min=min;f.max=max;f.value=obj[key]}
      function change(v){
        obj[key]=clamp(Math.round(v),min,+slider.max);
        if(key==='max'){
          a.center=Math.min(a.max,a.center);
          for(const f of [$('r-center'),$('n-center')]){f.max=a.max;f.value=a.center}
        }
        slider.value=input.value=obj[key];
        linked();
      }
      slider.oninput=()=>change(+slider.value);
      input.onchange=()=>change(input.value===''?obj[key]:+input.value);
      input.onkeydown=e=>{if(e.key==='Enter')input.blur()};
    }
    select.value=profileName(draft);draw();
  }
  tabs.forEach(b=>b.onclick=()=>{axis=b.dataset.axis;lastPad=null;probe=.5;settings()});
  $('linked').onchange=()=>{draft.linked=$('linked').checked;linked()};
  select.onchange=()=>{draft=loadRates(presets[select.value]);settings()};
  $('applyRates').onclick=()=>{opt.rates=loadRates(draft);save();modal.close()};
  $('tune').onclick=$('pauseRates').onclick=()=>{
    draft=loadRates(opt.rates);lastPad=null;probe=.5;
    modal.showModal();settings();modal.scrollTop=0;
  };
  return pad=>{
    if(!modal.open||!pad)return;
    const val=axis==='throttle'?(1+pad.lift)/2:Math.abs(pad[axis]);
    if(lastPad===null){lastPad=val;return}
    if(Math.abs(val-lastPad)>.005){lastPad=val;sample(val)}
  };
}
