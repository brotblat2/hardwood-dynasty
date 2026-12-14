import type { Engine, GameConfig, GameState, Team, Side } from '../contracts/index.ts';
import {
  add,
  basket,
  body,
  bounds,
  dist,
  dt,
  find,
  flash,
  limit,
  log,
  other,
  outside,
  sign,
  stop,
  sub,
  take,
  unit,
  v,
  violation,
} from './state.ts';
import type { Court, Inputs, P, Run } from './state.ts';
import { readFloor } from './reads.ts';
import { carry, movePlayers } from './footwork.ts';
import { bounce, pass, passStep, reach, scramble } from './ball.ts';
import { flightStep, shot } from './shots.ts';

const lineup = [
  [3.83, 0],
  [6.13, -5.7],
  [6.41, 5.48],
  [11.55, -6.8],
  [10.24, 2.94],
];
function reset(s: Court, side: Side, reason: Run['restart']) {
  const r = s.simulation,
    dir = sign(s, side);
  s.phase = 'live';
  r.restart = undefined;
  r.next = undefined;
  if (reason === 'timeout') return;
  const offense = s.players.filter((p) => p.side === side);
  let pg = offense.find((p) => p.profile.position === 'PG') ?? offense[0];
  const free = reason === 'free';
  if (free) pg = find(s, s.freeThrow?.shooterId)!;
  if (reason === 'practice') {
    take(s, pg, true);
    carry(s, pg);
    return;
  }
  const outlet = reason === 'outlet';
  if (outlet) {
    // Keep the floor live after a make. Check in at the same baseline,
    // with the defense retreating and an outlet already moving up the side.
    const inbound = offense
      .filter((q) => q !== pg)
      .sort((a, b) => dist(a.position, s.ball.position) - dist(b.position, s.ball.position))[0];
    if (inbound && dist(pg.position, s.ball.position) > 11)
      pg = offense.find((p) => p !== inbound && dist(p.position, s.ball.position) < 9) ?? pg;
    if (inbound) {
      inbound.position = v(-dir * 14, 1.03);
      pg.position = v(-dir * 10.75, -2.32);
      for (const p of s.players)
        if (p.side !== side && p.position.x * dir < -8.5)
          p.position.x = dir * (-7.8 + Math.abs(p.position.z) * 0.21);
      take(s, inbound, true);
      pass(s, inbound, { move: v(), targetId: pg.id });
      return;
    }
  }
  for (const team of [side, other(side)]) {
    const list = s.players.filter((p) => p.side === team).sort((a, b) => Number(b === pg) - Number(a === pg));
    list.forEach((p, i) => {
      const guard = team !== side;
      const [x, z] = lineup[i];
      let at = v(dir * x, z);
      if (guard) at = add(at, unit(sub(basket(s, side), at)), i === 0 ? 1.96 : 1.24);
      if (free) {
        const n = guard ? i : i - 1;
        at =
          p === pg
            ? v(dir * 8.53)
            : n < 3
              ? v(dir * (11.98 - n * 0.93), guard ? -2.27 : 2.27)
              : v(dir * (5.88 - (n - 3) * 1.34), guard ? -3.54 : 3.54);
      }
      p.position = at;
      p.velocity = v();
      p.facing = (guard ? -dir : dir) > 0 ? 0 : Math.PI;
      p.pose = 'idle';
      p.action = {};
      const b = body(s, p);
      b.move = undefined;
      b.jump = -100;
      b.after = undefined;
      b.fake = -100;
      b.steal = -100;
      b.stun = 0;
      p.stamina = limit(p.stamina + (reason === 'period' ? 24 : 3), 0, 100);
    });
  }
  take(s, pg, true);
  r.ftTick = s.tick;
  carry(s, pg);
}
function endPeriod(s: Court) {
  s.clock = 0;
  s.events.push({ tick: s.tick, type: 'period', side: s.possession, detail: 'End of period ' + s.period });
  if (s.period >= (s.config.periods ?? 4) && s.score[0] !== s.score[1]) {
    s.phase = 'final';
    s.simulation.flight = undefined;
    return;
  }
  const ot = s.period >= (s.config.periods ?? 4);
  s.period++;
  s.teamFouls = [0, 0];
  s.clock = ot ? Math.min(60, s.config.periodSeconds ?? 60) : (s.config.periodSeconds ?? 60);
  flash(s, ot ? 'Overtime' : 'Period ' + s.period, 'gold');
  stop(s, s.period % 2 === 0 ? 1 : 0, 'period', 69);
}
function manage(s: Court, users: Inputs) {
  const r = s.simulation;
  for (const p of s.players) {
    const c = users[p.id];
    if (!c) continue;
    if (c.offensePlay) {
      s.offensePlay![p.side] = c.offensePlay;
      r.pick = undefined;
      r.cut = undefined;
      r.created = s.tick;
    }
    if (c.defenseScheme) {
      s.defenseScheme![p.side] = c.defenseScheme;
      r.mark = {};
    }
    if (c.screenMode) s.screenMode![p.side] = c.screenMode;
    if (s.freeThrow) continue;
    if (c.timeout && r.timeouts[p.side] > 0 && !r.flight && !r.gather) {
      r.timeouts[p.side]--;
      log(s, 'timeout', p, 'Timeout');
      flash(s, 'Timeout', 'gold');
      for (const q of s.players) q.stamina = Math.min(100, q.stamina + 17);
      stop(s, s.possession, 'timeout', 64);
    }
    if (c.substituteId) {
      const sub = s.teams[p.side].roster.find((q) => q.id === c.substituteId);
      if (!sub || find(s, sub.id)) continue;
      if (r.flight || r.gather) {
        flash(s, 'Substitute when the ball is held', 'gold');
        continue;
      }
      const has = s.ball.ownerId === p.id;
      log(s, 'substitution', p, sub.name + ' in for ' + p.profile.name);
      p.profile = sub;
      p.id = sub.id;
      p.stamina = 100;
      p.action = {};
      p.pose = 'idle';
      r.mark = {};
      r.spots = {};
      r.pick = undefined;
      r.cut = undefined;
      if (has) take(s, p);
    }
  }
}
function live(s: Court, users: Inputs) {
  const r = s.simulation;
  const h = find(s, s.ball.ownerId);
  const controls = readFloor(s, users);
  movePlayers(s, controls, users, h);
  if (h) {
    const c = controls[h.id];
    if (!r.gather) carry(s, h);
    if (r.clear && outside(h.position, basket(s))) {
      r.clear = false;
      flash(s, 'Ball cleared', 'blue', h.id);
    }
    if (!s.freeThrow && c.pass && (!r.gather || r.gather.elapsed < r.gather.ideal * 0.83) && pass(s, h, c))
      return;
    if (reach(s, h)) return;
    if (c.shoot && r.clear) {
      flash(s, 'Clear beyond the arc', 'gold', h.id);
      return;
    }
    if ((c.shoot || r.gather || (s.freeThrow && s.tick - r.ftTick > 380)) && s.tick - body(s, h).fake > 12) {
      shot(s, h, c, !users[h.id] || (!!s.freeThrow && s.tick - r.ftTick > 380));
    }
    if (s.config.mode === 'regulation' && !s.freeThrow && !r.flight) {
      const front = h.position.x * sign(s);
      if (front > 0.18) r.crossed = true;
      if (front < -0.22 && r.crossed) violation(s, h, 'Backcourt violation');
      else if (!r.crossed && ++r.back > 480) violation(s, h, 'Eight seconds');
    }
  } else if (r.flight?.kind === 'pass') passStep(s, r.flight);
  else if (r.flight?.kind === 'shot') flightStep(s, r.flight);
  else if (r.flight?.kind === 'loose') scramble(s, r.flight, users);
}

