import type { GameEvent, GamePlayer, GameState, Vec3 } from '../contracts/index.ts';
import { TICK_RATE } from '../contracts/index.ts';
import { makeFootPlant, receivePass } from './plant.ts';
import { MathUtils } from 'three';

const { clamp, lerp } = MathUtils;
const point = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const jointChain = () => ({ start: point(0, 0, 0), joint: point(0, 0, 0), end: point(0, 0, 0), pitch: 0 });
const change = (p: Vec3, x: number, y: number, z: number) => { p.x = x; p.y = y; p.z = z; };
const blend = (p: Vec3, x: number, y: number, z: number, amount: number) => change(p, lerp(p.x, x, amount), lerp(p.y, y, amount), lerp(p.z, z, amount));
const angleDistance = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function motionEvents(state: GameState) {
  const latest = new Map<string, GameEvent>();
  for (let i = state.events.length - 1; i >= 0; i--) {
    const event = state.events[i];
    if (state.tick - event.tick > 45) break;
    if (event.playerId && !latest.has(event.playerId) && ['shot', 'pass', 'rebound', 'block', 'steal'].includes(event.type)) latest.set(event.playerId, event);
  }
  return latest;
}

export function makeMotion(stature: number, thickness: number, hash: number, armScale = 1) {
  const scale = stature / 2.02;
  const arms = [jointChain(), jointChain()];
  const legs = [jointChain(), jointChain()];
  const plantFeet=[makeFootPlant(),makeFootPlant()];
  let celebrate=0;
  const pose = { arms, legs, facing: 0, rise: 0, crouch: 0, tilt: 0, roll: 0, twist: 0 };
  let stride = (hash % 79) * 0.08;
  let lastTick = -1;
  let lastContest = -1;
  let smoothFacing = 0;
  let contest = 0;
  let screen = 0;
  let gather = 0;
  let dribble = 0;
  let slide = 0;
  let pumpFake = 0;
  let stealSwipe = 0;
  let intenseD = 0;
  let handsUp = 0;
  let boxOut = 0;
  let bodyUp = 0;
  let stumble = 0;
  let flyBy = 0;
  let deadDribble = 0;
  let tripleThreat = 0;
  let postUp = 0;
  let speed = 0;
  let wasContesting = false;
  let forwardLoad=0,sideLoad=0;
  let lastX=0,lastZ=0;
  let brake=0;

  return function animate(player: GamePlayer, tick: number, held: Vec3 | undefined, charge: number, event: GameEvent | undefined) {
    const reset = tick < lastTick || lastTick < 0 || tick-lastTick>10;
    const dt = reset ? 1 / TICK_RATE : clamp((tick - lastTick) / TICK_RATE, 0, 0.12);
    const fast = reset ? 1 : 1 - Math.exp(-dt * 16);
    const soft = reset ? 1 : 1 - Math.exp(-dt * 10);
    const contesting = player.pose === 'contest';
    const action = player.action;
    if (reset) {
      celebrate=0;
      speed=0;forwardLoad=0;sideLoad=0;brake=0;
      gather=0;dribble=0;screen=0;contest=0;slide=0;pumpFake=0;stealSwipe=0;
      stride=(hash%79)*.08;
      lastContest = -1;
      wasContesting = false;
      smoothFacing = player.facing;
      pose.facing = player.facing;
      intenseD = 0;
      handsUp = 0;
      boxOut = 0;
      bodyUp = 0;
      stumble = 0;
      flyBy = 0;
      deadDribble = 0;
      tripleThreat = 0;
      postUp = 0;
    }
    if (contesting && !wasContesting) lastContest = tick;
    wasContesting = contesting;
    lastTick = tick;
    smoothFacing += angleDistance(smoothFacing, player.facing) * fast;
    const dm = action?.dribbleMove;
    const mp = action?.moveProgress ?? 0;
    const mDir = action?.moveDir ?? 1;
    const spinAngle = dm === 'spin' ? mDir * mp * Math.PI * 2 : 0;
    pose.facing = smoothFacing + spinAngle;

    speed = lerp(speed, Math.hypot(player.velocity.x, player.velocity.z), soft);
    const movement = clamp(speed / 6.2, 0, 1);
    const lateral = speed > 0.1 ? clamp((Math.sin(smoothFacing) * player.velocity.x - Math.cos(smoothFacing) * player.velocity.z) / speed, -1, 1) : 0;
    const direction = speed > 0.1 && Math.cos(smoothFacing) * player.velocity.x + Math.sin(smoothFacing) * player.velocity.z < -0.2 ? -1 : 1;
    // Use acceleration in body space to load the plant leg on stops and
    // lean into the first stride on a drive. Ignore jumps in replay time.
    if(dt>0){
      const ax=reset?0:(player.velocity.x-lastX)/dt;
      const az=reset?0:(player.velocity.z-lastZ)/dt;
      lastX=player.velocity.x;lastZ=player.velocity.z;
      const localForward=ax*Math.cos(smoothFacing)+az*Math.sin(smoothFacing);
      const localSide=ax*Math.sin(smoothFacing)-az*Math.cos(smoothFacing);
      forwardLoad=lerp(forwardLoad,clamp(localForward/31,-1,1),soft);
      sideLoad=lerp(sideLoad,clamp(localSide/31,-1,1),soft);
      brake=lerp(brake,clamp(-localForward*direction/32,0,1),fast);
    }
    stride += dt * Math.PI * (1.58 + speed * 0.54);
    celebrate=lerp(celebrate,Number(action?.celebrate==='three'),fast);
    screen = lerp(screen, Number(player.pose === 'screen'), fast);
    contest = lerp(contest, Number(contesting), fast);
    gather = lerp(gather, charge > 0 ? 0.48 + clamp(charge / 0.68, 0, 1) * 0.48 : 0, fast);
    dribble = lerp(dribble, Number(Boolean(held)), fast);
    slide = lerp(slide, Number(player.pose === 'slide'), fast);
    pumpFake = lerp(pumpFake, Number(player.pose === 'pumpFake'), fast);
    const age = event ? (tick - event.tick) / TICK_RATE : Infinity;
    stealSwipe = lerp(stealSwipe, Number(player.pose === 'steal' || (event?.type === 'steal' && age < 0.32)), fast);
    intenseD = lerp(intenseD, Number(Boolean(action?.intenseD)), fast);
    handsUp = lerp(handsUp, Number(Boolean(action?.handsUp)), fast);
    boxOut = lerp(boxOut, Number(Boolean(action?.boxOut)), fast);
    bodyUp = lerp(bodyUp, Number(player.pose === 'bodyUp' || action?.bodyUp === 'clamp' || action?.bodyUp === 'ride'), fast);
    stumble = lerp(stumble, action?.stumble ?? Number(player.pose === 'stumble'), fast);
    flyBy = lerp(flyBy, action?.flyBy ?? Number(player.pose === 'flyBy'), fast);
    deadDribble = lerp(deadDribble, Number(Boolean(held && (action?.deadDribble || action?.ballState === 'dead'))), fast);
    tripleThreat = lerp(tripleThreat, Number(Boolean(held && action?.ballState === 'tripleThreat' && !dm)), fast);
    postUp = lerp(postUp, Number(Boolean(player.pose === 'postUp' || action?.postUp)), fast);

    const shot = event?.type === 'shot' && age < 0.53 ? clamp(1 - Math.max(0, age - 0.2) / 0.33, 0, 1) : 0;
    const activeShotStyle = action?.shotStyle ?? (
      event?.detail?.startsWith('Contact dunk') ? 'contactDunk'
        : event?.detail?.startsWith('Dunk') || event?.detail?.startsWith('Alley-oop') ? 'dunk'
        : event?.detail?.startsWith('Hook') ? 'hook'
        : event?.detail?.startsWith('Fadeaway') ? 'fadeaway'
        : event?.detail?.startsWith('Step-back') ? 'stepBack'
        : event?.detail?.startsWith('Pull-up') ? 'pullUp'
        : event?.detail?.startsWith('Euro') ? 'euro'
        : event?.detail?.startsWith('Floater') ? 'floater'
        : event?.detail?.startsWith('Reverse layup') ? 'reverseLayup'
        : event?.detail?.startsWith('Layup') ? 'layup'
        : undefined
    );
    const activeShot = Math.max(shot, charge > 0 ? clamp(charge / 0.5, 0, 0.85) : 0);
    const dunk = (shot > 0 || charge > 0) && (activeShotStyle === 'dunk' || activeShotStyle === 'contactDunk');
    const hookShot = (shot > 0 || charge > 0) && activeShotStyle === 'hook';
    const euroShot = (shot > 0 || charge > 0) && activeShotStyle === 'euro';
    const reverseShot = (shot > 0 || charge > 0) && activeShotStyle === 'reverseLayup';
    const floaterShot = (shot > 0 || charge > 0) && activeShotStyle === 'floater';
    const fadeOrStepBack = (shot > 0 || charge > 0) && (activeShotStyle === 'fadeaway' || activeShotStyle === 'stepBack');
    const highFinish = dunk || activeShotStyle === 'layup' || reverseShot || hookShot || floaterShot || euroShot;
    const activePassStyle = action?.passStyle ?? (
      event?.type === 'pass' && (event.detail === 'chest' || event.detail === 'bounce' || event.detail === 'lob' || event.detail === 'flashy')
        ? event.detail
        : undefined
    );
    const passing = event?.type === 'pass' && age < 0.36 ? Math.sin((age + 0.07) / 0.43 * Math.PI) : 0;
    const contestAge = lastContest < 0 ? Infinity : (tick - lastContest) / TICK_RATE;
    const jumpArc = (t: number, duration: number) => t < duration ? Math.sin(Math.PI * (t + 0.035) / (duration + 0.035)) : 0;
    const gatherJump = charge > 0 ? clamp((charge - 0.20) / 0.42, 0, 1) * 0.30 : 0;
    const lateGather = charge > 0 ? clamp((charge - 0.34) / 0.28, 0, 1) : 0;
    const jump = action?.jumpHeight !== undefined
      ? action.jumpHeight
      : Math.max(gatherJump, shot ? jumpArc(age, 0.53) * (dunk ? 0.62 : 0.31) : 0, jumpArc(contestAge, 0.48) * 0.34,
          event?.type === 'rebound' || event?.type === 'block' ? jumpArc(age, 0.42) * 0.26 : 0);
    const defense = Math.max(contest, event?.type === 'rebound' || event?.type === 'block' ? jumpArc(age, 0.45) : 0);
    const run = movement * (1 - clamp(jump, 0, 1) * 0.92) * (1 - screen * 0.84) * (1 - stumble * 0.55);

    const dribbleGroove = held && !dm && !charge ? Math.sin(tick * 0.24 + hash) : 0;
    const moveArc = dm ? Math.sin(mp * Math.PI) : 0;
    const moveRoll = dm === 'crossover' ? mDir * moveArc * 0.30
      : dm === 'inAndOut' ? mDir * moveArc * 0.34
      : dm === 'jab' ? mDir * moveArc * 0.20
      : dm === 'behindBack' ? -mDir * moveArc * 0.20
      : 0;
    const moveTilt = dm === 'stepBack' ? -moveArc * 0.26
      : dm === 'snatchBack' ? -moveArc * 0.30
      : dm === 'jab' ? moveArc * 0.18
      : dm === 'spin' ? moveArc * 0.16
      : 0;
    const moveTwist = dm === 'behindBack' ? mDir * moveArc * 0.56
      : dm === 'betweenLegs' ? -mDir * moveArc * 0.30
      : dm === 'inAndOut' ? mDir * moveArc * 0.26
      : dm === 'hesitation' ? -mDir * moveArc * 0.18
      : dm === 'snatchBack' ? -mDir * moveArc * 0.14
      : 0;
    const moveCrouch = dm === 'betweenLegs' ? moveArc * 0.22
      : dm === 'snatchBack' ? moveArc * 0.24
      : dm === 'stepBack' ? moveArc * 0.18
      : dm === 'jab' ? moveArc * 0.16
      : dm === 'crossover' ? moveArc * 0.14
      : dm === 'spin' ? moveArc * 0.12
      : dm === 'behindBack' ? moveArc * 0.12
      : 0;
    const moveRise = dm === 'hesitation' ? moveArc * 0.055 : dm === 'inAndOut' ? moveArc * 0.035 : 0;

    const gPhase = action?.gatherPhase ?? (charge > 0 ? clamp(charge / 0.62, 0, 1) : 0);
    const euroWeave = euroShot ? Math.sin(gPhase * Math.PI * 2) * 0.24 : 0;
    const gatherDip = charge > 0 ? clamp(1 - Math.max(0, charge - 0.22) / 0.16, 0, 1) : 0;
    // Shift the hips over a staggered base instead of locking the limbs
    // between actions. Phase and lead foot stay consistent in replays.
    const breathing = Math.sin(tick*.049 + hash%29);
    const ready = (1 - MathUtils.smoothstep(movement, .02, .53)) *
      (1-clamp(Math.max(gather,contest,screen,slide,intenseD,postUp,boxOut,shot,stumble,jump*3),0,1));
    const open = ready*(1-dribble);
    const lead = hash%2 ? -1 : 1;
    const crouch = .036 + open*(.062+.008*breathing)+ (action?.landing??0)*.17+(action?.burst??0)*.09+brake*.103 + Math.abs(sideLoad)*.045 + movement * 0.105 + screen * 0.12 + gather * (1 - shot) * gatherDip * 0.14 +
      slide * 0.10 + intenseD * 0.15 + boxOut * 0.18 + bodyUp * 0.12 + postUp * 0.16 + pumpFake * 0.14 +
      tripleThreat * 0.13 + deadDribble * 0.07 + stumble * 0.18 + moveCrouch + Math.abs(dribbleGroove) * 0.03 * dribble;
    pose.rise = jump + moveRise + (0.008 + (1 - Math.cos(stride * 2)) * 0.023) * run;
    pose.crouch = crouch;
    pose.tilt = .045 + ready*(.132+.011*breathing) + (action?.burst??0)*.16+forwardLoad*.148 + run * 0.17 + screen * 0.12 + boxOut * 0.14 + gather * 0.08 + stealSwipe * 0.28 +
      bodyUp * 0.18 + intenseD * 0.10 + postUp * 0.22 + flyBy * 0.42 + (dunk ? activeShot * 0.24 : 0) -
      (fadeOrStepBack ? activeShot * 0.36 : 0) + moveTilt + stumble * Math.cos(tick * 0.42) * 0.18;
    pose.roll = open*(lead*.027+breathing*.022)-sideLoad*.13 - lateral * run * 0.11 + Math.sin(stride) * run * 0.035 + moveRoll + euroWeave + dribbleGroove * 0.045 * dribble + stumble * Math.sin(tick * 0.55) * 0.34;
    pose.twist = open*lead*.145+Math.sin(stride) * 0.1 * run + stealSwipe * 0.35 + (activePassStyle === 'flashy' ? passing * 0.62 : 0) +
      (hookShot ? activeShot * 0.52 : reverseShot ? activeShot * 0.42 : highFinish ? shot * 0.19 : 0) + moveTwist + bodyUp * 0.14 + postUp * 0.26;

    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1;
      const step = stride + i * Math.PI;
      const phase=Math.sin(step);
      const swing = Math.tanh(phase*1.31)*run*.59;
      // Load the outside foot as the ball drops, then push into the new lane.
      const plant = dm === 'crossover' && sign === -mDir ? moveArc : 0;
      const lift = Math.max(0, Math.cos(step)) ** 1.6 * run * 0.31 * (1 - plant);
      const spacing = thickness * 0.148 + ready*.096 + Math.max(0,-sign*sideLoad)*.094 + brake*.083 + screen * 0.16 + slide * 0.14 + intenseD * 0.16 + boxOut * 0.20 +
        plant * 0.12 + bodyUp * 0.12 + postUp * 0.17 + deadDribble * 0.08 + stumble * 0.18 + (dm === 'betweenLegs' ? moveArc * 0.15 : 0);
      const scissor = dm === 'betweenLegs' ? (sign === mDir ? 1 : -1) * moveArc * 0.36
        : dm === 'jab' && sign === mDir ? moveArc * 0.34
        : 0;
      const euroKnee = euroShot ? (i === 0 ? Math.sin(gPhase * Math.PI * 2) : -Math.sin(gPhase * Math.PI * 2)) * 0.22 : 0;
      const fadeLeg = fadeOrStepBack && i === 1 ? activeShot * 0.26 : 0;
      const dunkTuck = dunk ? jump * 0.22 : 0;
      const flyLegZ = -flyBy * 0.40;
      const leg = legs[i];
      change(leg.start, sign * 0.121 * thickness, 1.085 - crouch * 0.88, 0);
      change(leg.joint, sign * (spacing + 0.007) + swing * lateral * 0.25,
        0.545 + lift * 0.43 - crouch * 0.52 + euroKnee * 0.45 + dunkTuck * 0.5,
        0.077 + swing * direction * 0.62 + crouch * 0.72 + scissor * 0.6 + fadeLeg * 0.5);
      change(leg.end, sign * spacing + swing * lateral * 0.48 + stumble * sign * 0.14,
        0.105 + lift + jump * (sign === 1 ? 0.14 : 0.34) + Math.max(0, euroKnee) * 0.5 + dunkTuck,
        ready*sign*lead*.111+swing * direction * (1 - Math.abs(lateral) * 0.54) - jump * (sign === 1 ? -0.2 : 0.46) + scissor + fadeLeg + flyLegZ);
      leg.pitch = -Math.cos(step) * run * 0.34 + jump * 0.27;

      // Match plant and drive knees to the hand doing the finish.
      if(highFinish&&activeShot>0){
        const same=sign===(action?.ballHand??1);
        const tuck=activeShot*jump;
        leg.end.z+=tuck*(same?.45:-.3);
        leg.end.y+=tuck*(same?.28:.11);
        leg.pitch+=tuck*(same?.2:.6);
      }
      plantFeet[i](leg,player.position,pose.facing,scale,step,run,jump,reset||!!dm);
      const arm = arms[i];
      const shoulder = sign * 0.231 * thickness;
      change(arm.start, shoulder-(1.612-1.29)*pose.roll, 1.612 - crouch, (1.612 - 1.29) * pose.tilt - shoulder * pose.twist);
      change(arm.joint, sign * (0.268 * thickness + run * 0.024), 1.345 - crouch + run * 0.091,
        -swing * 0.58 + run * 0.048);
      change(arm.end, sign * (0.285 * thickness + run * 0.021), 1.086 - crouch + run * 0.28,
        -swing * 0.73 + run * 0.25 + 0.036);
      blend(arm.joint, sign*(.309 + .023*lead*sign), 1.34-crouch, .022+sign*.041*lead,open);
      blend(arm.end, sign*(.354+.046*breathing), 1.166-crouch+.052*sign*lead+.024*breathing,
        .237+sign*.051*lead,open);
      blend(arm.joint, sign * 0.332, 1.304 - crouch, 0.087, screen);
      blend(arm.end, sign * 0.075, 1.22 - crouch, 0.237, screen);
      blend(arm.joint, sign * 0.42, 1.34 - crouch, 0.08, slide);
      blend(arm.end, sign * 0.52, 1.28 - crouch, 0.22, slide);
      if (intenseD > 0.02) {
        if (i === 1) {
          blend(arm.joint, 0.34, 1.66 - crouch, 0.18, intenseD);
          blend(arm.end, 0.24, 1.92 - crouch, 0.30, intenseD);
        } else {
          blend(arm.joint, -0.44, 1.30 - crouch, 0.16, intenseD);
          blend(arm.end, -0.52, 1.15 - crouch, 0.34, intenseD);
        }
      }
      if (boxOut > 0.02) {
        blend(arm.joint, sign * 0.44, 1.38 - crouch, -0.06, boxOut);
        blend(arm.end, sign * 0.56, 1.32 - crouch, -0.18, boxOut);
      }
      if (bodyUp > 0.02) {
        blend(arm.joint, sign * 0.29, 1.42 - crouch, 0.20, bodyUp);
        blend(arm.end, sign * 0.14, 1.54 - crouch, 0.30, bodyUp);
      }
      if (held) {
        const dx = held.x - player.position.x;
        const dz = held.z - player.position.z;
        const side = (Math.sin(pose.facing) * dx - Math.cos(pose.facing) * dz) / scale;
        const front = (Math.cos(pose.facing) * dx + Math.sin(pose.facing) * dz) / scale;
        const reach = clamp((held.y - pose.rise) / scale + 0.15, 0.87, 1.49);
        const reachZ = dm === 'behindBack' ? -0.26 * moveArc : clamp(front, -0.31, 0.58);
        if (dm === 'crossover') {
          // The pushing wrist follows through while the other hand opens for the bounce.
          const receive = sign === mDir;
          const contact = receive ? MathUtils.smoothstep(mp, 0.43, 0.88) : 1 - MathUtils.smoothstep(mp, 0.16, 0.61);
          const readyX = sign * (receive ? 0.4 : 0.26);
          const wristX = lerp(readyX, clamp(side, -0.54, 0.54), contact);
          const wristY = lerp(1.15 - crouch, reach, contact);
          blend(arm.joint, sign * 0.31, 1.31 - crouch, front * 0.45, dribble);
          blend(arm.end, wristX, wristY, lerp(0.25, reachZ, contact), dribble);
        } else if (sign * side > 0 || (Math.abs(side) < 0.025 && sign === 1)) {
          blend(arm.joint, sign * 0.286, 1.32 - crouch, dm === 'behindBack' ? -0.14 * moveArc : Math.max(0.035, front * 0.61), dribble);
          blend(arm.end, clamp(side, -0.54, 0.54), reach, reachZ, dribble);
        } else {
          blend(arm.joint, sign * 0.348, 1.379 - crouch, 0.09, dribble * 0.81);
          blend(arm.end, sign * 0.404, 1.33 - crouch, 0.293, dribble * 0.81);
        }
        if (deadDribble > 0.02) {
          blend(arm.joint, sign * 0.24, 1.44 - crouch, 0.18, deadDribble);
          blend(arm.end, sign * 0.08, 1.54 - crouch, 0.29, deadDribble);
        }
        if (tripleThreat > 0.02) {
          blend(arm.joint, sign * 0.25, 1.34 - crouch, 0.20, tripleThreat);
          blend(arm.end, clamp(side + sign * 0.05, -0.36, 0.36), reach, clamp(front, 0.12, 0.42), tripleThreat * 0.72);
        }
        if (dm === 'hesitation') {
          if (i === 0) {
            blend(arm.joint, -0.32, 1.48 - crouch, 0.22, moveArc);
            blend(arm.end, -0.22, 1.56 - crouch, 0.36, moveArc);
          }
        }
      }
      blend(arm.joint, sign * 0.236, 1.43 - crouch + gather * 0.25, 0.177, gather);
      blend(arm.end, sign * 0.112, 1.51 - crouch + gather * 0.3, 0.31, gather);
      blend(arm.joint, sign * 0.21, 1.78, 0.20, lateGather);
      blend(arm.end, sign * 0.12, 2.04, 0.25, lateGather);
      blend(arm.joint, sign * 0.22, 1.62 - crouch, 0.24, pumpFake);
      blend(arm.end, sign * 0.11, 1.88 - crouch, 0.32, pumpFake);
      blend(arm.joint, sign * 0.369, 1.825 - crouch, 0.11, defense);
      blend(arm.end, sign * (i === 1 ? 0.36 : 0.50), 2.118 - crouch - (i === 1 ? 0 : 0.16), 0.16, defense);
      if (handsUp > 0.02) {
        blend(arm.joint, sign * 0.30, 1.78 - crouch, 0.12, handsUp);
        blend(arm.end, sign * 0.25, 2.16 - crouch, 0.18, handsUp);
      }
      if (flyBy > 0.02) {
        blend(arm.joint, sign * 0.26, 1.88 - crouch, 0.28, flyBy);
        blend(arm.end, sign * 0.22, 2.24 - crouch, 0.48, flyBy);
      }
      if (stumble > 0.02) {
        const flail = Math.sin(tick * 0.5 + i * Math.PI) * 0.16;
        blend(arm.joint, sign * 0.46, 1.46 - crouch + flail, 0.05, stumble);
        blend(arm.end, sign * 0.62, 1.55 - crouch + flail * 1.4, -0.06 + flail, stumble);
      }
      if (i === 1) {
        blend(arm.joint, 0.24, 1.46 - crouch, 0.34, stealSwipe);
        blend(arm.end, 0.12, 1.32 - crouch, 0.68, stealSwipe);
      } else {
        blend(arm.joint, -0.34, 1.35 - crouch, -0.14, stealSwipe);
        blend(arm.end, -0.40, 1.24 - crouch, -0.22, stealSwipe);
      }
      if (activePassStyle === 'flashy' && passing > 0.01) {
        if (i === 1) {
          blend(arm.joint, -0.20, 1.36 - crouch, -0.18, passing);
          blend(arm.end, -0.34, 1.30 - crouch, -0.34, passing);
        } else {
          blend(arm.joint, -0.34, 1.42 - crouch, 0.14, passing);
          blend(arm.end, -0.44, 1.48 - crouch, 0.24, passing);
        }
      } else if (activePassStyle === 'lob' && passing > 0.01) {
        blend(arm.joint, sign * 0.22, 1.82 - crouch, 0.20, passing);
        blend(arm.end, sign * 0.16, 2.08 - crouch, 0.36, passing);
      } else if (activePassStyle === 'bounce' && passing > 0.01) {
        blend(arm.joint, sign * 0.20, 1.30 - crouch, 0.34, passing);
        blend(arm.end, sign * 0.14, 1.18 - crouch, 0.58, passing);
      } else {
        blend(arm.joint, sign * 0.196, 1.40 - crouch, 0.34, passing);
        blend(arm.end, sign * 0.135, 1.47 - crouch, 0.65, passing);
      }
      const dominant=sign===(action?.ballHand??1);
      const hookOffset = hookShot && dominant ? .28*sign : 0;
      const offArmShield = hookShot && !dominant ? sign*.18 : 0;
      const endY = highFinish
        ? (dominant ? (dunk ? 2.38 : floaterShot ? 2.28 : 2.26) : 1.56)
        : (dominant ? 2.21 : 1.97);
      const endZ = dunk ? 0.34 : 0.22 + Math.min(age, 0.4) * 0.43;
      blend(arm.joint, sign * (highFinish ? 0.32 : 0.217) + hookOffset + offArmShield, !dominant && highFinish ? 1.5 : 1.875, 0.2, shot);
      blend(arm.end, sign * (highFinish ? 0.31 : 0.131) + hookOffset + offArmShield, endY, endZ, shot);
      if (postUp > 0.02) {
        if (i === 0) {
          blend(arm.joint, -0.38, 1.48 - crouch, -0.14, postUp);
          blend(arm.end, -0.48, 1.44 - crouch, -0.24, postUp);
        } else {
          blend(arm.joint, 0.26, 1.40 - crouch, 0.18, postUp);
          blend(arm.end, 0.16, 1.32 - crouch, 0.34, postUp);
        }
      }
      if (armScale !== 1) {
        arm.joint.x = shoulder + (arm.joint.x - shoulder) * armScale;
        arm.joint.y = arm.start.y + (arm.joint.y - arm.start.y) * armScale;
        arm.joint.z = arm.start.z + (arm.joint.z - arm.start.z) * armScale;
        arm.end.x = shoulder + (arm.end.x - shoulder) * armScale;
        arm.end.y = arm.start.y + (arm.end.y - arm.start.y) * armScale;
        arm.end.z = arm.start.z + (arm.end.z - arm.start.z) * armScale;
      }
      if(held && charge>0){
        // Keep both wrists on the actual ball through the lift. The guide
        // hand peels away as a one-handed finish reaches the top.
        const dx=held.x-player.position.x, dz=held.z-player.position.z;
        const lateral=(Math.sin(pose.facing)*dx-Math.cos(pose.facing)*dz)/scale;
        const depth=(Math.cos(pose.facing)*dx+Math.sin(pose.facing)*dz)/scale;
        const targetHeight=held.y/scale-pose.rise;
        const amount=highFinish&&sign!==action?.ballHand ? 1-MathUtils.smoothstep(gPhase,.48,.89) : 1;
        blend(arm.end,lateral+sign*.086,targetHeight-.074,depth-.05,amount);
        blend(arm.joint,sign*.255+lateral*.37,targetHeight-.326,depth*.78,amount*.66);
      }
      if(action?.receive){
        const d=Math.hypot(player.position.x-action.receive.x,player.position.z-action.receive.z);
        receivePass(arm,player.position,action.receive,scale,pose.facing,pose.rise,sign,clamp(1.86-d,0,1),armScale);
      }else if(held && action?.catchPhase!=null && !charge){
        receivePass(arm,player.position,held,scale,pose.facing,pose.rise,sign,1-action.catchPhase**2,armScale);
      }
      if(celebrate>.01&&dominant){
        blend(arm.joint,sign*.41,1.78,.09,celebrate);
        blend(arm.end,sign*.49,2.09,.18,celebrate);
      }
      if(action?.celebrate==='dunk'){
        const punch=clamp((age-.12)*3.8,0,1);
        blend(arm.joint,sign*.37,1.33,-.03,punch);
        blend(arm.end,sign*.26,1.01,.17,punch);
      }
      arm.pitch = -shot * (dominant?1.14:.4) - passing * 0.86;
    }
    return pose;
  };
}