import type { Control, DribbleMove, Vec2 } from '../contracts/index.ts';
import {
  add,
  basket,
  body,
  bounds,
  dist,
  dot,
  dt,
  find,
  flash,
  isFinish,
  limit,
  perp,
  sign,
  size,
  sub,
  unit,
  v,
} from './state.ts';
import type { Court, Inputs, P } from './state.ts';

function handle(s: Court, p: P, c: Control) {
  const b = body(s, p),
    r = s.simulation;
  const move = c.dribbleDir ?? c.move,
    forward = unit(sub(basket(s), p.position));
  const lateral = dot(perp(forward), move),
    depth = dot(forward, move);
  const chain = s.tick - b.lastMove < 47;
  if (c.dribble && !b.prev.dribble) b.queuedMove = s.tick;
  if (
    b.queuedMove !== undefined &&
    s.tick - b.queuedMove < 10 &&
    s.tick - b.lastMove >= 16 &&
    !r.gather &&
    !c.shoot &&
    !c.postUp &&
    b.boost > 0 &&
    s.tick - b.fake > 9
  ) {
    const hand: 1 | -1 = Math.abs(lateral) > 0.21 ? (lateral > 0 ? -1 : 1) : b.hand === 1 ? -1 : 1;
    const type: DribbleMove =
      depth < -0.55
        ? chain
          ? 'snatchBack'
          : 'stepBack'
        : depth > 0.62
          ? chain
            ? 'spin'
            : c.sprint
              ? 'inAndOut'
              : 'hesitation'
          : c.sprint
            ? 'behindBack'
            : chain
              ? 'betweenLegs'
              : 'crossover';
    const dir =
      depth < -0.55
        ? unit(add(unit(forward, -1), perp(forward), lateral * 0.55))
        : depth > 0.62
          ? unit(add(forward, perp(forward), -hand * 0.38))
          : unit(add(unit(perp(forward), -hand), forward, 0.26));
    b.move = { type, dir, start: s.tick, hand };
    b.lastMove = s.tick;
    b.boost--;
    b.queuedMove = undefined;
    p.stamina = Math.max(0, p.stamina - 3);
    for (const q of s.players)
      if (q.side !== p.side && dist(q.position, p.position) < 1.58) {
        const committed = dot(q.velocity, dir) < -1.02 || s.tick - body(s, q).steal < 20;
        if (committed && p.profile.ratings.handling + 10 >= q.profile.ratings.perimeter) {
          body(s, q).stun = s.tick + 14;
          flash(s, 'Wrong foot', 'gold', q.id);
        }
      }
  }
  if (b.boost < 3 && s.tick - b.lastMove > 104 && (s.tick - b.lastMove) % 35 === 0) b.boost++;
  if (c.pumpFake && !b.prev.pumpFake && s.tick - b.fake > 32 && (!r.gather || r.gather.elapsed < 0.32)) {
    r.gather = undefined;
    b.fake = s.tick;
    b.move = undefined;
    s.shotMeter = null;
    s.charge = {};
  }
  if (b.move && s.tick - b.move.start >= 22) b.move = undefined;
  if (b.move && s.tick - b.move.start >= 8) b.hand = b.move.hand;
  if (!b.move && Math.abs(lateral) > 0.58 && s.tick - b.lastMove > 30 && b.gait % 1 < 0.09)
    b.hand = lateral > 0 ? -1 : 1;
}
function stepBody(s: Court, p: P, c: Control, h: P | undefined, user: boolean) {
  const r = s.simulation,
    b = body(s, p),
    a = p.position;
  const own = p === h,
    defending = p.side !== s.possession,
    loose = s.ball.kind === 'loose' || s.ball.kind === 'shot';
  const g = own ? r.gather : undefined;
  const ratings = p.profile.ratings,
    quick = ratings.speed / 100,
    energy = 0.73 + p.stamina * 0.0027;
  const post = own && c.postUp && !g,
    stance = defending && c.intenseD,
    box = loose && c.screen;
  const screen = !own && !defending && c.screen && !loose;
  if (own && !s.freeThrow) handle(s, p, c);
  else if (!own) b.move = undefined;
  const fake = own && s.tick - b.fake < 20;
  if ((defending || loose) && c.contest && !b.prev.contest && s.tick - b.jump > 39 && b.stun < s.tick) {
    b.jump = s.tick;
    p.stamina = Math.max(0, p.stamina - 2.6);
  }
  if (defending && c.steal && !b.prev.steal && s.tick - b.steal > 47 && s.tick - b.jump > 29) {
    b.steal = s.tick;
    p.stamina = Math.max(0, p.stamina - 3.1);
  }
  const air = s.tick - b.jump,
    swipe = s.tick - b.steal,
    stunned = s.tick < b.stun;
  const jump = air < 34 ? Math.sin((Math.PI * air) / 34) * (0.33 + 0.22 * quick) : 0;
  const move = b.move,
    age = move ? s.tick - move.start : 0;
  const recovering = b.after && s.tick - b.after.tick < 18;
  const running = c.sprint && !stance && !post && p.stamina > 3;
  const max =
    (running ? 4.36 + 3.32 * quick : 2.69 + 2.25 * quick) *
    energy *
    (own ? 0.955 : 1) *
    (stance ? 0.9 : post ? 0.57 : 1);
  let wish = unit(c.move, Math.min(1, size(c.move)) * max);
  let accel = (15 + quick * 20) * (running ? 0.87 : 1) * energy;
  let forward = unit(sub(basket(s), a));
  if (user && stance && h && dist(a, h.position) < 4.15) {
    const spot = add(add(h.position, h.velocity, 0.11), unit(sub(basket(s), h.position)), 0.92);
    const assist = unit(sub(spot, a), Math.min(size(sub(spot, a)) * 5, 4.21));
    wish = add(unit(wish, size(wish) * 0.69), assist, 1 - size(c.move) * 0.61);
  }
  if (g) {
    if (isFinish(g.style)) {
      const speed = limit(
        (dist(a, basket(s)) - (g.style === 'dunk' || g.style === 'contactDunk' ? 0.52 : 1.09)) /
          Math.max(0.12, g.ideal - g.elapsed),
        0,
        5.72,
      );
      wish = unit(forward, speed);
      if (g.style === 'euro')
        wish = add(wish, perp(forward), Math.sin((2 * Math.PI * g.elapsed) / g.ideal) * 3.4 * b.hand);
      if (g.style === 'reverseLayup' && dist(a, basket(s)) < 0.92) wish = add(wish, perp(forward), b.hand * 1.13);
    } else if (g.style === 'fadeaway' || g.style === 'stepBack') wish = unit(forward, -1.61);
    else wish = unit(p.velocity, size(p.velocity) * (g.style === 'pullUp' ? 0.89 : 0.68));
    accel = 42;
  } else if (move) {
    const burst = (4.81 + ratings.handling * 0.022) * energy;
    const retreat = move.type === 'stepBack' || move.type === 'snatchBack';
    wish =
      age < 4
        ? unit(move.dir, -0.85)
        : age < 15
          ? unit(move.dir, burst * (retreat ? 0.83 : 1))
          : add(wish, move.dir, 0.8);
    accel = 63;
  }
  if (screen || fake || s.freeThrow || stunned || recovering || box) {
    wish = box ? unit(wish, Math.min(size(wish), 1.25)) : v();
    accel = stunned ? 19 : 44;
  }
  if (swipe < 10 && h) wish = unit(sub(h.position, a), 3.23);
  if (swipe >= 10 && swipe < 25) wish = unit(wish, size(wish) * 0.22);
  if (air < 34) {
    wish = unit(p.velocity, size(p.velocity) * 0.965);
    accel = 6;
  }
  if (size(wish) < 0.1) accel *= 1.32;
  if (dot(p.velocity, wish) < 0) accel *= 1.3;
  const change = sub(wish, p.velocity);
  p.velocity = add(p.velocity, unit(change, Math.min(size(change), accel * dt)));
  p.position = bounds(s, add(a, p.velocity, dt));
  const speed = size(p.velocity);
  if (own) {
    b.steps += speed * dt;
    b.gait += dt * (1.64 + speed * 0.135);
    if (speed > 2.33 && !g && !post && !c.shoot) forward = unit(add(unit(p.velocity), forward, 0.28));
    if (post) forward = unit(forward, -1);
  } else if (speed > 3.5 && !stance && air >= 34) forward = unit(p.velocity);
  else forward = unit(sub(h?.position ?? s.ball.position, a));
  const heading = Math.atan2(forward.z, forward.x),
    delta = heading - p.facing;
  if (size(forward) > 0.1) p.facing += limit(Math.atan2(Math.sin(delta), Math.cos(delta)), -0.255, 0.255);
  const cost = running && speed > 4.2 ? 8.5 : stance && speed > 1 ? 2.7 : speed < 1 ? -5.5 : -1.25;
  p.stamina = limit(p.stamina - cost * dt, 0, 100);
  p.pose = stunned
    ? 'stumble'
    : air < 34
      ? 'contest'
      : swipe < 17
        ? 'steal'
        : fake
          ? 'pumpFake'
          : screen
            ? 'screen'
            : g
              ? 'shoot'
              : post
                ? 'postUp'
                : own
                  ? 'dribble'
                  : stance
                    ? 'slide'
                    : speed > 0.28
                      ? 'run'
                      : 'idle';
  const after = b.after && s.tick - b.after.tick < 28 ? b.after : undefined;
  const landing = after ? after.peak * Math.max(0, 1 - ((s.tick - after.tick) / 19) ** 2) : 0;
  p.action = {
    ballHand: b.hand,
    adrenaline: b.boost,
    hotStreak: b.streak,
    ballState: b.steps < 0.18 ? 'tripleThreat' : 'live',
    intenseD: !!stance,
    handsUp: !!c.handsUp,
    boxOut: !!box,
    postUp: !!post,
    protectBall: !!post,
    jumpHeight: Math.max(jump, landing, g?.jump ?? 0),
    shotStyle: g?.style ?? after?.style,
    dribbleMove: move?.type,
    moveProgress: move ? age / 22 : undefined,
    moveDir: move?.hand,
  };
}
function contact(s: Court, p: P, q: P, h?: P) {
  const gap = dist(p.position, q.position),
    wall = p.pose === 'screen' || q.pose === 'screen';
  const radius = wall
    ? 0.89
    : limit(0.68 + ((p.profile.weight ?? 98) + (q.profile.weight ?? 98) - 196) * 0.001, 0.63, 0.78);
  if (gap >= radius) return;
  const n = gap > 0.001 ? unit(sub(q.position, p.position)) : v(0, 1);
  const b = body(s, p),
    d = body(s, q);
  const force = (a: P) =>
    a.pose === 'screen'
      ? 9
      : a.action?.boxOut
        ? 5
        : a.action?.intenseD
          ? 2.6
          : a.action?.postUp
            ? 2.2
            : 0.6 + (a.profile.ratings.strength ?? 68) * 0.006;
  const share = force(q) / (force(p) + force(q));
  const push = radius - gap;
  p.position = bounds(s, add(p.position, n, -push * share));
  q.position = bounds(s, add(q.position, n, push * (1 - share)));
  const closing = dot(sub(p.velocity, q.velocity), n);
  if (closing <= 0) return;
  p.velocity = add(p.velocity, n, -closing * share);
  q.velocity = add(q.velocity, n, closing * (1 - share));
  if (p.side === q.side) return;
  if (wall) {
    const hit = p.pose === 'screen' ? d : b;
    if (s.tick - hit.lastPick > 62) {
      hit.lastPick = s.tick;
      hit.stun = s.tick + 15;
    }
  }
  if (h === p || h === q) {
    const defender = h === p ? q : p;
    const front = dot(unit(sub(defender.position, h.position)), unit(sub(basket(s), h.position)));
    h.action!.bodyUp = front > 0.76 ? 'clamp' : front > 0.18 ? 'ride' : 'blowby';
    if (front > 0.76 && defender.action?.intenseD && h.pose !== 'shoot' && h.pose !== 'postUp') {
      const line = unit(sub(defender.position, h.position));
      h.velocity = add(h.velocity, line, -Math.max(0, dot(h.velocity, line)) * 0.85);
    }
  }
}
export function movePlayers(s: Court, controls: Inputs, users: Inputs, h?: P) {
  for (const p of s.players) stepBody(s, p, controls[p.id], h, !!users[p.id]);
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < s.players.length; i++)
      for (let j = 0; j < i; j++) contact(s, s.players[i], s.players[j], h);
  for (const p of s.players) body(s, p).prev = controls[p.id];
}
export function carry(s: Court, p: P) {
  const b = body(s, p),
    g = s.simulation.gather,
    scale = p.profile.height / 2.02;
  const forward = v(Math.cos(p.facing), Math.sin(p.facing));
  const hand = b.move ? b.move.hand * limit((s.tick - b.move.start - 7) / 4, -1, 1) : b.hand;
  const phase = b.move ? limit((s.tick - b.move.start) / 15) : b.gait % 1;
  const bounce = 1 - (1 - Math.abs(2 * phase - 1)) ** 2;
  const still = (b.steps < 0.18 && !b.move) || s.freeThrow;
  let y = still ? 1.24 * scale : 0.122 + (1.02 * scale - 0.122) * bounce;
  let lateral = still ? 0.19 * b.hand : hand * (0.41 + 0.04 * Math.sin(Math.PI * phase)),
    reach = still ? 0.36 : 0.31 + size(p.velocity) * 0.029;
  if (b.move?.type === 'behindBack') reach -= 0.8 * Math.sin(phase * Math.PI);
  if (p.action?.postUp) {
    reach = 0.41;
    lateral = b.hand * 0.24;
  }
  if (s.tick - b.fake < 20) {
    y = 1.18 + 0.69 * Math.sin(((s.tick - b.fake) / 20) * Math.PI);
    lateral = 0.05;
    reach = 0.35;
  }
  if (g) {
    const t = limit(g.elapsed / g.ideal);
    const lift = limit((t - 0.19) / 0.81);
    y = (1.16 + lift * (isFinish(g.style) ? 1.06 : 0.99) - 0.16 * Math.sin(t * Math.PI * 2)) * scale + g.jump;
    reach = 0.38;
    lateral = b.hand * (0.18 - 0.1 * lift);
  }
  const pos = add(add(p.position, forward, reach), perp(forward), -lateral);
  const last = s.ball.position;
  s.ball = {
    ownerId: p.id,
    kind: 'held',
    position: { ...pos, y },
    velocity: { ...p.velocity, y: (y - last.y) / dt },
    dribbleHand: b.hand,
  };
}
