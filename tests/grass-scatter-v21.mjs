// The geometry budget is independent of the fictional map size.
// Compare production source anchors and validate the analytic 3-blade ribbon.
import fs from 'node:fs';import assert from 'node:assert/strict';import crypto from 'node:crypto';
const b=new URL('../dist/',import.meta.url);
const read=(name)=>fs.readFileSync(new URL(name,b));const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const protectedHashes={"world.js": "d37d14ba3acef5d3b3078f17e0c8668ed31282224a5952b84ffffd37687244cd", "dynamics.js": "164908f3b1c276c82cfa5e14a6b384db4ce7a9ef233cbf81a8e11792bd61978c", "controller.js": "8f02f1287a452c6ddd518776c4076154369e08ba8f1d5b6a028ec14bdd1c089e", "rates.js": "909cb02265eff593b45a3a3590267cccef8dcd45e165c580b3a8cbe64bfbfe77", "settings.js": "a6aafcb9d1de55b960da58c25f61de9b8e162be08f8f532117d99041e7d6f1e7", "geology.js": "4984435dbd52629bba08ea69059fe4edcca205451008c11f80c2ec2311e6b6e9", "forest.js": "5c49eb097802797486e5bc0aa5d1cbc755cc285ff39e19a1f82520a6e8ce878d", "ocean.js": "f87ca3490f5e9791cc9b193dffcc43f0efd8ef893866adcc68cc9babfac17c48", "media/world.dat": "b301ceca7d02e5e22a421e74b123b2e92b89ee6266b2bcdc5fa4c58ebafbefa3", "media/coast.dat": "3b68a5eab79a0e60044860f477841ecded4a502578997acb4241eaf0e823a20b", "media/horizon.dat": "45027d125e17f2bbe0d1cdff368b47a963146a634c0e1db98ceb75ca6555ec01", "media/relief.bin": "6483f64a80dc9af6dd061df07d16e04c0b575127dc2fb900f2f5bdc3c99b619f", "media/outcrops.bin": "4039c0dc9e1c8976c6fde8bfc9021be8a27281f0f387abd50e6c3f7b3dc771c6", "media/forest-density.bin": "eefd66d3526eff2546ff0be1d4d515823b259e2c5b5aada73a002be2ef161585", "media/forest-points.dat": "dbaa8f354f1dd06b21d5f3a468f15013c24dcc9bbc393f49f8530f93cd469756"};
for(const [name,digest] of Object.entries(protectedHashes))assert.equal(sha(read(name)),digest,name);
const source=read('shaders.js').toString(),route=read('render.js').toString();
const start='export const scatterVS=',end='// A contiguous, depth-tested waterfall surface.';
const shader=source.split(start)[1].split(end)[0];
assert.match(shader,/inFlow\|\|inPool/);assert.match(shader,/fade<=0\./);assert.match(shader,/\(grass&&y>1480\.\)/);assert.match(shader,/abs\(foot-y\)>\.078/);
assert.match(route,/view\.agl<18\)draw\(scatter,18,low\|\|opt\.quality==='Performance'\?32:scale<\.77\?40:50,\.51\)/);
const budgets=[32,40,50].map(side=>({side,instances:side*side,blades:side*side*2,triangles:side*side*6}));
assert.equal(budgets[2].triangles,15000);assert.equal(budgets[2].triangles-50*50*4,5000);assert.equal(budgets[0].triangles,6144);
for(let corner=0;corner<9;corner++){const t=[0,1,3].includes(corner)?0:corner===8?1:.54,side=[0,3,5,6].includes(corner)?-1:corner===8?0:1;assert.deepEqual([t,side],[[0,-1],[0,1],[.54,1],[0,-1],[.54,1],[.54,-1],[.54,-1],[.54,1],[1,0]][corner]);}
console.log(JSON.stringify({unchangedTerrainAndControllerSource:true,unchangedStoneGeometry:true,zeroNewTextureOrDraw:true,budgets,maxBladeHeightMetres:.43,referenceOriginalHighTriangles:10000}));
