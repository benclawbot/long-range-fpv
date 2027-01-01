export const STEP=1/240;
export class FlightClock {
  constructor(){this.time=0;this.reset(0)}
  reset(now){this.previous=now;this.next=now;this.balance=0}
  frame(now,target){
    if(now<=this.previous||now+1.5<this.next)return 0;
    const delta=now-this.previous,period=1000/target;
    this.next=(now-this.next>=period-1.5?now:this.next)+period;
    this.previous=now;
    return delta;
  }
  advance(drone,delta,input,opt){
    this.balance+=Math.min(200,delta)/1000;
    while(this.balance+1e-10>=STEP){
      this.balance-=STEP;this.time+=STEP;drone.step(STEP,input,opt,this.time);
    }
  }
}
export class FrameBudget {
  constructor(){this.reset(false,60)}
  reset(mobile,fps){this.scale=mobile&&fps===60?.88:1;this.stable=0;this.cooldown=0;this.restart()}
  restart(){this.elapsed=0;this.frames=0;this.fps=0;this.slowFrames=0}
  record(delta,target,adaptive){
    this.frames++;this.elapsed+=delta;
    // A long render stall feels like stick lag. Back the adaptive render
    // budget off promptly after repeated severe frames, not after a full
    // 650 ms reporting window. High and fixed Performance are unchanged.
    if(adaptive&&delta>1000/target*2.25){
      if(++this.slowFrames>=2){
        this.scale=Math.max(.53,Math.round(this.scale*.79*100)/100);
        this.stable=0;this.cooldown=4;this.slowFrames=0;
      }
    }else this.slowFrames=0;
    if(this.elapsed<650)return;
    const rate=this.frames*1000/this.elapsed;
    this.fps=Math.round(rate);this.elapsed=this.frames=0;
    if(!adaptive)return;
    if(rate<target*.92){
      this.scale=Math.max(.53,Math.round(this.scale*Math.sqrt(Math.max(.54,rate/target))*100)/100);
      this.stable=0;this.cooldown=4;
    }else if(this.cooldown>0)this.cooldown--;
    else if(rate>=target*.974){
      if(++this.stable>=4){this.scale=Math.min(1,this.scale+.035);this.stable=0}
    }else this.stable=0;
  }
}
