import type { Control, Vec2 } from '../contracts/index.ts';
import type { Court, Inputs, P } from './state.ts';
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
  perp,
  sign,
  size,
  sub,
  unit,
  v,
} from './state.ts';

export function screenRoute(s: Court, pick: NonNullable<Court['simulation']['pick']>) {
  const dir = sign(s);
  if (s.screenMode?.[s.possession] === 'fade') return v(dir * 5.25, -pick.dir * 3.94);
  return add(basket(s), v(-dir * 0.83, -pick.dir * 1.15));
}

// Distinguish a second press from a held screen button. The big can slip
// before contact or pop to space if the user changes the read on the fly.
export function runActions(s: Court, h: P, off: P[], users: Inputs) {
  const r = s.simulation,
    c = users[h.id],
    prev = body(s, h).prev;
  const rim = basket(s),
    dir = sign(s);
  const pick = r.pick;
  if (c?.callCut && !prev.callCut && !r.gather && !r.clear) {
    const available = off.filter((q) => q !== h && !users[q.id]);
    const q =
      available.find((q) => q.id === c.targetId) ??
      available.sort((a, b) => dist(a.position, rim) - dist(b.position, rim))[0];
    if (q) {
      const side = Math.sign(q.position.z) || 1;
      const to = add(rim, v(-dir * 0.92, side * 0.66));
      r.pick = undefined;
      r.cut = { id: q.id, start: s.tick, called: true, to };
    }
  } else if (pick && !pick.release) {
    const manual = c?.callScreen && !prev.callScreen && s.tick > pick.born;
    const used =
      pick.set &&
      s.tick - pick.set > 9 &&
      ((h.position.x - pick.at.x) * dir > -0.32 ||
        s.players.some((q) => q.side !== h.side && body(s, q).lastPick >= pick.set!));
    if (manual || used || (pick.set && s.tick - pick.set >= 53)) {
      pick.release = s.tick;
      pick.set ??= s.tick;
      if (manual) {
        pick.user = true;
        flash(s, 'Slip', 'blue', pick.id);
      }
    }
  }
  if (r.gather || r.clear) return;
  if (r.cut?.called && r.cut.to) {
    const cutter = find(s, r.cut.id);
    if (!cutter || s.tick - r.cut.start > 126) {
      r.cut = undefined;
      return;
    }
    s.playGuide = { side: h.side, id: cutter.id, kind: 'Cut', to: r.cut.to };
  } else if (pick?.user && r.pick) {
    s.playGuide = {
      side: h.side,
      id: pick.id,
      kind: pick.release ? (s.screenMode?.[h.side] === 'fade' ? 'Fade' : 'Roll') : 'Pick',
      to: pick.release ? screenRoute(s, pick) : pick.at,
      set: !!pick.set,
    };
  }
}

// One low man steps across. The next perimeter defender splits the two
// weak-side shooters until the helper recovers or a skip pass is in the air.
export function rotate(s: Court, h: P, def: P[]) {
  const r = s.simulation,
    rim = basket(s),
    danger = dist(h.position, rim);
  const primary = def.find((q) => r.mark[q.id] === h.id);
  if (!primary || danger > 5.7 || s.defenseScheme?.[primary.side] === 'zone23' || r.flight) {
    r.help = undefined;
    return;
  }
  const line = unit(sub(rim, h.position)),
    gap = sub(primary.position, h.position);
  const beaten = dot(gap, line) < 0.36 || Math.abs(dot(gap, perp(line))) > 1.15 || size(gap) > 2.36;
  if (!beaten && danger > 2.6 && (!r.help || s.tick - r.help.at > 24)) {
    r.help = undefined;
    return;
  }
  if (r.help?.ball === h.id) return;
  const cost = (p: P) => {
    const mark = find(s, r.mark[p.id]);
    const weak = (mark?.position.z ?? 0) * h.position.z <= 0;
    return (
      dist(p.position, rim) -
      (p.profile.ratings.interior - 65) * 0.034 +
      (weak ? 0 : 1.6) +
      ((mark?.profile.ratings.shooting ?? 70) - 70) * 0.037
    );
  };
  const helpers = def.filter((p) => p !== primary).sort((a, b) => cost(a) - cost(b));
  const helper = helpers[0];
  if (!helper || dist(helper.position, rim) > 7.8) return;
  const mark = find(s, r.mark[helper.id]);
  const cover =
    mark &&
    helpers.slice(1).sort((a, b) => dist(a.position, mark.position) - dist(b.position, mark.position))[0];
  r.help = { id: helper.id, cover: cover?.id, at: s.tick, ball: h.id };
}

