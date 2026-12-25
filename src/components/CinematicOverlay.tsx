import React, { useSyncExternalStore } from 'react';
import { sharedCinematicDirector } from '../game/cinematicDirector';

export interface CinematicOverlayProps {
  onSkip: () => void;
}

/**
 * Pure Hex/rgba() 2.35:1 letterbox cinematic overlay with instant <16ms SKIP button.
 * Returns null when no cinematic is active so zero DOM/GPU cost is incurred in normal gameplay.
 */
export const CinematicOverlay: React.FC<CinematicOverlayProps> = React.memo(({ onSkip }) => {
  const snapshot = useSyncExternalStore(
    sharedCinematicDirector.subscribe,
    sharedCinematicDirector.getSnapshot,
    sharedCinematicDirector.getSnapshot,
  );

  if (!snapshot.active) return null;

  const pct = Math.max(0, Math.min(100, Math.round(snapshot.progress * 100)));

  return (
    <div
      className="fixed inset-0 z-[140] pointer-events-none flex flex-col justify-between select-none"
      data-testid="cinematic-overlay"
      aria-live="polite"
    >
      {/* Top 2.35:1 cinematic letterbox bar */}
      <div
        className="w-full flex items-center justify-end px-4 sm:px-6"
        style={{
          height: 'clamp(44px, 10vh, 88px)',
          paddingTop: 'env(safe-area-inset-top, 0px)',
          background: 'linear-gradient(180deg, rgba(5, 8, 18, 0.96) 0%, rgba(5, 8, 18, 0.82) 100%)',
          borderBottom: '1px solid rgba(250, 204, 21, 0.28)',
        }}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSkip();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSkip();
          }}
          className="pointer-events-auto min-w-[84px] min-h-[38px] px-4 py-1.5 rounded-md font-bold tracking-widest text-xs uppercase cursor-pointer"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            color: '#FEF08A',
            border: '1px solid #FACC15',
            boxShadow: '0 0 12px rgba(250, 204, 21, 0.28)',
            touchAction: 'manipulation',
          }}
          aria-label="Skip cinematic"
        >
          SKIP
        </button>
      </div>

      {/* Bottom 2.35:1 cinematic letterbox bar with kinetic title */}
      <div
        className="w-full flex flex-col items-center justify-center px-4 text-center"
        style={{
          height: 'clamp(56px, 12vh, 104px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          background: 'linear-gradient(0deg, rgba(5, 8, 18, 0.96) 0%, rgba(5, 8, 18, 0.82) 100%)',
          borderTop: '1px solid rgba(250, 204, 21, 0.28)',
        }}
      >
        <div
          className="text-[10px] sm:text-xs font-semibold tracking-[0.32em] uppercase"
          style={{ color: '#67E8F9' }}
        >
          {snapshot.subtitle}
        </div>
        <div
          className="mt-0.5 text-lg sm:text-2xl font-black tracking-[0.18em] uppercase"
          style={{
            color: '#FEF08A',
            textShadow: '0 2px 10px rgba(250, 204, 21, 0.35)',
          }}
        >
          {snapshot.title}
        </div>
        <div
          className="mt-2 h-[2px] w-40 sm:w-56 overflow-hidden rounded-full"
          style={{ backgroundColor: 'rgba(255, 255, 255, 0.14)' }}
        >
          <div
            className="h-full"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, #38BDF8 0%, #FACC15 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
});

CinematicOverlay.displayName = 'CinematicOverlay';
