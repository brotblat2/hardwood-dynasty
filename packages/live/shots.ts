import { COURT } from '../contracts/index.ts';
import type { ContestLevel, Control, ShotType, Vec2 } from '../contracts/index.ts';
import {
  add,
  atLine,
  basket,
  body,
  difficulty,
  dist,
  dot,
  dt,
  find,
  flash,
  foul,
  isDunk,
  isFinish,
  limit,
  log,
  other,
  outside,
  perp,
  random,
  sign,
  size,
  stop,
  sub,
  unit,
  v,
} from './state.ts';
import type { Court, Flight, Gather, P } from './state.ts';
import { carry } from './footwork.ts';

type Attempt = Extract<Flight, { kind: 'shot' }>;
const names: Record<ShotType, string> = {
  jump: 'Jump shot',
  pullUp: 'Pull-up',
  layup: 'Layup',
  dunk: 'Dunk',
  contactDunk: 'Contact dunk',
  reverseLayup: 'Reverse layup',
  hook: 'Hook',
  euro: 'Euro step',
  floater: 'Floater',
  fadeaway: 'Fadeaway',
  stepBack: 'Step-back',
};
const H = COURT.rimHeight,
  gravity = 9.81;
function pressure(s: Court, p: P) {
  const line = unit(sub(basket(s), p.position));
  let amount = 0,
    def: P | undefined;
  for (const q of s.players) {
    if (p.side === q.side || s.freeThrow) continue;
    const delta = sub(q.position, p.position),
      angle = dot(unit(delta), line);
    const paint = dist(p.position, basket(s)) < 3.2;
    const grade = paint ? q.profile.ratings.interior : q.profile.ratings.perimeter;
    const jump = q.action?.jumpHeight ?? 0;
    const radius = 1.68 + (q.profile.wingspan ?? q.profile.height) - 2 + grade * 0.003;
    const effort = jump > 0.12 ? 1.02 : q.action?.handsUp ? 0.78 : q.action?.intenseD ? 0.55 : 0.37;
    const value =
      limit((radius - size(delta)) / 1.59) *
      limit(0.64 + 0.47 * angle, 0.14, 1) *
      effort *
      (0.66 + grade * 0.0044);
    if (value > amount) {
      amount = value;
      def = q;
    }
  }
  const level: ContestLevel =
    amount < 0.045
      ? 'Wide Open'
      : amount < 0.16
        ? 'Open'
        : amount < 0.38
          ? 'Light'
          : amount < 0.7
            ? 'Tight'
            : 'Smothered';
  return { amount: limit(amount), level, def };
}
function gather(s: Court, p: P, c: Control, ai: boolean, oop: boolean): Gather {
  const r = s.simulation,
    a = p.position,
    rim = basket(s),
    speed = size(p.velocity),
    range = dist(a, rim);
  const rating = p.profile.ratings,
    free = !!s.freeThrow;
  const b = body(s, p);
  const putback = oop && b.board === s.tick;
  const ready = !!r.lastPass && s.tick - r.caught < 37 && b.steps < 0.96;
  const startRise = p.action?.jumpHeight ?? 0;
  const drive = dot(unit(sub(rim, a)), p.velocity);
  let style: ShotType =
    c.shotType ??
    (range < 2.56 ? 'layup' : range < 4 && drive > 2.3 ? 'floater' : speed > 2.55 ? 'pullUp' : 'jump');
  if (free) style = 'jump';
  else if (
    oop ||
    (range < 2.87 &&
      c.sprint &&
      (!c.shotType || c.shotType === 'dunk' || c.shotType === 'layup' || c.shotType === 'contactDunk') &&
      (drive > 1.15 || range < 1.5) &&
      p.profile.height + rating.finishing * 0.004 > 2.21)
  )
    style = pressure(s, p).amount > 0.44 ? 'contactDunk' : 'dunk';
  else if (isDunk(style)) style = 'layup';
  if (range > 4.25 && (isFinish(style) || style === 'hook' || style === 'floater')) style = 'pullUp';
  if ((b.move?.type === 'stepBack' || b.move?.type === 'snatchBack') && range > 3) style = 'stepBack';
  if (isFinish(style) && Math.abs(a.z) > 0.4) b.hand = a.z * sign(s) > 0 ? -1 : 1;
  const quickness = limit((rating.handling + rating.shooting - 145) / 47, -0.7, 1);
  const releaseTempo = (p.profile.height - 2) * 0.14 - quickness * 0.042;
  const ideal = oop
    ? putback
      ? 0.166
      : 0.197
    : free
      ? 0.69
      : isDunk(style)
        ? 0.412
        : isFinish(style)
          ? 0.487
          : style === 'floater'
            ? 0.52
            : 0.61 +
              releaseTempo +
              (84 - rating.shooting) * 0.0016 +
              (style === 'fadeaway' ? 0.07 : style === 'pullUp' ? 0.028 : 0) -
              (ready ? 0.064 : 0);
  const err = (random(s) + random(s) - 1) * (0.21 - 0.014 * difficulty(s)) * (1.27 - rating.iq * 0.0041);
  const peak = free
    ? 0
    : isDunk(style)
      ? limit(3.34 - p.profile.height * 1.1, 0.68, 1.13)
      : isFinish(style)
        ? 0.485
        : 0.315;
  body(s, p).move = undefined;
  return {
    id: p.id,
    style,
    ideal,
    putback,
    oop,
    startRise,
    startBall: { ...s.ball.position },
    peak,
    start: { ...a },
    speed,
    catchReady: ready,
    elapsed: 0,
    jump: 0,
    bank: !isDunk(style) && isFinish(style) && Math.abs(a.z) > 0.74 && sign(s) * a.x < 12.28,
    auto: oop ? ideal : ai ? ideal + err : undefined,
  };
}
export function shot(s: Court, p: P, c: Control, ai: boolean, oop = false) {
  const r = s.simulation;
  const g = (r.gather ??= gather(s, p, c, ai, oop));
  s.playGuide = undefined;
  const free = !!s.freeThrow,
    finishing = isFinish(g.style),
    dunk = isDunk(g.style);
  const { amount, level, def } = pressure(s, p);
  const rating = finishing || g.style === 'hook' ? p.profile.ratings.finishing : p.profile.ratings.shooting;
  const rim = basket(s),
    range = dist(g.start, rim);
  const greenWindow = limit(
    (0.034 +
      (rating - 58) * 0.00091 +
      (g.catchReady ? 0.012 : 0) +
      (finishing ? 0.031 : 0) -
      (g.speed > 2 && !finishing ? 0.011 : 0) +
      (p.stamina - 75) * 0.00016) *
      (1 - amount * 0.63) -
      Math.max(0, range - 7.75) * 0.009,
    0.011,
    0.11,
  );
  if (!c.shoot && g.auto === undefined && g.elapsed < 0.203) {
    g.assisted = true;
    g.auto = g.ideal - (dunk ? 0.064 : finishing ? 0.084 : 0.074);
  }
  const release = g.auto !== undefined ? g.elapsed + dt * 0.5 >= g.auto : !c.shoot;
  const maxCharge = g.ideal + 0.29;
  if (!release && g.elapsed < maxCharge) g.elapsed += dt;
  const t = limit(g.elapsed / g.ideal);
  const rise = g.oop ? limit(t * 1.23) : limit((t - 0.33) / 0.67);
  const descent = limit((g.elapsed - g.ideal) / 0.34);
  g.jump =
    ((g.startRise ?? 0) * (1 - rise) + g.peak * Math.sin(rise * Math.PI * 0.5)) * (1 - descent * descent);
  if (g.oop) body(s, p).jump = -100;
  p.pose = 'shoot';
  p.action = { ...p.action, jumpHeight: g.jump, gatherPhase: t, shotStyle: g.style };
  if (finishing && dist(p.position, rim) < 0.6) g.bank = false;
  carry(s, p);
  if (!release && g.elapsed < maxCharge) {
    s.charge[p.id] = g.elapsed;
    s.shotMeter = {
      playerId: p.id,
      progress: g.elapsed,
      ideal: g.ideal,
      maxCharge,
      greenWindow,
      contestLevel: level,
      style: g.style,
    };
    return;
  }
  // A blocked lane can force a dunk gather into an extended layup.
  if (dunk && (dist(p.position, rim) > 1.14 || g.jump < 0.5)) {
    g.style = 'layup';
    g.oop = false;
  }
  const err = g.elapsed - g.ideal;
  const green = Math.abs(err) <= greenWindow && amount < 0.77 && range < 9.62;
  const timing = green
    ? 'Green'
    : Math.abs(err) < 0.13
      ? err < 0
        ? 'Slightly Early'
        : 'Slightly Late'
      : err < 0
        ? 'Early'
        : 'Late';
  const dir = sign(s),
    fwd = unit(sub(rim, p.position)),
    from = add(p.position, fwd, Math.min(0.38, dist(p.position, rim) * 0.6));
  const gatherY = p.profile.height * 1.09 + g.jump;
  const start = { ...from, y: gatherY };
  if (t > 0.75 && !isDunk(g.style)) {
    start.x = s.ball.position.x;
    start.z = s.ball.position.z;
    start.y = s.ball.position.y;
  }
  // Keep the rising ball clear of the underside of the hoop on close finishes.
  if (!isDunk(g.style) && dist(start, rim) < 0.64) {
    const away = dist(p.position, rim) > 0.02 ? unit(sub(p.position, rim)) : v(-dir);
    const offset = unit(v(Math.min(-0.18, away.x * dir) * dir, away.z), 0.64);
    start.x = rim.x + offset.x;
    start.z = offset.z;
  }
  if (isDunk(g.style)) {
    start.x = rim.x - dir * 0.085;
    start.z = 0;
    start.y = Math.max(3.34, gatherY);
  }
  const long = outside(g.start, rim),
    blacktop = s.config.mode === 'blacktop';
  const points = free
    ? 1
    : long
      ? blacktop
        ? (s.config.scoring?.outside ?? 2)
        : 3
      : blacktop
        ? (s.config.scoring?.inside ?? 1)
        : 2;
  // Release error changes depth. Pressure and balance add lateral variance.
  // After launch only the trajectory and contacts determine the basket.
  const beyond = Math.max(0, range - 7.75),
    offBalance = ['pullUp', 'fadeaway', 'stepBack'].includes(g.style);
  const spread = green
    ? 0.004
    : limit(
        0.044 +
          (88 - rating) * 0.00145 +
          amount * 0.078 +
          (offBalance ? 0.013 : 0) +
          beyond * 0.064 +
          (100 - p.stamina) * 0.00057 +
          (free ? -0.027 : 0) -
          (finishing ? 0.034 : 0),
        0.023,
        0.7,
      );
  const depth = green
    ? 0
    : Math.sign(err) *
      Math.pow(Math.max(0, Math.abs(err) - greenWindow * 0.71), 1.16) *
      (dunk ? 1.19 : finishing ? 1.88 : 1.84);
  const scatter = () => (random(s) + random(s) + random(s) - 1.5) * 2;
  const line = size(fwd) < 0.05 ? v(dir) : fwd;
  const missSide = !green && finishing ? Math.max(0, Math.abs(err) - 0.11) * 1.72 * body(s, p).hand : 0;
  const target = add(add(rim, line, depth + scatter() * spread), perp(line), scatter() * spread + missSide);
  const bank = g.bank && start.x * dir < 12.48;
  // Unfold a bank across the backboard plane, accounting for energy loss.
  if (bank) target.x = dir * (12.9 + (12.9 - dir * target.x) / 0.72);
  const span = dist(start, target);
  const flight = isDunk(g.style)
    ? 0.145
    : Math.max(0.57, Math.sqrt((Math.max(0, H - start.y + span * 0.69 + 0.19) * 2) / gravity) + 0.045) +
      (g.style === 'floater' ? 0.16 : 0);
  const vel = {
    ...unit(sub(target, start), span / flight),
    y: (H - start.y) / flight + (gravity * flight) / 2,
  };
  const b = body(s, p);
  const contact =
    !!def &&
    amount > 0.32 &&
    s.config.mode === 'regulation' &&
    s.tick - body(s, def).jump < 31 &&
    random(s) < (finishing ? 0.17 : 0.069) * amount;
  if (contact) foul(s, def!, 'Shooting foul');
  const detail = free
    ? 'Free throw'
    : g.putback
      ? isDunk(g.style)
        ? 'Putback dunk'
        : 'Putback'
      : g.oop
        ? 'Alley-oop'
        : names[g.style];
  log(s, 'shot', p, detail, points, g.start);
  s.shotFeedback = {
    playerId: p.id,
    tick: s.tick,
    style: detail,
    green,
    timing,
    contest: level,
    contestPct: Math.round(amount * 100),
    releaseMs: Math.round(err * 1000),
    assisted: g.assisted,
    distance: range,
    grade: Math.round(limit(1 - Math.abs(err) * 2 - amount * 0.4) * 100),
    greenWindow,
    rhythm: g.catchReady,
    bank,
  };
  b.after = { tick: s.tick, style: g.style, peak: g.jump };
  p.stamina = Math.max(0, p.stamina - (dunk ? 4 : 1.65));
  r.gather = undefined;
  s.shotMeter = null;
  s.charge = {};
  r.flight = {
    kind: 'shot',
    from: p.id,
    points,
    age: 0,
    rim: false,
    style: g.style,
    free,
    foul: contact ? def?.id : undefined,
  };
  s.ball = {
    position: start,
    velocity: vel,
    kind: 'shot',
    ownerId: null,
    spin: { x: line.z * 16, y: 0.35, z: -line.x * 16 },
  };
}

