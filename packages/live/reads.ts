import type { Control, Vec2 } from '../contracts/index.ts';
import {
  add,
  basket,
  body,
  bounds,
  difficulty,
  dist,
  dot,
  find,
  flash,
  limit,
  other,
  outside,
  perp,
  random,
  sign,
  size,
  sub,
  unit,
  v,
} from './state.ts';
import { createSpace, helpSpot, rotate, runActions, screenRoute } from './playbook.ts';
import type { Court, Inputs, P } from './state.ts';

function go(p: P, target: Vec2, fast = false): Control {
  const delta = sub(target, p.position),
    d = size(delta);
  return { move: d < 0.08 ? v() : unit(delta, Math.min(1, d * 1.35)), sprint: fast && d > 1.45 };
}
function space(at: Vec2, def: P[]) {
  let gap = 10;
  for (const q of def) gap = Math.min(gap, dist(at, q.position));
  return gap;
}
function lane(a: Vec2, b: Vec2, def: P[]) {
  const ab = sub(b, a),
    length = dot(ab, ab);
  let gap = 6;
  for (const p of def) {
    const t = dot(sub(p.position, a), ab) / Math.max(length, 0.01);
    if (t < 0.05 || t > 0.94) continue;
    gap = Math.min(gap, dist(add(a, ab, t), add(p.position, p.velocity, t * 0.14)));
  }
  return gap;
}

// Assign fixed landmarks until the ball changes hands. The previous passer fills
// the receiver's space. Keeping slots stable prevents oscillation on a drive.
function align(s: Court, off: P[], def: P[], handler: P) {
  const r = s.simulation,
    dir = sign(s);
  const free = [0, 1, 2, 3];
  for (const p of off)
    if (p !== handler && r.spots[p.id] != null) free.splice(free.indexOf(r.spots[p.id]), 1);
  delete r.spots[handler.id];
  for (const p of off)
    if (p !== handler && r.spots[p.id] == null) {
      const slot = free.find((i) => Math.sign(p.position.z || 1) === (i % 2 ? 1 : -1)) ?? free[0];
      r.spots[p.id] = slot;
      free.splice(free.indexOf(slot), 1);
    }
  if (!Object.keys(r.mark).length) {
    const pending = [...off];
    // In transition the first defender back takes the biggest immediate threat.
    for (const q of [...def].sort((a, b) => dir * (b.position.x - a.position.x))) {
      const cost = (p: P) => dist(p.position, q.position) + Math.abs(p.profile.height - q.profile.height) * 6;
      pending.sort((a, b) => cost(a) - cost(b));
      r.mark[q.id] = (pending.shift() ?? handler).id;
    }
  }
}
function actions(s: Court, off: P[], def: P[], h: P, users: Inputs) {
  const r = s.simulation,
    rim = basket(s),
    dir = sign(s),
    age = s.tick - r.created;
  const set = s.offensePlay?.[h.side] ?? 'motion';
  const others = off.filter((p) => p !== h && !users[p.id]);
  const request = users[h.id]?.callScreen && !body(s, h).prev.callScreen;
  if (r.pick && (s.tick - r.pick.born > 315 || (r.pick.set && s.tick - r.pick.set > 160))) r.pick = undefined;
  if (r.cut && s.tick - r.cut.start > 144) r.cut = undefined;
  if (r.clear || r.gather) return;
  if (
    !r.pick &&
    others.length &&
    (request ||
      (!r.cut?.called &&
        (set === 'pickAndRoll' || (!users[h.id] && set === 'motion' && r.play % 2 === 0)) &&
        age > 18 &&
        age < 185 &&
        dir * h.position.x > 1))
  ) {
    const q = others.sort((a, b) => b.profile.height - a.profile.height)[0];
    const on = def.find((p) => r.mark[p.id] === h.id);
    const side = Math.abs(h.position.z) > 2 ? -Math.sign(h.position.z) : r.play % 2 ? 1 : -1;
    const ref =
      on && dist(on.position, h.position) < 2.65
        ? on.position
        : add(h.position, unit(sub(rim, h.position)), 1.35);
    r.pick = {
      id: q.id,
      at: bounds(s, add(ref, v(0.08 * dir, side * 0.69))),
      born: s.tick,
      dir: side,
      user: !!request,
    };
    r.cut = undefined;
    if (request) flash(s, 'Screen coming', 'blue', q.id);
  }
  if (
    !r.pick &&
    !r.cut &&
    others.length &&
    (set === 'motion' || set === 'floppy') &&
    dir * h.position.x > 1.3 &&
    age > 42 &&
    (age - 43) % 205 === 0
  ) {
    const weak = others.filter((p) => h.position.z * p.position.z <= 0);
    const list = weak.length ? weak : others;
    const q = list[(r.play + Math.floor(age / 205)) % list.length];
    r.cut = { id: q.id, start: s.tick };
  }
}

