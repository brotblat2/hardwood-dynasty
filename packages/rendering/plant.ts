import type { Vec3, Vec2 } from '../contracts/index.ts';
import { MathUtils } from 'three';

type Limb = { start: Vec3; joint: Vec3; end: Vec3; pitch: number };
const { clamp, lerp } = MathUtils;
export function makeFootPlant() {
  let fixed: Vec2 | undefined;
  return function place(
    leg: Limb,
    pos: Vec2,
    facing: number,
    scale: number,
    phase: number,
    stride: number,
    air: number,
    reset: boolean,
  ) {
    const foot = leg.end,
      c = Math.cos(facing),
      sn = Math.sin(facing);
    // Store the planted shoe in world space, then solve in the moving
    // pelvis frame. Fade the constraint through heel strike and toe off.
    const lock =
      MathUtils.smoothstep(-Math.cos(phase), 0.22, 0.63) * MathUtils.smoothstep(stride, 0.06, 0.36);
    if (reset || air > 0.02 || lock < 0.002) fixed = undefined;
    else {
      fixed ??= {
        x: pos.x + scale * (foot.x * sn + foot.z * c),
        z: pos.z + scale * (foot.z * sn - foot.x * c),
      };
      const dx = (fixed.x - pos.x) / scale,
        dz = (fixed.z - pos.z) / scale;
      const right = dx * sn - dz * c,
        forward = dx * c + dz * sn;
      if (Math.hypot(right - foot.x, forward - foot.z) < 0.34) {
        foot.x = lerp(foot.x, right, lock);
        foot.z = lerp(foot.z, forward, lock);
        foot.y = lerp(foot.y, 0.103, lock);
        leg.pitch *= 1 - lock;
      } else fixed = undefined;
    }
    // Two-link leg with a forward knee pole. A raised heel makes room for
    // the shin as the knee drives forward on the recovery step.
    const hip = leg.start;
    const dx = foot.x - hip.x,
      dy = foot.y - hip.y,
      dz = foot.z - hip.z;
    const d = Math.max(0.05, Math.hypot(dx, dy, dz));
    const u = dx / d,
      v = dy / d,
      w = dz / d;
    const along = clamp((0.505 ** 2 - 0.487 ** 2 + d * d) / (2 * d), 0, d);
    const bend = Math.sqrt(Math.max(0.0012, 0.505 ** 2 - along ** 2));
    const outward = Math.sign(hip.x) * 0.16;
    const proj = w + outward * u;
    const k = bend / Math.max(0.01, Math.hypot(outward - proj * u, proj * v, 1 - proj * w));
    leg.joint.x = hip.x + along * u + k * (outward - u * proj);
    leg.joint.y = hip.y + along * v - k * v * proj;
    leg.joint.z = hip.z + along * w + k * (1 - w * proj);
  };
}

// The receiver extends toward an incoming ball without stretching the
// forearms. At the catch the hands cushion the ball against the chest.
export function receivePass(
  arm: Limb,
  pos: Vec2,
  ball: Vec3,
  scale: number,
  facing: number,
  rise: number,
  sign: number,
  weight: number,
  armScale: number,
) {
  const dx = ball.x - pos.x,
    dz = ball.z - pos.z;
  const right = (Math.sin(facing) * dx - Math.cos(facing) * dz) / scale;
  const depth = (Math.cos(facing) * dx + Math.sin(facing) * dz) / scale;
  const a = arm.start;
  const x = right + sign * 0.108 - a.x,
    y = ball.y / scale - rise - a.y - 0.03,
    z = depth - a.z - 0.05;
  const reach = Math.min(1, (0.68 * armScale) / Math.max(0.01, Math.hypot(x, y, z)));
  const blend = clamp(weight, 0, 1);
  arm.end.x = lerp(arm.end.x, a.x + reach * x, blend);
  arm.end.y = lerp(arm.end.y, a.y + reach * y, blend);
  arm.end.z = lerp(arm.end.z, a.z + reach * z, blend);
  const bend = clamp(0.25 * (1 - Math.min(1, Math.hypot(x, y, z) / 0.72) ** 2) ** 0.5, 0, 0.24);
  arm.joint.x = lerp(arm.joint.x, a.x + x * reach * 0.49 + bend * sign * 0.74, blend);
  arm.joint.y = lerp(arm.joint.y, a.y + y * reach * 0.49 - bend, blend);
  arm.joint.z = lerp(arm.joint.z, a.z + z * reach * 0.49, blend);
}
