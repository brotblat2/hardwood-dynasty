import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameConfig, Team, Control } from '../packages/contracts/index.ts';
import { demoTeams } from '../packages/roster-data/index.ts';
import { createLiveGame } from '../packages/live/index.ts';
import { atLine, basket, dist, find, take, v } from '../packages/live/state.ts';
import type { Court } from '../packages/live/state.ts';
import { smartTarget } from '../packages/live/ball.ts';
import { summarizeGame } from '../packages/analytics/index.ts';

const teams: [Team, Team] = [demoTeams[0], demoTeams[1]];
function setup(config: GameConfig = {}) {
  const engine = createLiveGame(teams, { seed: 47, ...config });
  const state = engine.state as Court;
  const pg = find(state, state.ball.ownerId)!;
  const user = (control: Partial<Control> = {}) => engine.step({ [pg.id]: { move: v(), ...control } });
  return { engine, state, pg, user };
}

test('a timed layup clears the underside of the rim, a deep jumper earns three and the gym returns the ball', () => {
  for (const range of [0.1, 1, 2, 4.6, 7.55, 8.82]) {
    const { state, pg, user } = setup({ mode: 'practice' });
    pg.position.x = basket(state).x - range;
    user({ shoot: true });
    while (state.shotMeter && state.shotMeter.progress < state.shotMeter.ideal) user({ shoot: true });
    user();
    assert.ok(state.shotFeedback?.green);
    assert.equal(state.ball.kind, 'shot');
    for (let t = 0; t < 200; t++) user();
    assert.equal(state.score[0], range > 7.24 ? 3 : 2, 'range ' + range);
    assert.equal(state.ball.ownerId, pg.id);
    assert.equal(state.events.filter((e) => e.type === 'shot').length, 1);
    assert.equal(state.clock, state.config.periodSeconds);
  }
});

test('releasing late changes depth, a tap completes a gather, and a fake keeps possession', () => {
  const { pg, state, user } = setup({ mode: 'practice' });
  user({ pumpFake: true });
  for (let i = 0; i < 30; i++) user();
  assert.equal(state.ball.ownerId, pg.id);
  assert.equal(state.events.length, 0);
  user({ shoot: true });
  for (let i = 0; i < 60; i++) user();
  assert.equal(state.events[0].type, 'shot');
  for (let i = 0; i < 155; i++) user();
  for (let i = 0; i < 61; i++) user({ shoot: true });
  assert.equal(state.shotFeedback?.timing, 'Late');
});

test('a defender closing with hands high narrows the release window', () => {
  const { pg, state, user } = setup({ playersPerTeam: 1 });
  const defender = state.players[1];
  defender.position.x = pg.position.x + 4.2;
  user({ shoot: true });
  const open = state.shotMeter!.greenWindow;
  defender.position.x = pg.position.x + 0.9;
  user({ shoot: true });
  assert.ok(state.shotMeter!.greenWindow < open);
});

test('the first crossover changes hands and a second input chains into a retreat', () => {
  const { pg, user } = setup({ mode: 'practice' });
  user({ dribble: true });
  assert.equal(pg.action?.dribbleMove, 'crossover');
  for (let i = 0; i < 17; i++) user();
  assert.equal(pg.action?.ballHand, -1);
  user({ dribble: true, dribbleDir: v(-1) });
  assert.equal(pg.action?.dribbleMove, 'snatchBack');
  assert.equal(pg.action?.adrenaline, 1);
  assert.ok(pg.stamina < 100);
});

test('a called screen plants, then rolls into the lane or fades to the arc', () => {
  for (const mode of ['roll', 'fade'] as const) {
    const { user, state } = setup();
    user({ screenMode: mode, callScreen: true });
    const pick = state.simulation.pick!;
    assert.ok(pick);
    for (let t = 0; t < 170 && !pick.set; t++) user();
    assert.ok(pick.set);
    const screener = find(state, pick.id)!;
    const start = dist(screener.position, basket(state));
    for (let t = 0; t < 121; t++) user();
    const end = dist(screener.position, basket(state));
    if (mode === 'roll') assert.ok(end < start - 1);
    else assert.ok(end > 7.24);
  }
});