function route(s: Court, p: P, h: P): Control {
  const r = s.simulation,
    dir = sign(s),
    spot = r.spots[p.id] ?? 0,
    side = spot % 2 ? 1 : -1;
  const rim = basket(s),
    set = s.offensePlay?.[p.side],
    deep = dir * h.position.x;
  const corner = spot >= 2,
    big = p.profile.height > 2.04 && p.profile.ratings.shooting < 80;
  let x = corner ? 11.83 : 6.38,
    z = corner ? 6.95 : 5.25;
  if (big && corner && set !== 'fiveOut' && set !== 'iso' && !r.pick) {
    x = 11.94;
    z = 2.86;
  }
  if (set === 'iso' && !corner) {
    x = 5.85;
    z = 5.98;
  }
  if (deep < 0 && !s.config.halfCourt) {
    x = Math.min(x, deep + (corner ? 9.6 : 5.4));
    z = corner ? 3.55 : 6.22;
  }
  if (r.cut?.called && r.cut.to && r.cut.id === p.id) return go(p, r.cut.to, true);
  if (r.pick?.id === p.id) {
    const pick = r.pick;
    if (!pick.set && dist(p.position, pick.at) < 0.34) {
      pick.set = s.tick;
      if (pick.user) flash(s, 'Screen set', 'green', p.id);
    }
    if (!pick.set) return go(p, pick.at, true);
    if (!pick.release) return { move: v(), screen: true };
    return go(p, screenRoute(s, pick), true);
  }
  if (r.cut?.id === p.id) {
    const elapsed = s.tick - r.cut.start;
    if (elapsed < 94) return go(p, v(dir * 11.5, side * (set === 'floppy' ? -0.58 : 0.57)), true);
    if (set === 'floppy') return go(p, v(dir * 10.65, -side * 6.98), true);
  }
  // Clear the lane for a roll or a drive. A big leaves the dunker spot
  // when a cutter is already occupying the paint.
  if (corner && (r.cut?.called || r.pick?.release || deep > 8.5)) z = 6.95;
  if (deep > 7 && h.position.z * side > 0) {
    if (!corner) {
      x = 4.5;
      z = 3.1;
    } else if (Math.abs(h.position.z) > 4.4 && !r.cut?.called && !r.pick?.release) {
      x = 12;
      z = 1.75;
    }
  }
  if (dist(h.position, v(dir * x, side * z)) < 2.36) {
    x = deep > 6.7 ? 4.4 : 9.15;
    z = deep > 6.7 ? 2.9 : 6.96;
  }
  const target = v(dir * x, side * z);
  // Don't cut through the ball handler on a relocation.
  if (dist(p.position, h.position) < 1.85 && dot(sub(target, p.position), sub(h.position, p.position)) > 0)
    target.z = limit(target.z + side * 2, -7.2, 7.2);
  return go(p, target, deep < 1 || dist(p.position, target) > 5);
}

