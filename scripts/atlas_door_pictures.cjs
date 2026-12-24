/* Draws the four front-door pictures as SVG (640x400), from the Atlas's own data.
     node scripts/atlas_door_pictures.cjs [outdir] [bundles]
   Writes static/atlas/door/{detector,beam,underground,results}.svg. Needs the built bundles
   (python -m hepgraph.atlas.build): the detector is the barrel of the ATLAS model, end-on, with
   the radii of its layers and a person at the same scale; the bars of the last picture count the
   Atlas's results for each year. The tunnel and the shaft are symbols. No text, no fonts, no
   outside files; the same input gives the same bytes. Rerun it at each data release
   (tests/test_atlas_door_pictures.py catches a missed one). */
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const out=process.argv[2]||path.join(root,'static/atlas/door');
const bundles=process.argv[3]||path.join(root,'static/atlas/generated');
const W=640,H=400;
const person=(x,y,h,fill='#fff')=>{const k=h/18;return `<g transform="translate(${x} ${y}) scale(${+k.toFixed(3)})" fill="${fill}"><circle cx="0" cy="-16.2" r="1.8"/><path d="M-2.6-13.6h5.2q1 0 1 1v5.2h-1.5V-12h-.4v12h-1.5v-6.6h-.4V0h-1.5v-12h-.4v4.6h-1.5v-5.2q0-1 1-1z"/></g>`};
const svg=(defs,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`;
const f=(v)=>+v.toFixed(1);
// 1. ATLAS, the barrel seen along the beam: every ring at its layer's radii, the eight coils of the
// barrel toroid, and a person at the same scale. The length behind it and the tracks are symbols.
function detector(){
 const model=JSON.parse(fs.readFileSync(path.join(bundles,'models/atlas.json')));
 const geom=(id)=>{const layer=model.layers.find(l=>l.id===id);if(!layer)throw new Error(`the ATLAS model has no layer ${id}`);return layer.geom};
 const R=model.envelope.geom.r1,k=178/R,cx=372,cy=196;
 const ring=(id,colour,opacity=1,sides=0)=>{const g=geom(id),r=(g.r0+g.r1)/2*k,w=Math.max(1.5,(g.r1-g.r0)*k);
  if(!sides)return `<circle cx="${cx}" cy="${cy}" r="${f(r)}" fill="none" stroke="${colour}" stroke-width="${f(w)}" opacity="${opacity}"/>`;
  const pts=[];for(let i=0;i<sides;i++){const a=(i+.5)/sides*2*Math.PI;pts.push(`${f(cx+r*Math.cos(a))} ${f(cy+r*Math.sin(a))}`)}
  return `<path d="M${pts.join('L')}z" fill="none" stroke="${colour}" stroke-width="${f(w)}" stroke-linejoin="round" opacity="${opacity}"/>`};
 const spokes=(r0,r1,n,colour,width)=>Array.from({length:n},(_,i)=>{const a=i/n*2*Math.PI;return `<path d="M${f(cx+r0*k*Math.cos(a))} ${f(cy+r0*k*Math.sin(a))}L${f(cx+r1*k*Math.cos(a))} ${f(cy+r1*k*Math.sin(a))}" stroke="${colour}" stroke-width="${width}"/>`}).join('');
 let b=`<rect width="${W}" height="${H}" fill="url(#bg)"/><path d="M0 ${f(cy+R*k)}H${W}V${H}H0z" fill="#0a151d"/>`;
 const outer=geom('muon-barrel-outer').r1*k,back=cx-190;
 b+=`<path d="M${cx} ${f(cy-outer)}H${back}A${f(outer*.62)} ${f(outer)} 0 0 0 ${back} ${f(cy+outer)}H${cx}z" fill="#142f3d"/>`;
 for(const x of [back+10,back+55,back+100])b+=`<path d="M${x} ${f(cy-outer)}A${f(outer*.62)} ${f(outer)} 0 0 0 ${x} ${f(cy+outer)}" fill="none" stroke="#24495c" stroke-width="2"/>`;
 b+=`<circle cx="${cx}" cy="${cy}" r="${f(outer)}" fill="#0d1e29"/>`;
 b+=ring('muon-barrel-outer','#ff8f86',.85,16)+ring('muon-barrel-middle','#ff8f86',.6,16)+ring('muon-barrel-inner','#ff8f86',.45,16);
 const t=geom('barrel-toroid'),half=.55*k;
 for(let i=0;i<t.count;i++){const a=360*i/t.count+180/t.count;
  b+=`<rect x="${f(cx+t.r0*k)}" y="${f(cy-half)}" width="${f((t.r1-t.r0)*k)}" height="${f(2*half)}" rx="4" fill="#b9a2ff" transform="rotate(${a} ${cx} ${cy})"/>`}
 b+=ring('tile-barrel','#f0a33c')+spokes(geom('tile-barrel').r0,geom('tile-barrel').r1,32,'#7a4a12',1.2);
 b+=ring('lar-barrel','#58d08a')+ring('solenoid','#b9a2ff')+ring('trt-barrel','#5cc8f2')+ring('sct-barrel','#2f8fbd')+ring('pixel-barrel','#d7f3ff');
 for(const [a,c,l,bend] of [[-152,'#ffd98a',168,30],[-78,'#8ff0d2',96,-36],[-34,'#ffd98a',172,26],[28,'#ff9f8a',92,44],[71,'#8ff0d2',164,-20],[-112,'#ff9f8a',78,-26],[158,'#ffd98a',66,24]]){
  const q=a*Math.PI/180,x=cx+Math.cos(q)*l,y=cy+Math.sin(q)*l,mx=cx+Math.cos(q)*l*.5-Math.sin(q)*bend*.4,my=cy+Math.sin(q)*l*.5+Math.cos(q)*bend*.4;
  b+=`<path d="M${cx} ${cy}Q${f(mx)} ${f(my)} ${f(x)} ${f(y)}" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`}
 b+=`<circle cx="${cx}" cy="${cy}" r="18" fill="url(#glow)"/><circle cx="${cx}" cy="${cy}" r="3" fill="#fff"/>`;
 b+=person(588,f(cy+R*k),f(1.75*k));
 return svg(`<radialGradient id="bg" cx=".55" cy=".45" r=".8"><stop offset="0" stop-color="#17303f"/><stop offset="1" stop-color="#081018"/></radialGradient><radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`,b);
}
// 2. an accelerator tunnel, from inside it
function beam(){
 const vx=250,vy=178;let b=`<rect width="${W}" height="${H}" fill="#060d13"/>`;
 for(let i=0;i<16;i++){const k=Math.pow(.76,i),r=430*k,x=vx+(330-vx)*k*1.0+60*(1-k)*(1-k)*-1,y=vy+(190-vy)*k;const l=Math.round(16+i*3.1);b+=`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(r).toFixed(1)}" ry="${(r*.8).toFixed(1)}" fill="hsl(201 42% ${l}%)" stroke="hsl(198 40% ${l+9}%)" stroke-width="${(5*k+.6).toFixed(1)}"/>`}
 b+=`<path d="M0 400L190 196L214 196L420 400z" fill="#122430"/><path d="M640 330L212 184L212 190L640 400z" fill="url(#mag)"/>`;
 for(let i=0;i<9;i++){const k=Math.pow(.7,i),x=212+428*k,t=184+146*k,u=190+210*k;b+=`<path d="M${x.toFixed(1)} ${t.toFixed(1)}V${u.toFixed(1)}" stroke="#0b2536" stroke-width="${(7*k+.6).toFixed(1)}"/>`}
 b+=`<path d="M640 296L208 181" stroke="url(#bm)" stroke-width="16" opacity=".35" stroke-linecap="round"/><path d="M640 296L208 181" stroke="#d8fbff" stroke-width="3.2"/><circle cx="208" cy="181" r="30" fill="url(#gl)"/><circle cx="430" cy="240" r="34" fill="url(#gl)"/><circle cx="430" cy="240" r="6" fill="#fff"/>`+person(176,330,92,'#dfeaf0');
 return svg(`<linearGradient id="mag" x1="1" x2="0"><stop offset="0" stop-color="#2f7fb0"/><stop offset="1" stop-color="#1b4a66"/></linearGradient><linearGradient id="bm" x1="1" x2="0"><stop offset="0" stop-color="#39d0ff"/><stop offset="1" stop-color="#bff4ff"/></linearGradient><radialGradient id="gl"><stop offset="0" stop-color="#c9f7ff" stop-opacity=".95"/><stop offset="1" stop-color="#39d0ff" stop-opacity="0"/></radialGradient>`,b);
}
// 3. a shaft from the surface to a cavern
function underground(){
 let b=`<rect width="${W}" height="${H}" fill="url(#sky)"/>`;const c=['#4a3c30','#574536','#463a35','#3a3236','#2d2a33','#23232e'];let y=92;
 b+=`<path d="M0 92L70 70L140 88L230 46L310 84L400 62L500 90L570 74L640 92V110H0z" fill="#27414a"/>`;
 [44,52,50,56,50,56].forEach((h,i)=>{b+=`<path d="M0 ${y}Q160 ${y+(i%2?9:-7)} 320 ${y}T640 ${y}V400H0z" fill="${c[i]}"/>`;y+=h});
 let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 for(let i=0;i<120;i++){const x=rnd()*640,yy=105+rnd()*290;b+=`<path d="M${x.toFixed(0)} ${yy.toFixed(0)}l${(4+rnd()*10).toFixed(0)} ${(rnd()*4-2).toFixed(0)}" stroke="#fff" stroke-opacity=".08" stroke-width="2"/>`}
 for(let i=0;i<26;i++){const x=20+i*24+rnd()*10,len=i%9===4?250:30+rnd()*rnd()*190;b+=`<path d="M${x.toFixed(0)} 0L${(x+len*.12).toFixed(0)} ${(92+len).toFixed(0)}" stroke="#ffd98a" stroke-width="1.5" stroke-opacity=".75"/>`}
 b+=`<path d="M196 60h52v32h-52z" fill="#cfdde3"/><path d="M190 60l32-20 32 20z" fill="#8fa6b1"/><path d="M214 92h16V318h-16z" fill="#0b1118" stroke="#9fb4bf" stroke-width="1.5"/><path d="M216 214h12v18h-12z" fill="#ffd257"/><path d="M222 92V214" stroke="#9fb4bf"/>`;
 b+=`<path d="M206 372V318Q206 306 218 306H300Q312 262 392 262T486 306V372z" fill="#0b1118" stroke="#9fb4bf" stroke-width="1.5"/><path d="M338 290h108v80H338z" fill="url(#tank)" stroke="#bfeaff" stroke-width="2"/>`;
 for(let r=0;r<6;r++)for(let k=0;k<9;k++)b+=`<circle cx="${344+k*12}" cy="${298+r*13}" r="3" fill="#ffe7a8" opacity="${(.45+rnd()*.5).toFixed(2)}"/>`;
 return svg(`<linearGradient id="sky" y2="1" x2="0"><stop offset="0" stop-color="#0f2b3c"/><stop offset=".25" stop-color="#3d7480"/></linearGradient><linearGradient id="tank" y2="1" x2="0"><stop offset="0" stop-color="#2d8fc0"/><stop offset="1" stop-color="#124a72"/></linearGradient>`,b+person(318,370,13)+person(470,370,13));
}
// 4. the Atlas's own results, one bar a year, the landmark years lit (real counts)
function resultsPic(){
 let r=JSON.parse(fs.readFileSync(path.join(bundles,'results.json')));r=Object.values(r.results||r).filter(x=>x&&x.date);
 // The starred years are those of seven of the Results list's landmarks (js/result-types.js
 // LANDMARK_IDS): neutrino, J particle, W, top quark, neutrino oscillation, Higgs, COHERENT.
 const lit=new Set(['cowan-reines-neutrino-detection-1956','aubert-ting-j-particle-observation-1974','ua1-w-boson-observation-1983',
  'cdf-top-quark-observation-1995','sk-atmospheric-oscillation-evidence-1998','atlas-higgs-observation-2012','coherent-observation-2017'].map(slug=>{
   const found=r.find(x=>x.id==='result:'+slug);if(!found)throw new Error(`no result ${slug}`);return found.date.slice(0,4)}));
 const by={};for(const x of r){const y=x.date.slice(0,4);by[y]=(by[y]||0)+1}
 const y0=Math.min(...Object.keys(by)),y1=Math.max(...Object.keys(by)),n=y1-y0+1,max=Math.max(...Object.values(by)),bw=600/n;
 let b=`<rect width="${W}" height="${H}" fill="url(#bg)"/>`;for(let i=1;i<6;i++)b+=`<path d="M20 ${350-i*58}H620" stroke="#fff" stroke-opacity=".07"/>`;
 for(let y=y0;y<=y1;y++){const c=by[y]||0;if(!c)continue;const h=c/max*270,x=20+(y-y0)*bw,on=lit.has(String(y));b+=`<rect x="${(x+.8).toFixed(1)}" y="${(350-h).toFixed(1)}" width="${(bw-1.6).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${on?'#f2b441':'url(#bar)'}"/>`;if(on)b+=`<path d="M${(x+bw/2).toFixed(1)} ${(350-h-10).toFixed(1)}V${(350-h-34).toFixed(1)}" stroke="#f2b441" stroke-width="1.5"/><path d="M0-13L3.4-4.2L12.5-4L5.4 1.8L7.8 10.6L0 5.6L-7.8 10.6L-5.4 1.8L-12.5-4L-3.4-4.2z" fill="#ffd98a" transform="translate(${(x+bw/2).toFixed(1)} ${(350-h-46).toFixed(1)})"/>`}
 b+=`<path d="M20 350H620" stroke="#9fc4cc" stroke-width="2"/>`;
 return svg(`<radialGradient id="bg" cx=".5" cy=".3" r=".9"><stop offset="0" stop-color="#17303f"/><stop offset="1" stop-color="#081018"/></radialGradient><linearGradient id="bar" y2="1" x2="0"><stop offset="0" stop-color="#55c4b5"/><stop offset="1" stop-color="#1f5a5a"/></linearGradient>`,b);
}
fs.mkdirSync(out,{recursive:true});
for(const [name,picture] of Object.entries({detector:detector(),beam:beam(),underground:underground(),results:resultsPic()})){
 fs.writeFileSync(path.join(out,name+'.svg'),picture+'\n');
 console.log(name,picture.length,'bytes,',require('zlib').gzipSync(picture).length,'gzipped');
}
