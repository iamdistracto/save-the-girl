import React, { useEffect, useRef, useState } from 'react';
import {
  GamePhase,
  MissionStatsSnapshot,
  formatMissionTimer,
  getZoneForProgress,
} from '../game/rules';
import { EscortViewportActions, LiveHudState } from './EscortViewport';

interface TacticalHudProps {
  phase: GamePhase;
  hud: LiveHudState;
  endSnapshot: MissionStatsSnapshot | null;
  isMuted: boolean;
  isFullscreen: boolean;
  showTouchControls: boolean;
  onStartMission: () => void;
  onResumeMission: () => void;
  onPauseMission: () => void;
  onRestartMission: () => void;
  onReturnToTitle: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onToggleTouchControls: () => void;
  actionsRef: React.MutableRefObject<EscortViewportActions | null>;
}

export const TacticalHud: React.FC<TacticalHudProps> = ({
  phase,
  hud,
  endSnapshot,
  isMuted,
  isFullscreen,
  showTouchControls,
  onStartMission,
  onResumeMission,
  onPauseMission,
  onRestartMission,
  onReturnToTitle,
  onToggleMute,
  onToggleFullscreen,
  onToggleTouchControls,
  actionsRef,
}) => {
  const zoneInfo = getZoneForProgress(hud.progressMeters);

  // Independent multi-touch pointer tracking for Left Movement Thumbstick & Right Aim Drag
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickPointerIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<{ x: number; y: number } | null>(null);
  const lookPointerIdRef = useRef<number | null>(null);
  const lookTouchRef = useRef<{ x: number; y: number } | null>(null);

  // Reset active touch pointers whenever phase changes (e.g. gameover / retry / pause)
  useEffect(() => {
    stickPointerIdRef.current = null;
    stickOriginRef.current = null;
    lookPointerIdRef.current = null;
    lookTouchRef.current = null;
    setStickOffset({ x: 0, y: 0 });
    actionsRef.current?.setVirtualMove(0, 0);
  }, [phase, actionsRef]);

  const updateStickFromCoords = (clientX: number, clientY: number) => {
    if (!stickOriginRef.current) return;
    const maxRadius = 42;
    const dx = clientX - stickOriginRef.current.x;
    const dy = clientY - stickOriginRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxRadius, dist);
    const angle = Math.atan2(dy, dx);
    const ox = Math.cos(angle) * clampedDist;
    const oy = Math.sin(angle) * clampedDist;
    setStickOffset({ x: ox, y: oy });
    actionsRef.current?.setVirtualMove(ox / maxRadius, -oy / maxRadius);
  };

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== null && stickPointerIdRef.current !== e.pointerId) {
      return;
    }
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    stickPointerIdRef.current = e.pointerId;
    stickOriginRef.current = { x: cx, y: cy };
    updateStickFromCoords(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId || !stickOriginRef.current) return;
    e.stopPropagation();
    updateStickFromCoords(e.clientX, e.clientY);
  };

  const handleStickPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    stickPointerIdRef.current = null;
    stickOriginRef.current = null;
    setStickOffset({ x: 0, y: 0 });
    actionsRef.current?.setVirtualMove(0, 0);
  };

  const handleLookPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore if this specific pointer is already controlling the left joystick
    if (e.pointerId === stickPointerIdRef.current) return;
    // Allow adopting a new look finger if none is active
    if (lookPointerIdRef.current !== null && lookPointerIdRef.current !== e.pointerId) {
      return;
    }
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    lookPointerIdRef.current = e.pointerId;
    lookTouchRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId || !lookTouchRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - lookTouchRef.current.x;
    const dy = e.clientY - lookTouchRef.current.y;
    lookTouchRef.current = { x: e.clientX, y: e.clientY };
    actionsRef.current?.addLookDelta(dx, dy);
  };

  const handleLookPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    lookPointerIdRef.current = null;
    lookTouchRef.current = null;
  };

  // 1. TITLE SCREEN OVERLAY (Asymmetric Left-Third Negative-Space Composition over Live 3D Alley)
  if (phase === 'title') {
    return (
      <main
        aria-label="Save The Girl Title Screen"
        className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-12 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(6,8,13,0.92) 0%, rgba(6,8,13,0.68) 38%, rgba(6,8,13,0.05) 68%, rgba(6,8,13,0.0) 100%)',
        }}
      >
        <div className="max-w-xl my-auto pointer-events-auto">
          {/* Bespoke Inline SVG Title Emblem & Lockup */}
          <div className="mb-6">
            <svg
              viewBox="0 0 520 148"
              className="w-full max-w-[460px] h-auto overflow-visible"
              role="img"
              aria-label="SAVE THE GIRL — Close Protection Tactical Escort"
            >
              {/* Tactical Reticle Shield Crest */}
              <g transform="translate(4, 12)">
                <polygon
                  points="36,4 68,16 68,54 36,78 4,54 4,16"
                  fill="#0b1220"
                  stroke="#06b6d4"
                  strokeWidth="2.5"
                />
                <polygon
                  points="36,12 58,21 58,49 36,67 14,49 14,21"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1.5"
                />
                <circle cx="36" cy="40" r="14" fill="none" stroke="#ef4444" strokeWidth="2" />
                <line x1="36" y1="20" x2="36" y2="32" stroke="#ef4444" strokeWidth="2" />
                <line x1="36" y1="48" x2="36" y2="60" stroke="#ef4444" strokeWidth="2" />
                <line x1="16" y1="40" x2="28" y2="40" stroke="#ef4444" strokeWidth="2" />
                <line x1="44" y1="40" x2="56" y2="40" stroke="#ef4444" strokeWidth="2" />
                <circle cx="36" cy="40" r="3" fill="#f8fafc" />
              </g>

              {/* Main Display Title Lockup */}
              <text
                x="88"
                y="68"
                fill="#f8fafc"
                fontFamily="'Barlow Condensed', sans-serif"
                fontWeight="700"
                fontSize="68"
                letterSpacing="4"
              >
                SAVE THE GIRL
              </text>

              {/* Structural Divider Rule with Laser Sight Accent */}
              <line x1="88" y1="84" x2="500" y2="84" stroke="#1e293b" strokeWidth="2" />
              <line x1="88" y1="84" x2="210" y2="84" stroke="#ef4444" strokeWidth="3" />

              <text
                x="88"
                y="110"
                fill="#94a3b8"
                fontFamily="'JetBrains Mono', monospace"
                fontWeight="500"
                fontSize="14"
                letterSpacing="2.5"
              >
                260M MIDNIGHT ALLEY ESCORT · 3 ZONES · ZERO TOLERANCE
              </text>
            </svg>
          </div>

          <p className="text-slate-300 text-sm md:text-base leading-relaxed mb-7 max-w-md">
            Escort the VIP in the ivory coat from the backstage club exit through 260 meters of
            neon-lit crossfire to the waiting armored SUV. Spot sniper laser locks early, command
            her to <span className="text-amber-400 font-semibold">HOLD</span> behind cover, or step
            into the laser beam yourself to take the hit on your Kevlar vest.
          </p>

          <div className="flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onStartMission();
              }}
              className="px-7 py-3.5 bg-cyan-500 hover:bg-cyan-400 active:bg-cyan-600 text-slate-950 font-display font-bold text-xl tracking-wider rounded cursor-pointer transition-transform duration-150 whitespace-nowrap shrink-0"
            >
              START SHIFT
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFullscreen();
              }}
              className={`px-4 py-3.5 border font-mono-tabular text-xs tracking-wider rounded cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                isFullscreen
                  ? 'bg-cyan-950/90 border-cyan-500/70 text-cyan-300'
                  : 'bg-[#0f172a] hover:bg-[#1e293b] text-slate-200 border-slate-700'
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                {isFullscreen ? (
                  <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                ) : (
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                )}
              </svg>
              <span>{isFullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleTouchControls();
              }}
              className="px-4 py-3.5 bg-[#0f172a] hover:bg-[#1e293b] text-slate-200 border border-slate-700 font-mono-tabular text-xs tracking-wider rounded cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {showTouchControls ? 'TOUCH HUD: ON' : 'TOUCH HUD: AUTO'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="px-4 py-3.5 bg-[#0f172a] hover:bg-[#1e293b] text-slate-200 border border-slate-700 font-mono-tabular text-xs tracking-wider rounded cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {isMuted ? 'AUDIO: MUTED' : 'AUDIO: ACTIVE'}
            </button>
          </div>
        </div>

        {/* Flat Borderless Control Hint Line in Bottom Safe Margin */}
        <div className="text-xs font-mono-tabular text-slate-400 tracking-wide hud-stroke">
          WASD Move · Mouse Aim &amp; Left Click Fire · E / Right Click Toggle [MOVE / HOLD] · R
          Reload (12 Rds) · Shift Focus Mode (50% Time) · P Pause
        </div>
      </main>
    );
  }

  // 2. PAUSED MODAL CARD
  if (phase === 'paused') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mission Paused"
        className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/75 pointer-events-auto"
      >
        <div className="w-full max-w-md bg-[#0b101b] border border-slate-700/80 rounded p-7 shadow-2xl">
          <div className="text-xs font-mono-tabular text-cyan-400 tracking-widest mb-1">
            TACTICAL OVERWATCH · SHIFT PAUSED
          </div>
          <h2 className="font-display text-3xl font-bold tracking-wider text-white mb-5">
            ESCORT ON STANDBY
          </h2>

          <div className="grid grid-cols-3 gap-3 mb-6 border-y border-slate-800 py-4">
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">SUV DISTANCE</div>
              <div className="font-mono-tabular text-2xl font-bold text-cyan-400">
                {hud.distanceRemaining}m
              </div>
            </div>
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">ELAPSED</div>
              <div className="font-mono-tabular text-2xl font-bold text-slate-100">
                {formatMissionTimer(hud.missionTimeSec)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">NEUTRALIZED</div>
              <div className="font-mono-tabular text-2xl font-bold text-amber-400">
                {hud.threatsNeutralized}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onResumeMission();
              }}
              className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-display font-bold text-lg tracking-wider rounded cursor-pointer whitespace-nowrap"
            >
              RESUME SHIFT
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFullscreen();
              }}
              className="w-full py-2.5 bg-[#151e2e] hover:bg-[#1e293b] text-cyan-300 border border-cyan-500/40 font-display font-semibold text-base tracking-wider rounded cursor-pointer whitespace-nowrap flex items-center justify-center gap-2"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                {isFullscreen ? (
                  <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                ) : (
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                )}
              </svg>
              <span>{isFullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN LANDSCAPE'}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestartMission();
              }}
              className="w-full py-2.5 bg-[#151e2e] hover:bg-[#1e293b] text-slate-200 border border-slate-700 font-display font-semibold text-base tracking-wider rounded cursor-pointer whitespace-nowrap"
            >
              RESTART SHIFT
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onReturnToTitle();
              }}
              className="w-full py-2.5 bg-transparent hover:bg-slate-900 text-slate-400 font-mono-tabular text-xs tracking-wider rounded cursor-pointer whitespace-nowrap"
            >
              RETURN TO BRIEFING
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. GAMEOVER: FAIL SCREEN OR WIN EXTRACTION DEBRIEF CARD
  if (phase === 'gameover' && endSnapshot) {
    const isVictory = endSnapshot.outcome === 'victory';

    if (!isVictory) {
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mission Failed"
          className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#05060a]/95 pointer-events-auto"
        >
          <div className="w-full max-w-lg bg-[#0a0d14] border border-red-900/70 rounded p-8 shadow-2xl">
            <div className="text-xs font-mono-tabular text-red-400 tracking-widest mb-1">
              CRITICAL PROTECTION FAILURE · FLATLINE CONFIRMED
            </div>
            <h2 className="font-display text-4xl font-bold tracking-wider text-red-500 mb-2">
              {endSnapshot.failureReason}
            </h2>
            <p className="text-slate-300 text-sm font-mono-tabular mb-6">
              CAUSE: <span className="text-white font-semibold">{endSnapshot.killerLabel}</span>
            </p>

            <div className="grid grid-cols-3 gap-3 mb-7 border-y border-slate-800/90 py-4">
              <div>
                <div className="text-[11px] font-mono-tabular text-slate-400">DIST TO SUV</div>
                <div className="font-mono-tabular text-2xl font-bold text-red-400">
                  {endSnapshot.failureDistanceRemaining}m
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono-tabular text-slate-400">THREATS CLEARED</div>
                <div className="font-mono-tabular text-2xl font-bold text-slate-100">
                  {endSnapshot.threatsNeutralized}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono-tabular text-slate-400">BODY-BLOCKS</div>
                <div className="font-mono-tabular text-2xl font-bold text-amber-400">
                  {endSnapshot.bodyBlocks}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRestartMission();
                }}
                className="flex-1 py-3.5 bg-red-600 hover:bg-red-500 text-white font-display font-bold text-xl tracking-wider rounded cursor-pointer whitespace-nowrap"
              >
                RETRY SHIFT
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onReturnToTitle();
                }}
                className="px-5 py-3.5 bg-[#131b29] hover:bg-[#1e293b] text-slate-300 border border-slate-700 font-mono-tabular text-xs tracking-wider rounded cursor-pointer whitespace-nowrap"
              >
                BRIEFING
              </button>
            </div>
          </div>
        </div>
      );
    }

    // VICTORY DEBRIEF CARD
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mission Debrief"
        className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#050811]/90 pointer-events-auto"
      >
        <div className="w-full max-w-xl bg-[#0b111e] border border-cyan-500/50 rounded p-8 shadow-2xl">
          <div className="flex items-start justify-between gap-4 mb-6">
            <div>
              <div className="text-xs font-mono-tabular text-cyan-400 tracking-widest mb-1">
                ARMORED SUV EXTRACTION COMPLETE · 0M REMAINING
              </div>
              <h2 className="font-display text-4xl font-bold tracking-wider text-white">
                VIP EXTRACTED SAFELY
              </h2>
            </div>

            <div className="text-right shrink-0 bg-[#111a2e] border border-cyan-500/40 rounded px-4 py-2">
              <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest">
                MISSION RANK
              </div>
              <div className="font-display text-5xl font-bold text-cyan-400 leading-none">
                {endSnapshot.rank}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6 border-y border-slate-800 py-5">
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">COMPLETION TIME</div>
              <div className="font-mono-tabular text-2xl font-bold text-white">
                {formatMissionTimer(endSnapshot.completionTimeSec)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">ACCURACY</div>
              <div className="font-mono-tabular text-2xl font-bold text-cyan-400">
                {endSnapshot.accuracyPercent}%
              </div>
            </div>
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">NEUTRALIZED</div>
              <div className="font-mono-tabular text-2xl font-bold text-slate-100">
                {endSnapshot.threatsNeutralized}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-mono-tabular text-slate-400">BODY-BLOCKS</div>
              <div className="font-mono-tabular text-2xl font-bold text-amber-400">
                {endSnapshot.bodyBlocks}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs font-mono-tabular text-slate-400 mb-7">
            <span>
              CIVILIAN INCIDENTS: <strong className="text-slate-200">{endSnapshot.civilianPenalties}</strong>
            </span>
            <span>·</span>
            <span>
              TACTICAL RATING SCORE: <strong className="text-cyan-400">{endSnapshot.score} PTS</strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestartMission();
              }}
              className="flex-1 py-3.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-display font-bold text-xl tracking-wider rounded cursor-pointer whitespace-nowrap"
            >
              RUN NEXT SHIFT
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onReturnToTitle();
              }}
              className="px-5 py-3.5 bg-[#131b29] hover:bg-[#1e293b] text-slate-300 border border-slate-700 font-mono-tabular text-xs tracking-wider rounded cursor-pointer whitespace-nowrap"
            >
              TITLE SCREEN
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. ACTIVE PLAYING TACTICAL HUD (>= 85% Unobstructed Viewport, Zero Backdrop-Blur)
  const isLowArmor = hud.vestArmor === 1;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Subtle Peripheral Screen Vignette when Vest Armor is at Critical 1/3 or Focus Mode Active */}
      {(isLowArmor || hud.isFocusActive) && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: isLowArmor
              ? 'inset 0 0 90px rgba(239, 68, 68, 0.35)'
              : 'inset 0 0 85px rgba(6, 182, 212, 0.28)',
          }}
        />
      )}

      {/* TOP BAR: Compact Left Telemetry Cluster & Right Square Utility Controls */}
      <div className="flex items-start justify-between p-4 md:p-6">
        {/* TOP-LEFT CLUSTER: Distance to SUV (260m -> 0m), Mission Timer, Zone, & VIP Command Badge */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-5 bg-[#070b14]/88 border border-slate-800/90 rounded px-4 py-2.5 shadow-lg">
            {/* Primary Hero Readout: Distance to SUV */}
            <div>
              <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest">
                DIST TO SUV
              </div>
              <div
                data-testid="hud-distance"
                className="font-mono-tabular text-3xl md:text-4xl font-bold text-cyan-400 leading-none hud-stroke"
              >
                {hud.distanceRemaining}m
              </div>
            </div>

            <div className="h-8 w-px bg-slate-800" />

            {/* Mission Timer */}
            <div>
              <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest">
                MISSION TIMER
              </div>
              <div
                data-testid="hud-timer"
                className="font-mono-tabular text-2xl md:text-3xl font-bold text-slate-100 leading-none hud-stroke"
              >
                {formatMissionTimer(hud.missionTimeSec)}
              </div>
            </div>

            <div className="h-8 w-px bg-slate-800" />

            {/* Interactive VIP Command Status Badge ([MOVE] in Cyan vs [HOLD] in Amber) */}
            <div className="pointer-events-auto">
              <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest mb-0.5">
                VIP COMMAND [E / RMB]
              </div>
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Toggle VIP Command, currently ${hud.vipCommand}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  actionsRef.current?.toggleVipCommand();
                }}
                className={`px-3 py-1 rounded font-mono-tabular text-sm font-bold tracking-wider cursor-pointer transition-colors whitespace-nowrap ${
                  hud.vipCommand === 'MOVE'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/60'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/60'
                }`}
              >
                {hud.vipCommand === 'MOVE' ? '[MOVE] ADVANCING' : `[HOLD] ${hud.vipInCover ? 'IN COVER' : 'TAKING COVER'}`}
              </button>
            </div>
          </div>

          {/* Zone Progress Kicker Line (Clean Unboxed Text with · Separator) */}
          <div className="text-xs font-mono-tabular text-slate-300 hud-stroke px-1">
            <span>{zoneInfo.name}</span>
            <span className="mx-2 text-slate-500">·</span>
            <span className="text-slate-400">
              {hud.vipCommand === 'HOLD' ? `Cover: ${hud.coverLabel}` : zoneInfo.subtitle}
            </span>
          </div>
        </div>

        {/* TOP-RIGHT CLUSTER: Compact Square Utility Icon Buttons (Touch Toggle, Mute [M], Pause [P], Restart) */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle Touch Controls"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTouchControls();
            }}
            className={`w-10 h-10 flex items-center justify-center rounded border cursor-pointer transition-colors ${
              showTouchControls
                ? 'bg-cyan-950/90 border-cyan-500/60 text-cyan-300'
                : 'bg-[#070b14]/88 border-slate-800 text-slate-300 hover:border-slate-600'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="6" width="20" height="12" rx="3" />
              <circle cx="8" cy="12" r="2" />
              <circle cx="16" cy="10" r="1" />
              <circle cx="16" cy="14" r="1" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-10 h-10 flex items-center justify-center rounded bg-[#070b14]/88 border border-slate-800 hover:border-slate-600 text-slate-300 cursor-pointer transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              {isMuted ? (
                <line x1="22" y1="9" x2="16" y2="15" stroke="#ef4444" />
              ) : (
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              )}
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Mission"
            onClick={(e) => {
              e.currentTarget.blur();
              onPauseMission();
            }}
            className="w-10 h-10 flex items-center justify-center rounded bg-[#070b14]/88 border border-slate-800 hover:border-slate-600 text-slate-300 cursor-pointer transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Restart Shift"
            onClick={(e) => {
              e.currentTarget.blur();
              onRestartMission();
            }}
            className="w-10 h-10 flex items-center justify-center rounded bg-[#070b14]/88 border border-slate-800 hover:border-slate-600 text-slate-300 cursor-pointer transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      </div>

      {/* TACTICAL ALERT / LASER LOCK / BODY-BLOCK NOTIFICATION BANNER (Bottom Center, Clear of Top HUD) */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 pointer-events-none">
        {hud.isBodyBlockingLaser && (
          <div className="bg-amber-500/95 text-slate-950 font-mono-tabular font-bold text-xs tracking-wider px-4 py-1.5 rounded shadow-lg whitespace-nowrap">
            SHIELDING VIP — INTERCEPTING SNIPER LASER WITH VEST
          </div>
        )}

        {hud.activeLaserCount > 0 && !hud.isBodyBlockingLaser && (
          <div className="bg-red-600/95 text-white font-mono-tabular font-bold text-xs tracking-wider px-4 py-1.5 rounded shadow-lg whitespace-nowrap">
            WARNING: {hud.activeLaserCount} RED LASER{hud.activeLaserCount > 1 ? 'S' : ''} LOCKED ON
            VIP ({Math.max(0, 1.6 * (1 - hud.maxLaserUrgency)).toFixed(1)}S TO IMPACT)
          </div>
        )}

        {hud.civilianWarning && (
          <div className="bg-amber-600/95 text-white font-mono-tabular font-bold text-xs tracking-wider px-4 py-1.5 rounded shadow-lg whitespace-nowrap">
            {hud.civilianWarning}
          </div>
        )}

        {hud.alertBanner && !hud.civilianWarning && hud.activeLaserCount === 0 && (
          <div className="bg-[#070b14]/92 border border-slate-700 text-cyan-300 font-mono-tabular text-xs tracking-wider px-4 py-1.5 rounded whitespace-nowrap">
            {hud.alertBanner}
          </div>
        )}
      </div>

      {/* CENTER CROSSHAIR & GAZE-ROUTED RELOAD / LASER-LOCK / AIM-ASSIST RETICLE */}
      <div
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center"
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 64" className="w-12 h-12">
          {/* Outer Dark Silhouette for Contrast */}
          <circle
            cx="32"
            cy="32"
            r="16"
            fill="none"
            stroke="#000000"
            strokeWidth="3"
            opacity="0.65"
          />
          {/* Active Reticle Ring */}
          <circle
            cx="32"
            cy="32"
            r="16"
            fill="none"
            stroke={
              hud.isReloading
                ? '#f59e0b'
                : hud.aimAssistLocked
                ? '#34d399'
                : hud.activeLaserCount > 0
                ? '#ef4444'
                : '#22d3ee'
            }
            strokeWidth={hud.aimAssistLocked ? '2.2' : '1.5'}
            strokeDasharray={hud.isReloading ? `${Math.round(hud.reloadProgress * 100)} 100` : undefined}
          />
          {/* Magnetic Aim-Assist Lock Brackets */}
          {hud.aimAssistLocked && (
            <g stroke="#34d399" strokeWidth="1.8" fill="none">
              <path d="M22 25 L22 22 L25 22" />
              <path d="M42 25 L42 22 L39 22" />
              <path d="M22 39 L22 42 L25 42" />
              <path d="M42 39 L42 42 L39 42" />
            </g>
          )}
          <line x1="32" y1="8" x2="32" y2="18" stroke="#f8fafc" strokeWidth="1.5" />
          <line x1="32" y1="46" x2="32" y2="56" stroke="#f8fafc" strokeWidth="1.5" />
          <line x1="8" y1="32" x2="18" y2="32" stroke="#f8fafc" strokeWidth="1.5" />
          <line x1="46" y1="32" x2="56" y2="32" stroke="#f8fafc" strokeWidth="1.5" />
          <circle
            cx="32"
            cy="32"
            r={hud.aimAssistLocked ? '2.6' : '2'}
            fill={hud.aimAssistLocked ? '#34d399' : '#ef4444'}
          />
        </svg>
        {hud.isReloading && (
          <span className="text-[11px] font-mono-tabular font-bold text-amber-400 tracking-widest mt-1 hud-stroke">
            RELOADING...
          </span>
        )}
      </div>

      {/* MOBILE / TOUCH CONTROLS LAYER (Left Virtual Thumbstick, Right Aim Drag Area, Action Buttons) */}
      {showTouchControls && (
        <div className="fixed inset-0 pointer-events-none z-20 touch-none">
          {/* Right-side Touch Drag Area for Camera Aiming (isolated pointerId, touch-none prevents multi-touch cancellation) */}
          <div
            data-testid="touch-look-pad"
            onPointerDown={handleLookPointerDown}
            onPointerMove={handleLookPointerMove}
            onPointerUp={handleLookPointerUp}
            onPointerCancel={handleLookPointerUp}
            className="fixed left-[34%] right-0 top-14 bottom-0 z-10 pointer-events-auto touch-none"
          />

          {/* Left Virtual Thumbstick for WASD Movement (isolated pointerId) */}
          <div
            data-testid="touch-move-stick"
            onPointerDown={handleStickPointerDown}
            onPointerMove={handleStickPointerMove}
            onPointerUp={handleStickPointerUp}
            onPointerCancel={handleStickPointerUp}
            aria-label="Movement Thumbstick"
            className="fixed bottom-8 left-6 z-20 w-28 h-28 rounded-full bg-[#070b14]/80 border-2 border-slate-600 flex items-center justify-center pointer-events-auto touch-none"
          >
            <div
              className="w-11 h-11 rounded-full bg-cyan-400/80 border border-white shadow-md pointer-events-none"
              style={{
                transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
              }}
            />
          </div>

          {/* Dedicated On-Screen Tactical Action Buttons: FIRE, RELOAD, HOLD/MOVE, FOCUS */}
          <div className="fixed bottom-28 right-5 z-20 flex flex-col items-end gap-2.5 pointer-events-auto touch-none">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  actionsRef.current?.toggleFocusMode();
                }}
                className={`px-4 py-3 rounded font-mono-tabular font-bold text-xs tracking-wider border cursor-pointer touch-none ${
                  hud.isFocusActive
                    ? 'bg-cyan-400 text-slate-950 border-white'
                    : 'bg-[#070b14]/90 text-cyan-300 border-cyan-500/60'
                }`}
              >
                FOCUS (50%)
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  actionsRef.current?.toggleVipCommand();
                }}
                className={`px-4 py-3 rounded font-mono-tabular font-bold text-xs tracking-wider border cursor-pointer touch-none ${
                  hud.vipCommand === 'MOVE'
                    ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400'
                    : 'bg-amber-500/25 text-amber-200 border-amber-400'
                }`}
              >
                VIP: {hud.vipCommand}
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  actionsRef.current?.reloadPistol();
                }}
                className="px-4 py-3.5 rounded bg-[#0f172a]/95 text-amber-300 border border-amber-500/60 font-mono-tabular font-bold text-xs tracking-wider cursor-pointer touch-none"
              >
                RELOAD [R]
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  actionsRef.current?.firePistol();
                }}
                className="px-6 py-3.5 rounded bg-red-600 active:bg-red-500 text-white border border-red-400 font-display font-bold text-lg tracking-wider cursor-pointer shadow-lg touch-none"
              >
                FIRE PISTOL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM-RIGHT CLUSTER: Pistol Ammo (12/12), Vest Armor Integrity (3 Pips), & Focus Meter */}
      <div className="fixed bottom-4 right-4 md:bottom-6 md:right-6 flex items-end gap-3 bg-[#070b14]/88 border border-slate-800/90 rounded px-4 py-3 shadow-lg">
        {/* Vest Armor Integrity (3 discrete Kevlar plate sockets) */}
        <div>
          <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest mb-1">
            VEST ARMOR ({hud.vestArmor}/{hud.maxVestArmor})
          </div>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: hud.maxVestArmor }).map((_, idx) => {
              const filled = idx < hud.vestArmor;
              return (
                <svg key={idx} viewBox="0 0 24 24" className="w-6 h-6">
                  <polygon
                    points="12,2 21,6 21,14 12,22 3,14 3,6"
                    fill={filled ? '#06b6d4' : '#0f172a'}
                    stroke={filled ? '#e0f2fe' : '#475569'}
                    strokeWidth="2"
                  />
                  {!filled && (
                    <line x1="7" y1="7" x2="17" y2="17" stroke="#ef4444" strokeWidth="1.8" />
                  )}
                </svg>
              );
            })}
          </div>
        </div>

        <div className="h-9 w-px bg-slate-800" />

        {/* Focus Mode Stamina Meter (2.5s @ 50% time scale) */}
        <div className="w-28">
          <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400 tracking-widest mb-1">
            <span>FOCUS [SHIFT]</span>
            <span className={hud.isFocusActive ? 'text-cyan-300 font-bold' : ''}>
              {Math.round(hud.focusMeter * 100)}%
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-900 border border-slate-700 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-transform duration-75 origin-left ${
                hud.isFocusActive ? 'bg-cyan-300' : 'bg-cyan-500'
              }`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, hud.focusMeter))})` }}
            />
          </div>
        </div>

        <div className="h-9 w-px bg-slate-800" />

        {/* Pistol Ammo Counter (12 / 12) */}
        <div className="text-right">
          <div className="text-[10px] font-mono-tabular text-slate-400 tracking-widest">
            9MM TACTICAL [R]
          </div>
          <div
            data-testid="hud-ammo"
            className={`font-mono-tabular text-2xl md:text-3xl font-bold leading-none ${
              hud.ammo <= 3 ? 'text-amber-400' : 'text-white'
            }`}
          >
            {hud.ammo} <span className="text-sm text-slate-400">/ {hud.maxAmmo}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
