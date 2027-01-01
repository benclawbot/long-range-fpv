import {gamepadAxes} from './input.js?v=13';
// Mode 2. Gamepad slots may be sparse and indices can change on reconnect.
export function controller(changed,press){
  let active=null,held=0;
  const bindings={0:'fly',1:'back',3:'reset',9:'start',14:'previous',15:'next'};
  return function poll(){
    let list=[];
    try{list=Array.from(navigator.getGamepads?.()||[]).filter(p=>p&&p.connected!==false&&p.axes.length>=4)}catch{}
    const pad=list.find(p=>p.index===active?.index&&p.id===active.id)||
      list.find(p=>p.mapping==='standard')||list[0]||null;
    const switched=pad?.index!==active?.index||pad?.id!==active?.id;
    const previous=active;
    active=pad;
    if(switched){held=0;changed(pad,previous)}
    if(!pad)return null;
    if(pad.mapping==='standard'){
      let mask=0;
      for(const i in bindings)if(pad.buttons[i]?.pressed)mask|=1<<i;
      const down=mask&~held;
      held=mask;
      if(!switched&&!document.hidden){
        for(const i in bindings)if(down&(1<<i)){press(bindings[i]);break}
      }
    }
    return gamepadAxes(pad.axes);
  };
}
