import * as THREE from 'three';
import { canvasTexture, seededRandom } from './court.ts';
import { decoded, patrons } from './atlas.ts';
import { fanSheet, ledPanel, point, ribbons, rowDepth, seatingPlan, span } from './bowl.ts';
import type { Section } from './bowl.ts';
import type { Team } from '../contracts/index.ts';

type XYZ = [number, number, number];

// A single instance buffer for the entire arena. Fans turn partway toward
// the lens at acute angles, so the end sections never collapse to a line.
function spectators(sections: Section[], texture: THREE.Texture) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0,
  ], 3));
  const seats: number[] = [], sizes: number[] = [], moods: number[] = [];
  for (const s of sections) for (const row of s.rows) for (const f of row.fans) {
    seats.push(f.x, row.y - .047, f.z, f.tile);
    sizes.push(s.nx, s.nz, f.width, f.height);
    moods.push(f.phase, f.energy, f.brightness);
  }
  geometry.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(seats), 4));
  geometry.setAttribute('sizeAndNormal', new THREE.InstancedBufferAttribute(new Float32Array(sizes), 4));
  geometry.setAttribute('mood', new THREE.InstancedBufferAttribute(new Float32Array(moods), 3));
  geometry.instanceCount = seats.length / 4;

  const material = new THREE.ShaderMaterial({
    uniforms: { atlas: { value: texture }, clock: { value: 0 }, cheer: { value: 0 } },
    toneMapped: false,
    alphaToCoverage: true,
    vertexShader: `
      attribute vec4 seat;
      attribute vec4 sizeAndNormal;
      attribute vec3 mood;
      uniform float clock;
      uniform float cheer;
      varying vec2 faceUV;
      varying float illumination;
      void main() {
        vec2 outward = sizeAndNormal.xy;
        vec2 toEye = cameraPosition.xz - seat.xz;
        // Keep high broadcast and baseline cameras clear of the near bank.
        if (dot(toEye, outward) > -.3) {
          gl_Position = vec4(2., 2., 2., 1.);
          return;
        }
        vec2 n = normalize(mix(outward, -normalize(toEye), .57));
        vec2 right = vec2(-n.y, n.x);
        float phase = mood.x;
        float reaction = mood.y * smoothstep(.01, .67, cheer) *
          smoothstep(.0, .19, 1. - cheer - phase * .011);
        float rise = reaction * (.185 + .079 * sin(clock * 7.8 + phase));
        float lean = .033 * sin(phase + clock * (1.02 + mood.y)) +
          reaction * .079 * sin(phase + clock * 4.7);
        float x = position.x * abs(sizeAndNormal.z);
        float y = position.y * sizeAndNormal.w - .55;
        vec2 p = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * vec2(x, y);
        vec3 world = seat.xyz;
        world.xz += right * p.x;
        world.y += p.y + .55 + rise;
        vec2 local = vec2(.5 + position.x * sign(sizeAndNormal.z), position.y);
        vec2 tile = vec2(mod(seat.w, 8.), 7. - floor(seat.w / 8.));
        faceUV = (tile + mix(vec2(.009), vec2(.991), local)) / 8.;
        illumination = mood.z * (.58 + .42 * position.y) * (1. + .13 * reaction);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 faceUV;
      varying float illumination;
      void main() {
        vec4 fan = texture2D(atlas, faceUV);
        if (fan.a < .29) discard;
        float light = illumination * illumination;
        vec3 lit = fan.rgb * vec3(.97, 1., 1.08) * light;
        // Cool reflected light in the shade under the upper deck.
        lit += vec3(.0024, .0034, .0068) * (1. - light);
        gl_FragColor = vec4(lit, smoothstep(.29, .63, fan.a));
        #include <colorspace_fragment>
      }`,
  });
  material.addEventListener('dispose', () => texture.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = 'Spectators';
  return mesh;
}

// Batch risers, stair nosings and aisle lights by material. All surfaces
// face inward, so a camera moving outside the arena can see back in.
function surfaces(material: THREE.Material, colored = false) {
  const xyz: number[] = [], rgb: number[] = [], uv: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  function quad(a: XYZ, b: XYZ, c: XYZ, d: XYZ, color = 0xffffff, crop = false) {
    const k = xyz.length / 3;
    xyz.push(...a, ...b, ...c, ...d);
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    if (colored) {
      tint.setHex(color);
      for (let i = 0; i < 4; i++) rgb.push(tint.r, tint.g, tint.b);
    } else {
      const left = crop ? .467 : 0, right = crop ? .557 : 1;
      uv.push(left, 0, right, 0, left, 1, right, 1);
    }
  }
  function mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    if (colored) g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    else g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    return new THREE.Mesh(g, material);
  }
  return { quad, mesh };
}

