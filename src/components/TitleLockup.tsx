import React, { useState } from 'react';

export const GAME_LOGO_SRC = './assets/logo.webp';

export function TitleLockup({ compact = false }: { compact?: boolean }) {
  const [imgError, setImgError] = useState(false);

  if (!imgError) {
    return (
      <div className="select-none relative inline-block p-1 bg-[#020305] border border-[#cfa253]/40 shadow-[0_10px_32px_rgba(0,0,0,0.88),0_0_20px_rgba(207,162,83,0.16)] overflow-hidden">
        <img
          src={GAME_LOGO_SRC}
          alt="Throne of Immortals — Some Betrayals Create Legends"
          referrerPolicy="no-referrer"
          decoding="async"
          onError={() => setImgError(true)}
          data-testid="title-full-logo"
          className={`ti-logo-breathe block object-contain max-w-full ${
            compact
              ? 'w-[190px] sm:w-[240px] max-h-[24vh]'
              : 'w-[215px] sm:w-[250px] lg:w-[410px] max-h-[26vh] sm:max-h-[27vh] lg:max-h-[34vh]'
          } h-auto`}
        />
      </div>
    );
  }

  return (
    <div className="select-none">
      <svg
        viewBox="0 0 560 156"
        className={compact ? 'w-[300px] sm:w-[360px] h-auto' : 'w-[340px] sm:w-[480px] lg:w-[540px] h-auto'}
        role="img"
        aria-label="Throne of Immortals — Some Betrayals Create Legends"
      >
        <defs>
          <filter id="tiShadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#050709" floodOpacity="0.92" />
          </filter>
        </defs>

        {/* Tactical Bone-Crest & Twin Blade Emblem */}
        <g transform="translate(22, 12)" filter="url(#tiShadow)">
          <path
            d="M36 4 L64 18 L58 58 L36 74 L14 58 L8 18 Z"
            fill="#14191f"
            stroke="#cfa253"
            strokeWidth="2.4"
          />
          <path
            d="M22 26 L36 20 L50 26 L47 46 L36 55 L25 46 Z"
            fill="#e3dccb"
            stroke="#101419"
            strokeWidth="1.6"
          />
          <path d="M25 31 L33 34 L27 38 Z" fill="#101419" />
          <path d="M47 31 L39 34 L45 38 Z" fill="#101419" />
          <path d="M36 37 L33 44 L39 44 Z" fill="#101419" />
          <line x1="30" y1="49" x2="30" y2="54" stroke="#101419" strokeWidth="1.6" />
          <line x1="36" y1="49" x2="36" y2="55" stroke="#101419" strokeWidth="1.6" />
          <line x1="42" y1="49" x2="42" y2="54" stroke="#101419" strokeWidth="1.6" />
          <path d="M24 14 L30 9 L36 14 L42 9 L48 14" fill="none" stroke="#e4b761" strokeWidth="2.2" />
        </g>

        <g filter="url(#tiShadow)">
          <text
            x="104"
            y="50"
            fill="#f2ede2"
            fontFamily="Cinzel, Georgia, serif"
            fontWeight="800"
            fontSize="38"
            letterSpacing="4.5"
          >
            THRONE OF
          </text>
          <text
            x="104"
            y="92"
            fill="#dfb25f"
            fontFamily="Cinzel, Georgia, serif"
            fontWeight="800"
            fontSize="43"
            letterSpacing="5.5"
          >
            IMMORTALS
          </text>
          <line x1="104" y1="106" x2="528" y2="106" stroke="#cfa253" strokeOpacity="0.65" strokeWidth="1.4" />
          <text
            x="104"
            y="130"
            fill="#c7c2b6"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="600"
            fontSize="14.5"
            letterSpacing="4.2"
          >
            SOME BETRAYALS CREATE LEGENDS.
          </text>
        </g>
      </svg>
    </div>
  );
}

/**
 * 3-State Tactical Life Socket SVG (Full / Cracked-Critical / Empty Hollow)
 */
export function LifeSocketIcon({ state }: { state: 'full' | 'cracked' | 'empty' }) {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
      <path
        d="M12 2.5 L20 6 L18.5 15.5 L12 21.5 L5.5 15.5 L4 6 Z"
        fill={state === 'full' ? '#d4a147' : state === 'cracked' ? '#b84237' : '#141920'}
        stroke={state === 'empty' ? '#4f5a66' : '#0a0d10'}
        strokeWidth="2"
      />
      {state === 'full' && (
        <path d="M12 5.2 L17.2 7.5 L16.2 14 L12 18.2 L7.8 14 L6.8 7.5 Z" fill="#f0c878" opacity="0.55" />
      )}
      {state === 'cracked' && (
        <path d="M12 6 L10 11 L14 13 L11 18" fill="none" stroke="#180a09" strokeWidth="1.8" />
      )}
    </svg>
  );
}

