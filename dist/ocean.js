// Metres, wave vectors and angular frequencies in radians per second.
// The camera clearance and sea surface sample the same deep water spectrum.
export const waveScale=1.55;
// Start easing a falling wave at 42% of the local water depth. A trough
// can use at most another 30%, leaving water above the sand at all times.
export const shore={knee:.42,travel:.30,wetEdge:-.35,washDepth:.65,film:.055,runup:.14};
export const spectrum=[
  [1.12,.079,.021,.898],
  [.64,.128,-.058,1.175],
  [.39,.051,.173,1.330],
  [.23,.246,.112,1.628],
  [.13,.37,-.34,2.220],
  [.065,.63,.46,2.767]
];
function smooth(a,b,v){
  const f=Math.min(1,Math.max(0,(v-a)/(b-a)));
  return f*f*(3-2*f);
}
export function shoreHeight(height,depth,crest){
  const d=Math.max(0,depth),knee=shore.knee*d;
  if(height< -knee){
    const travel=shore.travel*d,excess=-height-knee;
    height=-knee-travel*excess/(travel+excess);
  }
  // A thin moving wash reaches just over the tide line. It fades on dry
  // land and blends into the original wave outside the last shallow strip.
  if(depth<shore.washDepth){
    const wet=smooth(shore.wetEdge,0,depth)*(1-smooth(0,shore.washDepth,depth));
    height+=wet*(shore.film+shore.runup*smooth(-1,1,crest));
  }
  return height;
}
export function waveHeight(x,z,time,depth){
  if(depth<=shore.wetEdge)return 0;
  // Two slow cross-currents bend the incoming wave fronts.
  const wx=x+7.8*Math.sin(z*.024+x*.006+time*.21)+3.7*Math.sin(z*.053-x*.009-time*.29);
  const wz=z+5.3*Math.cos(x*.021+z*.013-time*.17);
  let sum=0;
  for(const [amp,kx,kz,w] of spectrum){
    const phi=wx*kx+wz*kz+w*time;
    sum+=amp*(Math.sin(phi)-.09*Math.cos(2*phi));
  }
  const along=z-7550;
  const group=.78+.22*Math.sin(along*.022+x*.012+time*.39);
  const bend=.00038*Math.min(1e6,along*along);
  const phase=(x-27900-bend)*.175+time*1.31+.52*Math.sin(along*.042+time*.43)+.7*Math.sin(along*.018-time*.31);
  const crest=Math.sin(phase)+.24*Math.sin(phase*2-.84);
  const shoal=1-smooth(5,28,depth);
  const wave=sum*(1-.51*shoal)+1.56*group*crest*shoal;
  return shoreHeight(waveScale*wave*smooth(shore.wetEdge,2.3,depth),depth,crest);
}
