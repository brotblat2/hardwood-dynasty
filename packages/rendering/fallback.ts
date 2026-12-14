import { faceCanvas } from './anatomy.ts';
import { decoded, patrons, faces } from './atlas.ts';
import { makeJerseyTexture } from './jerseys.ts';
import { seatingPlan, fanSheet, ledPanel, ribbons, span, point, rowDepth, lowerRows } from './bowl.ts';
import { PerspectiveCamera, Vector3 } from 'three';
import { COURT, TICK_RATE } from '../contracts/index.ts';
import type { GamePlayer, GameState, Team, Vec3 } from '../contracts/index.ts';
import { makeCourtTexture, seededRandom } from './court.ts';
import { courtMovement } from './input-view.ts';
import { appearanceFor } from './appearance.ts';
import { makeGameCamera } from './camera.ts';
import { resolveKitPalette } from './jerseys.ts';
import { makeMotion, motionEvents } from './motion.ts';
import { netResponse } from './equipment.ts';
import type { Camera, GameRenderer, RenderHints, RendererOptions } from './index.ts';

type Point = { x: number; y: number; depth: number };
type SourcePoint = { x: number; y: number };
const courtLength = COURT.length + 3.3;
const courtWidth = COURT.width + 3.3;
export function createCanvasFallback(container: HTMLElement, options: RendererOptions = {}): GameRenderer {
  const canvas = document.createElement('canvas');
  canvas.style.width = canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.setAttribute('aria-label', 'Hardwood Dynasty perspective basketball court');
  canvas.setAttribute('role', 'img');
  container.append(canvas);
  const ctx = canvas.getContext('2d', { alpha: false });
  const backdrop = document.createElement('canvas');
  const background = backdrop.getContext('2d', { alpha: false });
  const floorTextures = new Map<string, ReturnType<typeof makeCourtTexture>>();
  const camera = new PerspectiveCamera(39, 1, 0.12, 120);
  const vector = new Vector3();
  const placeCamera = makeGameCamera(camera);
  type Pose = ReturnType<ReturnType<typeof makeMotion>>;
  type Actor = { appearance: ReturnType<typeof appearanceFor>; motion: ReturnType<typeof makeMotion>;
    face?: HTMLCanvasElement; jersey?: HTMLCanvasElement };
  const actors = new Map<string, Actor>();
  const trailPoints: Vec3[] = [];
  let lastFrame = 0;
  let viewWidth = 0, viewHeight = 0;
  let lastBallTick = -1;
  let lastTrailTick = -1;
  let ballRoll = 0;
  let view: Camera = options.camera ?? 'broadcast';
  let quality = options.quality ?? 'high';
  let stateKey = '';
  let picks: { id: string; x: number; y: number; radius: number }[] = [];

  function project(x: number, y: number, z: number): Point {
    vector.set(x, y, z).project(camera);
    return { x: (vector.x + 1) * canvas.width / 2, y: (1 - vector.y) * canvas.height / 2, depth: vector.z };
  }

  function shape(target: CanvasRenderingContext2D, color: string | CanvasGradient, ...points: Point[]) {
    if (points.some((point) => point.depth < -1 || point.depth > 1)) return;
    target.beginPath();
    target.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) target.lineTo(point.x, point.y);
    target.closePath();
    target.fillStyle = color;
    target.fill();
  }

  function line(target: CanvasRenderingContext2D, color: string, width: number, ...points: Point[]) {
    if (points.some((point) => point.depth < -1 || point.depth > 1)) return;
    target.beginPath();
    target.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) target.lineTo(point.x, point.y);
    target.lineJoin = 'round';
    target.lineCap = 'round';
    target.strokeStyle = color;
    target.lineWidth = width;
    target.stroke();
  }

  function disc(target: CanvasRenderingContext2D, center: Point, x: number, y: number, color: string | CanvasGradient, stroke?: string) {
    if (center.depth < -1 || center.depth > 1) return;
    target.beginPath();
    target.ellipse(center.x, center.y, x, y, 0, 0, Math.PI * 2);
    target.fillStyle = color;
    target.fill();
    if (stroke) {
      target.strokeStyle = stroke;
      target.lineWidth = 1.3;
      target.stroke();
    }
  }

  function paintTriangle(target: CanvasRenderingContext2D, image: HTMLCanvasElement, p: Point, q: Point, r: Point, a: SourcePoint, b: SourcePoint, c: SourcePoint) {
    if ([p, q, r].some(({ depth }) => depth < -1 || depth > 1)) return;
    if (Math.max(p.x, q.x, r.x) < 0 || Math.min(p.x, q.x, r.x) > canvas.width ||
        Math.max(p.y, q.y, r.y) < 0 || Math.min(p.y, q.y, r.y) > canvas.height) return;
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const ex = r.x - p.x;
    const ey = r.y - p.y;
    const divide = ux * vy - uy * vx;
    const xx = (dx * vy - ex * uy) / divide;
    const xy = (dy * vy - ey * uy) / divide;
    const yx = (ex * ux - dx * vx) / divide;
    const yy = (ey * ux - dy * vx) / divide;
    const center = { x: (p.x + q.x + r.x) / 3, y: (p.y + q.y + r.y) / 3 };
    target.save();
    target.beginPath();
    for (const point of [p, q, r]) {
      const length = Math.max(1, Math.hypot(point.x - center.x, point.y - center.y));
      target.lineTo(point.x + (point.x - center.x) / length, point.y + (point.y - center.y) / length);
    }
    target.closePath();
    target.clip();
    target.transform(xx, xy, yx, yy, p.x - xx * a.x - yx * a.y, p.y - xy * a.x - yy * a.y);
    const left = Math.floor(Math.min(a.x, b.x, c.x));
    const top = Math.floor(Math.min(a.y, b.y, c.y));
    const width = Math.ceil(Math.max(a.x, b.x, c.x)) - left;
    const height = Math.ceil(Math.max(a.y, b.y, c.y)) - top;
    target.drawImage(image, left, top, width, height, left, top, width, height);
    target.restore();
  }

  const sections = seatingPlan();
  let panels: HTMLCanvasElement[] = [];
  let sheets: HTMLCanvasElement[][] = [];
  let arenaId: string | undefined;
  function paintStands(target: CanvasRenderingContext2D, home: Team | undefined, cheer: number) {
    if (!panels.length || home?.id !== arenaId) {
      arenaId = home?.id;
      panels = [ledPanel(home), ledPanel(home, true)];
      sheets = [];
    }
    if (!sheets.length && decoded(patrons)) {
      // Cache both orientations at a size close to the projected spectators.
      // No per-person transforms or image processing during gameplay.
      const src = fanSheet(home);
      // Lighting changes RGB, never coverage. Otherwise each face is
      // visible through the fan in front of it at oblique camera angles.
      sheets = [.18, .32, .45, .6, .76, .9].map((light, tier) => [false, true].map(flip => {
        const sheet = document.createElement('canvas');
        sheet.width = tier < 3 ? 320 : 640;
        sheet.height = tier < 3 ? 448 : 896;
        const c = sheet.getContext('2d')!;
        if (flip) { c.translate(sheet.width, 0); c.scale(-1, 1); }
        c.drawImage(src, 0, 0, sheet.width, sheet.height);
        c.globalCompositeOperation = 'source-atop';
        const h = sheet.height / 8;
        for (let r = 0; r < 8; r++) {
          const shade = c.createLinearGradient(0, r * h, 0, (r + 1) * h);
          shade.addColorStop(0, 'rgba(4,9,20,' + (1-light) + ')');
          shade.addColorStop(.4, 'rgba(4,9,20,' + (1-light*.84) + ')');
          shade.addColorStop(1, 'rgba(4,9,20,' + (1-light*.38) + ')');
          c.fillStyle = shade;
          c.fillRect(0, r * h, sheet.width, h);
        }
        return sheet;
      }));
    }

    const projection = camera.projectionMatrix.elements;
    const eye = camera.position;
    const visible = sections.filter(s => (eye.x - s.x)*s.nx + (eye.z - s.z)*s.nz < -.3);
    visible.sort((a,b) => (b.x-eye.x)**2 + (b.z-eye.z)**2 - (a.x-eye.x)**2 - (a.z-eye.z)**2);
    for (const section of visible) {
      const at = (d: number, u: number, y: number) => project(...point(section, d, u, y));
      const drawPanel = (tier: number) => {
        const r = ribbons[tier], board = panels[tier];
        const w = span(section, r.depth);
        const count = tier === 0 ? section.panels : Math.round(2 * w / 9);
        const parts = w < 2 ? 1 : 3;
        for (let k = 0; k < count * parts; k++) {
          const left = w * (2 * k / (count * parts) - 1), right = left + 2 * w / (count * parts);
          const a = at(r.depth, left, r.y + r.height), b = at(r.depth, right, r.y + r.height);
          const c = at(r.depth, left, r.y), d = at(r.depth, right, r.y);
          const start = w < 2 ? 478 : k % parts * board.width / parts;
          const end = w < 2 ? 570 : start + board.width / parts;
          const tl = {x: start, y: 0}, tr = {x: end, y: 0};
          const bl = {x: start, y: board.height}, br = {x: end, y: board.height};
          paintTriangle(target, board, a, b, c, tl, tr, bl);
          paintTriangle(target, board, b, d, c, tr, br, bl);
        }
      };

      for (let j = section.rows.length - 1; j >= 0; j--) {
        if (j === lowerRows - 1) drawPanel(1);
        const row = section.rows[j];
        const y = row.y, d = row.d - rowDepth * .5;
        const edge = span(section, d);
        if (j === lowerRows) {
          shape(target, '#101522', at(d, -edge, y + .46), at(d, edge, y + .46),
            at(d, edge, y - .3), at(d, -edge, y - .3));
        }
        for (const u of row.aisles) {
          const mid = u * span(section, d) / row.half;
          const scale = Math.abs(at(d, mid, y).y - at(d, mid, y + 1).y);
          if (scale < 1) continue;
          for (const step of [0, 1]) {
            const z = d - step * rowDepth * .5;
            const sy = y - step * .212;
            const x = u * span(section, z) / row.half;
            line(target, '#303744', Math.max(1, scale * .075), at(z, x - .52, sy), at(z, x + .52, sy));
            line(target, '#eddaae', Math.max(1, scale * .026), at(z, x - .45, sy), at(z, x - .33, sy));
          }
          line(target, '#4e5766', Math.max(.7, scale * .032), at(d, mid, y), at(d, mid, y + .79));
          line(target, '#78818a', Math.max(.8, scale * .037), at(d, mid, y + .79),
            at(d + rowDepth, u * span(section, d + rowDepth) / row.half, y + (j < lowerRows ? 1.194 : 1.28)));
        }
        if (!sheets.length) continue;
        for (const f of row.fans) {
          const pos = project(f.x, y + f.height * .5 - .04, f.z);
          if (pos.depth < -1 || pos.depth > 1) continue;
          const pixels = canvas.height * .5 * projection[5] * (pos.depth + projection[10]) / projection[14];
          const height = pixels * f.height;
          const width = pixels * Math.abs(f.width);
          const left = pos.x - width * .5;
          const top = pos.y - height * .5 - cheer * f.energy * pixels * .22;
          if (left > canvas.width || top > canvas.height || left + width < 0 || top + height < 0) continue;
          const flip = f.width < 0;
          const light = f.brightness * (1 + cheer * f.energy * .16);
          const index = Math.max(0, Math.min(5, Math.round((light - .18) * 7)));
          const sheet = sheets[index][Number(flip)];
          const sw = sheet.width / 8, sh = sheet.height / 8;
          const tx = (flip ? 7 - f.tile % 8 : f.tile % 8) * sw, ty = Math.floor(f.tile / 8) * sh;
          target.drawImage(sheet, tx + 1, ty + 1, sw - 2, sh - 2, left, top, width, height);
        }
      }
      drawPanel(0);
    }
  }


  function paintArena(blacktop: boolean, homeTeam: Team | undefined, cheer: number) {
    if (!background) return;
    const target = background;
    const random = seededRandom(1701);
    const gradient = target.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, blacktop ? '#38525d' : '#27342f');
    gradient.addColorStop(0.45, blacktop ? '#283943' : '#182723');
    gradient.addColorStop(1, blacktop ? '#141d25' : '#0a100e');
    target.fillStyle = gradient;
    target.fillRect(0, 0, canvas.width, canvas.height);
    if (blacktop) {
      for(const end of [-1,1]){
        for(let z=-32;z<30;z+=2.5){
          const x=(26+random()*5)*end, rise=2+random()*10;
          shape(target,random()<.5?'#172333':'#1e2c3a',project(x,0,z),project(x,rise,z),project(x,rise,z+2.5),project(x,0,z+2.5));
          for(let h=2;h<rise;h+=1.25)if(random()<.5)line(target,'#e6bf7e86',1.8,project(x,h,z+.4),project(x,h,z+1.5));
        }
        for(let z=-12;z<=12;z+=.47)line(target,'#b4c6d363',.8,project(end*16.5,0,z),project(end*16.5,3.72,z));
        for(let y=.3;y<3.8;y+=.3)line(target,'#a3b5c745',.68,project(end*16.5,y,-12),project(end*16.5,y,12));
      }
      for (let x = -33; x < 27; x += 2.2 + random() * 2.6) {
        const rise = 2 + random() * 7;
        const length = 2 + random() * 3;
        const z = -23 - random() * 6;
        shape(target, random() > 0.5 ? '#243842' : '#2a4148', project(x, 0, z), project(x, rise, z), project(x + length, rise, z), project(x + length, 0, z));
      }
      for (let x = -17; x <= 17; x += 0.46) line(target, '#8fa29f45', 0.65, project(x, 0, -9.8), project(x, 3.7, -9.8));
      for (let y = 0; y < 3.7; y += 0.3) line(target, '#8fa29f55', 0.65, project(-17, y, -9.8), project(17, y, -9.8));
    } else {
      target.fillStyle='#080f1c';
      target.fillRect(0,0,canvas.width,canvas.height);
      paintStands(target, homeTeam, cheer);
    }
    const floorKey = blacktop ? 'blacktop' : `team:${homeTeam?.id ?? 'default'}`;
    if (!floorTextures.has(floorKey)) floorTextures.set(floorKey, makeCourtTexture(blacktop, 1, homeTeam));
    const image = floorTextures.get(floorKey)!.image as HTMLCanvasElement;
    const columns = quality === 'high' ? 24 : 17;
    const rows = quality === 'high' ? 13 : 10;
    for (let v = 0; v < rows; v++) {
      for (let u = 0; u < columns; u++) {
        const source = (x: number, y: number) => ({ x: image.width * x / columns, y: image.height * y / rows });
        const world = (x: number, z: number) => project(courtLength * (x / columns - 0.5), 0, courtWidth * (z / rows - 0.5));
        const a = world(u, v);
        const b = world(u + 1, v);
        const c = world(u, v + 1);
        const d = world(u + 1, v + 1);
        const s = source(u, v);
        const t = source(u + 1, v);
        const m = source(u, v + 1);
        const n = source(u + 1, v + 1);
        paintTriangle(target, image, a, b, c, s, t, m);
        paintTriangle(target, image, b, d, c, t, n, m);
      }
    }
  }

  function paintHoop(target: CanvasRenderingContext2D, side: number, ratio: number, state: GameState) {
    const rimX = side * COURT.rimX;
    const board = rimX + side * 0.39;
    const pole = side * 15.76;
    const h = COURT.rimHeight;
    const weight = Math.max(1.1, Math.abs(project(pole, 0, 0).y - project(pole, 2.2, 0).y) / 21);
    line(target, '#1b2623', weight * 2.5, project(pole, 0.04, -0.38), project(pole, 0.04, 0.38));
    line(target, '#2b3c37', weight * 1.57, project(pole, 1.62, 0), project(pole, h + 0.32, 0), project(board, h + 0.32, 0));
    line(target, '#9daaa1', weight, project(pole, 1.62, 0), project(pole, h + 0.32, 0), project(board, h + 0.32, 0));
    line(target, '#71817c', weight * 0.78, project(pole, h - 0.22, 0), project(pole - side * 1.55, h + 0.29, 0));
    line(target, '#0c1529', weight * 5.9, project(pole, .24, 0), project(pole, 1.99, 0));
    line(target, '#334467', weight * 1.18, project(pole, 0.16, -0.09), project(pole, 2.02, -0.09));
    const corners = [project(board, h - 0.07, -0.9), project(board, h + 0.98, -0.9), project(board, h + 0.98, 0.9), project(board, h - 0.07, 0.9)];
    for(const n of [-1,1]){
      line(target,'#343c52',1.12*weight,project(board+.025*side,h+.36,n*.53),project(board+1.29*side,h+.36,0));
    }
    shape(target, '#a9c8f73f', ...corners);
    line(target,'#12233f',weight*.97,corners[0],corners[3]);
    shape(target, '#e6f7ef40', corners[1], corners[2], project(board, h + 0.63, 0.72), project(board, h + 0.86, -0.9));
    line(target, '#e3e4cc', ratio * 1.15, ...corners, corners[0]);
    const rectangle = [project(board, h + 0.035, -0.279), project(board, h + 0.48, -0.279), project(board, h + 0.48, 0.279), project(board, h + 0.035, 0.279)];
    line(target, '#e7dfc5', ratio * 0.85, ...rectangle, rectangle[0]);
    line(target, '#bd4f2e', weight * 0.75, project(board, h, 0), project(rimX + side * 0.22, h, 0));
    const clockBox = project(board + side * 0.08, h + 1.20, 0);
    if (clockBox.depth >= -1 && clockBox.depth <= 1) {
      const bw = Math.max(18 * ratio, weight * 7);
      const bh = bw * 0.7;
      target.fillStyle = '#0e1112';
      target.fillRect(clockBox.x - bw / 2, clockBox.y - bh / 2, bw, bh);
      target.strokeStyle = state.shotClock <= 0 ? '#ff4a44' : '#3a4240';
      target.lineWidth = Math.max(1, ratio);
      target.strokeRect(clockBox.x - bw / 2, clockBox.y - bh / 2, bw, bh);
      target.fillStyle = state.shotClock <= 5 ? '#ff554c' : '#ffba52';
      target.font = `900 ${Math.max(8, bh * 0.72)}px monospace`;
      target.textAlign = 'center';
      target.textBaseline = 'middle';
      target.fillText(String(Math.max(0, Math.ceil(state.shotClock))).padStart(2, '0'), clockBox.x, clockBox.y + 1);
    }
    const impact = netResponse(state, side);
    const rim: Point[] = [];
    const rows = 5;
    const columns = 12;
    for (let i = 0; i <= 24; i++) {
      const angle = i / 24 * Math.PI * 2;
      rim.push(project(rimX + 0.235 * Math.cos(angle), h, 0.235 * Math.sin(angle)));
    }
    const cord = (row: number, column: number) => {
      const fade = row / rows;
      const angle = column / columns * Math.PI * 2;
      const radius = 0.221 - fade * 0.088 + impact.flare * fade;
      return project(rimX + radius * Math.cos(angle) + impact.x * fade * fade, h - fade * (0.43 + impact.drop),
        radius * Math.sin(angle) + impact.z * fade * fade);
    };
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < columns; i++) {
        for (const offset of [-0.5, 0.5]) {
          line(target, row % 2 ? '#f9f1d999' : '#fff4e2c6', ratio * 0.68,
            cord(row, i + row * 0.5), cord(row + 1, i + row * 0.5 + offset));
        }
      }
    }
    line(target, '#5c2a1b', ratio * 1.65, ...rim);
    line(target, '#ff5c14', Math.max(ratio * 1.5, weight*.5), ...rim);
  }

  const palette = new Map<string, [string, string, string]>();
  function colors(color: string): [string, string, string] {
    const cached = palette.get(color);
    if (cached) return cached;
    const rgb = Number.parseInt(color.slice(1), 16);
    const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
    const tint = (scale: number, warm: number) => `rgb(${channel((rgb >> 16) * scale + warm)},${channel((rgb >> 8 & 255) * scale + warm * 0.91)},${channel((rgb & 255) * scale + warm * 0.74)})`;
    const result: [string, string, string] = [tint(1.15, 11), color, tint(0.61, 3)];
    palette.set(color, result);
    return result;
  }

  function lit(target: CanvasRenderingContext2D, color: string, a: Point, b: Point): string | CanvasGradient {
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.08) return color;
    const [highlight, base, shadow] = colors(color);
    const gradient = target.createLinearGradient(a.x, a.y, b.x, b.y);
    gradient.addColorStop(0, shadow);
    gradient.addColorStop(.13, base);
    gradient.addColorStop(.29, highlight);
    gradient.addColorStop(.64, base);
    gradient.addColorStop(.91, shadow);
    gradient.addColorStop(.98, base);
    gradient.addColorStop(1, shadow);
    return gradient;
  }

  function tapered(target: CanvasRenderingContext2D, color: string, a: Point, b: Point, start: number, middle: number, end: number) {
    if (a.depth < -1 || a.depth > 1 || b.depth < -1 || b.depth > 1) return;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.07) return;
    const dx = (b.y - a.y) / length;
    const dy = (a.x - b.x) / length;
    const cx = a.x + (b.x - a.x) * 0.42;
    const cy = a.y + (b.y - a.y) * 0.42;
    target.beginPath();
    target.moveTo(a.x + dx * start, a.y + dy * start);
    target.quadraticCurveTo(cx + dx * middle, cy + dy * middle, b.x + dx * end, b.y + dy * end);
    target.quadraticCurveTo(b.x + (b.x - a.x) * 0.19, b.y + (b.y - a.y) * 0.19, b.x - dx * end, b.y - dy * end);
    target.quadraticCurveTo(cx - dx * middle, cy - dy * middle, a.x - dx * start, a.y - dy * start);
    target.quadraticCurveTo(a.x - (b.x - a.x) * 0.19, a.y - (b.y - a.y) * 0.19, a.x + dx * start, a.y + dy * start);
    target.closePath();
    target.fillStyle = lit(target, color, { ...a, x: cx - dx * middle, y: cy - dy * middle }, { ...b, x: cx + dx * middle, y: cy + dy * middle });
    target.fill();
  }

  // Render the projected chains into a small shared buffer. Bilinear
  // upsampling softens reflections without touching the live player edges.
  const mirror=document.createElement('canvas');
  const bounce=mirror.getContext('2d');
  function reflect(player:GamePlayer, actor:Actor, pose:Pose, state:GameState){
    if(!bounce)return;
    const {x,z}=player.position;
    const scale=actor.appearance.stature/2.02;
    const fx=Math.cos(pose.facing),fz=Math.sin(pose.facing);
    const reflected=({x:a,y:b,z:c}:Vec3)=>project(x+scale*(a*fz+c*fx),-scale*(b+pose.rise),z+scale*(-a*fx+c*fz));
    const pos=(y:number)=>reflected({x:0,y:y-pose.crouch,z:(y-1.29)*pose.tilt});
    const foot=project(x,.01,z);
    if(foot.depth<0||foot.depth>1||foot.y>canvas.height+20)return;
    const unit=Math.abs(project(x,1,z).y-foot.y);
    const skin=actor.appearance.skin;
    const kit=resolveKitPalette(state.teams[player.side],player.side,state.config.kits?.[player.side],
      player.side?resolveKitPalette(state.teams[0],0,state.config.kits?.[0]).base:undefined);
    line(bounce,kit.base,unit*.42,pos(1.08),pos(1.54));
    line(bounce,skin,unit*.19,pos(1.72),pos(1.87));
    for (const leg of pose.legs) {
      const knee=reflected(leg.joint);
      const ankle=reflected(leg.end);
      line(bounce,skin,unit*.12,knee,ankle);
      line(bounce,kit.shortsBase,unit*.199,reflected(leg.start),knee);
      line(bounce,actor.appearance.shoeColor??'#e8e3dc',unit*.137,ankle,reflected({...leg.end,z:leg.end.z+.153}));
    }
    for (const arm of pose.arms)line(bounce,skin,unit*.116,reflected(arm.start),reflected(arm.joint),reflected(arm.end));
  }

  function lightBanks(target: CanvasRenderingContext2D) {
    for (const z of [-8.9,8.9]) for(let x=-15;x<=15;x+=2.5) {
      const fraction = camera.position.y/(camera.position.y+14.7);
      const px=camera.position.x+(x-camera.position.x)*fraction;
      const pz=camera.position.z+(z-camera.position.z)*fraction;
      if(Math.abs(px)>15 || Math.abs(pz)>8.1)continue;
      const point=project(px,0,pz);
      if(point.depth<0||point.depth>1||point.x< -90||point.x>canvas.width+90)continue;
      const size=Math.min(canvas.height*.097,Math.abs(project(px,.95,pz).y-point.y));
      target.save();
      target.translate(point.x,point.y);target.scale(Math.max(1,size*.74),Math.max(1,size*.43));
      const glare=target.createRadialGradient(0,0,0,0,0,1.7);
      glare.addColorStop(0,'#fffefa93');glare.addColorStop(.28,'#fffcf469');
      glare.addColorStop(.61,'#fffcf225');glare.addColorStop(1,'#fcfdff00');
      target.fillStyle=glare;target.fillRect(-1.7,-1.7,3.4,3.4);
      for(let n=-2;n<=2;n++){
        target.fillStyle='#fffef735';
        target.fillRect(n*.216-.068,-.31,.14,.62);
      }
      target.restore();
    }
  }


  function paintActor(target: CanvasRenderingContext2D, player: GamePlayer, state: GameState, selected: boolean, ratio: number, actor:Actor, pose:Pose, isPassTarget = false) {
    const { x, z } = player.position;
    const ground = project(x, 0, z);
    const { stature, thickness, shoulderScale, limbBulk, armScale, headScale, skin, hair: hairstyle, hairColor, facialHair, headband, armSleeve, legSleeve, hash } = actor.appearance;
    const charge = state.charge[player.id] ?? 0;

    const head = project(x, stature + pose.rise, z);
    if (ground.depth > 1 || ground.depth < -1 || ground.x < -140 || ground.x > canvas.width + 140 || ground.y < -140 || head.y > canvas.height + 140) return;
    const size = Math.max(8, Math.hypot(head.x - ground.x, head.y - ground.y));
    const unit = size / (2.02 + pose.rise);
    const scale = stature / 2.02;
    const fx = Math.cos(pose.facing);
    const fz = Math.sin(pose.facing);
    const team = state.teams[player.side];
    const requestedKit = state.config.kits?.[player.side];
    const avoid = player.side === 1 ? resolveKitPalette(state.teams[0], 0, state.config.kits?.[0]).base : undefined;
    const palette = resolveKitPalette(team, player.side, requestedKit, avoid);
    const jersey = palette.base;
    const strip = palette.accent;
    const shorts = palette.shortsBase;
    const boot = actor.appearance.shoeColor ?? (hash % 3 === 1 ? '#2b2d30' : '#ecebe2');
    const sole = hash % 3 === 1 ? strip : '#353a3d';
    const socks = hash % 5 === 0 ? strip : '#e5e4d9';
    const at = (side: number, y: number, forward: number) => project(x + scale * (side * fz + forward * fx),
      scale * (y + pose.rise), z + scale * (-side * fx + forward * fz));
    const joint = ({ x, y, z }: Vec3) => at(x, y, z);
    const upper = (side: number, y: number, forward: number) => at(side * shoulderScale - (y - 1.29) * pose.roll, y - pose.crouch,
      forward + (y - 1.29) * pose.tilt - side * pose.twist);
    const headPt = (side: number, y: number, forward: number) => upper(side * headScale * (0.9 + 0.1 / Math.max(0.8, shoulderScale)), 1.74 + (y - 1.74) * headScale, forward * headScale);
    const towardCamera = (camera.position.x - x) * fx + (camera.position.z - z) * fz;
    const acrossCamera = (camera.position.x - x) * fz - (camera.position.z - z) * fx;
    const showFront = towardCamera >= 0 ? 1 : -1;
    const detail = size > 44 * ratio;
    // Ground the shoe separately from the wide body shadow so the player
    // can lift one foot without losing the contact under the other.
    for(const leg of pose.legs){
      const shoe=leg.end;
      const opacity=Math.max(0,1-(shoe.y+pose.rise-.098)*5);
      if(opacity<=0)continue;
      const p=at(shoe.x,-pose.rise+.008,shoe.z+.057);
      const scale=unit*.212;
      target.save();
      target.translate(p.x,p.y);target.scale(scale,scale*.39);
      const smudge=target.createRadialGradient(0,0,0,0,0,1);
      smudge.addColorStop(0,'#120e0ad2');smudge.addColorStop(1,'#110b0b00');
      target.fillStyle=smudge;target.globalAlpha=Math.min(1,opacity);
      target.fillRect(-1,-1,2,2);target.restore();
    }
    const surface = project(x - 0.10 - pose.rise * 0.37, 0.018, z + 0.04);
    const shadowWidth = Math.max(3 * ratio, size * (0.306 + pose.rise * 0.045));
    const shadow = target.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, '#21190e6c');
    shadow.addColorStop(0.46, '#21190e38');
    shadow.addColorStop(1, '#21190e00');
    target.save();
    target.translate(surface.x, surface.y);
    target.scale(shadowWidth, shadowWidth * 0.42);
    target.fillStyle = shadow;
    target.fillRect(-1, -1, 2, 2);
    target.restore();
    const action = player.action;
    if (action?.intenseD || action?.bodyUp === 'clamp' || action?.bodyUp === 'ride') {
      const arc: Point[] = [];
      const arcSteps = 16;
      for (let i = 0; i <= arcSteps; i++) {
        const theta = pose.facing + (i / arcSteps - 0.5) * Math.PI * 0.84;
        arc.push(project(x + 0.485 * Math.cos(theta), 0.023, z + 0.485 * Math.sin(theta)));
      }
      line(target, action.bodyUp === 'clamp' ? '#2e9dff' : '#5ec8ff', ratio * (action.bodyUp === 'clamp' ? 2.6 : 1.9), ...arc);
    }
    const st = action?.stumble ?? 0;
    const fb = action?.flyBy ?? 0;
    if (st > 0 || fb > 0) {
      const ringPts: Point[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const arc = i / steps * Math.PI * 2;
        ringPts.push(project(x + 0.50 * Math.cos(arc), 0.024, z + 0.50 * Math.sin(arc)));
      }
      line(target, st > 0 ? '#ffb347' : '#ff7f66', ratio * 2.1, ...ringPts);
    }
    const greenAge = state.shotFeedback?.green && state.shotFeedback.playerId === player.id ? state.tick - state.shotFeedback.tick : -1;
    if (greenAge >= 0 && greenAge < 36) {
      const pulse = 1 - greenAge / 36;
      const radius = 0.48 * (1 + (1 - pulse) * 0.75);
      const ringPts: Point[] = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const arc = i / steps * Math.PI * 2;
        ringPts.push(project(x + radius * Math.cos(arc), 0.027, z + radius * Math.sin(arc)));
      }
      line(target, `rgba(140,255,102,${(0.9 * pulse).toFixed(2)})`, ratio * 2.5, ...ringPts);
    }
    if (selected || isPassTarget) {
      const marker: Point[] = [];
      const steps = 36;
      for (let i = 0; i <= steps; i++) {
        const arc = i / steps * Math.PI * 2;
        marker.push(project(x + 0.42 * Math.cos(arc), 0.026, z + 0.42 * Math.sin(arc)));
      }
      if (selected) {
        line(target, '#1725148a', ratio * 3.15, ...marker);
        line(target, '#ddffa2', ratio * 1.8, ...marker);
        if (charge > 0) {
          const meterInfo = state.shotMeter?.playerId === player.id ? state.shotMeter : undefined;
          const ideal = meterInfo?.ideal ?? 0.62;
          const gw = meterInfo?.greenWindow ?? 0.065;
          const maxC = meterInfo?.maxCharge ?? 1.2;
          const meterColor = Math.abs(charge - ideal) <= gw ? '#baff93' : charge > ideal + gw ? '#ff7d7c' : '#ffc763';
          line(target, meterColor, ratio * 2.7, ...marker.slice(0, 2 + Math.floor(Math.min(1, charge / maxC) * (steps - 1))));
        }
      } else {
        line(target, '#0f273088', ratio * 2.8, ...marker);
        line(target, '#62e5ff', ratio * 1.8, ...marker);
      }
    }

    const order = acrossCamera < 0 ? [1, 0] : [0, 1];
    const paintArm = (i: number) => {
      const limb = pose.arms[i];
      const a = joint(limb.start);
      const b = joint(limb.joint);
      const c = joint(limb.end);
      disc(target,a,unit*.091*limbBulk,unit*.097*limbBulk,
        lit(target,skin,{...a,x:a.x-unit*.095},{...a,x:a.x+unit*.09,y:a.y+unit*.07}));
      disc(target,b,unit*.056*limbBulk,unit*.059*limbBulk,skin);
      tapered(target, skin, a, b, unit * 0.084 * limbBulk, unit * 0.109 * limbBulk, unit * 0.052 * limbBulk);
      tapered(target, skin, b, c, unit * 0.055 * limbBulk, unit * 0.087 * limbBulk, unit * 0.032 * limbBulk);
      if (armSleeve === 'both' || (i === 0 && armSleeve === 'left') || (i === 1 && armSleeve === 'right')) {
        const sTop = at(limb.joint.x * 0.6 + limb.start.x * 0.4, limb.joint.y * 0.6 + limb.start.y * 0.4, limb.joint.z * 0.6 + limb.start.z * 0.4);
        const sBot = at(limb.end.x * 0.85 + limb.joint.x * 0.15, limb.end.y * 0.85 + limb.joint.y * 0.15, limb.end.z * 0.85 + limb.joint.z * 0.15);
        tapered(target, palette.kit === 'home' ? '#1a1c20' : strip, sTop, sBot, unit * 0.068 * limbBulk, unit * 0.068 * limbBulk, unit * 0.044 * limbBulk);
      }
      if (i === 1 && hash % 5 === 0) {
        const cuff = at(limb.end.x * 0.83 + limb.joint.x * 0.17, limb.end.y * 0.83 + limb.joint.y * 0.17, limb.end.z * 0.83 + limb.joint.z * 0.17);
        tapered(target, strip, cuff, c, unit * 0.04, unit * 0.042, unit * 0.036);
      }
      const hand = at(limb.end.x + (limb.end.x - limb.joint.x) * 0.12 * armScale, limb.end.y + (limb.end.y - limb.joint.y) * 0.12 * armScale + limb.pitch * 0.026,
        limb.end.z + (limb.end.z - limb.joint.z) * 0.12 * armScale);
      tapered(target, skin, c, hand, unit*.034,unit*.052,unit*.042);
      if(detail){
        const rotation=Math.atan2(hand.y-c.y,hand.x-c.x);
        for(let d=0;d<4;d++){
          const angle=rotation+(d-1.5)*.31;
          const len=unit*(d===1||d===2?.079:.065);
          line(target,skin,Math.max(.65,unit*.018),hand,
           {...hand,x:hand.x+len*Math.cos(angle),y:hand.y+len*Math.sin(angle)});
        }
      }
    };

    for (const i of order) {
      const limb = pose.legs[i];
      const hip = joint(limb.start);
      const knee = joint(limb.joint);
      const ankle = joint(limb.end);
      const hem = at(limb.joint.x * 0.74 + limb.start.x * 0.26, limb.joint.y * 0.74 + limb.start.y * 0.26, limb.joint.z * 0.74 + limb.start.z * 0.26);
      tapered(target, skin, hip, knee, unit*.095*limbBulk, unit*.124*limbBulk,unit*.071*limbBulk);
      disc(target,knee,unit*.071*limbBulk,unit*.08*limbBulk,skin);
      tapered(target, skin, knee, ankle, unit * 0.071 * limbBulk, unit * 0.108 * limbBulk, unit * 0.044 * limbBulk);
      if (legSleeve === 'both' || (i === 0 && legSleeve === 'left') || (i === 1 && legSleeve === 'right')) {
        const lTop = at(limb.joint.x * 0.85 + limb.start.x * 0.15, limb.joint.y * 0.85 + limb.start.y * 0.15, limb.joint.z * 0.85 + limb.start.z * 0.15);
        const lBot = at(limb.end.x * 0.6 + limb.joint.x * 0.4, limb.end.y * 0.6 + limb.joint.y * 0.4, limb.end.z * 0.6 + limb.joint.z * 0.4);
        tapered(target, palette.kit === 'home' ? '#1a1c20' : strip, lTop, lBot, unit * 0.075 * limbBulk, unit * 0.08 * limbBulk, unit * 0.062 * limbBulk);
      }
      tapered(target, shorts, hip, hem, unit * .117 * limbBulk, unit * .144 * limbBulk, unit * .116 * limbBulk);
      if (detail) {
        const seam = i === 0 ? -.112 : .112;
        const sx=limb.joint.x*.74+limb.start.x*.26;
        const sy=limb.joint.y*.74+limb.start.y*.26;
        const sz=limb.joint.z*.74+limb.start.z*.26;
        const left=at(sx-.098,sy,sz+.04*showFront);
        const right=at(sx+.098,sy,sz+.04*showFront);
        line(target,strip,unit*.019,left,hem,right);
        line(target, strip, Math.max(0.65, unit * 0.018), at(limb.start.x + seam, limb.start.y, limb.start.z + 0.035),
          at(sx+seam,sy,sz+.025));
      }
      const top = at(limb.end.x * 0.78 + limb.joint.x * 0.22, limb.end.y * 0.78 + limb.joint.y * 0.22, limb.end.z * 0.78 + limb.joint.z * 0.22);
      tapered(target, socks, top, ankle, unit * 0.045, unit * 0.053, unit * 0.042);
      const heel = at(limb.end.x, limb.end.y - 0.048, limb.end.z - 0.061);
      const toe = at(limb.end.x, limb.end.y - 0.044 + limb.pitch * 0.115, limb.end.z + 0.185);
      tapered(target, sole, { ...heel, y: heel.y + unit * 0.022 }, { ...toe, y: toe.y + unit * 0.022 }, unit * 0.049, unit * 0.057, unit * 0.039);
      tapered(target, boot, heel, toe, unit * 0.063, unit * 0.066, unit * 0.039);
      if (detail) {
        const lift=unit*.025;
        line(target,'#f2eee7',unit*.022,{...heel,y:heel.y+lift},{...toe,y:toe.y+lift});
        for(let j=0;j<3;j++){
          const lace=limb.end.z+.041+j*.024;
          line(target, strip, unit*.01,at(limb.end.x-.036,limb.end.y+.012-j*.008,lace),
            at(limb.end.x+.036,limb.end.y+.012-j*.008,lace+.008));
        }
      }
      if (detail) line(target, strip, Math.max(0.65, unit * 0.016), heel, at(limb.end.x - 0.04, limb.end.y - 0.038, limb.end.z + 0.03));
    }

    paintArm(order[0]);
    const waist=upper(0,1.115,0);
    const clavicle=upper(0,1.676,0);
    const orient = Math.atan2(acrossCamera,towardCamera)-pose.twist;
    const frontal = Math.abs(Math.cos(orient));
    const width = unit * (.152+.098*frontal)*shoulderScale;
    tapered(target,shorts,upper(0,1.216,0),upper(0,1.013,0),width*.795,width*.994,width*.88);
    tapered(target, skin, upper(0, 1.646, 0), upper(0, 1.83, 0), unit*.096, unit*.08,unit*.065);
    if (!actor.jersey) {
      const tex = makeJerseyTexture(team,player,palette);
      actor.jersey = tex.image as HTMLCanvasElement;
      tex.dispose();
    }
    // Wrap the fabric strip around the torso in camera space and hide the
    // far side. UVs face forward at .25 and backward at .75.
    const h=Math.max(.37*unit,Math.hypot(waist.x-clavicle.x,waist.y-clavicle.y));
    target.save();
    target.translate(clavicle.x,clavicle.y);
    target.rotate(Math.atan2(clavicle.x-waist.x,waist.y-clavicle.y));
    target.scale(width,h);
    target.beginPath();
    target.moveTo(-.33,-.026);
    target.quadraticCurveTo(-.86,-.003,-.96,.103);
    target.bezierCurveTo(-1.02,.286,-.792,.562,-.784,.723);
    target.lineTo(-.84,.85);target.lineTo(-.772,.955);
    target.quadraticCurveTo(0,1.023,.774,.955);
    target.lineTo(.839,.849);target.lineTo(.79,.719);
    target.bezierCurveTo(.807,.541,1.033,.267,.964,.11);
    target.quadraticCurveTo(.82,-.006,.332,-.025);
    target.quadraticCurveTo(.03,showFront>0?.193:.08,-.33,-.026);
    target.closePath();
    target.fillStyle=jersey;
    target.fill();
    target.clip();
    const offset=((orient/(2*Math.PI)+.25)%1+1)%1;
    const start=offset*512-116;
    const u=(start+512)%512;
    const amount=Math.min(232,512-u);
    target.drawImage(actor.jersey,u,0,amount,512,-1,-.034,amount/116+.003,1.03);
    if(amount<232) target.drawImage(actor.jersey,0,0,232-amount,512,-1+amount/116,-.034,2-amount/116,1.03);
    const shapeLight=target.createLinearGradient(-1,0,1,0);
    shapeLight.addColorStop(0,'#0e192580');
    shapeLight.addColorStop(.23,'#11192a33');
    shapeLight.addColorStop(.55,'#ffffff03');
    shapeLight.addColorStop(.82,'#fff9df19');
    shapeLight.addColorStop(1,'#0e172e66');
    target.fillStyle=shapeLight;
    target.fillRect(-1,-.1,2,1.2);
    target.restore();
    const neck = upper(0,1.639,showFront*.085);
    if(frontal>.59) {
      const w=width*.39*frontal;
      const left={...neck,x:neck.x-w,y:neck.y-unit*.046};
      const right={...neck,x:neck.x+w,y:neck.y-unit*.046};
      const dip={...neck,y:neck.y+unit*(showFront>0?.016:-.004)};
      line(target,strip,Math.max(.68,unit*.021),left,dip,right);
    }
    paintArm(order[1]);


    const paintBraids = () => {
      if (!detail || !['braids', 'locs', 'long'].includes(hairstyle)) return;
      const thickness = unit * (hairstyle === 'locs' ? 0.019 : 0.012) * headScale;
      for (const side of [-0.064, -0.042, -0.019, 0.009, 0.031, 0.057]) {
        const end = (hairstyle === 'long' ? 1.79 : 1.86) + side * 0.19;
        line(target, hairColor, thickness, headPt(side, 1.976, -0.06),
          headPt(side * 1.07, 1.94, -0.087), headPt(side * 1.15, end, -0.105));
      }
    };
    if (towardCamera > 0) paintBraids();
    const skull = headPt(0, 1.888, 0.009);
    const jaw = headPt(0, 1.833, 0.037);
    const skullColor = lit(target, skin, { ...skull, x: skull.x + unit * 0.10, y: skull.y + unit * 0.06 }, { ...skull, x: skull.x - unit * 0.11, y: skull.y - unit * 0.1 });
    disc(target, jaw, unit * 0.076 * headScale, unit * 0.083 * headScale, skullColor);
    disc(target, skull, unit * 0.105 * headScale, unit * 0.119 * headScale, skullColor);
    if (detail) {
      const ear = headPt(acrossCamera >= 0 ? 0.086 : -0.086, 1.87, 0.006);
      disc(target, ear, unit * 0.018 * headScale, unit * 0.028 * headScale, colors(skin)[2]);
    }
    if (detail && towardCamera>0 && decoded(faces)) {
      actor.face??=faceCanvas(actor.appearance);
      const angle=Math.atan2(acrossCamera,towardCamera);
      const forward=Math.cos(angle);
      const width=unit*headScale*.102, height=unit*headScale*.125;
      const center=headPt(0,1.886,.049);
      target.save();
      target.translate(center.x,center.y);
      target.rotate(pose.roll*.55);
      target.beginPath();
      target.ellipse(0,0,width*(.53+.47*forward),height,0,0,Math.PI*2);
      target.clip();
      target.globalAlpha=Math.min(1,forward*2.75);
      target.drawImage(actor.face,45,9,166,230,-width*(.53+.47*forward),-height,width*(1.06+.94*forward),height*2);
      const rim=target.createLinearGradient(-width,0,width,0);
      rim.addColorStop(0,'#08050e75');rim.addColorStop(.42,'#130a0600');rim.addColorStop(1,'#160d1447');
      target.fillStyle=rim;target.fillRect(-width,-height,2*width,2*height);
      target.restore();
    }
    if (hairstyle !== 'shaved') {
      const top = headPt(0, hairstyle === 'curls' || hairstyle === 'afro' ? 1.982 : 1.969, -0.028);
      const hairTint = lit(target, hairColor, { ...top, x: top.x + unit * 0.09 }, { ...top, x: top.x - unit * 0.09 });
      const hairRx = unit * (hairstyle === 'afro' ? 0.145 : hairstyle === 'curls' ? 0.101 : 0.091) * headScale;
      const hairRy = unit * (hairstyle === 'afro' ? 0.118 : hairstyle === 'buzz' ? 0.035 : 0.055) * headScale;
      if (towardCamera<0 || frontal<.42) {
        const back=headPt(0,1.927,-.043);
        disc(target, back, hairRx*.98, hairstyle==='buzz'?unit*.067:unit*.084, hairTint);
      }
      disc(target, top, hairRx, hairRy, hairTint);
      if(detail && (hairstyle==='afro'||hairstyle==='curls'||hairstyle==='fade')){
        for(let n=0;n<22;n++){
          const a=n*2.39;
          disc(target,{...top,x:top.x+Math.cos(a)*hairRx*.96,y:top.y+Math.sin(a)*hairRy*.9},
            unit*.014,unit*(n%3===0?.021:.014),hairTint);
        }
      }
      if (detail && hairstyle === 'curls') {
        for (let curl = 0; curl < 5; curl++) {
          const angle = curl * 2.399;
          disc(target, headPt(Math.cos(angle) * 0.065, 1.993 + (curl % 2) * 0.013, Math.sin(angle) * 0.05 - 0.022), unit * 0.029 * headScale, unit * 0.025 * headScale, hairTint);
        }
      }
      if (towardCamera <= 0) paintBraids();
    }
    if (detail && towardCamera > 0 && !actor.face) {
      const nose = headPt(0, 1.866, 0.108);
      disc(target, nose, unit * 0.016 * headScale, unit * 0.018 * headScale, colors(skin)[0]);
      for (const side of [-1, 1]) line(target, colors(skin)[2], Math.max(0.52, unit * 0.009), headPt(side * 0.025, 1.905, 0.093), headPt(side * 0.063, 1.901, 0.077));
      if (facialHair === 'goatee') {
        disc(target, headPt(0, 1.815, 0.092), unit * 0.028 * headScale, unit * 0.022 * headScale, hairColor);
      } else if (facialHair === 'beard' || facialHair === 'fullBeard') {
        line(target, hairColor, unit * (facialHair === 'fullBeard' ? 0.042 : 0.025) * headScale, headPt(-0.051, 1.843, 0.087), headPt(0, 1.818, 0.086), headPt(0.051, 1.843, 0.087));
      } else if (facialHair === 'stubble') {
        line(target, colors(skin)[2], unit * 0.018 * headScale, headPt(-0.048, 1.843, 0.087), headPt(0, 1.821, 0.086), headPt(0.048, 1.843, 0.087));
      }
    }
    if (detail && headband) line(target, strip, unit * 0.021 * headScale, headPt(-0.088, 1.954, 0.022), headPt(0, 1.948, 0.083), headPt(0.088, 1.954, 0.022));
    picks.push({ id: player.id, x: (ground.x + head.x) / 2, y: (ground.y + head.y) / 2, radius: Math.max(11 * ratio, size * 0.55) });
  }

  function draw(state: GameState, selectedId?: string, hints?: RenderHints) {
    if (!ctx || !background) return;
    viewWidth = container.clientWidth;
    viewHeight = container.clientHeight;
    const area = Math.max(1, viewWidth * viewHeight);
    const budget = quality === 'high' ? 2300000 : 840000;
    const ratio = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.5 : 1,
      Math.max(0.65, Math.sqrt(budget / area)));
    const w = Math.round(viewWidth * ratio);
    const h = Math.round(viewHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = backdrop.width = w;
      canvas.height = backdrop.height = h;
    }
    camera.aspect = w / h;
    const time = performance.now() / 1000;
    placeCamera(state, view, selectedId, Math.min(0.08, time - lastFrame));
    lastFrame = time;
    const blacktop = state.config.mode === 'blacktop';
    const homeTeam = blacktop ? undefined : state.teams[0];
    const floorKey = blacktop ? 'blacktop' : `team:${homeTeam?.id ?? 'default'}`;
    const lastScore = state.events.findLast(e => e.type === 'score');
    const age = lastScore ? (state.tick - lastScore.tick) / TICK_RATE : Infinity;
    const cheer = age < 0 || age > 2.3 ? 0 : Math.round(7 * Math.min(1, age * 3.5) * (1 - age / 2.3)) / 7;
    const nextKey = [w,h,floorKey,view,quality,cheer,decoded(patrons),camera.fov,...camera.matrixWorld.elements.map((n,i) => n.toFixed(i>=12?2:3))].join(',');
    if (nextKey !== stateKey) {
      paintArena(blacktop, homeTeam, cheer);
      // The lighting stays with the arena, so a stationary camera can reuse both.
      if (!blacktop) {
        lightBanks(background);
        const tint = background.createRadialGradient(w*.5,h*.55,h*.16,w*.5,h*.55,w*.73);
        tint.addColorStop(0, '#efc57405');
        tint.addColorStop(1, '#04122b59');
        background.fillStyle = tint;
        background.fillRect(0, 0, w, h);
      }
      stateKey = nextKey;
    }
    ctx.drawImage(backdrop, 0, 0);
    picks = [];
    const ball = state.ball.position;
    const ballGround = project(ball.x, 0.02, ball.z);
    const ballScale = Math.max(2.1 * ratio, Math.abs(ballGround.y - project(ball.x, 0.155, ball.z).y));
    disc(ctx, ballGround, ballScale * (1 + ball.y * 0.14), ballScale * 0.46, `rgba(33,25,9,${0.39 / (1 + ball.y * 0.38)})`);
    if (state.ball.kind === 'shot' || state.ball.kind === 'pass') {
      if (state.tick < lastTrailTick) trailPoints.length = 0;
      if (state.tick !== lastTrailTick) {
        trailPoints.push({ x: ball.x, y: Math.max(0.12, ball.y), z: ball.z });
        if (trailPoints.length > 6) trailPoints.shift();
        lastTrailTick = state.tick;
      }
      for (let i = 0; i < trailPoints.length - 1; i++) {
        const pt = trailPoints[i];
        const center = project(pt.x, pt.y, pt.z);
        const raised = project(pt.x, pt.y + 0.12, pt.z);
        const r = Math.max(1.2 * ratio, Math.hypot(center.x - raised.x, center.y - raised.y)) * (0.45 + (i / 6) * 0.45);
        disc(ctx, center, r, r, `rgba(255,166,82,${((i + 1) / 7 * 0.28).toFixed(3)})`);
      }
    } else {
      trailPoints.length = 0;
    }
    const elapsed = Math.max(0, Math.min(8, state.tick - lastBallTick)) / TICK_RATE;
    if (state.tick < lastBallTick) ballRoll = 0;
    const { spin } = state.ball as typeof state.ball & { spin?: Vec3 };
    ballRoll = (ballRoll + elapsed * (spin ? spin.x * 0.25 + spin.y * 0.3 + spin.z * 0.72 : state.ball.velocity.x * 0.35 + 3.3)) % (Math.PI * 2);
    lastBallTick = state.tick;
    const recent = motionEvents(state);
    if (actors.size > state.players.length) {
      const lineup = new Set(state.players.map(({ id }) => id));
      for (const id of actors.keys()) if (!lineup.has(id)) actors.delete(id);
    }
    if(bounce&&!blacktop){
      const resolution=quality==='high'?.36:.24;
      const mw=Math.max(1,Math.round(w*resolution)),mh=Math.max(1,Math.round(h*resolution));
      if(mirror.width!==mw||mirror.height!==mh){mirror.width=mw;mirror.height=mh}
      bounce.setTransform(mw/w,0,0,mh/h,0,0);
      bounce.clearRect(0,0,w,h);
    }
    const ordered = state.players.map((player) => {
      let entry=actors.get(player.id);
      if(!entry){
        const appearance=appearanceFor(player.profile);
        entry={appearance,motion:makeMotion(appearance.stature,appearance.thickness,appearance.hash,appearance.armScale)};
        actors.set(player.id,entry);
      }
      const actor=entry;
      const pose=actor.motion(player,state.tick,state.ball.ownerId===player.id?ball:undefined,state.charge[player.id]??0,recent.get(player.id));
      if(!blacktop)reflect(player,actor,pose,state);
      const { x, z } = player.position;
      const isPassTarget = hints?.passTargetId === player.id && selectedId !== player.id;
      return { order: project(x, 0, z).depth, paint: () => paintActor(ctx, player, state, selectedId === player.id, ratio, actor, pose, isPassTarget) };
    });
    if(bounce&&!blacktop){
      const b=project(ball.x,-ball.y,ball.z);
      disc(bounce,b,ballScale,ballScale,'#a7481d');
      ctx.save();
      ctx.globalAlpha=.109;
      ctx.drawImage(mirror,0,0,w,h);
      ctx.restore();
    }
    for (const side of [-1, 1]) {
      if(camera.position.x*side>COURT.rimX && Math.abs(camera.position.z)<8)continue;
      ordered.push({ order: project(side * COURT.rimX, 0, 0).depth, paint: () => paintHoop(ctx, side, ratio, state) });
    }
    ordered.push({
      order: project(ball.x, state.ball.kind==='held'?0:ball.y, ball.z).depth - 0.00002,
      paint() {
        const center = project(ball.x, Math.max(0.12, ball.y), ball.z);
        const raised = project(ball.x, Math.max(0.12, ball.y) + 0.12, ball.z);
        const r = Math.max(1.7 * ratio, Math.hypot(center.x - raised.x, center.y - raised.y));
        if (center.depth < -1 || center.depth > 1) return;
        const glow = ctx.createRadialGradient(center.x - r * 0.35, center.y - r * 0.51, r * 0.02, center.x, center.y, r * 1.13);
        glow.addColorStop(0, '#ffc37c');
        glow.addColorStop(0.48, '#e68539');
        glow.addColorStop(0.86, '#b35020');
        glow.addColorStop(1, '#71311c');
        disc(ctx, center, r, r, glow);
        ctx.save();
        ctx.translate(center.x, center.y);
        ctx.rotate(ballRoll);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.98, r * 0.98, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(-r, r * 0.12);
        ctx.quadraticCurveTo(0, -r * 0.28, r, r * 0.12);
        ctx.moveTo(-r * 0.16, -r);
        ctx.bezierCurveTo(r * 0.52, -r * 0.42, r * 0.46, r * 0.47, -r * 0.22, r);
        ctx.moveTo(-r * .72, -r * .72);
        ctx.bezierCurveTo(-r * .38, -r * .4, -r * .39, r * .28, -r * .69, r * .74);
        ctx.moveTo(r * .61, -r * .8);
        ctx.bezierCurveTo(r * .96, -r * .29, r * .96, r * .34, r * .54, r * .86);
        ctx.strokeStyle = '#361d14da';
        ctx.lineWidth = Math.max(0.55, r * 0.058);
        ctx.stroke();
        ctx.restore();
      },
    });
    ordered.sort((a, b) => b.order - a.order);
    for (const object of ordered) object.paint();
  }

  return {
    draw,
    setCamera(next) { view = next; },
    projectMove(move) { return courtMovement(camera, move); },
    projectPoint(x, y, z) {
      vector.set(x, y, z).project(camera);
      return {
        x: (vector.x + 1) * viewWidth / 2,
        y: (1 - vector.y) * viewHeight / 2,
        visible: vector.z >= -1 && vector.z <= 1,
      };
    },
    setQuality(next) { quality = next; },
    pickPlayer(x, y) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return undefined;
      const left = (x - rect.left) * canvas.width / rect.width;
      const top = (y - rect.top) * canvas.height / rect.height;
      let best = Infinity;
      let id: string | undefined;
      for (const pick of picks) {
        const distance = Math.hypot((pick.x - left) * 1.55, pick.y - top);
        if (distance <= pick.radius && distance <= best) {
          id = pick.id;
          best = distance;
        }
      }
      return id;
    },
    dispose() {
      for (const texture of floorTextures.values()) texture.dispose();
      backdrop.width = backdrop.height = mirror.width = mirror.height = 0;
      actors.clear();
      canvas.remove();
    },
  };
}
