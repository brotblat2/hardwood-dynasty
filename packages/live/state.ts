import { COURT, attackSign, TICK_RATE } from '../contracts/index.ts';
import type {
  Control,
  DribbleMove,
  GameEvent,
  GamePlayer,
  GameState,
  PassType,
  ShotType,
  Side,
  Vec2,
  Vec3,
} from '../contracts/index.ts';

export type P = GamePlayer;
export type Inputs = Readonly<Record<string, Control>>;
export const dt = 1 / TICK_RATE;
export const limit = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
export const v = (x = 0, z = 0): Vec2 => ({ x, z });
export const add = (a: Vec2, b: Vec2, t = 1) => v(a.x + b.x * t, a.z + b.z * t);
export const sub = (a: Vec2, b: Vec2) => add(a, b, -1);
export const size = (a: Vec2) => Math.hypot(a.x, a.z);
export const unit = (a: Vec2, scale = 1) => {
  const n = scale / Math.max(0.0001, size(a));
  return v(a.x * n, a.z * n);
};
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const perp = (a: Vec2) => v(-a.z, a.x);
export const other = (s: Side): Side => (s === 0 ? 1 : 0);
export const sign = (s: GameState, team = s.possession) => (s.config.halfCourt ? 1 : attackSign(team));
export const basket = (s: GameState, team = s.possession) => v(COURT.rimX * sign(s, team));
export const outside = (a: Vec2, b: Vec2) => Math.abs(a.z) >= 6.7056 || dist(a, b) >= COURT.three;
export const find = (s: GameState, id?: string | null) => s.players.find((p) => p.id === id);
export const bounds = (s: GameState, a: Vec2) =>
  v(limit(a.x, s.config.halfCourt ? 0.25 : -14.06, 14.06), limit(a.z, -7.37, 7.37));
export const difficulty = (s: GameState) =>
  ['Rookie', 'Pro', 'All-Star', 'Superstar', 'Hall of Fame', 'Legendary'].indexOf(
    s.config.difficulty ?? 'Pro',
  );
export const isFinish = (style: ShotType) =>
  ['dunk', 'contactDunk', 'euro', 'layup', 'reverseLayup'].includes(style);
export const isDunk = (style: ShotType) => style === 'dunk' || style === 'contactDunk';
export type Gather = {
  id: string;
  style: ShotType;
  start: Vec2;
  speed: number;
  ideal: number;
  peak: number;
  auto?: number;
  assisted?: boolean;
  putback?: boolean;
  oop?: boolean;
  startBall?: Vec3;
  startRise?: number;
  catchReady: boolean;
  bank: boolean;
  jump: number;
  elapsed: number;
};
export type Flight =
  | {
      kind: 'pass';
      from: string;
      to: string;
      start: Vec3;
      end: Vec3;
      age: number;
      duration: number;
      style: PassType;
      oop: boolean;
      tested: string[];
    }
  | {
      kind: 'shot';
      from: string;
      points: number;
      age: number;
      rim: boolean;
      free: boolean;
      foul?: string;
      block?: string;
      style: ShotType;
    }
  | { kind: 'loose'; from: string; age: number; rebound: boolean; touched: Side; tip?: string };
