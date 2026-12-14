import { grandstand } from './bowl.ts';
import { decoded, patrons } from './atlas.ts';
import * as THREE from 'three';
import { COURT } from '../contracts/index.ts';
import type { GameState, Team } from '../contracts/index.ts';
import { netResponse } from './equipment.ts';
import { canvasTexture, seededRandom } from './court.ts';
import { mergeStaticMeshes } from './geometry.ts';

function box(parent: THREE.Object3D, material: THREE.Material, size: [number, number, number], x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function makeHoops() {
  const result = new THREE.Group();
  const nets: { side: number; data: THREE.BufferAttribute; rest: Float32Array; needsReset: boolean }[] = [];
  const netMaterials: THREE.LineBasicMaterial[] = [];
  const paint = new THREE.MeshStandardMaterial({ color: 0x172629, roughness: 0.62, metalness: 0.26 });
  const padding = new THREE.MeshStandardMaterial({ color: 0x182437, roughness: 0.86 });
  const gray = new THREE.MeshStandardMaterial({ color: 0x93a5a4, roughness: 0.34, metalness: 0.63 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf8f0d7, roughness: 0.5 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xacd8fa, opacity: 0.18, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.03,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({ color: 0xf34a0b, metalness: 0.23, roughness: 0.28 });
  const buzzerMat = new THREE.MeshBasicMaterial({ color: 0xff2b25 });
  const buzzerGroup = new THREE.Group();
  buzzerGroup.visible = false;

  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = 160;
  clockCanvas.height = 112;
  const clockCtx = clockCanvas.getContext('2d')!;
  const clockTexture = canvasTexture(clockCanvas, 2);
  const clockMaterial = new THREE.MeshBasicMaterial({ map: clockTexture });
  const clockGeometry = new THREE.PlaneGeometry(0.50, 0.35);
  let lastClockKey = '';
  const drawShotClock = (seconds: number, buzzer: boolean) => {
    const key = `${seconds}:${buzzer ? 1 : 0}`;
    if (key === lastClockKey) return;
    lastClockKey = key;
    clockCtx.fillStyle = '#0e1112';
    clockCtx.fillRect(0, 0, 160, 112);
    clockCtx.strokeStyle = buzzer ? '#ff4a44' : '#3a4240';
    clockCtx.lineWidth = buzzer ? 10 : 4;
    clockCtx.strokeRect(4, 4, 152, 104);
    clockCtx.fillStyle = buzzer || seconds <= 5 ? '#ff554c' : '#ffba52';
    clockCtx.font = '900 72px monospace';
    clockCtx.textAlign = 'center';
    clockCtx.textBaseline = 'middle';
    clockCtx.fillText(String(seconds).padStart(2, '0'), 80, 58);
    clockTexture.needsUpdate = true;
  };
  drawShotClock(24, false);

  const ends: THREE.Group[] = [];
  for (const sign of [-1, 1]) {
    const hoop = new THREE.Group();
    ends.push(hoop);
    result.add(hoop);
    const rimX = sign * COURT.rimX;
    const h = COURT.rimHeight;
    const boardX = rimX + sign * 0.39;
    const baseX = sign * 15.76;

    box(hoop, paint, [1.06, 0.16, 1.27], baseX, 0.12, 0);
    box(hoop, padding, [0.55, 2.18, 0.68], baseX, 1.18, 0).castShadow = true;
    for(const side of [-1,1]) {
      box(hoop,paint,[.59,.09,.027],baseX,.26,side*.346);
      box(hoop,paint,[.59,.09,.027],baseX,2.07,side*.346);
      const strut=box(hoop,gray,[1.43,.065,.07],boardX+sign*.66,h+.38,side*.275);
      strut.rotation.y=sign*side*.36;
      box(hoop,paint,[.07,.14,.16],boardX+sign*.085,h+.38,side*.51);
    }
    box(hoop, gray, [0.18, 1.34, 0.18], baseX, 2.79, 0);
    box(hoop, gray, [Math.abs(baseX - boardX), 0.16, 0.17], (boardX + baseX) / 2, 3.36, 0).castShadow = true;
    const brace = box(hoop, gray, [1.81, 0.1, 0.12], baseX - sign * 0.76, 3.13, 0);
    brace.rotation.z = -sign * 0.35;
    const clock = box(hoop, paint, [0.16, 0.40, 0.55], boardX + sign * 0.09, h + 1.20, 0);
    clock.castShadow = true;
    const clockFace = new THREE.Mesh(clockGeometry, clockMaterial);
    clockFace.position.set(boardX + sign * 0.008, h + 1.20, 0);
    clockFace.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
    hoop.add(clockFace);
    box(hoop, padding, [0.12, 0.075, 1.9], boardX, h - 0.075, 0);
    const board = box(hoop, glass, [0.055, 1.055, 1.82], boardX, h + 0.46, 0);
    board.renderOrder = 1;

    for (const y of [h - 0.047, h + 0.97]) box(hoop, white, [0.062, 0.028, 1.82], boardX, y, 0);
    for (const z of [-0.9, 0.9]) box(hoop, white, [0.062, 1.035, 0.028], boardX, h + 0.46, z);
    // Backboard buzzer LED perimeter strips
    for (const y of [h - 0.062, h + 0.988]) box(buzzerGroup, buzzerMat, [0.068, 0.018, 1.86], boardX, y, 0);
    for (const z of [-0.916, 0.916]) box(buzzerGroup, buzzerMat, [0.068, 1.06, 0.018], boardX, h + 0.46, z);
    for (const y of [h + 0.035, h + 0.48]) box(hoop, white, [0.067, 0.025, 0.58], boardX, y, 0);
    for (const z of [-0.278, 0.278]) box(hoop, white, [0.067, 0.457, 0.025], boardX, h + 0.258, z);
    box(hoop, rimMaterial, [0.185, 0.037, 0.15], rimX + sign * 0.31, h - 0.017, 0);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.021, 8, 28), rimMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(rimX, h, 0);
    hoop.add(rim);

    const coords: number[] = [];
    const rows = 5;
    const sections = 13;
    for (let row = 0; row < rows; row++) {
      const t = row / rows;
      const u = (row + 1) / rows;
      const radius = 0.225 - 0.094 * t;
      const nextRadius = 0.225 - 0.094 * u;
      for (let i = 0; i < sections; i++) {
        const angle = ((i + (row % 2) / 2) / sections) * Math.PI * 2;
        for (const offset of [-0.5, 0.5]) {
          const nextAngle = angle + offset / sections * Math.PI * 2;
          coords.push(
            rimX + Math.cos(angle) * radius, h - t * 0.43, Math.sin(angle) * radius,
            rimX + Math.cos(nextAngle) * nextRadius, h - u * 0.43, Math.sin(nextAngle) * nextRadius,
          );
        }
      }
    }
    const net = new THREE.BufferGeometry();
    const rest = new Float32Array(coords);
    const data = new THREE.BufferAttribute(rest.slice(), 3);
    data.setUsage(THREE.DynamicDrawUsage);
    net.setAttribute('position', data);
    nets.push({ side: sign, data, rest, needsReset: false });
    const netMat = new THREE.LineBasicMaterial({ color: 0xf4eddc, transparent: true, opacity: 0.83 });
    netMaterials.push(netMat);
    hoop.add(new THREE.LineSegments(net, netMat));
  }
  for(const hoop of ends)mergeStaticMeshes(hoop,true);
  mergeStaticMeshes(buzzerGroup, true);
  result.add(buzzerGroup);
  return {
    group: result,
    setOutdoor(blacktop: boolean) {
      const color = blacktop ? 0xb9c5c4 : 0xf4eddc;
      for (const mat of netMaterials) mat.color.setHex(color);
    },
    animate(state: GameState, camera?:THREE.Vector3) {
      if(camera)ends.forEach((hoop,i)=>{
        const near=camera.x*(i?1:-1)>COURT.rimX && Math.abs(camera.z)<8;
        hoop.visible=!near;
      });
      const seconds = Math.max(0, Math.ceil(state.shotClock));
      const gameBuzzer = state.config.mode === 'regulation' && state.clock <= 0;
      const shotBuzzer = state.shotClock <= 0;
      const buzzer = gameBuzzer || shotBuzzer;
      drawShotClock(seconds, buzzer);
      buzzerGroup.visible = buzzer && state.config.mode !== 'practice';
      if (buzzerGroup.visible) buzzerMat.color.setHex(gameBuzzer ? 0xff2a2a : 0xffb030);
      for (const net of nets) {
        const movement = netResponse(state, net.side);
        if (!movement.drop && !movement.flare && !movement.x && !movement.z && !net.needsReset) continue;
        net.needsReset = Boolean(movement.drop || movement.flare || movement.x || movement.z);
        const rimX = net.side * COURT.rimX;
        for (let i = 0; i < net.rest.length; i += 3) {
          const x = net.rest[i];
          const y = net.rest[i + 1];
          const z = net.rest[i + 2];
          const root = (COURT.rimHeight - y) / 0.43;
          const stretch = 1 + movement.flare * root / 0.21;
          net.data.setXYZ(i / 3, rimX + (x - rimX) * stretch + movement.x * root * root,
            y - movement.drop * root, z * stretch + movement.z * root * root);
        }
        net.data.needsUpdate = true;
      }
    },
  };
}

// The first row sits outside the painted apron. Each tier recedes farther
// from the floor. Inward faces keep a high baseline camera free to dolly out.
function makeCrowd(stands: THREE.Group) {
  const section = new THREE.Group();
  stands.add(section);
  const material = new THREE.MeshBasicMaterial({
    map: canvasTexture(grandstand(), 4), toneMapped: false,
  });
  const frame = new THREE.MeshStandardMaterial({color:0x131925,roughness:.53,metalness:.25});
  const rail = new THREE.MeshStandardMaterial({color:0x546374,roughness:.28,metalness:.68});
  const lighting = new THREE.MeshBasicMaterial({color:0xd9eaff,toneMapped:false});
  const layout = [
    [0,0,0],[.12,.075,.09],[.6,5.3,6.28],[.6,5.46,6.46],
    [.676,5.49,6.96],[.69,5.65,7.1],[1,10.2,11.86],
  ];
  const flashes: THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>[]=[];
  const glow = document.createElement('canvas');
  glow.width=glow.height=64;
  const g=glow.getContext('2d')!;
  const light=g.createRadialGradient(32,32,1,32,32,32);
  light.addColorStop(0,'#ffffff');
  light.addColorStop(.12,'#cef0ffef');
  light.addColorStop(.25,'#89ccff70');
  light.addColorStop(1,'#5f92ff00');
  g.fillStyle=light;g.fillRect(0,0,64,64);
  const lens = canvasTexture(glow);
  const rng=seededRandom(452);
  const blank = new THREE.PlaneGeometry(1.15,1.15);
  for (const end of [true,false]) for (const sign of [-1,1]) {
    const base=end?16.4:9.67, half=end?9.67:16.4;
    const toWorld=(d:number, a:number, y:number):[number,number,number]=>
      end?[sign*d, y, sign*a]:[-sign*a, y, sign*d];
    const vertices:number[]=[], uv:number[]=[], indices:number[]=[];
    const divisions=end?1:2;
    for(let p=0;p<divisions;p++){
      for (const [v,d,y] of layout) {
        const i=vertices.length/3;
        for (const edge of [0,1]) {
          const a=(half+d)*(2*(p+edge)/divisions-1);
          vertices.push(...toWorld(base+d,a,y-.015));
          uv.push(edge,v);
        }
        if (v<1) indices.push(i,i+1,i+2,i+1,i+3,i+2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    section.add(new THREE.Mesh(geometry,material));
    const edgeBar=(d:number,y:number,h:number,mat:THREE.Material,thickness:number) => {
      const size=2*(half+d);
      box(section,mat,end?[thickness,h,size]:[size,h,thickness],...toWorld(base+d,0,y));
    };
    edgeBar(.012,.08,.16,frame,.085);
    edgeBar(.05,1.003,.033,rail,.08);
    edgeBar(5.21,6.245,.16,frame,.28);
    edgeBar(5.54,7.09,.076,rail,.17);
    edgeBar(10.12,11.88,.3,frame,.43);
    for (let i=-5;i<=5;i++){
      const a=i*(half+7)*.18;
      box(section,lighting,end?[.07,.06,1.1]:[1.1,.06,.07],...toWorld(base+5.06,a,6.14));
      const d=1.35+rng()*3.5;
      const flash = new THREE.Mesh(blank,new THREE.MeshBasicMaterial({
        map:lens,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false,
      }));
      flash.position.set(...toWorld(base+d-.14,(rng()*2-1)*(half+d-1),1+d*.99));
      flash.rotation.y=end?-sign*Math.PI*.5:sign>0?Math.PI:0;
      flash.visible=false;
      flashes.push(flash);section.add(flash);
    }
  }
  mergeStaticMeshes(section,true);
  let home:Team|undefined;
  let full = decoded(patrons);
  function paint() {
    full = decoded(patrons);
    material.map!.image = grandstand(home);
    material.map!.needsUpdate = true;
  }
  function animate(time:number,cheer:number,flashIntensity:number){
    if (!full && decoded(patrons)) paint();
    material.color.setScalar(1+cheer*.14);
    for (let i=0;i<flashes.length;i++){
      const flash=flashes[i];
      const t=Math.sin(time*23+i*3.712);
      flash.visible=flashIntensity>.05 && t>.83;
      if(flash.visible)flash.material.opacity=(t-.83)*5.3*flashIntensity;
    }
  }
  return { animate, setTeam(t?:Team) {home=t;paint()} };
}


function makeJumbotron(indoor: THREE.Group) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = canvasTexture(canvas, 2);
  let lastKey = '';

  const housing = new THREE.Group();
  housing.position.set(0, 15.2, 0);
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x161a1d, metalness: 0.72, roughness: 0.4 });
  box(housing, darkMetal, [3.35, 1.65, 3.35], 0, 0, 0);
  box(housing, darkMetal, [0.42, 4.0, 0.42], 0, 2.7, 0);
  const screenMat = new THREE.MeshBasicMaterial({ map: tex });
  const screenGeo = new THREE.PlaneGeometry(3.15, 1.48);
  const faces: [number, number, number, number][] = [
    [0, 0, 1.685, 0],
    [0, 0, -1.685, Math.PI],
    [1.685, 0, 0, Math.PI / 2],
    [-1.685, 0, 0, -Math.PI / 2],
  ];
  for (const [x, y, z, ry] of faces) {
    const scr = new THREE.Mesh(screenGeo, screenMat);
    scr.position.set(x, y, z);
    scr.rotation.y = ry;
    housing.add(scr);
  }
  indoor.add(housing);

  function update(state?: GameState) {
    const home = state?.teams[0];
    const away = state?.teams[1];
    const s0 = state?.score[0] ?? 0;
    const s1 = state?.score[1] ?? 0;
    const clockSec = Math.max(0, Math.ceil(state?.clock ?? 300));
    const period = state?.period ?? 1;
    const key = `${home?.id ?? ''}:${away?.id ?? ''}:${s0}:${s1}:${period}:${clockSec}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = '#0d1115';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = home?.color ?? '#c8102e';
    ctx.fillRect(16, 20, 168, 216);
    ctx.fillStyle = away?.color ?? '#1d428a';
    ctx.fillRect(328, 20, 168, 216);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(16, 20, 168, 216);
    ctx.fillRect(328, 20, 168, 216);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 20, 480, 216);

    ctx.fillStyle = '#f8f5ec';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 34px sans-serif';
    ctx.fillText(home?.abbreviation ?? 'HOME', 100, 68);
    ctx.fillText(away?.abbreviation ?? 'AWAY', 412, 68);
    ctx.font = '900 88px monospace';
    ctx.fillText(String(s0), 100, 158);
    ctx.fillText(String(s1), 412, 158);

    ctx.fillStyle = '#f8d26a';
    ctx.font = '800 24px sans-serif';
    ctx.fillText(state?.config.mode === 'blacktop' ? 'BLACKTOP' : `Q${period}`, 256, 74);
    const min = Math.floor(clockSec / 60);
    const sec = String(clockSec % 60).padStart(2, '0');
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 46px monospace';
    ctx.fillText(`${min}:${sec}`, 256, 148);
    ctx.fillStyle = '#9aa8b4';
    ctx.font = '700 15px sans-serif';
    ctx.fillText('HARDWOOD ARENA', 256, 206);
    tex.needsUpdate = true;
  }
  update(undefined);
  return { update };
}

export function makeArena() {
  const group = new THREE.Group();
  const indoor = new THREE.Group();
  const outdoor = new THREE.Group();
  group.add(indoor, outdoor);
  outdoor.visible = false;
  const stage = new THREE.MeshStandardMaterial({ color: 0x151d20, roughness: 0.8 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x344341, roughness: 1 });
  const ground = box(group, stage, [84, 0.27, 65], 0, -0.15, 0);
  ground.receiveShadow = true;

  let ledTeamId = '';
  const truss = new THREE.MeshStandardMaterial({ color: 0x222731, roughness: .7, metalness: .48 });
  const emitter = new THREE.MeshBasicMaterial({ color: 0xfffaff, toneMapped:false });
  for (const z of [-8.9,8.9]) {
    box(indoor,truss,[34,.48,.7],0,14.95,z);
    for(let x=-15;x<=15;x+=2.5) {
      for(let j=0;j<4;j++) box(indoor,emitter,[.32,.075,.51], x-.6+.4*j,14.67,z);
    }
  }
  const jumbotron = makeJumbotron(indoor);
  const crowd = makeCrowd(indoor);

  box(outdoor, concrete, [42, 0.15, 35], 0, -0.09, 0);
  const fence = new THREE.MeshStandardMaterial({ color: 0x778786, metalness: 0.43, roughness: 0.8 });
  const wirePositions: number[] = [];
  function fenceSpan(x1: number, z1: number, x2: number, z2: number) {
    const length = Math.hypot(x2 - x1, z2 - z1);
    const segments = Math.ceil(length / 0.255);
    const height = 3.45;
    for (let i = 0; i < segments; i++) {
      const t = i / segments;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      wirePositions.push(x, 0.06, z, x, height, z);
    }
    for (let y = 0.06; y < height; y += 0.23) wirePositions.push(x1, y, z1, x2, y, z2);
    const posts = Math.ceil(length / 3.2);
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      box(outdoor, fence, [0.085, height + 0.05, 0.085], x1 + (x2 - x1) * t, height / 2, z1 + (z2 - z1) * t);
    }
  }
  fenceSpan(-17.3, -10.25, 17.3, -10.25);
  fenceSpan(-17.3, -10.25, -17.3, 8.8);
  fenceSpan(17.3, -10.25, 17.3, 8.8);
  const wire = new THREE.BufferGeometry();
  wire.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));
  outdoor.add(new THREE.LineSegments(wire, new THREE.LineBasicMaterial({ color: 0x859e99, transparent: true, opacity: 0.39 })));
  const skyline = new THREE.MeshStandardMaterial({ color: 0x26363a, roughness: 1 });
  const windows = new THREE.MeshBasicMaterial({ color: 0x52615b });
  const random = seededRandom(84);
  for (let x = -38; x < 36; x += 2.7 + random() * 3.5) {
    const height = 2.8 + random() * 9;
    const z = -23 - random() * 8;
    const wide = 2.3 + random() * 2.3;
    box(outdoor, skyline, [wide, height, 3], x, height / 2, z);
    for (let y = 1; y < height - 0.35; y += 0.9) {
      if (random() < 0.5) box(outdoor, windows, [wide * 0.61, 0.31, 0.018], x, y, z + 1.5);
    }
  }

  mergeStaticMeshes(indoor, true);
  mergeStaticMeshes(outdoor, true);

  return {
    group,
    setOutdoor(value: boolean) {
      indoor.visible = !value;
      outdoor.visible = value;
    },
    setTeam(homeTeam?: Team) {
      const nextId = homeTeam?.id ?? '';
      if (nextId === ledTeamId) return;
      ledTeamId = nextId;
      crowd.setTeam(homeTeam);
    },
    animate(time: number, cheer: number, state?: GameState) {
      if (indoor.visible) {
        jumbotron.update(state);
        let flash = 0;
        if (state) {
          const ev = state.events.findLast(e =>
            e.type === 'block' || (e.type === 'score' && (e.points === 3 || state.events.slice(-6).some(s => s.type === 'shot' && s.detail?.startsWith('Dunk')))),
          );
          if (ev && state.tick - ev.tick >= 0 && state.tick - ev.tick < 26) {
            flash = Math.max(flash, 1 - (state.tick - ev.tick) / 26);
          }
          if (state.callout?.text === 'ANKLE BREAKER!' && state.tick - state.callout.tick >= 0 && state.tick - state.callout.tick < 26) {
            flash = Math.max(flash, 1 - (state.tick - state.callout.tick) / 26);
          }
        }
        crowd.animate(time, cheer, flash);
      }
    },
  };
}
