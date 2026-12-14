import { MathUtils, Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { attackSign, type GameState } from '../contracts/index.ts';
import type { Camera } from './index.ts';

export function makeGameCamera(camera: PerspectiveCamera) {
  const position = new Vector3();
  const target = new Vector3();
  const look = new Vector3();
  let lastTick = -1;
  let lastView: Camera | undefined;
  let lastAspect = 0;
  let confirmedAttack = 1;
  let flipHold = 0;
  let camAngle = 0;
  let zoomDrive = 0;
  let lens = 43;

  return function placeCamera(state: GameState, view: Camera, selectedId: string | undefined, dt: number) {
    const half = state.config.halfCourt === true;
    const actor = state.players.find((p) => p.id === state.ball.ownerId);
    const at = actor?.position ?? state.ball.position;
    const x = at.x + (actor?.velocity.x ?? 0) * 0.075;
    const z = at.z + (actor?.velocity.z ?? 0) * 0.065;
    const zoom = Math.max(1, Math.min(2.15, 1.29 / camera.aspect));
    const direction = half ? 1 : attackSign(state.possession);
    const center = half
      ? MathUtils.clamp(6.7 + (x - 6.7) * 0.31, 5.6, 8.8)
      : MathUtils.clamp(x * 0.65 + direction * 3.12, -8.45, 8.45);
    const reset =
      Math.abs(state.tick - lastTick) > 28 ||
      state.tick < lastTick ||
      lastView !== view ||
      lastAspect !== camera.aspect;
    const rawTarget = direction;
    if (reset || state.phase === 'dead') {
      confirmedAttack = rawTarget;
      flipHold = 0;
    } else if (rawTarget !== confirmedAttack) {
      flipHold = state.ball.ownerId !== null ? flipHold + dt : 0;
      if (flipHold >= 0.12) {
        confirmedAttack = rawTarget;
        flipHold = 0;
      }
    } else {
      flipHold = 0;
    }
    const desiredAngle = confirmedAttack > 0 ? 0 : Math.PI;
    if (reset) {
      camAngle = desiredAngle;
      zoomDrive = 0;
    } else {
      camAngle += (desiredAngle - camAngle) * (1 - Math.exp(-dt * 5.7));
    }
    const targetAttack = confirmedAttack;

    let fov = 38;
    if (view === 'focus') {
      // Hold the shooter after the release. A sideline offset keeps the
      // primary defender out of the center of the portrait.
      const last = state.events.findLast(e => (e.type==='shot'||e.type==='pass') && e.playerId);
      const subject = actor ?? state.players.find(p=>p.id===last?.playerId) ??
        state.players.find(p=>p.side===state.possession) ?? state.players[0];
      const focus = subject?.position ?? at;
      const forward = half ? 1 : attackSign(subject?.side ?? state.possession);
      const scale = MathUtils.clamp(.76/camera.aspect,1,1.85);
      const reach = state.ball.kind==='shot' ? MathUtils.smoothstep(state.ball.position.y,1.2,3.5) : 0;
      const lift = MathUtils.clamp((state.ball.position.y-1.8)*.34,0,.61);
      target.set(focus.x + forward*.075,1.25+lift,focus.z);
      position.set(focus.x+forward*(2.29+reach*.26)*scale,1.43+lift*.58,focus.z+forward*2.28*scale);
      fov=40;
    } else if (state.freeThrow && view !== 'player' && view !== 'cinematic') {
      const shooter = state.players.find((player) => player.id === state.freeThrow!.shooterId);
      if (shooter) {
        const ftAttack = half ? 1 : attackSign(shooter.side);
        const rimX = ftAttack * 12.65;
        target.set((shooter.position.x + rimX) * 0.5, 1.65, 0);
        if (view === '2k') {
          position.set(shooter.position.x - ftAttack * 6.8 * zoom, 4.9 * zoom, 1.6);
          fov = 40;
        } else if (view === 'baseline') {
          position.set(rimX + ftAttack * 6.4 * zoom, 5.4 * zoom, 3.8 * zoom);
          fov = 38;
        } else {
          position.set((shooter.position.x + rimX) * 0.5, 6.2 * zoom, 10.2 * zoom);
          fov = 36;
        }
      }
    } else if (view === '2k') {
      // Follow the lead shoulder. Anchor to the body, never the bouncing
      // dribble, so the view stays level during crossovers and hesitations.
      const dirX = Math.cos(camAngle),
        orbitZ = Math.sin(camAngle);
      const narrow = camera.aspect < 0.92;
      const depth = confirmedAttack * x;
      const isShot = state.ball.kind === 'shot';
      const near = MathUtils.smoothstep(depth, 6.6, 11.9) * (1 - MathUtils.smoothstep(Math.abs(z), 2.8, 6.4));
      const push = state.config.mode === 'practice' ? 0.48 : near;
      zoomDrive += (push - zoomDrive) * (1 - Math.exp(-dt * (isShot ? 3.8 : 5.7)));
      const focus = MathUtils.clamp(depth + 2.93, -8.84, 9.43 + 0.46 * zoomDrive);
      const mid = confirmedAttack * focus;
      const lateral = MathUtils.clamp(z * (narrow ? 0.54 : 0.32), -3.58, 3.58);
      const distance =
        (narrow ? 17.45 - zoomDrive * 1.3 : 11.38 - zoomDrive * 0.94) *
        Math.max(1, Math.min(1.21, 1.4 / camera.aspect));
      const height =
        (narrow ? 13.6 - zoomDrive * 1.18 : 7.19 - zoomDrive * 1.28) *
        Math.max(1, Math.min(1.18, 1.24 / camera.aspect));
      target.set(
        mid,
        0.93 + zoomDrive * 0.26 + (isShot ? MathUtils.clamp((state.ball.position.y - 2) * 0.117, 0, 0.4) : 0),
        lateral,
      );
      position.set(
        mid - dirX * distance,
        height + orbitZ * 3.25,
        lateral + dirX * (narrow ? 0.38 : 1.92) + orbitZ * distance,
      );
      fov = narrow ? 54 : 43;
    } else if (view === 'track') {
      // A sideline camera keeps the handler and the next basketball
      // action together, then pans up on the shot.
      const line = direction;
      const follow = state.ball.kind === 'shot';
      const aim = (follow ? 0.34 : 0.21) * MathUtils.clamp(camera.aspect, 0.4, 1);
      const tx = x + MathUtils.clamp((12.65 * line - x) * aim, -2.8, 2.8);
      const ty = follow ? MathUtils.clamp(state.ball.position.y * 0.74 + 0.5, 1.45, 3.6) : 1.27;
      const length = MathUtils.clamp(Math.abs(12.65 * line - x) * 0.32 + 5.85, 6, 10.2) * zoom;
      target.set(tx, ty, z * 0.77);
      position.set(
        tx - line * length * 0.54,
        2.03 + length * 0.145 + Math.sin(state.tick * 0.011) * 0.25,
        z * 0.77 + line * length * 0.86,
      );
      fov = 45;
    } else if (view === 'rim') {
      const hoopX = 12.65 * direction;
      const standoff = Math.max(1, 1.04 / camera.aspect);
      const depth = MathUtils.clamp(Math.abs(x - hoopX), 0, 19);
      // Stay close to the rim. A wider standoff on tall screens
      // accommodates the takeoff instead of panning off the basket.
      const reach = Math.min(4, depth);
      target.set(
        hoopX - direction * reach * 0.35,
        2.11 + MathUtils.clamp((state.ball.position.y - 1.8) * 0.18, 0, 0.64),
        MathUtils.clamp(z * 0.27, -1, 1),
      );
      position.set(
        hoopX - direction * 0.78,
        4.43 + 0.12 * reach,
        direction * (4.72 + reach * 0.19) * standoff,
      );
      fov = 58;
    } else if (view === 'baseline') {
      // Keep the viewing axis stable when a pass or dribble crosses midcourt.
      const team = state.players.find((player) => player.id === selectedId)?.side ?? 0;
      const end = half ? -1 : -attackSign(team);
      target.set(half ? center : center * 0.85, 0.72, z * 0.14);
      position.set(target.x + end * 18.8 * zoom, 10.6 * zoom, 6.2 * zoom);
      fov = 42;
    } else if (view === 'courtside') {
      target.set(center, 1.08, z * 0.26);
      position.set(center + 1.8, 5.1 * zoom, 14.8 * zoom + z * 0.16);
      fov = 44;
    } else if (view === 'player') {
      const active =
        state.players.find((player) => player.id === selectedId) ??
        state.players.find((player) => player.id === state.ball.ownerId);
      const px = active?.position.x ?? x;
      const pz = active?.position.z ?? z;
      // Track from behind the player towards the hoop (or ballhandler on defense).
      const attack = half ? 1 : attackSign(active?.side ?? 0);
      const hoopX = attack * 12.65;
      let dxRaw = attack * Math.max(3, attack * (hoopX - px));
      let dzRaw = -pz * 0.45;
      if (active && active.side !== state.possession) {
        const bx = x - px;
        const bz = z - pz;
        const bLen = Math.hypot(bx, bz);
        if (bLen > 0.4) {
          dxRaw = dxRaw * 0.35 + (bx / bLen) * 6.0;
          dzRaw = dzRaw * 0.35 + (bz / bLen) * 6.0;
        }
      }
      const length = Math.max(0.01, Math.hypot(dxRaw, dzRaw));
      const dx = dxRaw / length;
      const dz = dzRaw / length;
      target.set(px + dx * 3.3, 1.2, pz + dz * 3.3);
      position.set(px - dx * 5.85 * zoom, 3.9 * zoom, pz - dz * 5.85 * zoom);
      fov = 54;
    } else if (view === 'cinematic') {
      target.set(center, 0.9, z * 0.24);
      position.set(center + (7.4 + Math.sin(state.tick * 0.007) * 1.65) * zoom, 8.8 * zoom, 16.1 * zoom);
      fov = 41;
    } else {
      const lead = targetAttack * 1.45;
      const midZoom = 1 + Math.max(0, 1 - Math.abs(x) / 6) * 0.08;
      const distance = (half ? 0.85 : 1) * zoom * midZoom;
      target.set(center + lead * 0.5, 0.72, z * 0.15);
      position.set(center + (half ? -0.75 : 0.8) + lead * 0.25, 10.15 * distance, 16.4 * distance + z * 0.16);
    }

    let impactAge = Infinity;
    for (let i = state.events.length - 1; i >= 0; i--) {
      const ev = state.events[i];
      const age = state.tick - ev.tick;
      if (age >= 14) break;
      if (ev.type === 'block') {
        impactAge = age;
        break;
      }
      if (ev.type === 'score') {
        const dunkShot = ev.detail === 'Dunk';
        if (dunkShot) {
          impactAge = age;
          break;
        }
      }
    }
    if (impactAge < 14) {
      const mag = (1 - impactAge / 14) * 0.065;
      position.x += Math.sin(state.tick * 2.7) * mag;
      position.y += Math.cos(state.tick * 3.4) * mag;
    }

    const settle = reset
      ? 1
      : 1 - Math.exp(-dt * (view === 'focus' ? 13 : view === 'player' || view === 'track' ? 9 : view === '2k' ? 8.6 : 5.2));
    // Retain radius during a turnover. Lerp along a chord otherwise drags
    // the camera through the paint during the 180 degree change of ends.
    if (view === '2k' && !reset && !state.freeThrow && Math.abs(desiredAngle - camAngle) > 0.012) {
      const radius = Math.hypot(position.x - target.x, position.z - target.z);
      const dx = position.x - target.x,
        dz = position.z - target.z;
      const phi = Math.atan2(dz, dx);
      const radius0 = Math.hypot(camera.position.x - look.x, camera.position.z - look.z);
      const next = MathUtils.lerp(radius0, radius, settle);
      camera.position.x = look.x + Math.cos(phi) * next;
      camera.position.z = look.z + Math.sin(phi) * next;
    }
    lens = reset ? fov : MathUtils.lerp(lens, fov, settle);
    if (Math.abs(lens - fov) < 0.001) lens = fov;
    if (
      !reset &&
      impactAge >= 14 &&
      camera.fov === fov &&
      camera.position.distanceToSquared(position) < 0.000004 &&
      look.distanceToSquared(target) < 0.000004
    ) {
      lastTick = state.tick;
      return;
    }
    camera.position.lerp(position, settle);
    look.lerp(target, settle);
    camera.fov = lens;
    camera.lookAt(look);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    lastTick = state.tick;
    lastView = view;
    lastAspect = camera.aspect;
  };
}
