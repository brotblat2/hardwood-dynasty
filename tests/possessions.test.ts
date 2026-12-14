import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { demoTeams } from '../packages/roster-data/index.ts';
import { createLiveGame } from '../packages/live/index.ts';
import type { Control, GameConfig, Team } from '../packages/contracts/index.ts';
import type { Court } from '../packages/live/state.ts';
import { basket, body, dist, find, take, v } from '../packages/live/state.ts';
import { smartTarget, scramble } from '../packages/live/ball.ts';
import { readFloor } from '../packages/live/reads.ts';
import { passChoice } from '../apps/web/src/pass-choice.ts';
import { createReel } from '../apps/web/src/highlights.ts';
import { makeGameCamera } from '../packages/rendering/camera.ts';
import { createInputState, DEFAULT_KEYBOARD_BINDINGS as keys } from '../packages/controls/input.ts';
import { makeFootPlant } from '../packages/rendering/plant.ts';

const teams: [Team, Team] = [demoTeams[0], demoTeams[1]];
function game(config: GameConfig = {}) {
  const engine = createLiveGame(teams, { seed: 23, ...config });
  const s = engine.state as Court;
  const pg = find(s, s.ball.ownerId)!;
  const act = (c: Partial<Control> = {}) => engine.step({ [pg.id]: { move: v(), ...c } });
  return { s, engine, pg, act };
}

test('a cut goes to the indicated wing, clears the lane and leads the pass', () => {
  const { pg, s, act } = game();
  const wing = s.players[1];
  act({ callCut: true, targetId: wing.id, offensePlay: 'pickAndRoll' });
  const before = dist(wing.position, basket(s));
  for (let i = 0; i < 24; i++) act();
  assert.equal(s.playGuide?.kind, 'Cut');
  assert.equal(smartTarget(s, pg), wing.id);
  assert.ok(dist(wing.position, basket(s)) < before - 1);
  act({ pass: true });
  const f = s.simulation.flight;
  assert.ok(f?.kind === 'pass');
  assert.equal(f.to, wing.id);
  assert.ok(dist(f.end, basket(s)) < dist(wing.position, basket(s)));
  assert.equal(s.playGuide, undefined);
});

test('holding a screen does not slip it until the second tap, which releases the roll immediately', () => {
  const { s, act } = game();
  for (let i = 0; i < 12; i++) act({ callScreen: true });
  const pick = s.simulation.pick!;
  assert.equal(s.playGuide?.kind, 'Pick');
  act();
  act({ callScreen: true });
  assert.equal(s.simulation.pick?.release, s.tick);
  assert.equal(s.playGuide!.id, pick.id);
  assert.equal(s.playGuide?.kind, 'Roll');
  act({ screenMode: 'fade' });
  assert.ok(dist(basket(s), s.playGuide!.to) > 7.24);
});

test('a quick slip and lob on the same tick lead the screener, overriding the previous wing', () => {
  const { pg, s, act } = game();
  act({ callScreen: true });
  act();
  const big = s.simulation.pick!.id;
  const wing = s.players.find((p) => p.side === pg.side && p.id !== pg.id && p.id !== big)!;
  const c: Control = { move: v(), callScreen: true, pass: true, passType: 'lob' };
  assert.equal(passChoice(s, pg, { ...c, pass: false }, v(), 1, wing.id), wing.id);
  c.targetId = passChoice(s, pg, c, v(), 1, wing.id);
  assert.equal(c.targetId, big);
  act(c);
  const f = s.simulation.flight;
  assert.ok(f?.kind === 'pass');
  assert.equal(f.to, big);
  assert.equal(f.style, 'lob');
  assert.equal(s.simulation.pick?.release, s.tick);
});

test('aimed passes and icon selections can bypass a roll in progress', () => {
  const { pg, s, act } = game();
  act({ callScreen: true });
  act();
  act({ callScreen: true });
  const big = s.simulation.pick!.id;
  const c: Control = { move: v(), pass: true };
  const wings = s.players.filter((p) => p.side === pg.side && p.id !== big && p !== pg);
  pg.position = v(5, 0);
  find(s, big)!.position = v(9, 2);
  wings.forEach((p, i) => { p.position = v(5, i === 0 ? -5 : 4); });
  assert.equal(passChoice(s, pg, c, v(), 1), big);
  assert.equal(passChoice(s, pg, c, v(0, -1), 1), wings[0].id);
  c.targetId = wings[1].id;
  assert.equal(passChoice(s, pg, c, v(0, -1), 1), wings[1].id);
  act(c);
  const f = s.simulation.flight;
  assert.ok(f?.kind === 'pass' && f.to === wings[1].id);
});

