import type { GameState } from '../../../packages/contracts/index.ts';

type Sound = 'bounce' | 'squeak' | 'rim' | 'whistle' | 'net' | 'crowd' | 'buzzer' | 'block' | 'dunk' | 'green' | 'hardDribble' | 'clamp' | 'ankleBreaker' | 'flyBy' | 'deflect' | 'passSnap';

export function createCourtAudio() {
  let context: AudioContext | undefined;
  let noise: AudioBuffer | undefined;
  let events = 0;
  let priorTick = -1;
  let floorBall = false;
  let lastBounce = -Infinity;
  let lastSqueak = -Infinity;
  let lastFeedbackTick = -1;
  let lastCalloutTick = -1;
  let lastMoveKey = '';
  let lastClampTick = -Infinity;
  let velocity: { x: number; z: number } | undefined;
  let lastContact=-100;
  let crowdGain:GainNode|undefined;
  let crowdPeak=0;
  let lastUpdate=-1;
  function hush(){
    if(context&&crowdGain)crowdGain.gain.setTargetAtTime(0,context.currentTime,.055);
  }
  function ambience(state:GameState){
    if(!context||!noise||state.config.mode!=='regulation')return;
    if(!crowdGain){
      crowdGain=context.createGain();crowdGain.gain.value=0;crowdGain.connect(context.destination);
      // Different playback rates keep the two sides of the arena from
      // looping in unison. Leave the middle open for court sounds.
      for(const side of [-1,1]){
        const murmur=context.createBufferSource(), seats=context.createBiquadFilter();
        murmur.buffer=noise;murmur.loop=true;murmur.playbackRate.value=.53+side*.057;
        seats.type='bandpass';seats.frequency.value=450+side*102;seats.Q.value=1.15;
        const pan=context.createStereoPanner();pan.pan.value=.64*side;
        murmur.connect(seats).connect(pan).connect(crowdGain);murmur.start();
      }
    }
    const tight=Math.abs(state.score[0]-state.score[1])<=4;
    const late=tight&&state.clock<20&&state.period>=(state.config.periods??4);
    const anticipation=state.ball.kind==='shot'?(late?.053:.016):0;
    crowdPeak*=Math.exp(-Math.max(0,state.tick-lastUpdate)/63);
    lastUpdate=state.tick;
    const gain=.019+anticipation+crowdPeak+(late?.022:0);
    crowdGain.gain.setTargetAtTime(gain,context.currentTime,.1);
  }
  let dunkPending = false;

  function start() {
    if (context || !window.AudioContext) {
      if (context?.state === 'suspended') void context.resume().catch(() => undefined);
      return;
    }
    try {
      context = new AudioContext();
      noise = context.createBuffer(1, Math.round(context.sampleRate * 1.4), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - 0.5) * 2;
      void context.resume().catch(() => undefined);
    } catch { /* Audio support is optional. */ }
  }

  function play(sound: Sound, gain = 1) {
    if (!context || context.state !== 'running' || !noise) return;
    const ctx = context;
    const when = ctx.currentTime;
    if (sound === 'buzzer') {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, when);
      out.gain.exponentialRampToValueAtTime(0.08 * gain, when + 0.015);
      out.gain.setValueAtTime(0.075 * gain, when + 0.44);
      out.gain.exponentialRampToValueAtTime(0.0001, when + 0.55);
      out.connect(ctx.destination);
      for (const freq of [195, 201]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, when);
        osc.connect(out);
        osc.start(when);
        osc.stop(when + 0.55);
      }
      return;
    }
    if (sound === 'green') {
      for (const [offset, freq] of [[0, 880], [0.04, 1320]] as const) {
        const out = ctx.createGain();
        out.gain.setValueAtTime(0.0001, when + offset);
        out.gain.exponentialRampToValueAtTime(0.05 * gain, when + offset + 0.01);
        out.gain.exponentialRampToValueAtTime(0.0001, when + offset + 0.14);
        out.connect(ctx.destination);
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, when + offset);
        osc.connect(out);
        osc.start(when + offset);
        osc.stop(when + offset + 0.14);
      }
      return;
    }
    if (sound === 'dunk') {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, when);
      out.gain.exponentialRampToValueAtTime(0.14 * gain, when + 0.008);
      out.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);
      out.connect(ctx.destination);
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(110, when);
      thud.frequency.exponentialRampToValueAtTime(42, when + 0.16);
      thud.connect(out);
      thud.start(when);
      thud.stop(when + 0.18);
      const rattle = ctx.createOscillator();
      rattle.type = 'square';
      rattle.frequency.setValueAtTime(520, when + 0.01);
      rattle.frequency.exponentialRampToValueAtTime(340, when + 0.18);
      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.035 * gain, when + 0.01);
      rGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.2);
      rattle.connect(rGain).connect(ctx.destination);
      rattle.start(when + 0.01);
      rattle.stop(when + 0.2);
      return;
    }
    if (sound === 'hardDribble' || sound === 'clamp') {
      const dur = sound === 'clamp' ? 0.14 : 0.11;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, when);
      out.gain.exponentialRampToValueAtTime((sound === 'clamp' ? 0.12 : 0.13) * gain, when + 0.008);
      out.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      out.connect(ctx.destination);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(sound === 'clamp' ? 98 : 165, when);
      osc.frequency.exponentialRampToValueAtTime(sound === 'clamp' ? 40 : 48, when + dur);
      osc.connect(out);
      osc.start(when);
      osc.stop(when + dur);
      if (sound === 'clamp') {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(360, when);
        src.connect(filter).connect(out);
        src.start(when, Math.random() * 0.2);
        src.stop(when + dur);
      }
      return;
    }
    if (sound === 'ankleBreaker') {
      for (const offset of [0, 0.08]) {
        const out = ctx.createGain();
        out.gain.setValueAtTime(0.0001, when + offset);
        out.gain.exponentialRampToValueAtTime(0.065 * gain, when + offset + 0.008);
        out.gain.exponentialRampToValueAtTime(0.0001, when + offset + 0.09);
        out.connect(ctx.destination);
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2600, when + offset);
        filter.frequency.exponentialRampToValueAtTime(950, when + offset + 0.09);
        filter.Q.value = 6.2;
        src.connect(filter).connect(out);
        src.start(when + offset, Math.random() * 0.25);
        src.stop(when + offset + 0.09);
      }
      return;
    }
    if (sound === 'flyBy') {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, when);
      out.gain.exponentialRampToValueAtTime(0.075 * gain, when + 0.03);
      out.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);
      out.connect(ctx.destination);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, when);
      filter.frequency.exponentialRampToValueAtTime(320, when + 0.22);
      filter.Q.value = 1.4;
      src.connect(filter).connect(out);
      src.start(when, Math.random() * 0.3);
      src.stop(when + 0.22);
      return;
    }
    if (sound === 'deflect' || sound === 'passSnap') {
      const dur = sound === 'deflect' ? 0.08 : 0.06;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, when);
      out.gain.exponentialRampToValueAtTime((sound === 'deflect' ? 0.11 : 0.065) * gain, when + 0.006);
      out.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      out.connect(ctx.destination);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(sound === 'deflect' ? 1850 : 1600, when);
      filter.frequency.exponentialRampToValueAtTime(900, when + dur);
      filter.Q.value = 1.8;
      src.connect(filter).connect(out);
      src.start(when, Math.random() * 0.25);
      src.stop(when + dur);
      if (sound === 'deflect') {
        const thump = ctx.createOscillator();
        thump.type = 'triangle';
        thump.frequency.setValueAtTime(210, when);
        thump.frequency.exponentialRampToValueAtTime(85, when + dur);
        thump.connect(out);
        thump.start(when);
        thump.stop(when + dur);
      }
      return;
    }
    const length = sound === 'crowd' ? 0.95 : sound === 'whistle' ? 0.28 : sound === 'net' ? 0.16 : sound === 'block' ? 0.09 : 0.12;
    const out = ctx.createGain();
    const level = ({ bounce: 0.11, squeak: 0.044, rim: 0.075, whistle: 0.06, net: 0.11, crowd: 0.13, block: 0.11 } as const)[sound] * gain;
    out.gain.setValueAtTime(0.0001, when);
    out.gain.exponentialRampToValueAtTime(level, when + (sound === 'crowd' ? 0.14 : 0.009));
    out.gain.exponentialRampToValueAtTime(0.0001, when + length);
    out.connect(ctx.destination);
    if (sound === 'net' || sound === 'crowd' || sound === 'squeak' || sound === 'block') {
      const buffer = ctx.createBufferSource();
      buffer.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(sound === 'net' ? 2900 : sound === 'squeak' ? 2200 : sound === 'block' ? 1400 : 540, when);
      if (sound === 'squeak') filter.frequency.exponentialRampToValueAtTime(820, when + length);
      filter.Q.value = sound === 'squeak' ? 5.5 : sound === 'block' ? 2.1 : 1.2;
      buffer.connect(filter).connect(out);
      buffer.start(when, Math.random() * 0.3);
      buffer.stop(when + length);
    }
    if (sound === 'bounce' || sound === 'rim' || sound === 'whistle' || sound === 'block') {
      const oscillator = ctx.createOscillator();
      oscillator.type = sound === 'bounce' || sound === 'block' ? 'triangle' : sound === 'rim' ? 'square' : 'sine';
      oscillator.frequency.setValueAtTime(sound === 'bounce' ? 148 : sound === 'block' ? 280 : sound === 'rim' ? 720 : 2390, when);
      oscillator.frequency.exponentialRampToValueAtTime(sound === 'bounce' ? 52 : sound === 'block' ? 90 : sound === 'rim' ? 420 : 2050, when + length);
      oscillator.connect(out);
      oscillator.start(when);
      oscillator.stop(when + length);
    }
  }

  function update(state: GameState, controlledId: string) {
    if (state.tick === priorTick) return;
    if (priorTick < 0 || state.tick < priorTick || state.events.length < events) events = state.events.length;
    priorTick = state.tick;
    const hit=state.rimHit;
    if(hit&&hit.tick!==lastContact&&state.tick-hit.tick<6){
      lastContact=hit.tick;
      const level=Math.min(.69,hit.speed*.095);
      play(hit.board?'clamp':'rim',level);
    }
    for (; events < state.events.length; events++) {
      const event = state.events[events];
      if (event.type === 'shot') dunkPending = /dunk|alley-oop/i.test(event.detail??'');
      if (event.type === 'pass') play('passSnap', event.detail === 'flashy' ? 0.72 : 0.45);
      if (event.type === 'score') {
        if (dunkPending) { play('dunk'); dunkPending = false; }
        play('net');
        if(state.config.mode==='regulation'){
          const close=Math.abs(state.score[0]-state.score[1])<=3;
          const home=event.side===0;
          crowdPeak=(home?.088:.037)+(close?.041:0)+(event.points===3?.045:0)+(event.detail==='Dunk'?.064:0);
          play('crowd',home?1:.45);
        }
      }
      if (event.type === 'miss') {
        dunkPending = false;

      }
      if (event.type === 'block') { dunkPending = false; play('block'); crowdPeak=.118; }
      if (event.type === 'period' || (event.type === 'turnover' && event.detail === 'Shot clock violation')) play('buzzer');
      if (event.type === 'foul' || event.type === 'timeout') play('whistle');
    }
    if (state.shotFeedback?.green && state.shotFeedback.playerId === controlledId && state.shotFeedback.tick !== lastFeedbackTick) {
      lastFeedbackTick = state.shotFeedback.tick;
      play('green');
    }
    if (state.callout && state.callout.tick !== lastCalloutTick) {
      lastCalloutTick = state.callout.tick;
      if (state.callout.text === 'Wrong foot') play('ankleBreaker');
      else if (state.callout.text === 'CLAMPED!') play('clamp');
      else if (state.callout.text === 'Fly-by') play('flyBy');
      else if (state.callout.text === 'ALLEY-OOP!') play('crowd', 0.65);
      else if (
        state.callout.text === 'Deflection' ||
        state.callout.text === 'TIPPED!' ||
        state.callout.text === 'BUMP LOOSE!' ||
        state.callout.text === 'POKE LOOSE!'
      ) play('deflect', 0.9);
    }
    const owner = state.ball.ownerId ? state.players.find(p => p.id === state.ball.ownerId) : undefined;
    const activeMove = owner?.action?.dribbleMove;
    const moveKey = activeMove ? `${owner!.id}:${activeMove}` : '';
    if (activeMove && moveKey !== lastMoveKey) {
      play('hardDribble');
    }
    lastMoveKey = moveKey;
    const clampedPlayer = state.players.find(p => p.id === controlledId);
    if (clampedPlayer?.action?.bodyUp === 'clamp' && state.tick - lastClampTick > 20) {
      play('clamp', 0.8);
      lastClampTick = state.tick;
    }
    ambience(state);
    const low = state.ball.position.y < 0.26;
    if (low && !floorBall && state.tick - lastBounce > 9) {
      play('bounce', state.ball.kind === 'loose' ? 0.79 : 1);
      lastBounce = state.tick;
    }
    floorBall = low;
    const current = state.players.find(player => player.id === controlledId)?.velocity;
    if (current && velocity && Math.hypot(current.x, current.z) > 2 && state.tick - lastSqueak > 15 &&
        Math.hypot(current.x - velocity.x, current.z - velocity.z) > 0.48) {
      play('squeak');
      lastSqueak = state.tick;
    }
    velocity = current ? { ...current } : undefined;
  }
  return { start, update,hush, dispose() { if (context) void context.close().catch(() => undefined); } };
}
