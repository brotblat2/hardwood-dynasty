import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { demoTeams } from '../packages/roster-data/index.ts';
import { createLiveGame } from '../packages/live/index.ts';
import { makeGameCamera } from '../packages/rendering/camera.ts';
import { appearanceFor } from '../packages/rendering/appearance.ts';
import { faceIndex, headGeometry } from '../packages/rendering/anatomy.ts';
import { makePlayerFactory } from '../packages/rendering/player.ts';
import { makeArena, makeHoops } from '../packages/rendering/arena.ts';
import { courtPolish } from '../packages/rendering/polish.ts';
import { seatingPlan, point, span } from '../packages/rendering/bowl.ts';

function setup() {
  return createLiveGame([demoTeams[0], demoTeams[1]], { seed: 23 }).state;
}

test('each starter has a valid face tile, surface normals and texture coordinates', () => {
  for (const player of setup().players) {
    const appearance = appearanceFor(player.profile);
    const index = faceIndex(appearance);
    assert.ok(Number.isInteger(index) && index >= 0 && index < 9);
    const mesh = headGeometry(appearance);
    assert.ok(mesh.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.attributes.normal.array.every(Number.isFinite));
    assert.ok(mesh.attributes.uv.array.every(n => n >= 0 && n <= 1));
    assert.equal(mesh.attributes.position.count, mesh.attributes.uv.count);
    mesh.dispose();
  }
});

test('the close-up replay frames the ball handler on wide and narrow screens', () => {
  const state = setup();
  const handler = state.players.find(p => p.id === state.ball.ownerId)!;
  const camera = new THREE.PerspectiveCamera();
  const place = makeGameCamera(camera);
  for (const aspect of [16 / 9, 390 / 844]) {
    camera.aspect = aspect;
    place(state, 'focus', undefined, 1 / 60);
    for (const y of [1.25, 2.03]) {
      const screen = new THREE.Vector3(handler.position.x, y, handler.position.z).project(camera);
      assert.ok(Math.abs(screen.x) < .15 && Math.abs(screen.y) < .85 && Math.abs(screen.z) < 1);
    }
  }
});

test('the full lineup reflects in one pass and restores the main render target', () => {
  // Stub the paint surface only. Geometry, animation and cameras use Three.js.
  const canvas = { getContext: () => new Proxy({}, {
    get(_, key) {
      if (key === 'measureText') return () => ({ width: 20 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
  }) };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  try {
    const state = setup();
    const camera = new THREE.PerspectiveCamera();
    makeGameCamera(camera)(state, 'focus', undefined, 1 / 60);
    const arena = makeArena();
    arena.setTeam(state.teams[0]);
    arena.animate(0, 0, state);
    const crowd = arena.group.getObjectByName('Spectators') as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
    const count = crowd.geometry.instanceCount;
    assert.ok(count > 5000);
    for (const attribute of ['seat', 'sizeAndNormal', 'mood']) {
      const buffer = crowd.geometry.getAttribute(attribute);
      assert.equal(buffer.count, count);
      assert.ok(buffer.array.every(Number.isFinite));
    }
    arena.animate(2, .75, state);
    assert.equal(crowd.material.uniforms.cheer.value, .75);
    makeHoops().animate(state, camera.position);
    let target: THREE.WebGLRenderTarget | null = null;
    let passes = 0;
    const renderer = {
      getRenderTarget: () => target,
      setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
      getClearAlpha: () => 1,
      getClearColor: () => new THREE.Color(),
      setClearColor() {},
      render(scene: THREE.Scene, mirror: THREE.Camera) {
        passes++;
        assert.ok(target);
        assert.equal(mirror.matrixWorld.elements[13], -camera.position.y);
        assert.equal(scene.children.length, 1);
        const instances = scene.children[0] as THREE.InstancedMesh;
        assert.equal(instances.count, state.players.length * 13);
        assert.ok(instances.instanceMatrix.array.every(Number.isFinite));
      },
    };
    const polish = courtPolish(new THREE.Mesh(new THREE.PlaneGeometry()), renderer as unknown as THREE.WebGLRenderer);
    const factory = makePlayerFactory();
    for (const player of state.players) {
      const actor = factory.build(player, state.teams[player.side]);
      const held = state.ball.ownerId === player.id;
      actor.animate(player, state.tick, held ? state.ball.position : undefined, held, 0, undefined);
      actor.root.updateMatrixWorld();
      actor.root.traverse(node => assert.ok(node.matrixWorld.elements.every(Number.isFinite)));
      for (const { node } of actor.reflections) assert.ok(actor.root.getObjectById(node.id));
      polish.project(actor.reflections);
      actor.dispose();
    }
    polish.draw(camera, 1024, 768, 'high');
    assert.equal(passes, 1);
    assert.equal(target, null);
    factory.dispose();
    polish.dispose();
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
});

test('the stands wrap the corners without gaps or adjacent copies of a fan', () => {
  const sections = seatingPlan();
  const occupants = new Map<number, THREE.Vector2[]>();
  for (const [i, section] of sections.entries()) {
    const next = sections[(i + 1) % sections.length];
    for (const row of section.rows) {
      const a = new THREE.Vector3(...point(section, row.d, span(section, row.d), row.y));
      const b = new THREE.Vector3(...point(next, row.d, -span(next, row.d), row.y));
      assert.ok(a.distanceTo(b) < 1e-6);
      for (const f of row.fans) {
        assert.ok(f.tile >= 0 && f.tile < 64);
        const pos = new THREE.Vector2(f.x, f.z);
        const others = occupants.get(f.tile) ?? [];
        assert.ok(others.every(p => p.distanceToSquared(pos) > 9));
        others.push(pos);
        occupants.set(f.tile, others);
      }
    }
  }
  assert.equal(occupants.size, 64);
});