function decide(s: Court, h: P, off: P[], def: P[], users: Inputs): Control {
  const r = s.simulation,
    rim = basket(s),
    dir = sign(s),
    a = h.position,
    d = dist(a, rim);
  const gap = space(a, def),
    held = s.tick - r.caught,
    age = s.tick - r.created;
  const level = difficulty(s),
    rating = h.profile.ratings;
  if (r.gather || s.freeThrow) return { move: v(), shoot: true };
  if (r.clear) return go(h, v(dir * 4.15, a.z * 0.7), true);
  const set = s.offensePlay?.[h.side];
  const clock = Math.min(s.shotClock, s.config.mode === 'blacktop' ? 24 : s.clock);
  if (clock < 0.78) return { move: unit(sub(rim, a)), shoot: true, sprint: d < 2.25 };
  const call = off.find((q) => q !== h && users[q.id]?.callPass);
  if (call && held > 4) return { move: v(), pass: true, targetId: call.id };
  if (dir * a.x < 0.5) {
    // Reward a runner who beats the defense downcourt.
    if (held > 11 && held % 9 === 0) {
      const runner = off.find(
        (q) =>
          q !== h &&
          dir * (q.position.x - a.x) > 4.2 &&
          dist(a, q.position) < 13.5 &&
          space(q.position, def) > 2.55 &&
          lane(a, q.position, def) > 0.9 &&
          dot(q.velocity, unit(sub(rim, q.position))) > 3.2,
      );
      if (runner) return { move: v(), pass: true, targetId: runner.id };
    }
    return go(h, v(dir * 4.9, (r.play % 2 ? 1 : -1) * 1.9), true);
  }
  const three = outside(a, rim);
  const late = s.period >= (s.config.periods ?? 4) && s.config.mode === 'regulation';
  const margin = s.score[h.side] - s.score[other(h.side)];
  const needThree = late && margin <= -3 && s.clock < 7.5;
  if (late && margin > 0 && s.clock < s.shotClock && s.clock < 6.5 && gap > 1)
    return go(h, v(dir * 4.6, limit(a.z, -3, 3)));
  if (needThree && !three && clock > 1.65) {
    const shooter = off
      .filter(
        (q) =>
          q !== h &&
          outside(q.position, rim) &&
          dist(q.position, rim) < 8.65 &&
          lane(a, q.position, def) > 0.52,
      )
      .sort((a, b) => b.profile.ratings.shooting - a.profile.ratings.shooting)[0];
    if (shooter && held > 7) return { move: v(), pass: true, targetId: shooter.id };
    return go(h, add(rim, unit(sub(a, rim), 7.55)), true);
  }
  if (d < 1.92 && held > 5) return { move: unit(sub(rim, a)), shoot: true, sprint: d < 2.25 };
  const ready = held > Math.max(9, 21 - 2 * level);
  if (
    ready &&
    d < 8.05 &&
    ((needThree && three) ||
      (gap > 1.59 && (!three || rating.shooting >= 67)) ||
      (gap > 1.21 && r.passes > 0 && rating.shooting > 82) ||
      (d < 3.22 && gap > 1.1) ||
      clock < 2.4 ||
      age > 445)
  )
    return { move: v(), shoot: true };
  if (ready && held % 9 === 0 && clock > 1.35) {
    let best: P | undefined,
      score =
        (set === 'iso' ? 5.5 : 3.52) +
        Math.min(1.5, gap * 0.53) +
        r.passes * 0.23 -
        Math.min(1.3, held / 126);
    for (const q of off) {
      if (
        q === h ||
        dir * q.position.x < 0.35 ||
        (r.lastPass?.id === q.id && held < 42) ||
        q.pose === 'screen'
      )
        continue;
      const at = add(q.position, q.velocity, 0.19),
        room = space(at, def),
        clear = lane(a, at, def),
        range = dist(at, rim);
      const value =
        Math.min(3.2, room) * 1.24 +
        Math.min(clear, 1.6) * 0.72 +
        (range < 2.55 ? 1.7 : range < 8.1 ? q.profile.ratings.shooting * 0.014 : 0) -
        (clear < 0.49 ? 1.95 : 0) -
        (range > 9 ? 2 : 0) +
        (q.id === r.cut?.id && range < 3 ? 1 : 0);
      if (value > score) {
        score = value;
        best = q;
      }
    }
    if (best) {
      const oop =
        dist(best.position, rim) < 1.93 &&
        space(best.position, def) > 1.13 &&
        dist(a, best.position) > 3 &&
        best.profile.ratings.finishing >= 79;
      return {
        move: v(),
        pass: true,
        targetId: best.id,
        passType: oop ? 'lob' : lane(a, best.position, def) < 0.7 ? 'bounce' : 'chest',
      };
    }
  }
  const attack = createSpace(s, h, def, gap, held);
  if (attack) return attack;
  const pick = r.pick,
    side = pick?.dir ?? ((r.play + Math.floor(held / 73)) % 2 ? 1 : -1);
  let target = add(rim, v(-dir * 0.45, side * 0.54));
  if (pick && !pick.release && held < 185 && (!pick.set || s.tick - pick.set < 43)) {
    target = pick.set ? add(pick.at, v(dir * 0.99, side * 0.87)) : add(pick.at, v(-dir * 1.67, -side * 0.52));
  } else if (gap < 1.44 && d > 3.1) {
    const forward = unit(sub(rim, a));
    target = add(add(a, forward, 1.22), perp(forward), side * 1.95);
  }
  if (set !== 'iso' && d > 6.55 && d < 8.1 && rating.shooting >= 74 && gap > 1.08 && held < 29) {
    return { move: v(), shoot: held >= 18 && gap > 1.2 };
  }
  const input = go(h, target, d < 6.6 || gap > 2.1 || !!pick?.set);
  if (gap < 1.52 && held > 13 && s.tick - body(s, h).lastMove > 59) {
    input.dribble = true;
    input.dribbleDir = input.move;
  }
  if (held > 112 && d < 7.95 && gap > 0.87 && (!pick || pick.set)) input.shoot = true;
  return input;
}

