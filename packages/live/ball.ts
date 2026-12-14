import type { Control, GameState } from '../contracts/index.ts';
import type { Court, Flight, Inputs, P } from './state.ts';
import {
  add,
  atLine,
  basket,
  body,
  bounds,
  dist,
  dot,
  dt,
  find,
  flash,
  foul,
  limit,
  log,
  other,
  random,
  size,
  stop,
  sub,
  take,
  unit,
  v,
  violation,
} from './state.ts';
import { shot } from './shots.ts';

// Default recipient for an untargeted pass. Reward a clean passing lane,
// space at the catch and a cut toward the rim. Keep the UI in sync.
export function smartTarget(s: GameState, p: P) {
  if (s.playGuide && s.playGuide.side === p.side && s.playGuide.kind !== 'Pick') return s.playGuide.id;
  const def = s.players.filter((q) => q.side !== p.side);
  const rim = basket(s, p.side);
  let best: number = -Infinity,
    id: string | undefined;
  for (const q of s.players) {
    if (q.side !== p.side || q.id === p.id) continue;
    const lead = add(q.position, q.velocity, 0.15),
      delta = sub(lead, p.position),
      length = dot(delta, delta);
    let gap = 3,
      space = 3;
    for (const d of def) {
      const t = limit(dot(sub(d.position, p.position), delta) / Math.max(0.01, length), 0.12, 0.95);
      gap = Math.min(gap, dist(d.position, add(p.position, delta, t)));
      space = Math.min(space, dist(d.position, lead));
    }
    const cut = dot(q.velocity, unit(sub(rim, lead)));
    const score =
      space * 0.92 +
      gap * 1.28 -
      Math.sqrt(length) * 0.092 +
      (dist(lead, rim) < 2.6 ? 1.1 : 0) +
      cut * 0.21 -
      (q.pose === 'screen' ? 2 : 0);
    if (score > best) {
      best = score;
      id = q.id;
    }
  }
  return id;
}
export function pass(s: Court, p: P, c: Control) {
  const r = s.simulation;
  const targets = s.players.filter((q) => p.side === q.side && p !== q);
  const rank = (q: P) =>
    dot(unit(sub(q.position, p.position)), c.move) * 10 - dist(p.position, q.position) * 0.14;
  const target = c.targetId ?? (size(c.move) < 0.15 ? smartTarget(s, p) : undefined);
  const q = targets.find((q) => q.id === target) ?? targets.sort((a, b) => rank(b) - rank(a))[0];
  if (!q) return false;
  const style = c.passType ?? 'chest',
    start = { ...s.ball.position };
  // Throw from the current hand. A pass off a low dribble is scooped up,
  // not teleported to the passer's chest.
  start.y = Math.max(0.68, start.y);
  if (style === 'lob') start.y = Math.max(start.y, 1.48);
  const speed =
    (style === 'lob' ? 10.8 : style === 'bounce' ? 13 : 16.9) * (p.profile.ratings.passing * 0.004 + 0.7);
  const duration = limit(dist(start, q.position) / speed + 0.045, 0.155, 1.46);
  const guide = s.playGuide?.id === q.id && s.playGuide.kind !== 'Pick' ? s.playGuide.to : undefined;
  const lead = bounds(
    s,
    guide
      ? add(
          q.position,
          unit(sub(guide, q.position)),
          Math.min(dist(q.position, guide), duration * limit(size(q.velocity) + 1.7, 3.5, 6.44)),
        )
      : add(q.position, q.velocity, duration * 0.75),
  );
  s.playGuide = undefined;
  const oop = style === 'lob' && dist(lead, basket(s)) < 2.09 && dist(p.position, q.position) > 2.65;
  const end = { ...lead, y: oop ? 2.64 : q.profile.height * 0.64 };
  log(s, 'pass', p, style);
  p.action = { ...p.action, passStyle: style };
  p.facing = Math.atan2(end.z - start.z, end.x - start.x);
  r.flight = { kind: 'pass', from: p.id, to: q.id, age: 0, duration, style, oop, start, end, tested: [] };
  r.passes++;
  r.gather = undefined;
  s.charge = {};
  s.shotMeter = null;
  r.lastPass = undefined;
  s.ball = { ownerId: null, kind: 'pass', position: start, velocity: { ...v(), y: 0 } };
  return true;
}
function tip(s: Court, p: P, q: P) {
  const r = s.simulation,
    dir = unit(sub(p.position, q.position));
  s.ball = {
    position: { ...s.ball.position },
    ownerId: null,
    kind: 'loose',
    velocity: { ...unit(add(dir, q.velocity, 0.18), 4.5), y: 1.1 },
  };
  r.flight = { kind: 'loose', from: p.id, age: 0, touched: q.side, tip: q.id, rebound: false };
  r.lastPass = undefined;
  r.gather = undefined;
  s.shotMeter = null;
  s.charge = {};
  flash(s, 'Deflection', 'blue', q.id);
}
export function reach(s: Court, p: P) {
  if (s.simulation.gather || s.freeThrow) return false;
  for (const q of s.players) {
    if (q.side === p.side || s.tick - body(s, q).steal !== 6 || dist(q.position, p.position) > 1.42) continue;
    const gap = dist(s.ball.position, q.position),
      exposes = s.ball.position.y < 0.68,
      hand = body(s, p);
    const skill = (q.profile.ratings.perimeter - p.profile.ratings.handling) * 0.005;
    const chance = limit(
      (1.21 - gap) * 0.75 +
        (exposes ? 0.15 : 0) +
        skill -
        (hand.move ? 0.21 : 0) -
        (p.action?.postUp ? 0.25 : 0),
      0.018,
      0.79,
    );
    if (random(s) < chance) {
      tip(s, p, q);
      return true;
    }
    if (s.config.mode === 'regulation' && gap > 1 && random(s) < 0.29) {
      foul(s, q, 'Reach-in foul');
      if (s.teamFouls![q.side] >= 5) atLine(s, p, 2);
      else stop(s, p.side, 'check');
      return true;
    }
  }
  return false;
}
export function passStep(s: Court, f: Extract<Flight, { kind: 'pass' }>) {
  const p = find(s, f.from)!,
    q = find(s, f.to)!;
  const t = limit((++f.age * dt) / f.duration),
    { start, end } = f;
  const pos = add(start, sub(end, start), t);
  const height = f.style === 'lob' ? 1.88 : f.style === 'flashy' ? 0.29 : 0.21;
  let y = start.y + (end.y - start.y) * t + 4 * t * (1 - t) * height;
  if (f.style === 'bounce')
    y =
      t < 0.61
        ? 0.122 + (start.y - 0.122) * (1 - (t / 0.61) ** 1.53)
        : 0.122 + (end.y - 0.122) * (1 - ((1 - t) / 0.39) ** 1.65);
  const old = s.ball.position;
  s.ball.velocity = { x: (pos.x - old.x) / dt, z: (pos.z - old.z) / dt, y: (y - old.y) / dt };
  s.ball.position = { ...pos, y };
  for (const d of s.players) {
    if (t < 0.11 || d.side === p.side || f.tested.includes(d.id)) continue;
    const swiping = s.tick - body(s, d).steal < 17;
    const gap = dist(d.position, pos);
    if (
      gap > (swiping ? 0.84 : 0.43) ||
      y > d.profile.height + (d.action?.jumpHeight ?? 0) + 0.13 ||
      y < 0.48
    )
      continue;
    f.tested.push(d.id);
    const chance = limit(
      (swiping ? 0.96 : 0.55) +
        (d.profile.ratings.perimeter - p.profile.ratings.passing) * 0.004 -
        gap * 0.42 -
        (f.style === 'flashy' ? 0.12 : 0),
    );
    if (random(s) < chance) {
      tip(s, p, d);
      return;
    }
  }
  if (t >= 1 || (t > 0.72 && dist(q.position, pos) < 0.48 && y < 1.8)) {
    if (dist(q.position, pos) > 1.5) {
      s.ball.kind = 'loose';
      s.ball.velocity = { ...unit(s.ball.velocity, 5.1), y: -0.75 };
      s.simulation.flight = { kind: 'loose', from: p.id, age: 0, touched: p.side, rebound: false };
      return;
    }
    const catchPoint = { ...s.ball.position };
    take(s, q);
    body(s, q).catch = { at: catchPoint, tick: s.tick };
    s.ball.position = catchPoint;
    s.simulation.lastPass = { id: p.id, tick: s.tick };
    if (f.oop && dist(q.position, basket(s)) < 2.1)
      shot(s, q, { move: v(), shoot: true, sprint: true }, false, true);
  }
}
export function bounce(s: Court) {
  const { position: a, velocity: u } = s.ball;
  a.x += u.x * dt;
  a.z += u.z * dt;
  a.y += u.y * dt - 4.905 * dt * dt;
  u.y -= 9.81 * dt;
  if (a.y < 0.122) {
    a.y = 0.122;
    u.y *= -0.68;
    u.x *= 0.77;
    u.z *= 0.77;
  }
}
export function scramble(s: Court, f: Extract<Flight, { kind: 'loose' }>, users: Inputs = {}) {
  const r = s.simulation;
  bounce(s);
  f.age++;
  const a = s.ball.position;
  const p = find(s, f.from)!;
  if (Math.abs(a.z) > 7.62 || Math.abs(a.x) > 14.325 || (s.config.halfCourt && a.x < 0)) {
    if (!f.rebound && f.touched === p.side) violation(s, p, 'Pass out of bounds');
    else {
      flash(s, 'Out of bounds', 'gold');
      stop(s, other(f.touched), 'check');
    }
    return;
  }
  let best = -Infinity,
    winner: P | undefined;
  for (const q of s.players) {
    const jump = q.action?.jumpHeight ?? 0,
      d = dist(a, q.position),
      rating = q.profile.ratings.rebounding;
    const height = q.profile.height * 1.035 + jump + rating * 0.0016;
    if (a.y > height || d > 0.84 + jump * 0.75 || (!f.rebound && f.age < 8)) continue;
    const box = q.action?.boxOut ? 0.29 : 0;
    const value = 1 - d + rating * 0.0038 + jump * 0.81 + box;
    if (value > best) {
      best = value;
      winner = q;
    }
  }
  if (winner) {
    if (f.rebound) {
      const offensive = winner.side === p.side;
      log(s, 'rebound', winner, offensive ? 'Offensive rebound' : 'Defensive rebound');
      if (offensive) {
        r.lastPass = undefined;
        r.created = s.tick;
        r.passes = 0;
      }
    } else if (winner.side !== p.side) {
      log(s, 'turnover', p, 'Lost possession');
      log(s, 'steal', find(s, f.tip) ?? winner, 'Steal');
      flash(s, 'Steal', 'blue', winner.id);
    }
    const catchPoint = { ...s.ball.position };
    take(s, winner);
    const b = body(s, winner);
    b.catch = { at: catchPoint, tick: s.tick };
    s.ball.position = catchPoint;
    const input = users[winner.id];
    const putback =
      f.rebound &&
      winner.side === p.side &&
      dist(winner.position, basket(s)) < 1.9 &&
      catchPoint.y > 1.74 &&
      (winner.action?.jumpHeight ?? 0) > 0.12;
    if (
      putback &&
      (input
        ? input.sprint && s.tick - b.jump < 29
        : winner.profile.ratings.finishing >= 78 && random(s) < 0.43)
    ) {
      b.board = s.tick;
      shot(s, winner, { move: v(), sprint: true, shoot: true }, false, true);
    }
  } else if (f.age > 210) stop(s, other(f.touched), 'check');
}