test('burst out of a crossover is timed to the plant, consumes no extra move and expires', () => {
  const { pg, act } = game({ mode: 'practice' });
  act({ dribble: true, dribbleDir: v(0, -1) });
  const drive = { sprint: true, move: v(1) };
  for (let i = 0; i < 9; i++) act(drive);
  assert.equal(pg.action?.burst, undefined);
  act(drive);
  assert.equal(pg.action?.burst, 1);
  assert.equal(pg.action?.dribbleMove, undefined);
  assert.equal(pg.action?.adrenaline, 2);
  for (let i = 0; i < 16; i++) act(drive);
  assert.equal(pg.action?.burst, undefined);
  assert.ok(pg.velocity.x > 5.5);
});

test('one helper rotates when the ball gets downhill, with another player covering the open man', () => {
  const { pg, s } = game();
  const def = s.players.filter((q) => q.side === 1);
  readFloor(s, { [pg.id]: { move: v() } });
  const primary = def.find((q) => s.simulation.mark[q.id] === pg.id)!;
  primary.position = v(7.5, 2);
  pg.position = v(10, 1);
  readFloor(s, { [pg.id]: { move: v() } });
  const help = s.simulation.help!;
  assert.ok(help);
  assert.notEqual(help.id, primary.id);
  assert.ok(help.cover && help.cover !== help.id);
  pg.position = v(4);
  readFloor(s, { [pg.id]: { move: v() } });
  assert.equal(s.simulation.help, undefined);
});

test('a defender biting on a fake is committed, while a stay-down defender can still slide', () => {
  for (const bite of [false, true]) {
    const { pg, s, engine } = game({ playersPerTeam: 1 });
    const foe = s.players[1];
    engine.step({ [pg.id]: { move: v(), pumpFake: true }, [foe.id]: { move: v() } });
    engine.step({ [pg.id]: { move: v() }, [foe.id]: { move: v(0, 1), contest: bite, intenseD: !bite } });
    assert.equal(foe.pose, bite ? 'flyBy' : 'slide');
    assert.equal(foe.action?.assignment, pg.id);
    assert.equal(body(s, foe).stun > s.tick, bite);
  }
});

test('a lob receiver elevates before the catch and keeps the ball high through the finish', () => {
  const { pg, s, engine } = game({ playersPerTeam: 2 });
  const target = s.players[1];
  pg.position = v(7, 0);
  target.position = v(11.73, 0.2);
  s.players
    .filter((q) => q.side === 1)
    .forEach((q, i) => {
      q.position = v(-10, 3 * i);
    });
  const still = Object.fromEntries(s.players.filter((q) => q.side === 1).map((q) => [q.id, { move: v() }]));
  engine.step({ ...still, [pg.id]: { move: v(), pass: true, targetId: target.id, passType: 'lob' } });
  let lifted = false;
  for (let i = 0; i < 60 && s.ball.kind === 'pass'; i++) {
    engine.step(still);
    if (s.ball.kind === 'pass' && (target.action?.jumpHeight ?? 0) > 0.13) lifted = true;
  }
  assert.ok(lifted);
  assert.ok(s.ball.position.y > 2.38);
  for (let i = 0; i < 32; i++) engine.step(still);
  assert.ok(s.events.some((e) => e.detail === 'Alley-oop'));
  assert.equal(s.score[0], 2);
});

test('a sprinting offensive rebounder can convert a timed leap directly into a putback', () => {
  const { s, pg } = game({ playersPerTeam: 2 });
  const q = s.players[1];
  q.position = v(11.9, 0.4);
  s.ball = {
    kind: 'loose',
    ownerId: null,
    position: { ...q.position, y: 2.22 },
    velocity: { ...v(), y: -1 },
  };
  s.tick = 50;
  body(s, q).jump = 39;
  q.action = { jumpHeight: 0.39 };
  scramble(
    s,
    { kind: 'loose', rebound: true, age: 6, touched: pg.side, from: pg.id },
    { [q.id]: { move: v(), sprint: true } },
  );
  assert.equal(s.ball.ownerId, q.id);
  assert.ok(s.simulation.gather?.putback);
  assert.equal(s.events.at(-1)?.type, 'rebound');
});