type Body = {
  jump: number;
  stun: number;
  steal: number;
  fake: number;
  boost: number;
  hand: 1 | -1;
  gait: number;
  after?: { tick: number; style: ShotType; peak: number };
  move?: { type: DribbleMove; start: number; dir: Vec2; hand: 1 | -1 };
  prev: Partial<Control>;
  lastMove: number;
  queuedMove?: number;
  queuedDir?: Vec2;
  burst?: number;
  catch?: { at: Vec3; tick: number };
  flyBy?: number;
  dunk?: number;
  three?: number;
  board?: number;
  lastPick: number;
  steps: number;
  streak: number;
};
export type Run = {
  version: 2;
  rng: number;
  bodies: Record<string, Body>;
  flight?: Flight;
  gather?: Gather;
  caught: number;
  start: number;
  created: number;
  lastPass?: { id: string; tick: number };
  passes: number;
  play: number;
  pick?: {
    id: string;
    at: Vec2;
    born: number;
    set?: number;
    dir: number;
    user: boolean;
    switched?: boolean;
    release?: number;
  };
  mark: Record<string, string>;
  spots: Record<string, number>;
  cut?: { id: string; start: number; called?: boolean; to?: Vec2 };
  help?: { id: string; cover?: string; at: number; ball: string };
  sequence?: { id: string; start: number; side: number; type: 'drive' | 'pull' | 'post' | 'counter' };
  clockStop: number;
  next?: Side;
  restart?: 'outlet' | 'check' | 'practice' | 'free' | 'period' | 'timeout';
  clear: boolean;
  crossed: boolean;
  back: number;
  timeouts: [number, number];
  ftTick: number;
  possessionNo: number;
  humanSide?: Side;
};
export type Court = GameState & { simulation: Run };
export function body(s: Court, p: P): Body {
  return (s.simulation.bodies[p.id] ??= {
    jump: -100,
    stun: 0,
    steal: -100,
    fake: -100,
    boost: 3,
    hand: 1,
    gait: 0,
    prev: {},
    lastMove: -100,
    lastPick: -100,
    steps: 0,
    streak: 0,
  });
}
export function random(s: Court) {
  const r = s.simulation;
  r.rng = (Math.imul(r.rng, 1664525) + 1013904223) >>> 0;
  return r.rng / 4294967296;
}
export function log(
  s: Court,
  type: GameEvent['type'],
  p: P,
  detail?: string,
  points?: number,
  position = p.position,
) {
  s.events.push({
    type,
    side: p.side,
    tick: s.tick,
    playerId: p.id,
    position: { ...position },
    detail,
    points,
  });
}
export function flash(s: Court, text: string, tone: 'gold' | 'green' | 'blue' | 'red', playerId?: string) {
  s.callout = { tick: s.tick, text, tone, playerId };
}
export function take(s: Court, p: P, newTrip = false) {
  const r = s.simulation;
  const changed = p.side !== s.possession;
  if (changed || newTrip) {
    r.created = s.tick;
    r.passes = 0;
    r.start = s.tick;
    r.possessionNo++;
    r.play = Math.floor(random(s) * 5);
    r.pick = undefined;
    r.cut = undefined;
    r.spots = {};
    r.mark = {};
    r.help = undefined;
    s.playGuide = undefined;
    r.lastPass = undefined;
    s.shotClock = 24;
    r.back = 0;
    r.crossed = false;
    for (const q of s.players) body(s, q).boost = 3;
    r.clear = changed && !newTrip && !!s.config.halfCourt && !outside(p.position, basket(s));
    if (r.clear) flash(s, 'Clear beyond the arc', 'gold', p.id);
  }
  r.sequence = undefined;
  if (r.pick?.id === p.id) r.pick = undefined;
  if (r.cut?.id === p.id) r.cut = undefined;
  s.possession = p.side;
  r.flight = undefined;
  r.gather = undefined;
  r.caught = s.tick;
  const b = body(s, p);
  b.steps = 0;
  b.gait = 0;
  b.burst = undefined;
  b.queuedMove = undefined;
  b.catch = undefined;
  b.move = undefined;
  b.after = undefined;
  s.charge = {};
  s.shotMeter = null;
  s.ball = {
    kind: 'held',
    ownerId: p.id,
    position: { ...p.position, y: 1.15 },
    velocity: { x: 0, y: 0, z: 0 },
  };
}
export function stop(s: Court, next: Side, reason: Run['restart'], ticks = 43) {
  const r = s.simulation;
  s.playGuide = undefined;
  r.clockStop = s.tick + ticks;
  r.next = next;
  r.restart = reason;
  r.flight = undefined;
  r.gather = undefined;
  s.phase = 'dead';
  s.shotMeter = null;
  s.charge = {};
}
export function violation(s: Court, p: P, reason: string) {
  log(s, 'turnover', p, reason);
  flash(s, reason, 'red');
  stop(s, other(p.side), 'check', 55);
}
export function foul(s: Court, def: P, reason: string) {
  log(s, 'foul', def, reason);
  (s.teamFouls ??= [0, 0])[def.side]++;
  flash(s, reason, 'gold');
}
export function atLine(s: Court, p: P, n: number, andOne = false) {
  s.freeThrow = { shooterId: p.id, remaining: n, total: n, andOne };
  stop(s, p.side, 'free', 50);
}
