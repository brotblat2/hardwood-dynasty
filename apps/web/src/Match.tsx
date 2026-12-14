import { smartTarget } from '../../../packages/live/ball.ts';
import { createReel } from './highlights.ts';
import { Replay, record } from './Replay.tsx';
import './match.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Control, DefenseScheme, GameConfig, GameState, OffensePlay, RoomInfo, ScreenMode, Side, Team } from '../../../packages/contracts/index.ts';
import { TICK_RATE, COURT, attackSign } from '../../../packages/contracts/index.ts';
import {
  IDEAL_RELEASE, selectPassTarget, captureFrame, interpolateState,
} from '../../../packages/game-engine/index.ts';
import type { PrevFrame } from '../../../packages/game-engine/index.ts';
import { createLiveGame as createEngine } from '../../../packages/live/index.ts';
import { createRenderer } from '../../../packages/rendering/index.ts';
import {
  TouchControls, useControls, deriveShotType, formatKeyboardHints, GAMEPAD_HINTS,
  mergeBindings, selectSwitchTarget,
} from '../../../packages/controls/index.tsx';
import type { KeyboardBindings, TouchContext } from '../../../packages/controls/index.tsx';
import { formatKeys } from '../../../packages/controls/input.ts';
import { createRoomClient } from '../../../packages/multiplayer/index.ts';
import { createCourtAudio } from './court-audio.ts';
import { summarizeGame } from '../../../packages/analytics/index.ts';

export type Camera = 'broadcast' | '2k' | 'baseline' | 'courtside' | 'player' | 'cinematic';
export type MatchSetup = {
  teams: [Team, Team]; config: GameConfig; side?: Side; playerLock?: string; initial?: GameState;
  online?: { url: string; code?: string; resume?: boolean };
};
type MatchProps = {
  setup: MatchSetup; camera: Camera; quality: 'auto' | 'low' | 'high'; bindings?: Partial<KeyboardBindings>; mute?: boolean; onExit(): void;
  onResult?(state: GameState): void; onSnapshot?(state: GameState): void;
};

const PLAYS: readonly OffensePlay[] = ['motion', 'pickAndRoll', 'iso', 'fiveOut', 'floppy'];
const PLAY_LABELS: Record<OffensePlay, string> = {
  motion: 'Motion', pickAndRoll: 'Pick & Roll', iso: 'Isolation', fiveOut: '5-Out Iso', floppy: 'Floppy',
};
const SCHEMES: readonly DefenseScheme[] = ['man', 'zone23', 'switch', 'press'];
const SCHEME_LABELS: Record<DefenseScheme, string> = { man: 'Man-to-Man', zone23: '2-3 Zone', switch: 'Switch All', press: 'Full Press' };

function cleanMultiplayerInput(input: Control): Control {
  const out: Control = { move: { x: Math.max(-1, Math.min(1, input.move.x)), z: Math.max(-1, Math.min(1, input.move.z)) } };
  if (input.sprint) out.sprint = true;
  if (input.shoot) out.shoot = true;
  if (input.pass) out.pass = true;
  if (input.targetId) out.targetId = input.targetId;
  if (input.passType) out.passType = input.passType;
  if (input.contest) out.contest = true;
  if (input.handsUp) out.handsUp = true;
  if (input.steal) out.steal = true;
  if (input.screen) out.screen = true;
  if (input.dribble) out.dribble = true;
  if (input.intenseD) out.intenseD = true;
  if (input.postUp) out.postUp = true;
  if (input.dribbleDir) {
    out.dribbleDir = { x: Math.max(-1, Math.min(1, input.dribbleDir.x)), z: Math.max(-1, Math.min(1, input.dribbleDir.z)) };
  }
  if (input.shotType) out.shotType = input.shotType;
  if (input.pumpFake) out.pumpFake = true;
  if (input.callScreen) out.callScreen = true;
  if(input.callCut)out.callCut=true;
  if (input.callPass) out.callPass = true;
  if (input.offensePlay) out.offensePlay = input.offensePlay;
  if (input.defenseScheme) out.defenseScheme = input.defenseScheme;
  if (input.screenMode) out.screenMode = input.screenMode;
  return out;
}

const time = (seconds: number) => {
  const displayed = Math.max(0, Math.ceil(seconds));
  return Math.floor(displayed / 60) + ':' + String(displayed % 60).padStart(2, '0');
};
const initialSelection = (state: GameState, side: Side, locked?: string) =>
  state.players.find(player => player.id === locked)?.id ?? state.players.find(player => player.side === side)?.id ?? '';