function defend(s: Court, p: P, index: number, h: P, def: P[]): Control {
  const r = s.simulation,
    dir = sign(s),
    rim = basket(s),
    scheme = s.defenseScheme?.[p.side];
  const level = difficulty(s),
    gap = dist(p.position, h.position);
  const q = find(s, r.mark[p.id]) ?? h,
    on = q === h,
    deep = h.position.x * dir,
    danger = dist(h.position, rim);
  const toward = unit(sub(rim, q.position)),
    pressure = scheme === 'press';
  const matchup = (q.profile.ratings.shooting - 75) * 0.009 + (p.profile.ratings.perimeter - 76) * 0.006;
  const cushion = on
    ? pressure
      ? 0.68
      : limit(0.7 + danger * 0.072 - level * 0.064 - matchup, 0.7, 1.65)
    : 1.11;
  let target = add(q.position, toward, cushion);
  const zone = scheme === 'zone23' && def.length === 5 && deep > 0;
  if (zone) {
    const dots = [
      [6.94, -2.52],
      [6.94, 2.52],
      [10.9, -4.14],
      [10.9, 4.14],
      [11.6, 0],
    ];
    const [x, z] = dots[index];
    target = v(x * dir + h.position.x * 0.05, h.position.z * 0.25 + z);
    if (dist(target, h.position) < 3.6) target = add(h.position, unit(sub(rim, h.position)), 1.04);
  } else if (!pressure && deep < -0.4) {
    target.x = dir * Math.max(target.x * dir, 1.5 + index * 0.82);
  } else if (!on) {
    const help = limit((5.5 - danger) * 0.12, 0, 0.32);
    const weak = q.position.z * h.position.z <= 0;
    target = add(
      target,
      sub(v(rim.x - dir * 1.48, h.position.z * 0.28), target),
      weak ? help + 0.1 : help * 0.28,
    );
    target = helpSpot(s, h, p, target);
  }
  if (on && deep > 0 && gap < 2.6) target = add(target, h.velocity, 0.036 + 0.011 * level);
  const flight = r.flight;
  if (on && flight?.kind === 'pass') {
    const delay = limit(10 - level - (p.profile.ratings.iq - 72) * 0.11, 3, 13);
    // Close out once the pass is readable. Sprint to the catch, then chop
    // the last stride. Late arrivals carry momentum on a pump fake.
    if (flight.age < delay) target = add(q.position, toward, 1.53);
    else target = add(flight.end, toward, 0.85);
  }
  if (on && r.gather && danger > 3.4) target = add(target, toward, 0.105);
  const input = go(p, target, dist(p.position, target) > 1.76 || deep < 0);
  input.intenseD = gap < 2.28 && on && size(p.velocity) < 5.15;
  const fake = s.tick - body(s, h).fake;
  if (gap < 2.1) {
    input.handsUp = gap < 1.52 || !!r.gather;
    if (
      (r.gather &&
        r.gather.elapsed >= r.gather.ideal * (0.85 - 0.037 * level) &&
        gap < 1.47 &&
        (p.profile.ratings.interior + r.caught + index * 13) % 10 < (danger < 3 ? 4 : 3) + level) ||
      (fake === 8 && random(s) < 0.67 - 0.09 * level)
    )
      input.contest = true;
    if (!r.gather && gap < 0.91 && (s.tick + index * 13) % 49 === 0 && random(s) < 0.16 + level * 0.054)
      input.steal = true;
  }
  return input;
}

