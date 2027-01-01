// Metres, wave vectors and angular frequencies in radians per second.
// Rendered water, spray and the game's surface clearance share this spectrum.
export const waveScale=1.78;
export const shore={knee:.42,travel:.30,wetEdge:-1.05,washDepth:1.30,film:.025,runup:.85};
export const spectrum=[
  [1.52,.066,.019,.822],
  [.82,.112,-.057,1.110],
  [.47,.047,.154,1.260],
  [.25,.221,.106,1.558],
  [.13,.37,-.34,2.220],
  [.065,.63,.46,2.767]
];
const smooth=(a,b,v)=>{const f=Math.min(1,Math.max(0,(v-a)/(b-a)));return f*f*(3-2*f);};
// Long swell packets arrive in uneven sets. The multi-scale alongshore bends
// and incommensurate phases make the breaking front travel and split naturally.
export function breakerState(x,z,time){
  const along=z-7550;
  const group=.86+.29*Math.sin(along*.019+x*.009+time*.25)+.17*Math.sin(along*.067-x*.004-time*.28);
  const bend=.00038*Math.min(1e6,along*along);
  const phase=(x-27900-bend)*.147+time*1.21
    +.79*Math.sin(along*.039+time*.27)+.65*Math.sin(along*.016-time*.24)
    +.38*Math.sin(along*.112+x*.014-time*.41);
  const crest=Math.sin(phase)+.30*Math.sin(phase*2-.84);
  const tongues=.85+.22*Math.sin(along*.43+1.6*Math.sin(along*.067)+time*.30)+.14*Math.sin(along*.91-x*.17+time*.47);
  return {phase,group,crest,tongues};
}
export function shoreHeight(height,depth,crest,group=1,tongues=1){
  const d=Math.max(0,depth),knee=shore.knee*d;
  if(height< -knee){
    const travel=shore.travel*d,excess=-height-knee;
    height=-knee-travel*excess/(travel+excess);
  }
  // Breaking water loses its vertical wall in the last shallow metres. The
  // swash rides onto the sand as an irregular moving sheet, not a fixed line.
  if(depth<shore.washDepth){
    const wet=smooth(shore.wetEdge,0,depth)*(1-smooth(0,shore.washDepth,depth));
    const pulse=smooth(-.30,.95,crest);
    height+=wet*(shore.film+shore.runup*pulse*(.45+.55*group)*tongues);
  }
  return height;
}
export function waveHeight(x,z,time,depth){
  if(depth<=shore.wetEdge)return 0;
  const wx=x+7.8*Math.sin(z*.024+x*.006+time*.21)+3.7*Math.sin(z*.053-x*.009-time*.29);
  const wz=z+5.3*Math.cos(x*.021+z*.013-time*.17);
  let sum=0;
  for(const [amp,kx,kz,w] of spectrum){
    const phi=wx*kx+wz*kz+w*time;
    sum+=amp*(Math.sin(phi)-.09*Math.cos(2*phi));
  }
  const {group,crest,tongues}=breakerState(x,z,time);
  const shoal=1-smooth(5,32,depth);
  const wave=sum*(1-.49*shoal)+2.04*group*crest*shoal;
  return shoreHeight(waveScale*wave*smooth(0,3.2,depth),depth,crest,group,tongues);
}
