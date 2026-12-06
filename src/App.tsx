/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALLEY_COVER_NODES,
  GamePhase,
  MAGAZINE_SIZE,
  MAX_VEST_ARMOR,
  MissionStatsSnapshot,
  TOTAL_ALLEY_LENGTH_M,
} from './game/rules';
import {
  EscortViewport,
  EscortViewportActions,
  LiveHudState,
} from './components/EscortViewport';
import { TacticalHud } from './components/TacticalHud';
import { soundEngine } from './game/audio';

const INITIAL_HUD_STATE: LiveHudState = {
  distanceRemaining: TOTAL_ALLEY_LENGTH_M,
  progressMeters: 0,
  missionTimeSec: 0,
  vipCommand: 'MOVE',
  vipInCover: false,
  coverLabel: ALLEY_COVER_NODES[0].label,
  ammo: MAGAZINE_SIZE,
  maxAmmo: MAGAZINE_SIZE,
  isReloading: false,
  reloadProgress: 0,
  vestArmor: MAX_VEST_ARMOR,
  maxVestArmor: MAX_VEST_ARMOR,
  focusMeter: 1,
  isFocusActive: false,
  activeLaserCount: 0,
  maxLaserUrgency: 0,
  isBodyBlockingLaser: false,
  aimAssistLocked: false,
  alertBanner: 'ESCORT VIP DOWN THE ALLEY TO EXTRACTION SUV (260M)',
  civilianWarning: '',
  threatsNeutralized: 0,
  bodyBlocks: 0,
  pointerLocked: false,
  isExtractionCinematic: false,
  extractionDialogue: '',
};

export default function App() {
  const [phase, setPhase] = useState<GamePhase>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        document.body.dataset.state = 'playing';
        return 'playing';
      }
    }
    return 'title';
  });

  const [hud, setHud] = useState<LiveHudState>(INITIAL_HUD_STATE);
  const [endSnapshot, setEndSnapshot] = useState<MissionStatsSnapshot | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth <= 820
    );
  });

  const actionsRef = useRef<EscortViewportActions | null>(null);

  // Sync fullscreen state when entering/exiting fullscreen
  useEffect(() => {
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  // Keep document.body.dataset.state strictly synced with phase
  useEffect(() => {
    document.body.dataset.state = phase;
    if (phase === 'playing') {
      soundEngine.startAmbientRainAndCityHum();
    } else if (phase === 'paused' || phase === 'title') {
      soundEngine.stopAmbient();
    }
  }, [phase]);

  // Global [M] mute shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        setIsMuted((prev) => {
          const next = !prev;
          soundEngine.setMuted(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element;
        webkitExitFullscreen?: () => Promise<void>;
      };
      const elem = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };

      if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
        if (elem.requestFullscreen) {
          await elem.requestFullscreen();
        } else if (elem.webkitRequestFullscreen) {
          await elem.webkitRequestFullscreen();
        }
        // Attempt landscape lock on mobile browsers when entering fullscreen
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          orientation.lock('landscape').catch(() => {});
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      }
    } catch {
      // Ignore fullscreen permissions rejection in embedded iframes
    }
  }, []);

  const handleStartMission = useCallback(() => {
    document.body.dataset.state = 'playing';
    setEndSnapshot(null);
    setHud(INITIAL_HUD_STATE);
    setPhase('playing');
    actionsRef.current?.resetMission();
    soundEngine.startAmbientRainAndCityHum();
  }, []);

  const handleResumeMission = useCallback(() => {
    document.body.dataset.state = 'playing';
    setPhase('playing');
    soundEngine.startAmbientRainAndCityHum();
  }, []);

  const handlePauseMission = useCallback(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    document.body.dataset.state = 'paused';
    setPhase('paused');
  }, []);

  const handleRestartMission = useCallback(() => {
    document.body.dataset.state = 'playing';
    setEndSnapshot(null);
    setHud(INITIAL_HUD_STATE);
    setPhase('playing');
    actionsRef.current?.resetMission();
    soundEngine.startAmbientRainAndCityHum();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    document.body.dataset.state = 'title';
    setEndSnapshot(null);
    setHud(INITIAL_HUD_STATE);
    setPhase('title');
    actionsRef.current?.resetMission();
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleToggleTouchControls = useCallback(() => {
    setShowTouchControls((prev) => !prev);
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#06080d]">
      <EscortViewport
        phase={phase}
        onHudUpdate={setHud}
        onPhaseChange={setPhase}
        onMissionEnd={setEndSnapshot}
        actionsRef={actionsRef}
      />

      <TacticalHud
        phase={phase}
        hud={hud}
        endSnapshot={endSnapshot}
        isMuted={isMuted}
        isFullscreen={isFullscreen}
        showTouchControls={showTouchControls}
        onStartMission={handleStartMission}
        onResumeMission={handleResumeMission}
        onPauseMission={handlePauseMission}
        onRestartMission={handleRestartMission}
        onReturnToTitle={handleReturnToTitle}
        onToggleMute={handleToggleMute}
        onToggleFullscreen={handleToggleFullscreen}
        onToggleTouchControls={handleToggleTouchControls}
        actionsRef={actionsRef}
      />
    </div>
  );
}