export function readFloor(s: Court, users: Inputs): Record<string, Control> {
  const r = s.simulation,
    out: Record<string, Control> = { ...users },
    off = s.players.filter((p) => p.side === s.possession);
  const def = s.players.filter((p) => p.side === other(s.possession));
  s.playGuide = undefined;
  const f = r.flight;
  const h = find(s, s.ball.ownerId) ?? find(s, f?.kind === 'pass' ? f.to : f?.from) ?? off[0];
  if (s.freeThrow) {
    for (const p of s.players) out[p.id] ??= { move: v(), shoot: p === h && s.tick - r.ftTick > 25 };
    return out;
  }
  if (f?.kind === 'shot' || f?.kind === 'loose') {
    const a = s.ball.position,
      vel = s.ball.velocity;
    const t = limit((vel.y + Math.sqrt(Math.max(0, vel.y ** 2 + 19.62 * (a.y - 1.74)))) / 9.81, 0, 0.66);
    const aim = f.kind === 'shot' && !f.rim ? basket(s) : bounds(s, add(a, vel, t));
    for (const p of s.players)
      if (!users[p.id]) {
        const crash = dist(aim, p.position) < 5 || p.profile.ratings.rebounding > 79 || f.kind === 'loose';
        const target = crash
          ? add(aim, unit(sub(p.position, aim)), f.kind === 'loose' ? 0.04 : 0.89)
          : v(sign(s) * 1.23, p.position.z * 0.64);
        const cmd = go(p, target, true);
        if (crash && dist(p.position, aim) < 1.28) {
          cmd.screen = f.kind === 'shot' && p.side !== h.side;
          cmd.contest = vel.y < 0 && a.y < 3.49 && a.y > 1.7 && (f.kind === 'loose' || f.rim);
        }
        out[p.id] = cmd;
      }
    return out;
  }
  align(s, off, def, h);
  if (!f) {
    actions(s, off, def, h, users);
    runActions(s, h, off, users);
  }
  rotate(s, h, def);
  const pick = r.pick;
  if (pick?.set && !pick.release && !pick.switched && s.defenseScheme?.[other(h.side)] === 'switch') {
    const a = def.find((p) => r.mark[p.id] === h.id),
      b = def.find((p) => r.mark[p.id] === pick.id);
    if (a && b && dist(a.position, pick.at) < 1.64) {
      r.mark[a.id] = pick.id;
      r.mark[b.id] = h.id;
      pick.switched = true;
    }
  }
  for (const p of off)
    if (!users[p.id]) {
      if (p !== h) out[p.id] = route(s, p, h);
      else if (f?.kind === 'pass') {
        const remaining = Math.max(0.05, f.duration - f.age / 60);
        const delta = sub(f.end, p.position);
        out[p.id] = { move: unit(delta, limit(size(delta) / remaining / 6.65)), sprint: true };
      } else out[p.id] = decide(s, p, off, def, users);
    }
  def.forEach((p, i) => (out[p.id] ??= defend(s, p, i, h, def)));
  return out;
}
