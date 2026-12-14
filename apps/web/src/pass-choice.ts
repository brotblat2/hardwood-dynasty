import type { Control, GamePlayer, GameState, Vec2 } from '../../../packages/contracts/index.ts';
import { selectPassTarget } from '../../../packages/game-engine/passing.ts';
import { smartTarget } from '../../../packages/live/ball.ts';

// Screen input and a pass can arrive between the same two animation frames.
// The indicator is still on Pick until the simulation has consumed the slip.
export function passChoice(
  state: GameState,
  owner: GamePlayer,
  input: Control,
  aim: Vec2,
  attack: number,
  previous?: string,
) {
  if (input.targetId) return input.targetId;
  if (Math.hypot(aim.x, aim.z) >= 0.22) {
    return selectPassTarget(owner, state.players, aim, attack, state.players) ?? smartTarget(state, owner);
  }
  const guide = state.playGuide;
  if (guide && guide.side === owner.side &&
      (guide.kind !== 'Pick' || (input.callScreen && input.pass))) return guide.id;
  if (previous && state.players.some(p => p.side === owner.side && p.id !== owner.id && p.id === previous)) {
    return previous;
  }
  return smartTarget(state, owner);
}