export function helpSpot(s: Court, h: P, p: P, target: Vec2) {
  const help = s.simulation.help;
  if (
    !help ||
    s.tick - help.at < Math.max(2, 11 - difficulty(s) - Math.round((p.profile.ratings.iq - 72) * 0.17))
  )
    return target;
  const rim = basket(s);
  if (p.id === help.id) {
    const line = unit(sub(h.position, rim));
    return bounds(s, add(rim, line, limit(dist(h.position, rim) - 0.86, 0.55, 2.22)));
  }
  if (p.id === help.cover) {
    const open = find(s, s.simulation.mark[help.id]);
    if (open) return add(target, sub(open.position, target), 0.4);
  }
  return target;
}

// Commit to a short sequence rather than changing direction on every
// frame. A quick guard attacks the defender's high foot. A shooter can sell
// that drive then retreat. A big gets a shoulder into a smaller matchup.
export function createSpace(s: Court, h: P, def: P[], gap: number, held: number): Control | undefined {
  const r = s.simulation,
    rim = basket(s),
    line = unit(sub(rim, h.position)),
    side = perp(line);
  const d = dist(rim, h.position),
    rating = h.profile.ratings,
    b = body(s, h);
  if (!def.length || (r.pick && !r.pick.release) || r.clear || s.shotClock < 2.1 || d > 9 || held < 11)
    return;
  if (!r.sequence && gap < 1.65 && held < 55 && (r.passes === 0 || r.play % 2 === 1)) {
    const q = def.reduce((a, b) => (dist(a.position, h.position) < dist(b.position, h.position) ? a : b));
    const offset = dot(sub(q.position, h.position), side);
    const wing =
      Math.abs(h.position.z) > 5.6
        ? -Math.sign(h.position.z * side.z)
        : Math.abs(offset) > 0.18
          ? -Math.sign(offset)
          : r.play % 2
            ? 1
            : -1;
    const post =
      h.profile.height > 2.01 &&
      d < 4.8 &&
      (h.profile.height - q.profile.height > 0.045 || rating.finishing >= 81);
    const pull =
      rating.shooting >= 73 &&
      d > 4.1 &&
      d < 7.75 &&
      (r.play === 1 || (r.play === 4 && rating.shooting > 82));
    const type = post ? 'post' : pull ? 'pull' : r.play === 3 ? 'counter' : 'drive';
    r.sequence = { id: h.id, start: s.tick, side: wing, type };
  }
  const a = r.sequence;
  if (!a || a.id !== h.id) return;
  const t = s.tick - a.start,
    hand = a.side;
  if (t > 75 || gap > 2.35 || d < 1.86) return;
  if (a.type === 'post') {
    if (t < 32) return { move: line, postUp: true };
    if (t === 32 && gap < 1.12) return { move: v(), pumpFake: true };
    if (t < 50) return { move: v(), postUp: true };
    return { move: unit(side, hand), shoot: true, shotType: gap < 0.94 ? 'fadeaway' : 'hook' };
  }
  const cut = unit(add(unit(side, hand), line, 0.57));
  if (t < 10) return { move: cut, dribble: t === 0 && b.boost > 0, dribbleDir: cut };
  if (a.type === 'pull') {
    if (t < 22) return { move: line, sprint: true };
    if (t < 36) return { move: unit(line, -1), dribble: t === 22, dribbleDir: unit(line, -1) };
    if (d < 8.35 && gap > 1.05) return { move: v(), shoot: true, shotType: 'stepBack' };
    return;
  }
  if (a.type === 'counter' && t === 19 && gap < 1.56)
    return { move: line, dribble: true, dribbleDir: unit(side, -hand) };
  const path = unit(
    add(line, side, (a.type === 'counter' && t >= 19 ? -hand : hand) * (gap < 1.1 ? 0.7 : 0.14)),
  );
  if (d < 3.52 && gap < 1.21 && t > 21)
    return { move: path, shoot: true, shotType: a.type === 'counter' ? 'euro' : 'floater' };
  return { move: path, sprint: true };
}
