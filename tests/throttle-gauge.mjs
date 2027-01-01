import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('dist/game.js','utf8');
const html=fs.readFileSync('dist/index.html','utf8'),css=fs.readFileSync('dist/style.css','utf8');
assert.match(html,/id="throttleGauge" role="meter"[^>]*aria-valuemin="0"[^>]*aria-valuemax="100"/);
assert.match(html,/id="throttleArc"[^>]*pathLength="100"/);
assert.match(css,/#throttleGauge\{position:absolute;right:[^;]+;bottom:[^;]+;[^}]*pointer-events:none/s);
assert.match(css,/#hud:has\(#touch:not\(\[hidden\]\)\) #throttleGauge\{bottom:calc/);
const nodes={throttleValue:{firstChild:{nodeValue:'0'}},throttleArc:{},throttleGauge:{}};
let writes=0;
for(const o of Object.values(nodes))o.setAttribute=(key,value)=>{writes++;o[key]=value};
const context=vm.createContext({drone:null,$:k=>nodes[k],clamp:(a,l,h)=>Math.max(l,Math.min(h,a))});
const start=source.indexOf('let lastThrottlePercent=-1;'),end=source.indexOf('function draw(subject=drone)',start);
assert.ok(start>=0&&end>start);
vm.runInContext(source.slice(start,end),context);
context.updateThrottleGauge();assert.equal(writes,0);
for(const [value,percent]of [[.32,32],[.91,91],[1,100],[.08,8],[-.4,0],[NaN,0],[1.5,100]]){
 context.drone={throttle:value};context.updateThrottleGauge();
 assert.equal(nodes.throttleValue.firstChild.nodeValue,String(percent));
 assert.equal(nodes.throttleArc['stroke-dashoffset'],String(100-percent));
 assert.equal(nodes.throttleGauge['aria-valuenow'],String(percent));
 const old=writes;context.updateThrottleGauge();assert.equal(writes,old);
}
assert.match(source,/timer.advance\(drone,delta,controls\(\),opt\);\s*updateThrottleGauge\(\)/);
console.log('Throttle gauge: seven actual in-game values passed, no repeated writes, noninteractive touch-safe position');