test('late-game ball handlers seek a tying three when trailing and use clock with a lead', () => {
  const { s, pg } = game({ periods: 2 });
  s.period = 2;
  s.clock = 3.1;
  s.shotClock = 15;
  s.tick = 200;
  pg.position = v(9, 0);
  s.score = [25, 28];
  s.players[1].position = v(5.0, 4);
  for (const q of s.players.filter((p) => p.side === 1)) q.position = v(2, 6);
  const chase = readFloor(s, {})[pg.id];
  assert.ok(chase.pass || chase.move.x < 0);
  s.score = [28, 25];
  const hold = readFloor(s, {})[pg.id];
  assert.equal(hold.shoot, undefined);
  assert.ok(hold.move.x < 0);
});

test('shot feedback distinguishes tap assistance from manual timing error', () => {
  for (const tap of [true, false]) {
    const { s, act } = game({ mode: 'practice' });
    for (let i = 0; i < (tap ? 1 : 19); i++) act({ shoot: true });
    for (let i = 0; i < 59; i++) act();
    assert.equal(!!s.shotFeedback?.assisted, tap);
    assert.ok(s.shotFeedback!.releaseMs! < 0);
    assert.ok(s.shotFeedback!.distance! > 7.2);
  }
});
test('a cut can be queued from a keyboard or the quick touch action', () => {
  const input = createInputState();
  input.keyDown('KeyB', keys);
  assert.ok(input.read(keys).callCut);
  assert.ok(!input.read(keys).callCut);
  input.keyUp('KeyB');
  input.touch.press(8, 'callCut');
  input.touch.release(8);
  assert.ok(input.read(keys).callCut);
  assert.ok(!input.read(keys).callCut);
});

test('a planted shoe stays put as the pelvis translates', () => {
  const plant = makeFootPlant();
  const leg = {
    start: { x: 0.12, y: 1, z: 0 },
    joint: { x: 0, y: 0, z: 0 },
    end: { x: 0.16, y: 0.105, z: 0.18 },
    pitch: 0.19,
  };
  plant(leg, v(), 0, 1, Math.PI, 0.9, 0, false);
  plant(leg, v(0.09), 0, 1, Math.PI, 0.9, 0, false);
  assert.ok(Math.abs(leg.end.z + 0.09 - 0.18) < 1e-6);
  assert.ok(leg.joint.z > leg.end.z);
});
test('rim replay keeps the basket inside portrait, landscape and desktop frames', () => {
  for (const aspect of [390 / 844, 16 / 9, 2.1]) {
    const camera = new PerspectiveCamera(42, aspect, 0.1, 115);
    const place = makeGameCamera(camera);
    const { s, pg } = game();
    for (const dir of [1, -1]) {
      const handler = dir === 1 ? pg : s.players[5];
      take(s, handler, true);
      for (const z of [-7, 0, 7]) {
        handler.position = v(4 * dir, z);
        s.tick += 50;
        place(s, 'rim', handler.id, 1 / 60);
        const rim = new Vector3(dir * 12.65, 3.05, 0).project(camera);
        assert.ok(Math.abs(rim.x) < 0.92 && Math.abs(rim.y) < 0.9);
      }
    }
  }
});
test('the highlight reel keeps the big play and caps both clip count and post-roll', () => {
  const reel = createReel();
  const { s, pg } = game();
  const frames = [];
  for (let i = 1; i <= 860; i++) {
    s.tick = i;
    if (i % 100 === 0)
      s.events.push({
        type: 'score',
        playerId: pg.id,
        side: 0,
        tick: i,
        points: 2,
        detail: i === 100 ? 'Dunk' : '2 points',
      });
    if (i === 100) s.events.unshift({ type: 'shot', playerId: pg.id, side: 0, tick: i - 1, detail: 'Dunk' });
    if (i > 100) s.events = s.events.filter((e) => e.type !== 'shot');
    frames.push({ ...s, events: [...s.events] });
    if (frames.length > 420) frames.shift();
    reel.capture(frames, s);
  }
  assert.equal(reel.clips.length, 5);
  assert.ok(reel.clips.some((clip) => clip.tick === 100));
  for (const clip of reel.clips) {
    assert.ok(clip.frames.length <= 180);
    assert.equal(clip.frames[clip.impact].tick, clip.tick);
    assert.equal(clip.frames.at(-1)?.tick, clip.tick + 36);
  }
});