// Every mutable decision lives in the serializable snapshot, including the
// random stream, matchup assignments, gather, and balls in flight.
export function createLiveGame(teams: [Team, Team], config: GameConfig = {}, initial?: GameState): Engine {
  const settings: GameConfig = {
    mode: 'regulation',
    playersPerTeam: 5,
    periodSeconds: 300,
    periods: 4,
    difficulty: 'Pro',
    ...initial?.config,
    ...config,
  };
  settings.halfCourt ??= settings.mode === 'blacktop' || settings.mode === 'practice';
  const sim: Run = {
    version: 2,
    rng: settings.seed ?? (Math.random() * 4294967296) >>> 0,
    bodies: {},
    caught: 0,
    start: 0,
    created: 0,
    passes: 0,
    play: 0,
    mark: {},
    spots: {},
    clockStop: 0,
    clear: false,
    crossed: false,
    back: 0,
    timeouts: [5, 5],
    ftTick: 0,
    possessionNo: 0,
  };
  const s: Court = {
    teams,
    config: settings,
    simulation: sim,
    players: [],
    events: [],
    score: [0, 0],
    tick: 0,
    period: 1,
    clock: settings.periodSeconds!,
    shotClock: 24,
    phase: 'live',
    possession: 0,
    charge: {},
    teamFouls: [0, 0],
    offensePlay: ['motion', 'motion'],
    defenseScheme: ['man', 'man'],
    screenMode: ['roll', 'roll'],
    ball: { ownerId: null, position: { ...v(), y: 1 }, velocity: { ...v(), y: 0 }, kind: 'held' },
  };
  const practice = settings.mode === 'practice';
  if (initial) {
    Object.assign(s, structuredClone(initial), { config: settings });
    if (s.simulation?.version !== 2) {
      s.simulation = sim;
      const h = find(s, s.ball.ownerId);
      if (h && !s.freeThrow) {
        const remaining = s.shotClock;
        take(s, h, true);
        s.shotClock = remaining;
        s.phase = 'live';
      } else reset(s, s.possession, s.freeThrow ? 'free' : 'check');
    }
  } else {
    for (const side of [0, 1] as const) {
      if (practice && side === 1) break;
      const roster = teams[side].roster;
      if (!roster.length) throw new Error('Empty lineup');
      for (const profile of roster.slice(0, practice ? 1 : limit(settings.playersPerTeam!, 1, 5))) {
        s.players.push({
          id: find(s, profile.id) ? side + ':' + profile.id : profile.id,
          profile,
          side,
          stamina: 100,
          pose: 'idle',
          facing: 0,
          velocity: v(),
          position: v(),
        });
      }
    }
    reset(s, 0, 'check');
  }
  const r = s.simulation;
  return {
    state: s,
    step(users: Inputs = {}) {
      if (s.phase === 'final') return s;
      s.tick++;
      if (s.phase === 'dead') {
        if (!s.ball.ownerId) bounce(s);
        for (const p of s.players) {
          p.velocity = unit(p.velocity, Math.hypot(p.velocity.x, p.velocity.z) * 0.86);
          p.position = bounds(s, add(p.position, p.velocity, dt));
          if (p.action?.jumpHeight) p.action.jumpHeight = Math.max(0, p.action.jumpHeight - 0.038);
          const b = body(s, p);
          if (p.action)
            p.action.celebrate =
              b.dunk && s.tick - b.dunk < 23
                ? 'dunk'
                : b.three && s.tick - b.three < 36
                  ? 'three'
                  : undefined;
          if (s.tick > r.clockStop - 20) p.pose = 'idle';
        }
        if (s.tick >= r.clockStop) reset(s, r.next ?? s.possession, r.restart);
        return s;
      }
      manage(s, users);
      if (s.phase !== 'live') return s;
      const regulation = settings.mode === 'regulation',
        running = !practice && !s.freeThrow;
      if (running && regulation) s.clock = Math.max(0, s.clock - dt);
      if (running && s.ball.kind !== 'shot') s.shotClock = Math.max(0, s.shotClock - dt);
      live(s, users);
      if (regulation && s.clock <= 0.00001 && r.flight?.kind !== 'shot' && !s.freeThrow) endPeriod(s);
      else if (running && s.phase === 'live' && s.shotClock <= 0.00001 && s.ball.kind !== 'shot')
        violation(s, find(s, s.ball.ownerId ?? r.flight?.from) ?? s.players[0], 'Shot clock violation');
      return s;
    },
  };
}