test('passing is a flight, the highlighted receiver catches, and saves resume in midair', () => {
  const { state, pg, user, engine } = setup();
  const receiver = smartTarget(state, pg);
  user({ pass: true, passType: 'bounce' });
  assert.equal(state.ball.kind, 'pass');
  assert.equal(state.ball.ownerId, null);
  const restored = createLiveGame(teams, {}, JSON.parse(JSON.stringify(state)));
  let minHeight = 10;
  for (let i = 0; i < 70; i++) {
    engine.step();
    restored.step();
    minHeight = Math.min(minHeight, state.ball.position.y);
    if (state.ball.ownerId) break;
  }
  assert.equal(state.ball.ownerId, receiver);
  assert.ok(minHeight < 0.29);
  for (let i = 0; i < 430; i++) {
    engine.step();
    restored.step();
  }
  assert.deepEqual(JSON.parse(JSON.stringify(restored.state)), JSON.parse(JSON.stringify(state)));
});

test('change of possession on a half court requires clearing before shooting', () => {
  const { engine, state } = setup({ mode: 'blacktop', playersPerTeam: 1 });
  const q = state.players[1];
  q.position = v(10);
  take(state, q);
  engine.step({ [q.id]: { move: v(), shoot: true } });
  assert.ok(state.simulation.clear);
  assert.equal(state.shotMeter, null);
  q.position = v(4);
  engine.step({ [q.id]: { move: v(), shoot: true } });
  assert.equal(state.simulation.clear, false);
  assert.equal(engine.state.shotMeter?.playerId, q.id);
});

test('free throws stop the clock and the last make returns to an outlet', () => {
  const { pg, state, user } = setup();
  atLine(state, pg, 2);
  for (let t = 0; t < 360 && state.freeThrow; t++) {
    user({ shoot: !state.shotMeter || state.shotMeter.progress < state.shotMeter.ideal });
  }
  assert.equal(state.freeThrow, null);
  assert.equal(state.score[0], 2);
  assert.equal(state.clock, state.config.periodSeconds);
  assert.equal(state.simulation.restart, 'outlet');
  const stats = summarizeGame(state).players[0];
  assert.equal(stats.freeThrows, 2);
  assert.equal(stats.attempts, 0);
});

test('a released buzzer beater resolves before final and cannot be counted twice', () => {
  const { pg, state } = setup({ periods: 1, periodSeconds: 10 });
  pg.position = v(6);
  state.players[1].position = v(0);
  const hold = Object.fromEntries(state.players.map((q) => [q.id, { move: v() }]));
  const e = createLiveGame(teams, {}, state);
  const active = e.state;
  for (let i = 0; i < 60; i++) {
    e.step({ ...hold, [pg.id]: { move: v(), shoot: true } });
    if (active.shotMeter && active.shotMeter.progress >= active.shotMeter.ideal) break;
  }
  active.clock = 0.01;
  e.step(hold);
  assert.equal(active.phase, 'live');
  for (let i = 0; i < 180; i++) e.step(hold);
  assert.equal(active.phase, 'final');
  assert.equal(active.score[0], 2);
  assert.equal(active.events.filter((x) => x.type === 'score').length, 1);
});

test('regulation, full-court Blacktop and 1v1 finish with consistent points and finite positions', () => {
  for (const config of [
    { mode: 'regulation', periodSeconds: 30, periods: 2 },
    { mode: 'blacktop', playersPerTeam: 3, targetScore: 5, halfCourt: false },
    { mode: 'blacktop', playersPerTeam: 1, targetScore: 5, makeItTakeIt: true },
  ] as const) {
    const { state, engine } = setup(config);
    for (let t = 0; t < 18000 && state.phase !== 'final'; t++) {
      engine.step();
      assert.ok(Number.isFinite(state.ball.position.y));
      for (const q of state.players) assert.ok(Number.isFinite(q.position.x + q.position.z));
    }
    assert.equal(state.phase, 'final');
    assert.notEqual(state.score[0], state.score[1]);
    const { players } = summarizeGame(state);
    for (const side of [0, 1])
      assert.equal(
        players.filter((q) => q.side === side).reduce((sum, p) => sum + p.points, 0),
        state.score[side],
      );
  }
});
