const $=id=>document.getElementById(id);
export function audioEngine(opt,notify){
  const music=$('music'),stock=music.src;
  let ctx,bus,loops,started=false,flying=false,objectUrl,locked=false;
  const live=()=>opt.soundOn&&!document.hidden;
  function sync(){
    music.volume=Math.min(1,opt.volume);
    if(!live()||!opt.volume)music.pause();
    else if(music.paused&&!music.error)music.play().then(()=>{locked=false}).catch(e=>{locked=e.name==='NotAllowedError'});
    if(bus)bus.gain.setTargetAtTime(live()&&flying?1:0,ctx.currentTime,.04);
  }
  async function load(){
    if(started||!ctx)return;
    started=true;
    try{
      const [prop,air]=await Promise.all(['rotor','wind'].map(async name=>{
        const res=await fetch('media/'+name+'.mp3');
        if(!res.ok)throw Error(name);
        return ctx.decodeAudioData(await res.arrayBuffer());
      }));
      function layer(buffer,offset,pan){
        const node=ctx.createBufferSource(),volume=ctx.createGain();
        node.buffer=buffer;node.loop=true;volume.gain.value=0;
        node.connect(volume);
        if(ctx.createStereoPanner){
          const p=ctx.createStereoPanner();p.pan.value=pan;volume.connect(p).connect(bus);
        }else volume.connect(bus);
        node.start(0,offset);
        return {node,level:volume.gain,rate:node.playbackRate};
      }
      loops=[layer(prop,0,-.34),layer(prop,2.45,.34),layer(air,0,0),layer(air,4.7,0)];
    }catch{started=false;notify('Flight sounds unavailable. Tap to retry.')}
  }
  function unlock(){
    if(!live())return;
    if(!ctx){
      const AC=window.AudioContext||window.webkitAudioContext;
      if(!AC)return;
      try{
        ctx=new AC();bus=ctx.createGain();bus.gain.value=0;bus.connect(ctx.destination);
      }catch{return}
    }
    if(ctx.state!=='running')ctx.resume().catch(()=>{});
    if(!started)load();
    sync();
  }
  function flight(active){
    flying=active;
    if(active){
      unlock();
      if(locked||ctx?.state==='suspended')notify('Tap or press a key to enable sound');
    }
    sync();
  }
  function update(drone){
    if(!live()||!loops||!flying)return;
    const now=ctx.currentTime;
    const spin=Math.min(1,drone.rpm/Math.sqrt(4.2));
    const speed=Math.min(1.35,drone.speed/54);
    const [yaw,pitch,roll]=drone.turn;
    const turn=Math.min(.15,.022*(Math.abs(roll)+Math.abs(pitch)+Math.abs(yaw)));
    const bias=Math.tanh(.24*roll+.19*yaw)*.09;
    const rpm=.65+1.35*spin+turn,amp=opt.props*(.09+.34*spin+turn*.35);
    function drive(loop,rate,level,lag){
      loop.rate.setTargetAtTime(rate,now,lag);
      loop.level.setTargetAtTime(level,now,lag);
    }
    drive(loops[0],rpm*(1+bias),amp,.052);
    drive(loops[1],rpm*(1.019-bias),amp*.9,.063);
    drive(loops[2],.57+speed*.44,opt.wind*(.07+.52*speed),.21);
    drive(loops[3],.33+.2*speed,opt.wind*.32*speed*speed,.32);
  }
  for(const event of ['keydown','pointerdown','pointerup','click']){
    document.addEventListener(event,()=>{
      if(!ctx||ctx.state!=='running'||!started||music.paused)unlock();
    },true);
  }
  document.addEventListener('visibilitychange',sync);
  function select(file,restore=false){
    if(objectUrl)URL.revokeObjectURL(objectUrl);
    objectUrl=file?URL.createObjectURL(file):null;
    music.src=objectUrl||stock;
    $('builtIn').hidden=!file;
    $('track').textContent=file?file.name:'Snowline to Surf · xen_masta';
    if(!restore){opt.soundOn=true;if(!opt.volume)opt.volume=.55;unlock()}else sync();
  }
  music.onerror=()=>{
    if(objectUrl){select(null,true);$('track').textContent='Could not play that file. Using Snowline to Surf.'}
    else $('track').textContent='Game score unavailable. Choose local audio.';
  };
  return {sync,update,unlock,flight,select,blocked:()=>locked};
}