function result(s: Court, f: Attempt, p: P, made: boolean) {
  const r = s.simulation,
    b = body(s, p),
    practice = s.config.mode === 'practice';
  if (made) {
    s.score[p.side] += f.points;
    log(s, 'score', p, f.free ? 'Free throw' : isDunk(f.style) ? 'Dunk' : f.points + ' points', f.points);
    if (!f.free) b.streak++;
    if (isDunk(f.style)) b.dunk = s.tick;
    if (f.points === 3) b.three = s.tick;
    const passer = find(s, r.lastPass?.id);
    if (!f.free && passer && passer !== p && r.lastPass && s.tick - r.lastPass.tick < 217)
      log(s, 'assist', passer);
    s.ball.velocity = { x: 0, y: -3.95, z: 0 };
    if (s.config.mode === 'blacktop' && s.score[p.side] >= (s.config.targetScore ?? 11)) {
      s.phase = 'final';
      r.flight = undefined;
      return;
    }
  } else {
    b.streak = 0;
    log(s, 'miss', p, f.block ? 'Blocked' : f.rim ? 'Off the rim' : 'Missed shot', f.points);
  }
  if (f.foul) {
    atLine(s, p, made ? 1 : f.points, made);
    return;
  }
  if (f.free && s.freeThrow) {
    if (--s.freeThrow.remaining > 0) {
      stop(s, p.side, 'free', 38);
      return;
    }
    s.freeThrow = null;
  }
  if (practice) {
    stop(s, p.side, 'practice', 37);
    return;
  }
  if (made) {
    const next = s.config.makeItTakeIt ? p.side : other(p.side);
    stop(s, next, s.config.halfCourt || next === p.side ? 'check' : 'outlet', 44);
  } else {
    if (f.rim || f.free) s.shotClock = 14;
    s.ball.kind = 'loose';
    r.flight = {
      kind: 'loose',
      age: 0,
      from: p.id,
      rebound: true,
      touched: f.block ? other(p.side) : p.side,
    };
  }
}
export function flightStep(s: Court, f: Attempt) {
  const shooter = find(s, f.from)!,
    rim = basket(s),
    dir = sign(s);
  const { position: a, velocity: u } = s.ball;
  f.age++;
  if (!f.free && !f.foul && f.age < 13) {
    for (const q of s.players) {
      if (q.side === shooter.side || s.tick - body(s, q).jump > 30) continue;
      const reach = q.profile.height * 1.136 + (q.action?.jumpHeight ?? 0);
      const hand = add(q.position, unit(sub(shooter.position, q.position)), 0.27);
      if (a.y < reach && dist(a, hand) < 0.238 && a.y > 1.91 && u.y > 0 && s.tick - body(s, q).jump > 9) {
        f.block = q.id;
        log(s, 'block', q, 'Blocked shot');
        flash(s, 'Block', 'blue', q.id);
        u.y = -1.65;
        u.x = -dir * 3.2;
        u.z = limit((a.z - q.position.z) * 8, -4, 4);
        result(s, f, shooter, false);
        return;
      }
    }
  }
  const step = dt / 5;
  for (let i = 0; i < 5; i++) {
    const y = a.y,
      x = a.x;
    a.x += u.x * step;
    a.z += u.z * step;
    a.y += u.y * step - gravity * step * step * 0.5;
    u.y -= gravity * step;
    if (x * dir < 12.9 && a.x * dir >= 12.9 && a.y > 2.96 && a.y < 4.14 && Math.abs(a.z) < 1.02) {
      a.x = dir * 12.9;
      s.rimHit = { tick: s.tick, speed: Math.abs(u.x), board: true };
      u.x *= -0.72;
    }
    const dx = a.x - rim.x,
      d = Math.max(0.00001, Math.hypot(dx, a.z));
    if (y >= H && a.y < H && d < 0.124) {
      result(s, f, shooter, true);
      return;
    }
    // Nearest point on the circular rim to the ball centre, sampled at 300 Hz.
    const radial = d - 0.235,
      vertical = a.y - H,
      gap = Math.hypot(radial, vertical);
    if (gap < 0.134 && gap > 0.00001) {
      const nx = ((dx / d) * radial) / gap,
        nz = ((a.z / d) * radial) / gap,
        ny = vertical / gap;
      const speed = u.x * nx + u.y * ny + u.z * nz;
      a.x += nx * (0.134 - gap);
      a.z += nz * (0.134 - gap);
      a.y += ny * (0.134 - gap);
      if (speed < 0) {
        u.x = (u.x - 1.54 * speed * nx) * 0.82;
        u.z = (u.z - 1.54 * speed * nz) * 0.82;
        u.y = (u.y - 1.54 * speed * ny) * 0.85;
        if (!f.rim || -speed > 1.1) s.rimHit = { tick: s.tick, speed: -speed, board: false };
        f.rim = true;
      }
    }
    if ((a.y < H - 0.23 && u.y < 0) || f.age > 208) {
      result(s, f, shooter, false);
      return;
    }
  }
}