export function KodaPawIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="7" cy="9" r="2.2" fill="#e2b45d" stroke="#0b0e12" strokeWidth="1.2" />
      <circle cx="12" cy="6.8" r="2.3" fill="#e2b45d" stroke="#0b0e12" strokeWidth="1.2" />
      <circle cx="17" cy="9" r="2.2" fill="#e2b45d" stroke="#0b0e12" strokeWidth="1.2" />
      <path
        d="M7.5 15.2 C7.5 12.2 10 11 12 11 C14 11 16.5 12.2 16.5 15.2 C16.5 17.5 14.4 19 12 19 C9.6 19 7.5 17.5 7.5 15.2 Z"
        fill="#e2b45d"
        stroke="#0b0e12"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function CrosshairSvg({
  ads,
  hit,
  headshot = false,
  targetEnemy = false,
  spread = 0,
  color = '#f4f1ea',
  dotColor = '#f8e6b8',
  hitColor = '#ffffff',
}: {
  ads: boolean;
  hit: boolean;
  headshot?: boolean;
  targetEnemy?: boolean;
  spread?: number;
  color?: string;
  dotColor?: string;
  hitColor?: string;
}) {
  const safeSpread = Math.max(0, Math.min(1, spread));
  const gap = (ads ? 3.2 : 5.8) + safeSpread * (ads ? 4.2 : 10.5);
  const len = ads ? 6.5 : 9.5;
  const activeColor = headshot ? '#ffd24c' : targetEnemy ? '#ff3b30' : color;
  const activeDot = headshot ? '#ff3b30' : targetEnemy ? '#ff3b30' : dotColor;
  return (
    <svg
      data-testid="tactical-crosshair"
      data-target-enemy={targetEnemy ? 'true' : 'false'}
      viewBox="-34 -34 68 68"
      className="w-16 h-16 pointer-events-none drop-shadow-[0_0_2px_rgba(0,0,0,0.95)]"
      aria-hidden="true"
    >
      {/* 1px dark outline backing behind all 4 thin ticks so reticle stays razor-sharp against bright snow or sky */}
      <g stroke="#05070a" strokeWidth={ads ? 2.8 : 3.1} strokeLinecap="round" strokeOpacity="0.88">
        <line x1={-gap - len} y1="0" x2={-gap} y2="0" />
        <line x1={gap} y1="0" x2={gap + len} y2="0" />
        <line x1="0" y1={-gap - len} x2="0" y2={-gap} />
        <line x1="0" y1={gap} x2="0" y2={gap + len} />
      </g>
      {/* 4 razor-sharp tactical ticks */}
      <g stroke={activeColor} strokeWidth={ads ? 1.25 : 1.45} strokeLinecap="round" strokeOpacity="0.96">
        <line x1={-gap - len} y1="0" x2={-gap} y2="0" />
        <line x1={gap} y1="0" x2={gap + len} y2="0" />
        <line x1="0" y1={-gap - len} x2="0" y2={-gap} />
        <line x1="0" y1={gap} x2="0" y2={gap + len} />
      </g>
      {/* Glowing 2px precision center dot with crisp dark ring */}
      <circle cx="0" cy="0" r={headshot ? 2.6 : 2.0} fill="#05070a" opacity="0.85" />
      <circle cx="0" cy="0" r={headshot ? 1.9 : 1.35} fill={activeDot} />

      {/* Instant crisp diagonal white X-hitmarker on body hit */}
      {hit && !headshot && (
        <g stroke={hitColor} strokeWidth="2.1" strokeLinecap="round">
          <line x1="-10.5" y1="-10.5" x2="-4.2" y2="-4.2" />
          <line x1="10.5" y1="-10.5" x2="4.2" y2="-4.2" />
          <line x1="-10.5" y1="10.5" x2="-4.2" y2="4.2" />
          <line x1="10.5" y1="10.5" x2="4.2" y2="4.2" />
        </g>
      )}
      {/* Gold + crimson double-X hitmarker on CRITICAL HEADSHOT 2.0x */}
      {headshot && (
        <g strokeLinecap="round">
          <g stroke="#ff3b30" strokeWidth="2.5">
            <line x1="-11" y1="-11" x2="-4" y2="-4" />
            <line x1="11" y1="-11" x2="4" y2="-4" />
            <line x1="-11" y1="11" x2="-4" y2="4" />
            <line x1="11" y1="11" x2="4" y2="4" />
          </g>
          <g stroke="#ffd64d" strokeWidth="1.9" fill="none">
            <line x1="-16.5" y1="-16.5" x2="-9.5" y2="-9.5" />
            <line x1="16.5" y1="-16.5" x2="9.5" y2="-9.5" />
            <line x1="-16.5" y1="16.5" x2="-9.5" y2="9.5" />
            <line x1="16.5" y1="16.5" x2="9.5" y2="9.5" />
          </g>
        </g>
      )}
    </svg>
  );
}
