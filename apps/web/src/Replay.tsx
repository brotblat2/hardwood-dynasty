import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../../packages/contracts/index.ts';
import type { GameRenderer, Camera } from '../../../packages/rendering/index.ts';

// Only immutable presentation samples are retained. Replay never runs the
// engine, changes a save or replays events into career/franchise statistics.
export function record(frames: GameState[], state: GameState) {
  const { simulation, ...view } = state as GameState & { simulation?: unknown };
  frames.push({
    ...view,
    events: state.events.slice(-12),
    score: [...state.score],
    charge: { ...state.charge },
    ball: { ...state.ball, position: { ...state.ball.position }, velocity: { ...state.ball.velocity } },
    players: state.players.map((p) => ({
      ...p,
      position: { ...p.position },
      velocity: { ...p.velocity },
      action: { ...p.action },
    })),
    freeThrow: state.freeThrow && { ...state.freeThrow },
  });
  if (frames.length > 420) frames.shift();
}

export function Replay({
  frames,
  renderer,
  close,
  restore,
}: {
  frames: GameState[];
  renderer: GameRenderer;
  close: () => void;
  restore: Camera;
}) {
  const [angle, setAngle] = useState<Camera>('cinematic');
  const [rate, setRate] = useState(0.5);
  const [playing, play] = useState(true);
  const [frame, show] = useState(0);
  const pos = useRef(0);
  useEffect(() => () => renderer.setCamera(restore), [renderer, restore]);
  useEffect(() => {
    renderer.setCamera(angle);
    let request = 0,
      prev = performance.now(),
      visible = -1;
    function draw(now: number) {
      if (playing) pos.current += Math.min(100, now - prev) * 0.06 * rate;
      prev = now;
      const index = Math.min(frames.length - 1, Math.floor(pos.current));
      if (index !== visible) {
        renderer.draw(frames[index]);
        show(index);
        visible = index;
      }
      if (index === frames.length - 1) play(false);
      else if (playing) request = requestAnimationFrame(draw);
    }
    request = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(request);
  }, [frames, renderer, rate, playing, angle]);
  return (
    <div className="film">
      <strong>INSTANT REPLAY</strong>
      <div className="film-controls">
        <button
          onClick={() => {
            if (frame === frames.length - 1) pos.current = 0;
            play(!playing);
          }}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <output>{(frame / 60).toFixed(1)}s</output>
        <input
          aria-label="Replay position"
          type="range"
          min="0"
          max={frames.length - 1}
          value={frame}
          onChange={(e) => {
            play(false);
            pos.current = Number(e.target.value);
            show(pos.current);
            renderer.draw(frames[pos.current]);
          }}
        />
        <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
          {[0.25, 0.5, 1].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
        <select aria-label="Replay angle" value={angle} onChange={(e) => setAngle(e.target.value as Camera)}>
          <option value="cinematic">Cinema</option>
          <option value="courtside">Courtside</option>
          <option value="broadcast">Broadcast</option>
          <option value="baseline">Baseline</option>
          <option value="2k">Follow</option>
        </select>
        <button onClick={close}>Done</button>
      </div>
    </div>
  );
}
