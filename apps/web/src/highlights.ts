import type { GameEvent, GameState } from '../../../packages/contracts/index.ts';

export type Highlight = {
  title: string;
  rank: number;
  tick: number;
  frames: GameState[];
  impact: number;
};

// Share presentation frames with the rolling replay. Each clip holds
// at most three seconds and the reel is capped even across overtime.
export function createReel() {
  const clips: Highlight[] = [];
  function capture(buffer: GameState[], state: GameState) {
    const frame = buffer.at(-1);
    if (!frame) return;
    for (const clip of clips) {
      const elapsed = frame.tick - clip.tick;
      if (elapsed > 0 && elapsed <= 36) clip.frames.push(frame);
    }
    const recent = frame.events;
    let event: GameEvent | undefined;
    for (let i = recent.length - 1; i >= 0 && recent[i].tick === state.tick; i--) {
      const e = recent[i];
      if (e.type === 'block' || e.type === 'steal' || (e.type === 'score' && e.detail !== 'Free throw')) {
        event = e;
        break;
      }
    }
    if (!event || !event.playerId) return;
    const play = event,
      side = play.side;
    const shooter = state.players.find((p) => p.id === play.playerId);
    const team = state.teams[side];
    const shot = recent.findLast((e) => e.type === 'shot' && e.playerId === play.playerId);
    const winning = state.phase === 'final' && state.score[side] > state.score[1 - side];
    const clutch =
      state.config.mode === 'regulation' &&
      state.period >= (state.config.periods ?? 4) &&
      state.clock <= 5 &&
      Math.abs(state.score[0] - state.score[1]) <= 3;
    let label = shot?.detail ?? 'Basket',
      rank = 1;
    if (play.type === 'block') {
      label = 'Block';
      rank = 5;
    } else if (play.type === 'steal') {
      label = 'Steal';
      rank = 3;
    } else if (winning || clutch) {
      label = winning ? 'Game winner' : 'Clutch basket';
      rank = 9;
    } else if (/oop|putback|contact/i.test(label)) {
      rank = 7;
    } else if (/dunk/i.test(label)) {
      rank = 6;
    } else if ((play.points ?? 0) >= 3) {
      label = state.shotFeedback?.green ? 'Perfect three' : 'Three-pointer';
      rank = 4;
    } else if (/step|reverse|fade/i.test(label)) rank = 4;
    if (clips.length >= 5) {
      const least = clips.reduce((a, b) => (a.rank <= b.rank ? a : b));
      if (least.rank > rank) return;
      clips.splice(clips.indexOf(least), 1);
    }
    const frames = buffer.slice(-144);
    const name =
      shooter?.profile.name.split(' ').slice(1).join(' ') || shooter?.profile.name || team.abbreviation;
    const title = [
      label,
      name,
      team.abbreviation + ' ' + state.score[side] + '–' + state.score[1 - side],
    ].join(' · ');
    clips.push({ title, frames, tick: state.tick, rank, impact: frames.length - 1 });
  }
  return { clips, capture };
}
