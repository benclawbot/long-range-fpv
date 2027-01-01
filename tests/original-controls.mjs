import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
// Guard original V11 axis mapping, rates and camera, plus the V18 user-requested throttle correction.
// A future scenery/HUD change must not alter this proven input contract.
const expected={"dist/controller.js": "8f02f1287a452c6ddd518776c4076154369e08ba8f1d5b6a028ec14bdd1c089e", "dist/timing.js": "1664a38f39f84373590ae76ac3fb0e0435a410c5cbaa79032b6b7ffb318d16db", "dist/settings.js": "a6aafcb9d1de55b960da58c25f61de9b8e162be08f8f532117d99041e7d6f1e7", "dist/rates.js": "909cb02265eff593b45a3a3590267cccef8dcd45e165c580b3a8cbe64bfbfe77", "dist/dynamics.js": "164908f3b1c276c82cfa5e14a6b384db4ce7a9ef233cbf81a8e11792bd61978c"};
for(const [file,hash] of Object.entries(expected))assert.equal(sha(fs.readFileSync(file)),hash,file+' must remain original V11');
const source=fs.readFileSync('dist/game.js','utf8');
const start=source.indexOf('const keys=new Set()'),end=source.indexOf('let lastThrottlePercent',start);
assert.ok(start>=0&&end>start);
assert.equal(sha(source.slice(start,end)),'99f13d5f50b701d3b213314566cfadf9e9de8633e4767f30b9d659ea4c5d43b4','V18 throttle-only arbitration; original yaw, pitch and roll');
const world=fs.readFileSync('dist/world.js','utf8');
assert.equal(sha(world.slice(world.indexOf('  view(opt,aspect)'))),'d763c3ba852ff2b9ff2eb4e3f6d8552ebdf66026c1f9fb0c91ac2d828bb612f2','original camera view mapping');
assert.ok(!fs.existsSync('dist/input.js'),'experimental input module removed');
assert.ok(!fs.readFileSync('dist/index.html','utf8').includes('throttleMode'),'alternate UI removed');
console.log('Original V11 controller/rates/camera, V18 approved throttle arbitration hashes verified');
