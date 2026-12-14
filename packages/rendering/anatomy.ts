import * as THREE from 'three';
import { faces, decoded } from './atlas.ts';
import type { ResolvedAppearance } from './appearance.ts';
import { seededRandom } from './court.ts';

// Use the same fictional face, tone and facial hair on the mesh and Canvas.
// Source UVs are landmark-aligned at eye, nose, mouth and chin height.
export function faceIndex(app: ResolvedAppearance) {
  const red = parseInt(app.skin.slice(1,3),16);
  return (red < 132 ? 0 : red < 198 ? 3 : 6) + (app.hash >>> 5) % 3;
}

export function faceCanvas(app: ResolvedAppearance) {
  const size = 256;
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = size;
  const ctx = sheet.getContext('2d')!;
  const id = faceIndex(app);
  const base = parseInt(app.skin.slice(1),16);
  const rgb = [base>>16, (base>>8)&255,base&255];
  ctx.fillStyle = app.skin;
  ctx.fillRect(0,0,size,size);
  if (decoded(faces)) {
    const tile = faces.naturalWidth/3;
    ctx.drawImage(faces, id%3*tile, Math.floor(id/3)*tile, tile, tile, 0, 0, size, size);
    const data = ctx.getImageData(0,0,size,size);
    const pixels = data.data;
    const ref=[0,0,0];
    let count=0;
    for(let y=57;y<73;y++) for(let x=102;x<153;x++){
      for(let k=0;k<3;k++) ref[k]+=pixels[(x+y*size)*4+k];
      count++;
    }
    for (let k=0;k<3;k++) ref[k]=Math.max(1,ref[k]/count);
    const hair = parseInt(app.hairColor.slice(1),16);
    const facial = app.facialHair;
    const rng = seededRandom(app.hash);
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const u = Math.abs(x/size-.5), v=y/size;
      const i = (y*size+x)*4;
      const width=.302 - Math.max(0,v-.65)*.29;
      const a = THREE.MathUtils.smoothstep(width-u,0,.075)
        * THREE.MathUtils.smoothstep(v,.095,.225)*(1-THREE.MathUtils.smoothstep(v,.87,.942));
      const jaw = v+u*u*3.9;
      const beard = facial==='none'?0:facial==='stubble'?.19:facial==='goatee'?.68:facial==='beard'?.78:.94;
      const line = facial==='fullBeard'?.777:.81;
      let weight = THREE.MathUtils.smoothstep(jaw,line,line+.046);
      if (facial==='goatee' && u>.086) weight=0;
      if (u<.117 && v>.635 && v<.68+u*.18) weight=Math.max(weight,.72);
      weight*=beard*(.64+.36*rng())*THREE.MathUtils.smoothstep(v,.455,.562);
      for(let k=0;k<3;k++){
        const ratio = Math.min(1.6,Math.max(.54,rgb[k]*1.18/ref[k]));
        const c = rgb[k]*(1-a) + pixels[i+k]*ratio*a;
        pixels[i+k]=c*(1-weight)+((hair>>((2-k)*8))&255)*weight;
      }
    }
    ctx.putImageData(data,0,0);
  } else {
    ctx.fillStyle=app.hairColor;
    for(const x of [93,163])ctx.fillRect(x-12,104,24,5);
    ctx.fillStyle=app.lipTone;
    ctx.fillRect(102,181,52,6);
  }
  return sheet;
}

// Cross sections from chin to crown: height, half width, front and back.
// The nose bridge, sockets, brows and zygomatic arches displace the surface.
const headRings = [
  [.026,.008,.071,.054],[.034,.042,.094,.009],[.048,.065,.097,-.028],
  [.065,.074,.098,-.048],[.079,.078,.101,-.065],[.088,.08,.10,-.071],
  [.101,.083,.097,-.083],[.113,.086,.096,-.09],[.122,.088,.096,-.094],
  [.133,.09,.095,-.098],[.148,.091,.092,-.103],[.16,.092,.093,-.106],
  [.17,.093,.096,-.108],[.185,.095,.094,-.106],[.207,.094,.089,-.102],
  [.225,.087,.079,-.095],[.242,.074,.066,-.082],[.256,.054,.047,-.06],
  [.265,.03,.022,-.034],[.269,.001,-.006,-.009]
];
const bell = (n:number) => Math.exp(-n*n);
export function headGeometry(app: ResolvedAppearance) {
  const mesh = new THREE.BufferGeometry();
  const positions:number[]=[], uv:number[]=[], faces:number[]=[];
  const width=.94+.018*(app.hash%7), sides=36;
  for(let j=0;j<headRings.length;j++){
    const [y,w,f,b]=headRings[j];
    for(let i=0;i<=sides;i++){
      const theta=Math.PI*(i/sides*2-1);
      const x=w*Math.sin(theta), dx=Math.abs(x), cos=Math.cos(theta);
      const nose=.032*bell(x/.016)*bell((y-.119)/.018)
        +.016*bell(x/.012)*bell((y-.142)/.029)+.009*bell((dx-.017)/.008)*bell((y-.113)/.009);
      const cheek=.008*bell((dx-.051)/.03)*bell((y-.128)/.022);
      const socket=-.009*bell((dx-.038)/.022)*bell((y-.154)/.009);
      const brow=.005*bell((dx-.038)/.031)*bell((y-.17)/.008);
      const front=Math.max(0,cos);
      const z=(f+b)*.5+cos*(f-b)*.5+front*(nose+cheek+socket+brow+.016*(1-cos));
      positions.push(width*x,y,z);
      // The outer margins are filled with neutral skin, so the rear
      // hemisphere can share the same material without repeating the eyes.
      uv.push(.5+(cos>=0?x*3.34:Math.sign(theta)*.42),.064+((y-.026)/.243)*.91);
      if (i<sides && j+1<headRings.length) {
        const a=j*(sides+1)+i;
        faces.push(a,a+1,a+sides+1,a+1,a+sides+2,a+sides+1);
      }
    }
  }
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.setIndex(faces);
  mesh.computeVertexNormals();
  return mesh;
}

// Sculpt shallow pleats around the waistband and armpits. Periodic angles
// preserve the texture seam down the side of the jersey.
export function drape(geo: THREE.BufferGeometry, shorts=false) {
  const p=geo.getAttribute('position'),uv=geo.getAttribute('uv');
  for(let i=0;i<p.count;i++){
    const a=uv.getX(i)*Math.PI*2, v=uv.getY(i);
    const strength=shorts?.024:.011+.031*bell((v-.17)/.16);
    const fold=Math.cos(10*a+v*2.8)+.51*Math.sin(16*a-v*4.8);
    const r=1+strength*fold;
    p.setXYZ(i,p.getX(i)*r,p.getY(i),p.getZ(i)*r);
  }
  geo.computeVertexNormals();
  return geo;
}