export function makeCrowd(stands: THREE.Group) {
  const sections = seatingPlan();
  const texture = canvasTexture(fanSheet(), 2);
  const fans = spectators(sections, texture);
  let ready = decoded(patrons);
  fans.visible = ready;
  const concrete = surfaces(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), true);
  const boards = ribbons.map((_, i) => new THREE.MeshBasicMaterial({
    map: canvasTexture(ledPanel(undefined, i === 1), 4), toneMapped: false,
  }));
  const signs = boards.map(m => surfaces(m));
  const flashes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  const glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  const g = glow.getContext('2d')!;
  const light = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  light.addColorStop(0, '#ffffff');
  light.addColorStop(.12, '#cef0ffef');
  light.addColorStop(.25, '#89ccff70');
  light.addColorStop(1, '#5f92ff00');
  g.fillStyle = light;
  g.fillRect(0, 0, 64, 64);
  const lens = canvasTexture(glow);
  const rng = seededRandom(452);
  const blank = new THREE.PlaneGeometry(1.15, 1.15);
  for (const s of sections) {
    const wall = (d: number, l: number, r: number, y: number, h: number, col: number) =>
      concrete.quad(point(s, d, l, y), point(s, d, r, y), point(s, d, l, y+h), point(s, d, r, y+h), col);
    for (const row of s.rows) {
      const d = row.d - rowDepth * .5, back = d + rowDepth;
      const y = row.y, w = span(s, d), far = span(s, back);
      wall(d, -w, w, y - .55, .55, 0x0a0f18);
      concrete.quad(point(s, d, -w, y), point(s, d, w, y),
        point(s, back, -far, y), point(s, back, far, y), 0x141a24);
      for (const u of row.aisles) {
        const mid = u * w / row.half;
        const right = mid + .52, left = mid - .52;
        wall(d - .012, left, right, y - .41, .41, 0x202732);
        for (const step of [0, 1]) {
          const z = d - .02 - step * rowDepth / 2;
          const sy = y - step * .212;
          const x = u * span(s, z) / row.half;
          wall(z, x - .52, x + .52, sy - .051, .051, 0x505969);
          wall(z - .01, x - .45, x - .33, sy - .045, .034, 0xd0be98);
        }
        // One handrail segment for each pair of stair treads.
        const next = u * far / row.half;
        const up = y + (y > 6 ? .49 : .404);
        wall(d, mid - .02, mid + .02, y, .78, 0x48505b);
        concrete.quad(point(s, d, mid, y + .747), point(s, back, next, up + .747),
          point(s, d, mid, y + .792), point(s, back, next, up + .792), 0x89909a);
      }
    }
    for (const [j, r] of ribbons.entries()) {
      const w = span(s, r.depth);
      const n = j === 0 ? s.panels : Math.round(2 * w / 9);
      for (let i = 0; i < n; i++) {
        const l = w * (2 * i / n - 1), a = w * (2 * (i+1) / n - 1);
        signs[j].quad(point(s, r.depth, l, r.y), point(s, r.depth, a, r.y),
          point(s, r.depth, l, r.y + r.height), point(s, r.depth, a, r.y + r.height),
          0xffffff, w < 2);
      }
      wall(r.depth + .02, -w, w, r.y - .17, .17, 0x101726);
      wall(r.depth + .02, -w, w, r.y + r.height, .027, 0x677789);
    }
    for (let i = 0; i < s.panels * 3; i++) {
      const row = s.rows[2 + Math.floor(rng() * 9)];
      const person = row.fans[Math.floor(rng() * row.fans.length)];
      const flash = new THREE.Mesh(blank, new THREE.MeshBasicMaterial({
        map: lens, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
      }));
      flash.position.set(person.x - s.nx * .25, row.y + 1.14, person.z - s.nz * .25);
      flash.rotation.y = Math.atan2(-s.nx, -s.nz);
      flash.visible = false;
      flashes.push(flash);
      stands.add(flash);
    }
  }
  stands.add(concrete.mesh(), fans, ...signs.map(sign => sign.mesh()));

  let home: Team | undefined;
  function paint() {
    ready = decoded(patrons);
    fans.visible = ready;
    if (ready) {
      texture.image = fanSheet(home);
      texture.needsUpdate = true;
    }
  }
  return {
    animate(time: number, cheer: number, flashIntensity: number) {
      if (!ready && decoded(patrons)) paint();
      fans.material.uniforms.clock.value = time;
      fans.material.uniforms.cheer.value = cheer;
      for (let i = 0; i < flashes.length; i++) {
        const flash = flashes[i];
        const t = Math.sin(time * 23 + i * 3.712);
        flash.visible = flashIntensity > .05 && t > .83;
        if (flash.visible) flash.material.opacity = (t - .83) * 5.3 * flashIntensity;
      }
    },
    setTeam(t?: Team) {
      home = t;
      paint();
      boards.forEach((b, i) => {
        b.map!.image = ledPanel(home, i === 1);
        b.map!.needsUpdate = true;
      });
    },
  };
}