export function Match({ setup, camera, quality, bindings, mute, onExit, onResult, onSnapshot }: MatchProps) {
  const film = useRef<GameState[]>([]);
  const reel=useMemo(createReel,[setup]);
  const [replay, setReplay] = useState(false);
  const watching = useRef(false);
  watching.current = replay;
  const nameTags = useRef<(HTMLDivElement | null)[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof createEngine> | null>(null);
  const renderer = useRef<ReturnType<typeof createRenderer> | null>(null);
  const client = useRef<ReturnType<typeof createRoomClient> | null>(null);
  const latest = useRef<GameState | null>(null);
  const selected = useRef('');
  const side = useRef<Side>(setup.side ?? 0);
  const autoFollow = useRef(true);
  const pausedRef = useRef(false);
  const delivered = useRef(false);
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<GameState | null>(null);
  const [selection, setSelection] = useState('');
  const [room, setRoom] = useState<RoomInfo>();
  const [ready, setReady] = useState(!setup.online);
  const [connection, setConnection] = useState('');
  const [error, setError] = useState('');
  const [showControls, setShowControls] = useState(false);
  const [helpTab, setHelpTab] = useState<'keyboard' | 'gamepad'>('keyboard');
  const [showStats, setShowStats] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cameraMode, setCameraMode] = useState(camera);
  const [offensePlay, setOffensePlay] = useState<OffensePlay>(setup.initial?.offensePlay?.[side.current]??'motion');
  const [defenseScheme, setDefenseScheme] = useState<DefenseScheme>(setup.initial?.defenseScheme?.[side.current]??'man');
  const [screenMode, setScreenMode] = useState<ScreenMode>(setup.initial?.screenMode?.[side.current]??'roll');
  const offensePlayRef = useRef<OffensePlay>(offensePlay);
  const defenseSchemeRef = useRef<DefenseScheme>(defenseScheme);
  const screenModeRef = useRef<ScreenMode>(screenMode);
  const pendingPlayRef = useRef<{ offensePlay?: OffensePlay; defenseScheme?: DefenseScheme; screenMode?: ScreenMode }>({});
  const iconPassRef = useRef(false);
  const iconPassActiveRef = useRef(false);
  const [iconPassActive, setIconPassActive] = useState(false);
  const pendingIconSlotRef = useRef<0 | 1 | 2 | 3 | undefined>(undefined);
  const suppressPadShootRef = useRef(false);
  const passTargetPreviewRef = useRef<string | undefined>(undefined);
  const recentSwitchRef = useRef<{ id: string; untilTick: number }>({ id: '', untilTick: -1 });
  const lastPossessionRef = useRef<Side | null>(null);
  const prevFrameRef = useRef<PrevFrame | null>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const meterFillRef = useRef<HTMLDivElement>(null);
  const meterGreenRef = useRef<HTMLSpanElement>(null);
  const meterNotchRef = useRef<HTMLElement>(null);
  const matchupRef=useRef<HTMLDivElement>(null);
  const guideRef=useRef<SVGSVGElement>(null);
  const routeRef=useRef<SVGPathElement>(null);
  const targetRef=useRef<SVGGElement>(null);
  const guideLabel=useRef<SVGTextElement>(null);
  const playCalloutRef = useRef<HTMLDivElement>(null);
  const badgeRefs = useRef<(HTMLButtonElement | null)[]>([null, null, null, null]);
  const controls = useControls({ enabled: !paused && !error && ready, bindings });
  const readControl = useRef(controls.read);
  readControl.current = controls.read;
  const sampleGamepad = useRef(controls.sampleGamepad);
  sampleGamepad.current = controls.sampleGamepad;
  const benchAction = useRef<{ timeout?: boolean; substituteId?: string }>({});
  const [benchPlayer, setBenchPlayer] = useState('');
  const snapshot = useRef(onSnapshot);
  snapshot.current = onSnapshot;
  const result = useRef(onResult);
  result.current = onResult;
  pausedRef.current = paused;

  useEffect(() => {
    const container = stage.current;
    if (!container) return;
    const resetSelection = (state: GameState) => {
      selected.current = initialSelection(state, side.current, setup.playerLock);
      setSelection(selected.current);
    };
    if (!setup.online) {
      engine.current = createEngine(setup.teams, setup.config, setup.initial);
      latest.current = engine.current.state;
      resetSelection(latest.current);
      setHud(latest.current);
    }
    const graphicsQuality = quality === 'auto'
      ? matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency < 5 ? 'low' : 'high'
      : quality;
    try {
      renderer.current = createRenderer(container, { quality: graphicsQuality, camera });
      if (latest.current) renderer.current.draw(latest.current, selected.current);
    } catch {
      setError('This browser could not start the 3D court. Try enabling hardware acceleration or opening the game in another browser.');
      return;
    }
    container.focus();
    const audio = mute ? undefined : createCourtAudio();
    if (audio) {
      window.addEventListener('keydown', audio.start, { passive: true });
      window.addEventListener('pointerdown', audio.start, { passive: true });
    }

    if (setup.online) {
      const online = setup.online;
      const roomClient = createRoomClient(online.url, {
        onRoom(info) {
          side.current = info.slot;
          setRoom(info);
          setReady(info.ready);
        },
        onState(state, isReady) {
          if (!latest.current || !selected.current) resetSelection(state);
          latest.current = state;
          setReady(isReady);
        },
        onStatus(status) { setConnection(status); },
        onError(message) { setError(message); },
      });
      client.current = roomClient;
      if (online.resume) {
        if (!roomClient.resume()) setError('There is no saved room on this browser.');
      } else if (online.code) {
        roomClient.join(online.code);
      } else {
        roomClient.create({ teams: setup.teams, game: setup.config });
      }
    }
    const syncIconPass = (next: boolean) => {
      iconPassRef.current = next;
      if (iconPassActiveRef.current !== next) {
        iconPassActiveRef.current = next;
        setIconPassActive(next);
      }
    };

    let catchRequest = -1;
    let extraPass:{tick:number;aim:Control['move']}|undefined;
    let lastPreview=-100;
    let shootingPlayer:string|undefined;
    const readFor = (state: GameState): { id: string; input: Control } => {
      const {
        switchPlayer, passAim, iconPassToggle, iconSlot, padSlot, callPlay, toggleScreenMode, proStick, rightStick, touchShotReleased, keyboardShotReleased, ...input
      } = readControl.current();
      if (suppressPadShootRef.current) {
        if (!input.shoot) suppressPadShootRef.current = false;
        else input.shoot = false;
      }
      const own = state.players.filter(player => player.side === side.current);
      const owner = own.find(player => player.id === state.ball.ownerId);
      // A long hold that auto-released on the previous frame must not
      // turn into a rebound jump or a second shot on the next possession.
      if(!input.shoot)shootingPlayer=undefined;
      else if(shootingPlayer&&owner?.id!==shootingPlayer)input.shoot=false;
      if(input.shoot&&owner?.id===selected.current)shootingPlayer=owner.id;
      const half = state.config.halfCourt ?? state.config.mode === 'blacktop';
      const moveCourt = renderer.current?.projectMove(input.move) ?? input.move;
      if (lastPossessionRef.current !== state.possession) {
        if (lastPossessionRef.current !== null && !setup.playerLock && state.possession !== side.current && own.length > 0) {
          const onBall = [...own].sort((a, b) =>
            Math.hypot(a.position.x - state.ball.position.x, a.position.z - state.ball.position.z) -
            Math.hypot(b.position.x - state.ball.position.x, b.position.z - state.ball.position.z),
          )[0];
          if (onBall) selected.current = onBall.id;
        }
        lastPossessionRef.current = state.possession;
      }
      // A shot pressed during the last part of a pass belongs to the
      // receiver. Buffer the edge so a quick catch-and-shoot is possible.
      const receivingPass=state.ball.kind==='pass'&&state.possession===side.current&&!setup.playerLock;
      if(receivingPass&&input.shoot)catchRequest=state.tick;
      if(receivingPass&&input.pass)extraPass={tick:state.tick,aim:passAim??input.move};
      if(owner&&extraPass&&state.tick-extraPass.tick<=16&&!input.shoot){
        input.pass=true;
        input.passType='chest';
      }
      if(owner&&!setup.playerLock&&catchRequest>=0&&state.tick-catchRequest<14){
        input.shoot=true;catchRequest=-1;
      }
      if(state.possession!==side.current||state.phase!=='live'||state.ball.kind==='loose'){
        catchRequest=-1;
        extraPass=undefined;
      }
      const looseOrShot = state.ball.ownerId === null;
      const defending = !looseOrShot && state.possession !== side.current && owner?.id !== selected.current;
      const contextSwitch = (defending || (looseOrShot && state.ball.kind!=='pass')) && input.pass && (!input.passType || input.passType === 'chest');
      if (!own.some(player => player.id === selected.current)) selected.current = initialSelection(state, side.current, setup.playerLock);
      if (!setup.playerLock) {
        if (switchPlayer || contextSwitch) {
          autoFollow.current = false;
          const current = own.find(p => p.id === selected.current) ?? own[0];
          const recent = recentSwitchRef.current.untilTick > state.tick ? [recentSwitchRef.current.id] : [];
          const nextId = current ? selectSwitchTarget(current, own, state.ball.position, moveCourt, recent) : undefined;
          if (nextId) {
            recentSwitchRef.current = { id: selected.current, untilTick: state.tick + 45 };
            selected.current = nextId;
          }
        }
        if (owner && (autoFollow.current || state.freeThrow)) selected.current = owner.id;
        if (!owner) autoFollow.current = true;
      }

      if (callPlay) {
        if (state.possession === side.current) {
          const next = PLAYS[(PLAYS.indexOf(offensePlayRef.current) + 1) % PLAYS.length];
          offensePlayRef.current = next;
          input.offensePlay = next;
          setOffensePlay(next);
        } else {
          const next = SCHEMES[(SCHEMES.indexOf(defenseSchemeRef.current) + 1) % SCHEMES.length];
          defenseSchemeRef.current = next;
          input.defenseScheme = next;
          setDefenseScheme(next);
        }
      }
      if (toggleScreenMode) {
        const nextMode: ScreenMode = screenModeRef.current === 'roll' ? 'fade' : 'roll';
        screenModeRef.current = nextMode;
        input.screenMode = nextMode;
        setScreenMode(nextMode);
      }
      if (pendingPlayRef.current.offensePlay) {
        input.offensePlay = pendingPlayRef.current.offensePlay;
        delete pendingPlayRef.current.offensePlay;
      }
      if (pendingPlayRef.current.defenseScheme) {
        input.defenseScheme = pendingPlayRef.current.defenseScheme;
        delete pendingPlayRef.current.defenseScheme;
      }
      if (pendingPlayRef.current.screenMode) {
        input.screenMode = pendingPlayRef.current.screenMode;
        delete pendingPlayRef.current.screenMode;
      }

      if (owner?.id === selected.current) {
        input.handsUp = false;
        if (iconPassToggle) syncIconPass(!iconPassRef.current);
        const mates = own.filter(player => player.id !== owner.id);
        const chosenSlot = pendingIconSlotRef.current ?? iconSlot ?? (iconPassRef.current ? padSlot : undefined);
        pendingIconSlotRef.current = undefined;
        if (iconPassRef.current && chosenSlot !== undefined && mates[chosenSlot]) {
          input.pass = true;
          input.targetId = mates[chosenSlot].id;
          input.passType = input.passType ?? 'chest';
          if (padSlot !== undefined) {
            input.shoot = false;
            input.steal = false;
            input.contest = false;
            if (padSlot === 0) suppressPadShootRef.current = true;
          }
          syncIconPass(false);
        } else if (iconPassRef.current && input.shoot && padSlot === undefined) {
          syncIconPass(false);
        }
        if(padSlot===2&&!input.pass&&!iconPassRef.current)input.callCut=true;
        if(padSlot===1&&!input.pass&&!iconPassRef.current)input.pumpFake=true;
        if (input.screen) {
          input.callScreen = true;
          input.screenMode = screenModeRef.current;
          input.screen = false;
        }
        if (input.intenseD) {
          input.postUp = true;
          input.intenseD = false;
        }
        const atk = half ? 1 : attackSign(side.current);
        if (input.shoot) {
          const rim = { x: atk * COURT.rimX, z: 0 };
          if (input.postUp) {
            input.shotType = moveCourt.x * atk < -0.35 ? 'fadeaway' : 'hook';
          } else {
            const proStickCourt = proStick ? (renderer.current?.projectMove(proStick) ?? proStick) : undefined;
            const shotType = deriveShotType(owner, moveCourt, rim, { sprint: input.sprint, dribble: input.dribble, proStickCourt });
            if (shotType) input.shotType = shotType;
          }
        }
        const bufferedAim=extraPass&&state.tick-extraPass.tick<=16?extraPass.aim:undefined;
        extraPass=undefined;
        const direction=passAim??bufferedAim;
        const aim = direction ? (renderer.current?.projectMove(direction) ?? direction) : moveCourt;
        const neutral=Math.hypot(aim.x,aim.z)<.22;
        const guided=state.playGuide && state.playGuide.kind!=='Pick';
        const keep=neutral&&!guided&&state.tick-lastPreview<12&&mates.some(p=>p.id===passTargetPreviewRef.current);
        const preview = input.targetId ?? (keep?passTargetPreviewRef.current:undefined) ??
          selectPassTarget(owner, own, aim, half ? 1 : attackSign(side.current), state.players)
          ?? smartTarget(state,owner);
        if(preview!==passTargetPreviewRef.current)lastPreview=state.tick;
        passTargetPreviewRef.current = preview;
        if(input.callCut)input.targetId=preview;
        if (input.pass) {
          input.targetId ??= preview;
          syncIconPass(false);
        }
      } else {
        syncIconPass(false);
        pendingIconSlotRef.current = undefined;
        passTargetPreviewRef.current = undefined;
        if (looseOrShot) {
          if (input.shoot) {
            input.contest = !receivingPass;
            input.shoot = false;
          }
          if (input.intenseD) {
            input.screen = true;
            input.intenseD = false;
          }
          if (input.pass) {
            input.pass = false;
            delete input.passType;
          }
        } else {
          if (state.possession === side.current && input.pass) {
            input.callPass = true;
          }
          if (defending) {
            if (rightStick && Math.hypot(rightStick.x, rightStick.z) >= 0.45) {
              input.handsUp = true;
            }
            if (input.dribble) {
              input.steal = true;
              input.dribble = false;
            }
            if (input.pass) {
              if (input.passType === 'bounce') input.steal = true;
              else if (input.passType === 'lob') input.handsUp = true;
              input.pass = false;
              delete input.passType;
            }
            if (input.shoot) {
              input.contest = true;
              input.shoot = false;
            }
            if (state.ball.kind === 'held' && input.screen) {
              input.intenseD = true;
              input.screen = false;
            }
          }
        }
      }

      if (input.dribbleDir) {
        input.dribbleDir = renderer.current?.projectMove(input.dribbleDir) ?? input.dribbleDir;
      }
      input.move = moveCourt;
      Object.assign(input, benchAction.current);
      benchAction.current = {};
      return { id: selected.current, input };
    };
    let frame = 0;
    let last = performance.now();
    let lastHud = 0;
    let lastSave = 0;
    let measuredFrames = 0;
    let slowFrames = 0;
    let qualityAdjusted = false;
    let heldFrame = false;
    const resetFrame=()=>{heldFrame=false};
    const onVisibility=()=>{last=performance.now();resetFrame();if(document.hidden)audio?.hush()};
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('resize',resetFrame);
    let residual = 0;
    const tickMs = 1000 / TICK_RATE;
    const loop = (now: number) => {
      if (watching.current || document.hidden) {
        heldFrame=!watching.current;
        last=now; frame=requestAnimationFrame(loop);return;
      }

      const frozen=pausedRef.current || latest.current?.phase==='final';
      if(frozen&&heldFrame){last=now;frame=requestAnimationFrame(loop);return}
      heldFrame=frozen;
      if (!pausedRef.current) sampleGamepad.current();
      if (!document.hidden && quality === 'auto' && graphicsQuality === 'high' && !qualityAdjusted) {
        const frameMs = now - last;
        if (frameMs > 0 && frameMs < 150) {
          measuredFrames++;
          if (frameMs > 25) slowFrames++;
        }
        if (measuredFrames === 90) {
          if (slowFrames > 27) renderer.current?.setQuality('low');
          qualityAdjusted = true;
        }
      }
      const local = engine.current;
      let state = latest.current;
      if (local && !pausedRef.current && local.state.phase !== 'final') {
        residual += Math.min(100, now - last);
        while (residual >= tickMs) {
          prevFrameRef.current = captureFrame(local.state);
          const { id, input } = readFor(local.state);
          state = local.step({ [id]: input });
          record(film.current,state);
          if(state.config.mode!=='practice')reel.capture(film.current,state);
          residual -= tickMs;
          if (state.phase === 'final') break;
        }
        latest.current = state;
        if (state && snapshot.current && now - lastSave > 1800) {
          snapshot.current(state);
          lastSave = now;
        }
      } else if (setup.online && state && now - last >= 0) {
        residual += Math.min(100, now - last);
        if (residual >= 33) {
          const { id, input } = readFor(state);
          client.current?.input(id, cleanMultiplayerInput(input));
          residual %= 33;
        }
      }
      last = now;
      if (state) {
        const alpha = local && !pausedRef.current && state.phase === 'live' ? Math.max(0, Math.min(1, residual / tickMs)) : 1;
        const renderState = local ? interpolateState(prevFrameRef.current, state, alpha) : state;
        const hints = passTargetPreviewRef.current ? { passTargetId: passTargetPreviewRef.current } : undefined;
        renderer.current?.draw(renderState, selected.current, hints);

        // Update 60/120Hz projected court overlays directly without React re-renders
        const r = renderer.current;
        const activePlayer = renderState.players.find(p => p.id === selected.current);
        const curCharge = renderState.charge[selected.current] ?? 0;
        const receiving=renderState.players.find(p=>p.id===passTargetPreviewRef.current && p!==activePlayer);
        const opposing=renderState.players.find(p=>p.id===renderState.ball.ownerId&&p.side!==side.current);
        const matchup=matchupRef.current;
        const assignment=activePlayer?.action?.assignment;
        const mark=assignment && renderState.players.find(p=>p.id===assignment);
        if(matchup){
          matchup.hidden=true;
          if(r&&activePlayer&&mark&&activePlayer.side!==renderState.possession&&renderState.phase==='live'&&!pausedRef.current){
            const from=r.projectPoint(activePlayer.position.x,0,activePlayer.position.z);
            const to=r.projectPoint(mark.position.x,0,mark.position.z);
            const theta=Math.atan2(to.y-from.y,to.x-from.x);
            if(from.visible&&to.visible&&Math.hypot(to.x-from.x,to.y-from.y)>35){
              matchup.hidden=false;
              matchup.style.transform='translate('+from.x+'px,'+from.y+'px) rotate('+theta+'rad) translateX(27px)';
            }
          }
        }
        const tags=[activePlayer,receiving??(mark||opposing)];
        tags.forEach((p,i)=>{
          const el=nameTags.current[i];if(!el)return;
          el.hidden=true;
          if(!r||!p||pausedRef.current||iconPassRef.current||renderState.phase==='final')return;
          const pt=r.projectPoint(p.position.x,0,p.position.z);
          if(!pt.visible||pt.x<16||pt.x>container.clientWidth-16||pt.y>container.clientHeight-(container.clientWidth>1140?79:34)||pt.y<0)return;
          if(i===1&&activePlayer){
            const own=r.projectPoint(activePlayer.position.x,0,activePlayer.position.z);
            if(Math.abs(pt.x-own.x)<115&&Math.abs(pt.y-own.y)<38)return;
          }
          el.hidden=false;
          el.dataset.role=i===0?'user':receiving?'pass':'opponent';
          el.textContent=p.profile.name.split(' ').slice(1).join(' ')||p.profile.name;
          el.style.transform='translate('+Math.min(container.clientWidth-50,Math.max(50,pt.x))+'px,'+(pt.y+15)+'px) translateX(-50%)';
        });
        const meterEl = meterRef.current;
        const meterFillEl = meterFillRef.current;
        // Position interpolation leaves the release cue one tick behind.
        const meter = state.shotMeter?.playerId === selected.current ? state.shotMeter : undefined;
        const progress = meter?.progress ?? curCharge;
        if (meterEl && meterFillEl && r && activePlayer && progress > 0 && !pausedRef.current) {
          const pt = r.projectPoint(activePlayer.position.x, 1.02, activePlayer.position.z);
          if (pt.visible) {
            const maxC = meter?.maxCharge ?? 1.2;
            const ideal = meter?.ideal ?? IDEAL_RELEASE;
            const gw = meter?.greenWindow ?? 0.068;
            meterEl.hidden = false;
            meterEl.style.transform = 'translate('+(pt.x+(pt.x>container.clientWidth-82?-54:54))+'px,'+pt.y+'px) translate(-50%,-50%) rotate(-90deg)';
            const pct = Math.min(100, (progress / maxC) * 100);
            meterFillEl.style.width = `${pct.toFixed(1)}%`;
            const idealPct = (ideal / maxC) * 100;
            const widthPct = ((gw * 2) / maxC) * 100;
            if (meterGreenRef.current) {
              meterGreenRef.current.style.left = `${(idealPct - widthPct / 2).toFixed(2)}%`;
              meterGreenRef.current.style.width = `${widthPct.toFixed(2)}%`;
            }
            if (meterNotchRef.current) {
              meterNotchRef.current.style.left = `${idealPct.toFixed(2)}%`;
            }
            meterEl.dataset.zone = Math.abs(progress - ideal) <= gw ? 'green' : progress > ideal + gw ? 'late' : 'early';
          } else {
            meterEl.hidden = true;
          }
        } else if (meterEl) {
          meterEl.hidden = true;
        }

        const guide=renderState.playGuide, layer=guideRef.current;
        if(layer&&r&&routeRef.current&&targetRef.current&&guideLabel.current){
          const actor=guide&&guide.side===side.current&&renderState.players.find(p=>p.id===guide.id);
          layer.style.display='none';
          if(actor&&guide&&!pausedRef.current&&!iconPassRef.current){
            const from=r.projectPoint(actor.position.x,.04,actor.position.z);
            const to=r.projectPoint(guide.to.x,.04,guide.to.z);
            if(from.visible&&to.visible){
              const len=Math.hypot(to.x-from.x,to.y-from.y);
              routeRef.current.setAttribute('d',len>36?'M '+from.x+' '+from.y+' L '+to.x+' '+to.y:'');
              targetRef.current.setAttribute('transform','translate('+to.x+','+to.y+')');
              layer.dataset.set=String(guide.set&&guide.kind==='Pick');
              guideLabel.current.textContent=guide.kind==='Pick'&&guide.set?'SET':guide.kind.toUpperCase();
              guideLabel.current.setAttribute('y',len<42?'37':'22');
              layer.style.display='block';
            }
          }
        }

        const playCalloutEl = playCalloutRef.current;
        const callout = renderState.callout;
        if (playCalloutEl && r && callout && renderState.tick - callout.tick >= 0 && renderState.tick - callout.tick < 72 && !pausedRef.current) {
          const actor = callout.playerId ? renderState.players.find(p => p.id === callout.playerId) : undefined;
          const pt = actor ? r.projectPoint(actor.position.x, 2.72, actor.position.z) : null;
          playCalloutEl.hidden = false;
          playCalloutEl.dataset.tone = callout.tone;
          playCalloutEl.textContent = callout.text;
          if (pt && pt.visible) {
            const margin=playCalloutEl.offsetWidth*.5+8;
            const x=Math.max(margin,Math.min(container.clientWidth-margin,pt.x));
            playCalloutEl.style.transform='translate('+x+'px,'+Math.max(93,pt.y)+'px) translate(-50%, -100%)';
          } else {
            playCalloutEl.style.transform = `translate(${(container.clientWidth * 0.5).toFixed(1)}px, ${(container.clientHeight * 0.24).toFixed(1)}px) translate(-50%, -100%)`;
          }
        } else if (playCalloutEl) {
          playCalloutEl.hidden = true;
        }

        const ownOwner = renderState.ball.ownerId === selected.current && renderState.possession === side.current;
        const mates = ownOwner ? renderState.players.filter(p => p.side === side.current && p.id !== selected.current) : [];
        for (let i = 0; i < 4; i++) {
          const el = badgeRefs.current[i];
          if (!el) continue;
          const mate = mates[i];
          if (iconPassRef.current && mate && r && !pausedRef.current) {
            const pt = r.projectPoint(mate.position.x, 2.38, mate.position.z);
            if (pt.visible) {
              el.hidden = false;
              el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px) translate(-50%, -100%)`;
              const badgeText = `${i + 1} ${mate.profile.position}`;
              if (el.textContent !== badgeText) el.textContent = badgeText;
            } else {
              el.hidden = true;
            }
          } else {
            el.hidden = true;
          }
        }

        if (!pausedRef.current) audio?.update(state, selected.current);
        if(frozen)audio?.hush();
        if (now - lastHud >= (state.shotMeter?32:70) || (state.phase === 'final' && !delivered.current)) {
          setHud({ ...state, ball: { ...state.ball }, charge: { ...state.charge }, score: [...state.score] });
          setSelection(selected.current);
          lastHud = now;
        }
        if (state.phase === 'final' && !delivered.current) {
          delivered.current = true;
          snapshot.current?.(state);
          result.current?.(state);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('resize',resetFrame);
      cancelAnimationFrame(frame);
      if (audio) {
        window.removeEventListener('keydown', audio.start);
        window.removeEventListener('pointerdown', audio.start);
        audio.dispose();
      }
      client.current?.close(false);
      client.current = null;
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [setup, quality, camera, mute]);

  useEffect(() => renderer.current?.setCamera(cameraMode), [cameraMode]);
  useEffect(() => {
    if (setup.online) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (watching.current) setReplay(false);
      else if (hud?.phase !== 'final') { setPaused(value=>!value); setShowStats(false); }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [setup.online, hud?.phase]);
  const localPlayer = hud?.players.find(player => player.id === selection);
  const bench = hud?.teams[side.current].roster.filter(player => !hud.players.some(active => active.id === player.id)) ?? [];
  const event = hud?.events.at(-1);
  const practice = hud?.config.mode==='practice';
  const park = hud?.config.mode==='blacktop';
  const replayButton = !setup.online && film.current.length>1 && <button className="button" onClick={()=>setReplay(true)}>Instant replay{reel.clips.length>0&&<small className="clip-count">{reel.clips.length} highlight{reel.clips.length!==1?'s':''}</small>}</button>;
  const practiceStats=practice && hud ? summarizeGame(hud).players.find(p=>p.id===selection) : undefined;
  const finish = hud?.phase === 'final';
  const touchContext: TouchContext = practice?'gym':hud?.ball.kind==='pass'&&hud.possession===side.current&&!setup.playerLock?'catch':hud?.freeThrow
    ? 'freeThrow'
    : hud?.ball.kind === 'loose' || hud?.ball.kind === 'shot'
      ? 'loose'
      : hud?.possession === side.current
        ? (hud?.ball.ownerId === selection ? 'offense' : 'offball')
        : 'defense';
  const feedback=hud?.shotFeedback;
  const ownFeedback=feedback&&hud&&hud.tick-feedback.tick<128&&hud.players.some(p=>p.id===feedback.playerId&&p.side===side.current);
  const lastScore = hud?.events.findLast(value => value.type === 'score');
  const scoreFlash = lastScore && hud && hud.tick - lastScore.tick < TICK_RATE;
  const charge = hud?.charge[selection] ?? 0;
  const keys = useMemo(() => mergeBindings(bindings), [bindings]);
  const keyboardHints = useMemo(() => formatKeyboardHints(keys), [keys]);
  const cycleTactical = () => {
    if (hud?.possession === side.current) {
      const next = PLAYS[(PLAYS.indexOf(offensePlayRef.current) + 1) % PLAYS.length];
      offensePlayRef.current = next;
      pendingPlayRef.current.offensePlay = next;
      setOffensePlay(next);
    } else {
      const next = SCHEMES[(SCHEMES.indexOf(defenseSchemeRef.current) + 1) % SCHEMES.length];
      defenseSchemeRef.current = next;
      pendingPlayRef.current.defenseScheme = next;
      setDefenseScheme(next);
    }
    stage.current?.focus();
  };
  const toggleScreenMode = () => {
    const next: ScreenMode = screenModeRef.current === 'roll' ? 'fade' : 'roll';
    screenModeRef.current = next;
    pendingPlayRef.current.screenMode = next;
    setScreenMode(next);
    stage.current?.focus();
  };
  const copy = async () => {
    if (!room) return;
    const invite = new URL(window.location.href);
    invite.searchParams.set('room', room.code);
    try { await navigator.clipboard.writeText(invite.href); setCopied(true); }
    catch { setError('Could not copy the link. Share room code ' + room.code + '.'); }
  };
  const returnToMenu = () => {
    if (latest.current) snapshot.current?.(latest.current);
    onExit();
  };

  const renderFouls = (count: number | undefined, regulation: boolean) => {
    if (!regulation || count === undefined) return null;
    return <span className={'team-fouls' + (count >= 5 ? ' bonus' : '')}>{count >= 5 ? 'BONUS' : `F:${count}`}</span>;
  };

  const tactics = hud && !practice && !paused && !finish && !error ? <>
    {hud.possession === side.current && (
      <button type="button" className="screen-mode-pill" onClick={toggleScreenMode} title={`Tap or press ${formatKeys(keys.toggleScreenMode)} to change the screen`}>
        <span>PICK</span>
        <strong>{screenMode === 'roll' ? 'ROLL' : 'FADE'}</strong>
      </button>
    )}
    <button type="button" className="tactical-pill" onClick={cycleTactical} title={`Tap or press ${formatKeys(keys.callPlay)} to change tactics`}>
      <span>{hud.possession === side.current ? 'OFFENSE' : 'DEFENSE'}</span>
      <strong>{hud.possession === side.current ? PLAY_LABELS[offensePlay] : SCHEME_LABELS[defenseScheme]}</strong>
    </button>
  </> : null;
  return <main className="match" data-replay={replay || undefined}>
    <div
      className="court-stage"
      tabIndex={-1}
      ref={stage}
      aria-label="Interactive 3D basketball court"
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        const state = latest.current;
        if (!state || paused || finish || !ready || error) return;
        const own = state.players.filter(p => p.side === side.current);
        const pickedId = renderer.current?.pickPlayer(event.clientX, event.clientY);
        const picked = own.find(p => p.id === pickedId);
        const hasBall = state.ball.ownerId === selected.current;
        if (event.pointerType !== 'mouse') {
          if (!picked) return;
          if (hasBall && picked.id !== selected.current) controls.touch.pass(undefined, picked.id);
          else if (!setup.playerLock) {
            selected.current = picked.id;
            autoFollow.current = false;
            setSelection(picked.id);
          }
          return;
        }
        if (event.button !== 0 && event.button !== 2) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        if (event.button === 2) {
          if (state.possession !== side.current || state.ball.kind === 'loose' || state.ball.kind === 'shot') {
            if (!setup.playerLock && picked) {
              selected.current = picked.id;
              autoFollow.current = false;
              setSelection(picked.id);
            } else controls.touch.press(event.pointerId, 'switchPlayer');
          } else {
            const player = own.find(p => p.id === selected.current);
            const origin = player && renderer.current?.projectPoint(player.position.x, 1.0, player.position.z);
            const bounds = event.currentTarget.getBoundingClientRect();
            const dx = event.clientX - bounds.left - (origin?.x ?? 0);
            const dy = event.clientY - bounds.top - (origin?.y ?? 0);
            const distance = Math.hypot(dx, dy);
            const aim = origin?.visible && distance > 24 ? { x: dx / distance, z: dy / distance } : undefined;
            controls.touch.pass(aim, picked?.id === selected.current ? undefined : picked?.id);
          }
        } else {
          const shooting = hasBall || state.freeThrow?.shooterId === selected.current ||
            (!setup.playerLock&&state.ball.kind==='pass'&&state.possession===side.current);
          if (!shooting && state.possession === side.current && state.ball.ownerId) controls.touch.pass();
          else controls.touch.press(event.pointerId, shooting ? 'shoot' : 'contest');
        }
      }}
      onPointerUp={event => { if (event.pointerType === 'mouse') controls.touch.release(event.pointerId); }}
      onPointerCancel={event => controls.touch.cancel(event.pointerId)}
      onLostPointerCapture={event => controls.touch.cancel(event.pointerId)}
    />
    <div className="court-overlays">
      {[0,1].map(i=><div key={i} hidden className="court-name" ref={el=>{nameTags.current[i]=el}}/>)}
      <div className="overhead-meter" aria-hidden="true" ref={meterRef} hidden>
        <span className="overhead-meter__green" ref={meterGreenRef} />
        <div className="overhead-meter__fill" ref={meterFillRef} />
        <i className="overhead-meter__notch" ref={meterNotchRef} style={{ left: `${(IDEAL_RELEASE / 1.2) * 100}%` }} />
      </div>
      <div className="match-arrow" ref={matchupRef} hidden aria-hidden="true" />
      <svg ref={guideRef} aria-hidden="true" className="play-route" width="100%" height="100%">
        <path ref={routeRef} />
        <g ref={targetRef}>
          <ellipse rx="16" ry="7"/>
          <text ref={guideLabel} textAnchor="middle" />
        </g>
      </svg>
      {ownFeedback&&!paused&&!finish&&<div className="release-strip" key={feedback.tick} data-grade={feedback.green?'green':feedback.timing.startsWith('Slightly')||feedback.assisted?'close':'miss'}>
        <div><small>{feedback.rhythm?'In rhythm':feedback.style}</small><strong>{feedback.distance!=null?Math.round(feedback.distance*3.281)+' FT':feedback.style}</strong></div>
        <div><small>{feedback.assisted?'Assisted':feedback.green?'Release':feedback.releaseMs!=null?Math.abs(feedback.releaseMs)+' ms':'Release'}</small><strong>{feedback.green?'Perfect':feedback.assisted?'Tap':feedback.timing}</strong></div>
        <div><small>Coverage</small><strong>{feedback.contestPct?feedback.contestPct+'% · ':''}{feedback.contest}</strong></div>
      </div>}
      <div className="play-callout" aria-hidden="true" ref={playCalloutRef} hidden />
      {[0, 1, 2, 3].map(slot => (
        <button
          key={slot}
          type="button"
          className="icon-badge"
          aria-label={`Pass to teammate ${slot + 1}`}
          ref={el => { badgeRefs.current[slot] = el; }}
          hidden
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            pendingIconSlotRef.current = slot as 0 | 1 | 2 | 3;
            stage.current?.focus();
          }}
        >
          {slot + 1}
        </button>
      ))}
    </div>
    <div className="match-top">
      <div className="match-tools">
        <button className="icon-button" aria-label="Exit game" onClick={returnToMenu}>←</button>
        <button className="icon-button desktop-only" aria-label="Controls" onClick={() => setShowControls(value => !value)}>?</button>
      </div>
      {hud && <div className={'scoreboard' + (scoreFlash ? ' scoring' : '')} aria-label="Scoreboard">
        {practice ? <div className="practice-line">Practice <strong>{practiceStats?.makes??0} / {practiceStats?.attempts??0}</strong> FG</div> : <>
          {([0,1] as const).map(i=><div className="score-team" key={i} data-possession={hud.possession===i} style={{'--club':hud.teams[i].color} as React.CSSProperties}>
            <span>{hud.teams[i].abbreviation}</span>
            {renderFouls(hud.teamFouls?.[i],!park)}
            <strong>{hud.score[i]}</strong>
          </div>)}
          <div className="score-clock">
            <span>{park?'TO '+(hud.config.targetScore??11):hud.period>(hud.config.periods??4)?'OT'+(hud.period-(hud.config.periods??4)):'Q'+hud.period}</span>
            {!park&&<strong>{hud.clock<10?hud.clock.toFixed(1):time(hud.clock)}</strong>}
            <b data-urgent={hud.shotClock<5}>{hud.shotClock<5?hud.shotClock.toFixed(1):Math.ceil(hud.shotClock)}</b>
          </div>
        </>}
      </div>}
      <div className="match-tools right">
        <label className="match-camera"><svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="2" y="5" width="13" height="14" rx="3"/><path d="m15 10 6-4v12l-6-4"/></svg><select aria-label="Camera" value={cameraMode} onChange={event => { setCameraMode(event.target.value as Camera); setTimeout(() => stage.current?.focus(), 0); }}>
          <option value="broadcast">Broadcast</option><option value="2k">2K</option><option value="baseline">Baseline</option><option value="courtside">Courtside</option><option value="player">Player lock</option><option value="cinematic">Cinematic</option>
        </select></label>
        {!setup.online && <button className="icon-button" aria-label="Pause game" onClick={() => setPaused(true)}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 2h3v12H3zm7 0h3v12h-3z"/></svg></button>}
      </div>
    </div>

    {hud?.freeThrow&&<div className="line-note">Free throw {hud.freeThrow.total-hud.freeThrow.remaining+1} of {hud.freeThrow.total}</div>}
    {localPlayer && <div className="player-hud"><div className="hud-name"><i style={{ background: hud?.teams[localPlayer.side].color }} /> <strong>{localPlayer.profile.name}</strong> <small>#{localPlayer.profile.number}</small></div>
      <div className="meter stamina" aria-label="Stamina" data-low-stamina={localPlayer.stamina < 30 || undefined}><i style={{ width: localPlayer.stamina + '%' }} /></div>
      {hud && (hud.ball.ownerId === localPlayer.id ? <div className="hud-status">
        <div className="adrenaline-pips" aria-label="Adrenaline boosts">
          {[0, 1, 2].map(idx => (
            <i key={idx} className={'adrenaline-pip' + ((localPlayer.action?.adrenaline ?? 3) > idx ? ' active' : '')} />
          ))}
        </div>
        {localPlayer.action?.ballState === 'dead' && <span className="ball-chip dead">PICKUP</span>}
        {(localPlayer.action?.hotStreak ?? 0) >= 2 && <span className="ball-chip hot">HOT {localPlayer.action?.hotStreak}x</span>}
      </div> : (localPlayer.action?.intenseD || localPlayer.action?.handsUp || localPlayer.action?.boxOut) ? <div className="hud-status">
        {localPlayer.action?.intenseD && <span className="ball-chip defense">TIGHT D</span>}
        {localPlayer.action?.handsUp && <span className="ball-chip defense">HANDS UP</span>}
        {localPlayer.action?.boxOut && <span className="ball-chip defense">BOX OUT</span>}
      </div> : null)}
      {event && hud && hud.tick-event.tick<105 && event.type !== 'pass' && <p>{event.detail ?? ({ score: 'Basket', miss: 'Missed shot', rebound: 'Rebound', steal: 'Steal', block: 'Block', shot: 'Shot attempt', foul: 'Foul', turnover: 'Turnover', period: 'Period ended', assist: 'Assist', timeout: 'Timeout', substitution: 'Substitution' } as Record<string, string>)[event.type]}</p>}
    </div>}
    {tactics && <div className="tactical-group">{tactics}</div>}
    {hud && !paused && !finish && !error && (
      <div className="context-bar desktop-only" aria-label="Active controls">
        <span><kbd>{[keys.up,keys.left,keys.down,keys.right].map(k=>formatKeys([k[0]])).join('')}</kbd> Move</span>
        <span><kbd>{formatKeys(keys.sprint)}</kbd> Sprint</span>
        {touchContext !== 'offball' && <span><kbd>{formatKeys(keys.shoot)}</kbd> {touchContext==='loose'?'Rebound':touchContext==='defense'?'Block':'Hold & release'}</span>}
        {touchContext !== 'freeThrow' && !practice && <span><kbd>{formatKeys([keys.pass[0]])}</kbd> {touchContext==='offball'?'Call':touchContext==='catch'?'Swing':touchContext==='offense'?'Pass':'Switch'}</span>}
        {(touchContext==='offense'||touchContext==='gym') && <span><kbd>{formatKeys(keys.dribble)}</kbd> Handles</span>}
        {touchContext==='offense' && !practice && <><span><kbd>{formatKeys(keys.screen)}</kbd> {hud.playGuide?.kind==='Pick'?'Slip':'Pick'}</span><span><kbd>{formatKeys(keys.callCut)}</kbd> Cut</span></>}
        {touchContext==='defense' && <><span><kbd>{formatKeys(keys.intenseD)}</kbd> Guard</span><span><kbd>{formatKeys(keys.steal)}</kbd> Steal</span></>}
      </div>
    )}
    <TouchControls
      touch={controls.touch}
      context={touchContext}
      pickSet={hud?.playGuide?.kind==='Pick'}
      charge={charge}
      shotMeter={hud?.shotMeter?.playerId === selection ? hud.shotMeter : null}
      iconPassActive={iconPassActive}
      playerLocked={!!setup.playerLock}
      tactics={tactics}
      visible={paused || finish || !ready || !!error ? false : undefined}
    />
    {showControls && <div className="control-help"><div className="panel-head"><h3>Controls</h3><button className="icon-button" onClick={() => { setShowControls(false); stage.current?.focus(); }}>×</button></div>
      <div className="help-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={helpTab === 'keyboard'} className={helpTab === 'keyboard' ? 'active' : ''} onClick={() => setHelpTab('keyboard')}>Keyboard</button>
        <button type="button" role="tab" aria-selected={helpTab === 'gamepad'} className={helpTab === 'gamepad' ? 'active' : ''} onClick={() => setHelpTab('gamepad')}>Gamepad</button>
      </div>
      {(helpTab === 'keyboard' ? keyboardHints : GAMEPAD_HINTS).map(([label, key]) => <div key={label}><span>{label}</span><kbd>{key}</kbd></div>)}
    </div>}
    {setup.online && !error && (!ready || connection === 'reconnecting') && <Overlay>
      <p className="eyebrow">PRIVATE MATCH</p>
      <h2>{connection === 'reconnecting' ? 'Reconnecting' : room ? 'Waiting for a friend' : 'Connecting to the court'}</h2>
      {room && <><p>Share this room code with a friend. The game starts when both players join.</p><div className="room-code">{room.code}</div>
        <button className="button primary" onClick={copy}>{copied ? 'Link copied' : 'Copy invite link'}</button></>}
      <button className="button" onClick={returnToMenu}>Leave room</button>
    </Overlay>}
    {error && <Overlay><h2>Couldn’t start the match</h2><p>{error}</p><button className="button primary" onClick={returnToMenu}>Back to menu</button></Overlay>}
    {replay && renderer.current && <Replay frames={film.current} clips={reel.clips} renderer={renderer.current} close={()=>setReplay(false)} restore={cameraMode} />}
    {paused && !replay && !finish && !error && <Overlay><p className="eyebrow">GAME PAUSED</p><h2>{practice?'Practice':hud?.teams[0].abbreviation+' '+hud?.score[0]+' – '+hud?.score[1]+' '+hud?.teams[1].abbreviation}</h2>
      <button className="button primary" onClick={() => { setPaused(false); stage.current?.focus(); }}>Resume game</button>
      <button className="button" onClick={returnToMenu}>{onSnapshot ? 'Save and exit' : 'Back to menu'}</button>
      {replayButton}
      <button className="button" onClick={()=>setShowStats(!showStats)}>{showStats?'Hide stats':'Box score & shot chart'}</button>
      {hud&&showStats&&<BoxScore state={hud}/>}
      {!setup.playerLock && bench.length > 0 && <div className="bench-panel">
        {!practice && <button className="button" disabled={hud?.ball.kind!=='held'||!!hud.freeThrow||!!hud.shotMeter} onClick={() => { benchAction.current = { timeout: true }; setPaused(false); stage.current?.focus(); }}>Call timeout</button>}
        <label>Bench player <select value={benchPlayer} onChange={event => setBenchPlayer(event.target.value)}><option value="">Select substitute</option>{bench.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
        <button className="button" disabled={!benchPlayer || hud?.phase!=='live'||hud.ball.kind!=='held'||!!hud.freeThrow||!!hud.shotMeter} onClick={() => { benchAction.current = { substituteId: benchPlayer }; setBenchPlayer(''); setPaused(false); stage.current?.focus(); }}>Substitute {localPlayer?.profile.name ?? 'selected player'}</button>
      </div>}
    </Overlay>}
    {finish && !replay && hud && !error && <Overlay>
      <p className="eyebrow">FINAL SCORE</p>
      <h2>{hud.teams[hud.score[0] > hud.score[1] ? 0 : 1].name} win</h2>
      {replayButton}
      <div className="final-score">{hud.score[0]} <span>–</span> {hud.score[1]}</div>
      <button className="button primary" onClick={() => setShowStats(value => !value)}>{showStats ? 'Close box score' : 'View box score'}</button>
      <button className="button" onClick={returnToMenu}>Back to menu</button>
      {showStats && <BoxScore state={hud} />}
    </Overlay>}
  </main>;
}

function Overlay({ children }: { children: ReactNode }) {
  return <div className="match-overlay"><section className="match-dialog">{children}</section></div>;
}

export function BoxScore({ state }: { state: GameState }) {
  const { players, shots } = summarizeGame(state);
  return <div className="box-score">
    <div className="scroll-table"><table><thead><tr><th>Player</th><th>PTS</th><th>FG</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>eFG%</th><th>TS%</th></tr></thead>
      <tbody>{players.filter(p => p.points || p.attempts || p.rebounds || p.assists || p.steals || p.blocks).map(player => <tr key={player.id}>
        <td>{player.name}</td><td>{player.points}</td><td>{player.makes}/{player.attempts}</td><td>{player.rebounds}</td><td>{player.assists}</td><td>{player.steals}</td><td>{player.blocks}</td><td>{player.effectiveFieldGoal === null ? '—' : Math.round(100 * player.effectiveFieldGoal) + '%'}</td><td>{player.trueShooting === null ? '—' : Math.round(100 * player.trueShooting) + '%'}</td>
      </tr>)}</tbody></table></div>
    {shots.length > 0 && <div className="shot-chart" aria-label="Shot chart">
      <svg viewBox="0 0 300 160" role="img" aria-label="Shot locations. Green makes, red misses.">
        <rect x="1" y="1" width="298" height="158" /><path d="M150 1v158 M1 54h60v52H1 M299 54h-60v52h60" /><circle cx="150" cy="80" r="22" />
        {shots.map(({ event, made }, i) => <circle key={i} cx={(event.position!.x / COURT.length + 0.5) * 300} cy={(event.position!.z / COURT.width + 0.5) * 160} r="3.3" className={made ? 'make' : 'miss'}><title>{made ? 'Made' : 'Missed'} · {event.points ?? 2} points</title></circle>)}
      </svg>
      <p><span className="made-label">● Made</span> <span className="miss-label">● Missed</span></p>
    </div>}
  </div>;
}