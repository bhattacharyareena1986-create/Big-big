import React, { useEffect, useRef, useState } from 'react';

type LoopPhase = 'entering' | 'visible' | 'exiting' | 'hidden';

interface RainbowKineticTextProps {
  text: string;
  label?: string;
  variant: 'credit' | 'hero3d';
  paused?: boolean;
  onEasterEggTrigger?: () => void;
}

const HERO_SPARKS = [
  { id: 1, left: '12%', top: '65%', size: 3, color: '#ffd60a', x: '8px', x2: '-6px', dur: '2.2s', delay: '0s' },
  { id: 2, left: '28%', top: '72%', size: 2.5, color: '#ff9500', x: '-6px', x2: '10px', dur: '2.6s', delay: '0.5s' },
  { id: 3, left: '46%', top: '62%', size: 3, color: '#00c7be', x: '7px', x2: '-8px', dur: '2.4s', delay: '1.1s' },
  { id: 4, left: '64%', top: '70%', size: 2.5, color: '#0a84ff', x: '-8px', x2: '6px', dur: '2.7s', delay: '0.3s' },
  { id: 5, left: '80%', top: '64%', size: 3, color: '#bf5af2', x: '6px', x2: '-7px', dur: '2.3s', delay: '0.9s' },
  { id: 6, left: '90%', top: '74%', size: 2.5, color: '#ff3b30', x: '-5px', x2: '8px', dur: '2.5s', delay: '1.4s' },
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* Sleek, non-creepy stylized 3D obsidian micro-spider with warm low-flame ember underglow */
const ObsidianFlameSpider: React.FC<{ paused?: boolean; size?: number }> = ({
  paused = false,
  size = 16,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    aria-hidden="true"
    style={{ contain: 'layout paint' }}
  >
    {/* Low-flame ember glow core beneath body (pure SVG geometry — zero CSS drop-shadow filter) */}
    <ellipse cx="16" cy="17.5" rx="9.5" ry="7.2" fill="#ff3b30" opacity="0.22" />
    <ellipse cx="16" cy="17" rx="6.5" ry="5" fill="#ff9500" opacity="0.38" />
    {/* Animated stylized geometric legs */}
    <g
      className="ti-spider-legs"
      stroke="#0b0d12"
      strokeWidth="1.9"
      strokeLinecap="round"
      fill="none"
      style={{ animationPlayState: paused ? 'paused' : 'running' }}
    >
      <path d="M12 14 L5 9 L2 12" />
      <path d="M11 16 L4 15 L1 18" />
      <path d="M12 18 L5 21 L3 25" />
      <path d="M13 20 L8 26 L7 29" />
      <path d="M20 14 L27 9 L30 12" />
      <path d="M21 16 L28 15 L31 18" />
      <path d="M20 18 L27 21 L29 25" />
      <path d="M19 20 L24 26 L25 29" />
    </g>
    {/* Subtle flame-rim highlight on legs */}
    <g
      className="ti-spider-legs"
      stroke="#ff9500"
      strokeWidth="0.65"
      strokeLinecap="round"
      fill="none"
      opacity="0.72"
      style={{ animationPlayState: paused ? 'paused' : 'running' }}
    >
      <path d="M12 14 L5 9" />
      <path d="M20 14 L27 9" />
      <path d="M12 18 L5 21" />
      <path d="M20 18 L27 21" />
    </g>
    {/* Sleek 3D-shaded obsidian abdomen & head */}
    <ellipse cx="16" cy="18.5" rx="4.6" ry="5.5" fill="#0c0e14" stroke="#ff9500" strokeWidth="0.8" />
    <ellipse cx="15" cy="17" rx="1.6" ry="2.2" fill="#2e3545" opacity="0.7" />
    <circle cx="16" cy="11.5" r="3.1" fill="#090b10" stroke="#ffd60a" strokeWidth="0.65" />
    {/* Tiny glowing amber cyber-eyes */}
    <circle cx="14.9" cy="10.4" r="0.75" fill="#ffd60a" />
    <circle cx="17.1" cy="10.4" r="0.75" fill="#ffd60a" />
  </svg>
);

/* Non-annoying Main Menu Corner Spider-Web: triggers every 10s, stays 3s, fades cleanly */
export const MainMenuSilkWebOverlay: React.FC<{ paused?: boolean }> = ({ paused = false }) => {
  const [webVisible, setWebVisible] = useState(false);
  const [webKey, setWebKey] = useState(0);
  const [docHidden, setDocHidden] = useState(false);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const effectivePaused = paused || docHidden || prefersReducedMotion();

  useEffect(() => {
    if (effectivePaused) return;

    const delay = webVisible ? 3000 : 10000; // 10s wait -> 3s web display -> repeat
    const timer = window.setTimeout(() => {
      if (!webVisible) {
        setWebKey((k) => k + 1);
        setWebVisible(true);
      } else {
        setWebVisible(false);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [webVisible, effectivePaused]);

  if (!webVisible) return null;

  return (
    <div
      key={webKey}
      aria-hidden="true"
      data-testid="main-menu-silk-web"
      className="ti-web-burst-active fixed top-0 right-0 z-10 pointer-events-none select-none w-[160px] h-[160px] sm:w-[220px] sm:h-[220px] lg:w-[270px] lg:h-[270px]"
      style={{ animationPlayState: effectivePaused ? 'paused' : 'running' }}
    >
      <svg viewBox="0 0 220 220" className="w-full h-full">
        <defs>
          <linearGradient id="tiSilkGrad" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="45%" stopColor="#9be7ff" stopOpacity="0.55" />
            <stop offset="80%" stopColor="#e2b8ff" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#ffd60a" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        {/* Radial silk anchor strands from top-right corner */}
        <g stroke="url(#tiSilkGrad)" strokeWidth="1.05" fill="none">
          <line x1="220" y1="0" x2="25" y2="12" />
          <line x1="220" y1="0" x2="48" y2="68" />
          <line x1="220" y1="0" x2="90" y2="126" />
          <line x1="220" y1="0" x2="146" y2="172" />
          <line x1="220" y1="0" x2="206" y2="205" />
          {/* Curved concentric silk arcs */}
          <path d="M172 3 Q168 24 180 42 Q196 54 216 52" />
          <path d="M126 6 Q124 44 146 74 Q174 96 213 98" />
          <path d="M80 9 Q82 64 116 106 Q156 138 210 144" />
          <path d="M36 12 Q46 82 90 132 Q140 176 206 190" />
        </g>
        {/* Tiny shimmering dewdrop glints on silk */}
        <g fill="#ffffff" opacity="0.8">
          <circle cx="146" cy="74" r="1.7" />
          <circle cx="116" cy="106" r="1.5" />
          <circle cx="174" cy="96" r="1.4" />
          <circle cx="82" cy="64" r="1.3" />
        </g>
      </svg>
    </div>
  );
};

export const RainbowKineticText: React.FC<RainbowKineticTextProps> = ({
  text,
  label,
  variant,
  paused = false,
  onEasterEggTrigger,
}) => {
  const [reducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const [phase, setPhase] = useState<LoopPhase>(() => (prefersReducedMotion() ? 'visible' : 'entering'));
  const [cycle, setCycle] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [docHidden, setDocHidden] = useState(false);
  const tapTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const isLowMemoryDevice =
    typeof navigator !== 'undefined' &&
    typeof (navigator as { deviceMemory?: number }).deviceMemory === 'number' &&
    ((navigator as { deviceMemory?: number }).deviceMemory as number) <= 3;
  const isGameplayBodyActive =
    typeof document !== 'undefined' && document.body.classList.contains('gameplay-active');
  const effectivePaused = paused || docHidden || isLowMemoryDevice || isGameplayBodyActive;
  const charCount = text.length;
  const staggerMs = variant === 'hero3d' ? 46 : 48;
  const enterDurationMs = Math.max(1200, charCount * staggerMs + 480);
  const exitDurationMs = Math.max(1200, charCount * staggerMs + 460);

  useEffect(() => {
    if (effectivePaused || reducedMotion) return;

    let delay = enterDurationMs;
    let nextPhase: LoopPhase = 'visible';

    if (phase === 'entering') {
      delay = enterDurationMs;
      nextPhase = 'visible';
    } else if (phase === 'visible') {
      delay = 10000; // Exact 10 seconds visible
      nextPhase = 'exiting';
    } else if (phase === 'exiting') {
      delay = exitDurationMs; // Letter-by-letter dissolve
      nextPhase = 'hidden';
    } else {
      delay = 5000; // Exact 5 seconds clean background pause
      nextPhase = 'entering';
    }

    const timer = window.setTimeout(() => {
      if (nextPhase === 'entering') {
        setCycle((c) => c + 1);
      }
      setPhase(nextPhase);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [phase, effectivePaused, reducedMotion, enterDurationMs, exitDurationMs]);

  // Interactive 3D parallax tilt on desktop for hero3d variant (clamped +/-6deg for subtle elegance)
  useEffect(() => {
    if (variant !== 'hero3d' || effectivePaused || reducedMotion) return;
    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      setTilt({
        rx: Math.max(-6, Math.min(6, -ny * 5.5)),
        ry: Math.max(-6, Math.min(6, nx * 6)),
      });
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [variant, effectivePaused, reducedMotion]);

  const handleHeroTitleTap = () => {
    if (!onEasterEggTrigger) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const recent = tapTimestampsRef.current.filter((t) => now - t < 2000);
    recent.push(now);
    tapTimestampsRef.current = recent;
    if (recent.length >= 3) {
      tapTimestampsRef.current = [];
      onEasterEggTrigger();
    }
  };

  const isShown = phase === 'entering' || phase === 'visible';
  const isHero = variant === 'hero3d';
  const words = text.split(' ');
  let runningIndex = 0;

  if (isHero) {
    return (
      <div
        data-testid="main-menu-hero-3d-title"
        aria-label={text}
        className="relative pointer-events-none select-none min-h-[60px] sm:min-h-[80px] lg:min-h-[108px] flex flex-col items-center justify-center px-3 py-1 text-center overflow-visible"
      >
        {/* Lightweight prismatic radial-gradient halo (zero CSS filter: blur for smooth mobile WebView FPS) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-x-6 -inset-y-2 transition-opacity duration-700 ${
            isShown ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ contain: 'layout paint' }}
        >
          <div
            className="ti-hero3d-aura-glow absolute inset-x-0 top-1/2 -translate-y-1/2 h-24 sm:h-28 lg:h-36 rounded-full"
            style={{
              background:
                'radial-gradient(ellipse 56% 52% at 50% 50%, rgba(255,214,10,0.28) 0%, rgba(10,132,255,0.22) 38%, rgba(191,90,242,0.16) 62%, rgba(0,0,0,0) 78%)',
              animationPlayState: effectivePaused ? 'paused' : 'running',
            }}
          />
          <div
            className="ti-hero3d-aura-glow absolute inset-x-10 top-1/2 -translate-y-1/2 h-12 sm:h-14 lg:h-16 rounded-full"
            style={{
              background:
                'radial-gradient(ellipse 52% 52% at 50% 50%, rgba(255,255,255,0.22) 0%, rgba(255,149,0,0.18) 45%, rgba(0,199,190,0.1) 68%, rgba(0,0,0,0) 82%)',
              animationPlayState: effectivePaused ? 'paused' : 'running',
            }}
          />
        </div>

        {phase !== 'hidden' && (
          <div
            key={cycle}
            className="relative z-10 px-2 py-1 [perspective:900px]"
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition: 'transform 180ms ease-out',
            }}
          >
            <div
              className={`relative overflow-visible ${phase === 'visible' ? 'ti-hero3d-float-active' : ''}`}
              style={{ animationPlayState: effectivePaused ? 'paused' : 'running' }}
            >
              {/* Rising prismatic ember & stardust micro-sparks */}
              {phase === 'visible' && !reducedMotion && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible">
                  {HERO_SPARKS.map((sp) => (
                    <span
                      key={sp.id}
                      className="ti-title-spark absolute rounded-full"
                      style={
                        {
                          left: sp.left,
                          top: sp.top,
                          width: `${sp.size}px`,
                          height: `${sp.size}px`,
                          backgroundColor: sp.color,
                          boxShadow: `0 0 8px ${sp.color}`,
                          animationPlayState: effectivePaused ? 'paused' : 'running',
                          '--sp-x': sp.x,
                          '--sp-x2': sp.x2,
                          '--sp-dur': sp.dur,
                          '--sp-delay': sp.delay,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                  {/* Diamond star-glint flares */}
                  <span
                    className="ti-star-glint-dot absolute -top-1 left-[14%] text-[12px] sm:text-sm text-[#fff6cc]"
                    style={
                      {
                        textShadow: '0 0 10px #ffd60a, 0 0 18px #ffffff',
                        animationPlayState: effectivePaused ? 'paused' : 'running',
                        '--glint-delay': '0.4s',
                      } as React.CSSProperties
                    }
                  >
                    ✦
                  </span>
                  <span
                    className="ti-star-glint-dot absolute -top-1 right-[16%] text-[11px] sm:text-sm text-[#d6f4ff]"
                    style={
                      {
                        textShadow: '0 0 10px #0a84ff, 0 0 18px #ffffff',
                        animationPlayState: effectivePaused ? 'paused' : 'running',
                        '--glint-delay': '1.9s',
                      } as React.CSSProperties
                    }
                  >
                    ✦
                  </span>
                </div>
              )}

              {/* Dual prismatic light-sheen sweep */}
              {phase === 'visible' && !reducedMotion && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="ti-credit-sheen-bar absolute inset-y-0 left-0 w-28 sm:w-36"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent, rgba(255,255,255,0.42), rgba(255,214,10,0.28), transparent)',
                      animationPlayState: effectivePaused ? 'paused' : 'running',
                    }}
                  />
                </div>
              )}

              {/* Stylized low-flame obsidian micro-spiders crawling across the rainbow title */}
              {phase === 'visible' && !reducedMotion && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 -top-2 bottom-0 z-20 overflow-visible"
                >
                  <div
                    className="ti-spider-a absolute top-0 left-0 w-full"
                    style={{ animationPlayState: effectivePaused ? 'paused' : 'running' }}
                  >
                    <ObsidianFlameSpider paused={effectivePaused} size={17} />
                  </div>
                  <div
                    className="ti-spider-b absolute bottom-1 left-0 w-full"
                    style={{ animationPlayState: effectivePaused ? 'paused' : 'running' }}
                  >
                    <ObsidianFlameSpider paused={effectivePaused} size={14} />
                  </div>
                </div>
              )}

              <h1
                onPointerDown={onEasterEggTrigger ? handleHeroTitleTap : undefined}
                className={`ti-hero3d-depth font-cinzel font-extrabold uppercase tracking-[0.14em] sm:tracking-[0.18em] text-2xl sm:text-3xl md:text-4xl lg:text-5xl xl:text-[56px] leading-none flex flex-wrap items-center justify-center gap-x-2.5 sm:gap-x-3.5 gap-y-1 ${
                  onEasterEggTrigger ? 'pointer-events-auto cursor-default touch-manipulation' : 'pointer-events-none'
                }`}
              >
                {words.map((word, wordIdx) => {
                  const wordEl = (
                    <span key={`${cycle}-w-${wordIdx}`} className="inline-flex whitespace-nowrap">
                      {word.split('').map((char) => {
                        const idx = runningIndex++;
                        const letterClass =
                          phase === 'entering'
                            ? 'ti-rainbow-letter ti-letter-in'
                            : phase === 'exiting'
                              ? 'ti-rainbow-letter ti-letter-out'
                              : 'ti-rainbow-letter ti-rainbow-letter-flow';

                        const animDelay =
                          phase === 'entering' || phase === 'exiting'
                            ? `${idx * staggerMs}ms, ${-(idx * 150)}ms`
                            : `${-(idx * 150)}ms`;

                        return (
                          <span
                            key={`${cycle}-c-${idx}`}
                            aria-hidden="true"
                            className={letterClass}
                            style={{
                              animationDelay: animDelay,
                              animationPlayState: effectivePaused ? 'paused' : 'running',
                            }}
                          >
                            {char}
                          </span>
                        );
                      })}
                    </span>
                  );
                  runningIndex++;
                  return wordEl;
                })}
              </h1>

              {/* Luminous prismatic underline + volumetric floor reflection glow */}
              <div
                aria-hidden="true"
                className={`mx-auto mt-1.5 h-[2.5px] w-4/5 rounded-full transition-all duration-700 ${
                  phase === 'exiting' ? 'opacity-0 scale-x-0' : 'opacity-95 scale-x-100'
                }`}
                style={{
                  background:
                    'linear-gradient(90deg, transparent, #ff3b30, #ffd60a, #34c759, #0a84ff, #bf5af2, transparent)',
                  boxShadow: '0 0 14px rgba(255,214,10,0.72), 0 0 26px rgba(10,132,255,0.58)',
                }}
              />
              <div
                aria-hidden="true"
                className={`mx-auto mt-1 h-2.5 w-2/3 rounded-full transition-opacity duration-700 ${
                  phase === 'exiting' ? 'opacity-0' : 'opacity-45'
                }`}
                style={{
                  background:
                    'radial-gradient(ellipse 55% 60% at 50% 50%, rgba(10,132,255,0.42) 0%, rgba(255,149,0,0.22) 48%, rgba(0,0,0,0) 78%)',
                  contain: 'layout paint',
                }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // CREDITS MODAL VARIANT ('credit')
  return (
    <div
      data-testid="credits-creator-banner"
      className={`ti-rgb-box relative overflow-hidden min-h-[86px] flex flex-col items-center justify-center px-3.5 py-3 text-center transition-all duration-700 ${
        phase === 'hidden'
          ? 'bg-transparent border border-transparent'
          : 'bg-[#111821]/88 border border-[#283340]'
      }`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
          isShown ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className="ti-credit-aura-glow absolute inset-x-4 top-1/2 -translate-y-1/2 h-16 rounded-full"
          style={{
            background:
              'radial-gradient(ellipse 56% 52% at 50% 50%, rgba(255,214,10,0.2) 0%, rgba(10,132,255,0.18) 45%, rgba(191,90,242,0.12) 68%, rgba(0,0,0,0) 82%)',
            animationPlayState: effectivePaused ? 'paused' : 'running',
            contain: 'layout paint',
          }}
        />
        {phase === 'visible' && !reducedMotion && (
          <div
            className="ti-credit-sheen-bar absolute inset-y-0 left-0 w-24"
            style={{
              background:
                'linear-gradient(90deg, transparent, rgba(255,255,255,0.26), transparent)',
              animationPlayState: effectivePaused ? 'paused' : 'running',
            }}
          />
        )}
      </div>

      {phase !== 'hidden' && (
        <div key={cycle} className="relative z-10 w-full">
          {label && (
            <div
              className={`text-[10px] font-bold uppercase tracking-[0.22em] text-[#a8b2bc] transition-opacity duration-500 ${
                phase === 'exiting' ? 'opacity-0' : 'opacity-100'
              }`}
            >
              {label}
            </div>
          )}
          <div
            aria-label={text}
            className="mt-1.5 text-lg sm:text-xl font-extrabold uppercase tracking-wider flex flex-wrap justify-center gap-x-2 [perspective:600px]"
          >
            {words.map((word, wordIdx) => {
              const wordEl = (
                <span key={`${cycle}-cw-${wordIdx}`} className="inline-flex whitespace-nowrap">
                  {word.split('').map((char) => {
                    const idx = runningIndex++;
                    const letterClass =
                      phase === 'entering'
                        ? 'ti-rainbow-letter ti-letter-in'
                        : phase === 'exiting'
                          ? 'ti-rainbow-letter ti-letter-out'
                          : 'ti-rainbow-letter ti-rainbow-letter-flow';

                    const animDelay =
                      phase === 'entering' || phase === 'exiting'
                        ? `${idx * staggerMs}ms, ${-(idx * 160)}ms`
                        : `${-(idx * 160)}ms`;

                    return (
                      <span
                        key={`${cycle}-cc-${idx}`}
                        aria-hidden="true"
                        className={letterClass}
                        style={{
                          animationDelay: animDelay,
                          animationPlayState: effectivePaused ? 'paused' : 'running',
                        }}
                      >
                        {char}
                      </span>
                    );
                  })}
                </span>
              );
              runningIndex++;
              return wordEl;
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const KineticRainbowText = RainbowKineticText;
