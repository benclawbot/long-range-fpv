import assert from 'node:assert/strict';
import {daylight} from '../dist/render.js';
// The time-of-day slider can sample fractional hours from early dawn to dusk.
let count=0;
for(let h=5;h<=20;h+=.03125){
  const d=daylight(h);
  assert(Math.abs(Math.hypot(...d.sunDir)-1)<.001,'unit solar direction '+h);
  assert(d.daylight>=0&&d.daylight<=1);
  for(const key of ['ambient','solar','haze'])assert(d[key].every(v=>Number.isFinite(v)&&v>=0));
  assert(d.ambient[2]>d.ambient[0]);
  if(d.sunDir[1]<-.023)assert(d.solar.every(v=>v===0),'direct sun below horizon '+h);
  count++;
}
const noon=daylight(12),morning=daylight(7),night=daylight(20);
assert(noon.ambient[0]>night.ambient[0]*3);
assert(noon.solar[2]/noon.solar[0]>morning.solar[2]/morning.solar[0]);
assert(noon.haze[2]>noon.haze[0]);
assert(night.solar.every(v=>v===0));
console.log(`${count} finite coherent sky/daylight states`);
