import { bengaliVoice } from './bengaliVoice';
import { GameSettings, MusicMood, VoiceLanguage } from './types';

export type OptionalAudioClipKey = 'gunshot' | 'reload' | 'helicopter' | 'koda_bark' | 'ambience';

export const OPTIONAL_AUDIO_CLIP_CANDIDATES: Record<OptionalAudioClipKey, string[]> = {
  gunshot: ['./audio/gunshot.ogg', './audio/gunshot.mp3'],
  reload: ['./audio/reload.ogg', './audio/reload.mp3'],
  helicopter: ['./audio/helicopter.ogg', './audio/helicopter.mp3'],
  koda_bark: ['./audio/koda_bark.ogg', './audio/koda_bark.mp3'],
  ambience: ['./audio/ambience.ogg', './audio/ambience.mp3'],
};

/**
 * Hybrid Procedural Web Audio + Optional Local Audio FX Engine + Native/Web Speech Voice Bridge.
 * Supports optional local `.ogg`/`.mp3` SFX in `public/audio/` with automatic punchy Web Audio
 * synthesized fallback when external clips are absent (zero startup 404 console errors).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private canyonReverb: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private rainNode: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private heliRotorOsc: OscillatorNode | null = null;
  private heliTurbineOsc: OscillatorNode | null = null;
  private heliRotorLfo: OscillatorNode | null = null;
  private heliRotorLfoGain: GainNode | null = null;
  private heliGain: GainNode | null = null;
  private heliPanner: PannerNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private optionalBuffers = new Map<OptionalAudioClipKey, AudioBuffer>();
  private loadingClips = new Set<OptionalAudioClipKey>();

  private musicTimer: number | null = null;
  private musicStep = 0;
  private currentMood: MusicMood = 'exploration';
  private muted = false;
  private musicPaused = false;
  private masterVol = 0.75;
  private musicVol = 0.55;
  private sfxVol = 0.85;
  private voiceVol = 0.9;
  private ambienceVol = 0.75;
  private isRainActive = false;
  private duckTokens = new Set<string>();
  private voiceHardPaused = false;
  private sttDuckActive = false;
  private duckResumeTimer: ReturnType<typeof setTimeout> | null = null;
  public readonly voiceBgmResumeDelayMs = 400;
  private lifecycleBound = false;

  private readonly boundVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.suspend();
    } else {
      this.resume();
    }
  };

  private readonly boundAppBackgrounded = () => {
    this.suspend();
  };

  private readonly boundAppResumed = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    this.resume();
  };

  constructor() {
    if (typeof document !== 'undefined' && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.lifecycleBound = true;
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
      window.addEventListener('pagehide', this.boundAppBackgrounded);
      window.addEventListener('toi-app-backgrounded', this.boundAppBackgrounded);
      window.addEventListener('toi-app-resumed', this.boundAppResumed);
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const ua = (
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
        : undefined
    );
    if (ua && !ua.hasBeenActive) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.value = 20000;
      this.masterFilter.Q.value = 0.7;
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      // Broadcast-grade master limiter + subtle outdoor canyon convolution reverb send
      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -12;
      this.masterCompressor.knee.value = 18;
      this.masterCompressor.ratio.value = 8;
      this.masterCompressor.attack.value = 0.003;
      this.masterCompressor.release.value = 0.14;

      this.reverbSendGain = this.ctx.createGain();
      this.reverbSendGain.gain.value = 0.22;
      this.canyonReverb = this.buildCanyonImpulseReverb(this.ctx);

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.sfxGain.connect(this.reverbSendGain);
      if (this.canyonReverb) {
        this.reverbSendGain.connect(this.canyonReverb);
        this.canyonReverb.connect(this.masterGain);
      }
      this.masterGain.connect(this.masterFilter);
      this.masterFilter.connect(this.masterCompressor);
      this.masterCompressor.connect(this.ctx.destination);

      this.createNoiseBuffer();
      this.applyVolumes();
      this.startMusicLoop();
      bengaliVoice.attachAudioContext(this.ctx);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    bengaliVoice.unlockAudioContext();
  }

  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public resume(): void {
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private buildCanyonImpulseReverb(ctx: AudioContext): ConvolverNode | null {
    try {
      const sampleRate = ctx.sampleRate || 44100;
      const length = Math.floor(sampleRate * 0.65);
      const impulse = ctx.createBuffer(2, length, sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          const decay = Math.pow(1 - i / length, 2.8);
          data[i] = (Math.random() * 2 - 1) * decay * 0.45;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;
      return convolver;
    } catch {
      return null;
    }
  }

  /**
   * Optional real audio asset preloader for bundled `.ogg`/`.mp3` files under `public/audio/`.
   * Never throws and leaves Web Audio synthesis active when clips are absent.
   */
  public async preloadOptionalAudioClip(key: OptionalAudioClipKey): Promise<boolean> {
    if (!this.ctx || typeof fetch === 'undefined') return false;
    if (this.optionalBuffers.has(key)) return true;
    if (this.loadingClips.has(key)) return false;
    this.loadingClips.add(key);
    try {
      for (const candidateUrl of OPTIONAL_AUDIO_CLIP_CANDIDATES[key]) {
        try {
          const resp = await fetch(candidateUrl, { cache: 'force-cache' });
          if (!resp.ok) continue;
          const arrayBuf = await resp.arrayBuffer();
          if (!arrayBuf || arrayBuf.byteLength < 64 || !this.ctx) continue;
          const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
          this.optionalBuffers.set(key, decoded);
          return true;
        } catch {
          // Try next format or fall back cleanly to Web Audio synthesis
        }
      }
      return false;
    } finally {
      this.loadingClips.delete(key);
    }
  }

  public async preloadOptionalAudioBank(): Promise<OptionalAudioClipKey[]> {
    const keys: OptionalAudioClipKey[] = ['gunshot', 'reload', 'helicopter', 'koda_bark', 'ambience'];
    const loaded: OptionalAudioClipKey[] = [];
    for (const k of keys) {
      if (await this.preloadOptionalAudioClip(k)) loaded.push(k);
    }
    return loaded;
  }

  private playOptionalBuffer(key: OptionalAudioClipKey, volume = 0.65, playbackRate = 1.0): boolean {
    if (!this.ctx || !this.sfxGain || this.muted) return false;
    const buf = this.optionalBuffers.get(key);
    if (!buf) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = playbackRate;
      const g = this.ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(this.sfxGain);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  public applySettings(settings: GameSettings): void {
    this.muted = settings.muted;
    this.musicPaused = Boolean(settings.musicPaused);
    this.masterVol = settings.masterVolume;
    this.musicVol = settings.musicVolume;
    this.sfxVol = settings.sfxVolume;
    this.voiceVol = settings.voiceVolume ?? 1.0;
    this.ambienceVol = settings.ambienceVolume ?? 0.75;
    bengaliVoice.configure({
      enabled: settings.bengaliVoiceEnabled ?? true,
      muted: settings.muted,
      language: settings.voiceLanguage,
      locale: settings.voiceLocale,
      gender: settings.voiceGender ?? 'male',
      profileId: settings.voiceProfileId,
      styleLock: settings.voiceStyleLock ?? true,
      narrationStyle: settings.voiceNarrationStyle ?? 'cinematic_enhanced',
      autoDuck: settings.voiceAutoDuck ?? true,
      subtitlesEnabled: settings.subtitlesEnabled ?? true,
      volume: this.voiceVol,
      rate: settings.voiceRate ?? 1.0,
      useNeuralEngine: settings.useNeuralEngine ?? true,
      masterVolume: this.masterVol,
      preferredVoiceURI: settings.preferredVoiceURI,
    });
    this.applyVolumes();
  }

  public setVoiceDuck(token: string, active: boolean): void {
    if (active) {
      if (this.duckResumeTimer !== null) {
        clearTimeout(this.duckResumeTimer);
        this.duckResumeTimer = null;
      }
      this.duckTokens.add(token);
      if (token === 'stt_mic') {
        this.sttDuckActive = true;
      }
      if (!this.voiceHardPaused || token === 'stt_mic') {
        this.voiceHardPaused = true;
        // Immediate clean hard-pause/mute of camp radio & BGM plus SFX/rain ducking for clear TTS & STT
        this.applyMusicGain(0.025);
        this.applySfxAndAmbienceDuckGain(0.025);
      }
    } else {
      this.duckTokens.delete(token);
      if (token === 'stt_mic') {
        this.sttDuckActive = this.duckTokens.has('stt_mic');
      }
      if (this.duckTokens.size === 0 && this.voiceHardPaused) {
        if (this.duckResumeTimer !== null) {
          clearTimeout(this.duckResumeTimer);
        }
        // Hold BGM silent for 400ms after speech/STT ends before smoothly fading back in
        this.duckResumeTimer = setTimeout(() => {
          this.duckResumeTimer = null;
          if (this.duckTokens.size === 0) {
            this.voiceHardPaused = false;
            this.sttDuckActive = false;
            this.applyMusicGain(0.18);
            this.applySfxAndAmbienceDuckGain(0.18);
          }
        }, this.voiceBgmResumeDelayMs);
      } else if (token === 'stt_mic') {
        this.applySfxAndAmbienceDuckGain(0.08);
      }
    }
  }

  public clearVoiceDucking(): void {
    if (this.duckResumeTimer !== null) {
      clearTimeout(this.duckResumeTimer);
      this.duckResumeTimer = null;
    }
    if (this.duckTokens.size === 0 && !this.voiceHardPaused && !this.sttDuckActive) return;
    this.duckTokens.clear();
    this.voiceHardPaused = false;
    this.sttDuckActive = false;
    this.applyMusicGain(0.16);
    this.applySfxAndAmbienceDuckGain(0.16);
  }

  public isMusicDucked(): boolean {
    return this.voiceHardPaused || this.duckTokens.size > 0;
  }

  public isSttDucked(): boolean {
    return this.sttDuckActive;
  }

  public getTargetSfxGain(): number {
    if (this.muted) return 0;
    if (this.sttDuckActive) return this.sfxVol * 0.18;
    if (this.voiceHardPaused) return this.sfxVol * 0.55;
    return this.sfxVol;
  }

  public getTargetMusicGain(): number {
    if (this.musicPaused || this.muted || this.voiceHardPaused) return 0;
    return this.musicVol * 0.45;
  }

  private applySfxAndAmbienceDuckGain(timeConstant = 0.04): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      const targetSfx = this.sttDuckActive
        ? this.sfxVol * 0.18
        : this.voiceHardPaused
          ? this.sfxVol * 0.55
          : this.sfxVol;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(Math.max(0.0001, targetSfx), now, timeConstant);
    }
    if (this.rainGain && this.isRainActive) {
      const targetRain = this.sttDuckActive
        ? 0.022 * this.ambienceVol
        : this.voiceHardPaused
          ? 0.055 * this.ambienceVol
          : 0.11 * this.ambienceVol;
      this.rainGain.gain.cancelScheduledValues(now);
      this.rainGain.gain.setTargetAtTime(Math.max(0.0001, targetRain), now, Math.max(timeConstant, 0.08));
    }
  }

  private applyMusicGain(timeConstant = 0.08): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const target = this.musicPaused || this.voiceHardPaused ? 0.0001 : this.musicVol * 0.45;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(target, now, timeConstant);
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVol, now, 0.05);
    this.applyMusicGain(0.08);
    this.applySfxAndAmbienceDuckGain(0.04);
  }

  public setMusicMood(mood: MusicMood): void {
    if (this.currentMood === mood) return;
    this.currentMood = mood;
    this.musicStep = 0;
  }

  public setRain(active: boolean): void {
    if (active === this.isRainActive) return;
    this.isRainActive = active;
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    if (active) {
      if (!this.rainNode) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1100;
        filter.Q.value = 0.7;
        const g = this.ctx.createGain();
        g.gain.value = 0.001;
        src.connect(filter);
        filter.connect(g);
        g.connect(this.masterGain);
        src.start();
        this.rainNode = src;
        this.rainGain = g;
      }
      this.applySfxAndAmbienceDuckGain(0.4);
    } else if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
    }
  }

  public setVehicleEngine(active: boolean, speedNorm: number, isHeli = false): void {
    if (!this.ctx || !this.sfxGain) return;
    if (active) {
      if (!this.engineOsc) {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = isHeli ? 'sawtooth' : 'triangle';
        filter.type = 'lowpass';
        filter.frequency.value = isHeli ? 190 : 260;
        g.gain.value = 0.001;
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.sfxGain);
        osc.start();
        this.engineOsc = osc;
        this.engineFilter = filter;
        this.engineGain = g;
      } else {
        const desiredType: OscillatorType = isHeli ? 'sawtooth' : 'triangle';
        if (this.engineOsc.type !== desiredType) {
          this.engineOsc.type = desiredType;
        }
        this.engineFilter?.frequency.setTargetAtTime(isHeli ? 190 : 260, this.ctx.currentTime, 0.08);
      }
      const baseFreq = isHeli ? 42 + speedNorm * 35 : 52 + speedNorm * 68;
      this.engineOsc.frequency.setTargetAtTime(baseFreq, this.ctx.currentTime, 0.08);
      this.engineGain?.gain.setTargetAtTime(0.14, this.ctx.currentTime, 0.12);
    } else if (this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    const stepMs = 550;
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.musicGain || this.muted || this.musicPaused) return;
      this.playMusicStep();
      this.musicStep++;
    }, stepMs);
  }

  private playMusicStep(): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const step = this.musicStep;

    // Scales in Hz (D minor / Phrygian cinematic palettes)
    const expNotes = [146.83, 174.61, 220.0, 261.63, 293.66, 220.0, 196.0, 174.61];
    const emoNotes = [146.83, 220.0, 261.63, 329.63, 293.66, 220.0, 174.61, 164.81];
    const mysNotes = [110.0, 116.54, 146.83, 155.56, 110.0, 130.81, 116.54, 98.0];
    const cbtNotes = [73.42, 73.42, 87.31, 73.42, 98.0, 87.31, 82.41, 73.42];
    const bossNotes = [65.41, 73.42, 87.31, 98.0, 110.0, 98.0, 82.41, 73.42];

    const playTone = (
      freq: number,
      type: OscillatorType,
      dur: number,
      vol: number,
      cutoff: number,
    ) => {
      if (!this.ctx || !this.musicGain) return;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    };

    if (this.currentMood === 'exploration' || this.currentMood === 'camp') {
      if (step % 4 === 0) {
        const root = expNotes[(step / 4) % expNotes.length | 0] * 0.5;
        playTone(root, 'sine', 2.4, 0.22, 500);
        playTone(root * 1.5, 'triangle', 2.1, 0.09, 700);
      }
      if (step % 2 === 0) {
        const note = expNotes[step % expNotes.length];
        playTone(note, 'triangle', 0.85, 0.08, 1200);
      }
    } else if (this.currentMood === 'emotional') {
      if (step % 4 === 0) {
        const n = emoNotes[(step / 4) % emoNotes.length | 0];
        playTone(n * 0.5, 'sawtooth', 2.5, 0.11, 420);
        playTone(n, 'sine', 2.2, 0.14, 900);
      }
    } else if (this.currentMood === 'mystery') {
      if (step % 3 === 0) {
        const n = mysNotes[step % mysNotes.length];
        playTone(n, 'sawtooth', 1.8, 0.11, 360);
      }
      if (step % 6 === 5) {
        playTone(587.33, 'sine', 0.7, 0.05, 1600);
      }
    } else if (this.currentMood === 'combat' || this.currentMood === 'boss') {
      const arr = this.currentMood === 'boss' ? bossNotes : cbtNotes;
      const bass = arr[step % arr.length];
      playTone(bass, 'sawtooth', 0.45, this.currentMood === 'boss' ? 0.25 : 0.19, 620);
      if (step % 2 === 0) {
        playTone(bass * 2, 'square', 0.25, 0.09, 950);
      }
      // Percussion hit
      this.playPercussion(step % 2 === 0 ? 110 : 65, this.currentMood === 'boss' ? 0.22 : 0.16);
    }
  }

  private playPercussion(freq: number, vol: number): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playGunshot(kind: 'carbine' | 'pistol' | 'sniper' | 'enemy'): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    // ±4% micro-pitch randomization so rapid fire never sounds robotic
    const pitchJitter = 0.96 + Math.random() * 0.08;
    const rate = kind === 'sniper' ? 0.78 * pitchJitter : kind === 'pistol' ? 1.2 * pitchJitter : pitchJitter;
    const sampleVol = kind === 'pistol' ? 0.35 : kind === 'sniper' ? 0.75 : kind === 'enemy' ? 0.42 : 0.58;
    if (this.playOptionalBuffer('gunshot', sampleVol, rate)) return;
    const now = this.ctx.currentTime;
    const dur = kind === 'pistol' ? 0.11 : kind === 'sniper' ? 0.36 : 0.17;
    const vol = kind === 'pistol' ? 0.22 : kind === 'sniper' ? 0.46 : kind === 'enemy' ? 0.24 : 0.34;

    // Layer A: Sub-bass body thump (65Hz -> 28Hz pitch drop)
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime((kind === 'sniper' ? 78 : 65) * pitchJitter, now);
    subOsc.frequency.exponentialRampToValueAtTime(28, now + Math.min(0.14, dur * 0.75));
    subGain.gain.setValueAtTime(vol * 1.05, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    subOsc.connect(subGain);
    subGain.connect(this.sfxGain);
    subOsc.start(now);
    subOsc.stop(now + dur + 0.02);

    // Layer B: Bandpass white-noise transient crack (1.2kHz–4.5kHz, 18ms punchy envelope)
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      (kind === 'pistol' ? 3200 : kind === 'sniper' ? 1400 : 2400) * pitchJitter,
      now,
    );
    bp.Q.value = kind === 'sniper' ? 0.85 : 1.1;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(vol * 0.92, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.055, dur * 0.52));
    crack.connect(bp);
    bp.connect(crackGain);
    crackGain.connect(this.sfxGain);
    crack.start(now);
    crack.stop(now + dur + 0.02);

    // Layer C: Low-passed metallic bolt clack (delayed 22ms after muzzle transient)
    const boltOsc = this.ctx.createOscillator();
    const boltFilter = this.ctx.createBiquadFilter();
    const boltGain = this.ctx.createGain();
    boltOsc.type = 'triangle';
    boltOsc.frequency.setValueAtTime(860 * pitchJitter, now + 0.022);
    boltOsc.frequency.exponentialRampToValueAtTime(240, now + 0.068);
    boltFilter.type = 'lowpass';
    boltFilter.frequency.value = 1800;
    boltGain.gain.setValueAtTime(0.001, now + 0.022);
    boltGain.gain.linearRampToValueAtTime(vol * 0.28, now + 0.028);
    boltGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    boltOsc.connect(boltFilter);
    boltFilter.connect(boltGain);
    boltGain.connect(this.sfxGain);
    boltOsc.start(now + 0.022);
    boltOsc.stop(now + 0.085);
  }

  public playExplosion(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(70, now + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 1.0);

    const boom = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(95, now);
    boom.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    bg.gain.setValueAtTime(0.6, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    boom.connect(bg);
    bg.connect(this.sfxGain);
    boom.start(now);
    boom.stop(now + 0.72);
  }

  public playThunder(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 2.0);
  }

  public playFootstep(surface: 'dirt' | 'water' | 'stone'): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = surface === 'water' ? 'bandpass' : 'lowpass';
    filter.frequency.value = surface === 'water' ? 900 : surface === 'stone' ? 620 : 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(surface === 'water' ? 0.14 : 0.085, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'water' ? 0.16 : 0.07));
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.18);
  }

  public playDogSound(kind: 'bark' | 'happy' | 'alert'): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if ((kind === 'bark' || kind === 'alert') && this.playOptionalBuffer('koda_bark', 0.55, kind === 'alert' ? 1.12 : 1.0)) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const formant = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    formant.type = 'bandpass';
    formant.Q.value = kind === 'happy' ? 2.1 : 3.2;
    if (kind === 'bark' || kind === 'alert') {
      osc.type = 'sawtooth';
      const baseF = kind === 'alert' ? 260 : 195;
      osc.frequency.setValueAtTime(baseF * 0.9, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.18, now + 0.035);
      osc.frequency.exponentialRampToValueAtTime(98, now + 0.14);
      formant.frequency.setValueAtTime(520, now);
      formant.frequency.exponentialRampToValueAtTime(980, now + 0.04);
      formant.frequency.exponentialRampToValueAtTime(360, now + 0.15);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(formant);
      formant.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.18);
      // Breath transient puff for organic canine bark
      if (this.noiseBuffer) {
        const puff = this.ctx.createBufferSource();
        puff.buffer = this.noiseBuffer;
        const pFilter = this.ctx.createBiquadFilter();
        pFilter.type = 'bandpass';
        pFilter.frequency.value = 1100;
        const pg = this.ctx.createGain();
        pg.gain.setValueAtTime(0.09, now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        puff.connect(pFilter);
        pFilter.connect(pg);
        pg.connect(this.sfxGain);
        puff.start(now);
        puff.stop(now + 0.12);
      }
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.linearRampToValueAtTime(510, now + 0.11);
      osc.frequency.linearRampToValueAtTime(310, now + 0.24);
      formant.frequency.setValueAtTime(740, now);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(formant);
      formant.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.28);
    }
  }

  public playHeadshot(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Crisp twin metallic-gold harmonic chime + tight impact snap
    const freqs = [1180, 1760];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.032);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, now + idx * 0.032 + 0.09);
      g.gain.setValueAtTime(idx === 0 ? 0.24 : 0.18, now + idx * 0.032);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.032 + 0.14);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.032);
      osc.stop(now + idx * 0.032 + 0.16);
    });
  }

  public playUiTone(kind: 'click' | 'hit' | 'kill' | 'reload' | 'telegraph' | 'damage' | 'pickup' | 'headshot'): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (kind === 'headshot') {
      this.playHeadshot();
      return;
    }
    if (kind === 'reload' && this.playOptionalBuffer('reload', 0.55, 1.0)) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'hit') {
      // Crisp 2.8kHz wooden/metallic hitmarker tick (22ms)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2800, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.022);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    } else if (kind === 'kill') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.06);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    } else if (kind === 'telegraph') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.linearRampToValueAtTime(920, now + 0.25);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    } else if (kind === 'damage') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.2);
      g.gain.setValueAtTime(0.3, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (kind === 'reload') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.setValueAtTime(540, now + 0.08);
      g.gain.setValueAtTime(0.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === 'pickup') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(660, now + 0.07);
      osc.frequency.setValueAtTime(880, now + 0.14);
      g.gain.setValueAtTime(0.15, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(580, now);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    }
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /**
   * Restrained procedural cinematic audio cues for the official startup logo sequence.
   * Respects mute/volume settings and silently no-ops if browser autoplay blocks audio before first gesture.
   */
  public playLogoIntroCue(stage: 'open' | 'reveal' | 'transition'): void {
    if (this.muted || !this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (stage === 'open') {
      // Soft atmospheric dark sub-pad swell (D2 73.42 Hz + fifth 110 Hz)
      [73.42, 110.0].forEach((freq, i) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(240, now);
        filter.frequency.linearRampToValueAtTime(520, now + 0.9);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.14 : 0.05, now + 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 1.5);
      });
    } else if (stage === 'reveal') {
      // Restrained metallic crest reveal shimmer (D4, A4, F#5)
      const tones = [
        { freq: 293.66, vol: 0.09, dur: 1.15, type: 'triangle' as OscillatorType },
        { freq: 440.0, vol: 0.06, dur: 1.05, type: 'sine' as OscillatorType },
        { freq: 739.99, vol: 0.035, dur: 0.75, type: 'sine' as OscillatorType },
      ];
      tones.forEach((t, idx) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = t.type;
        osc.frequency.setValueAtTime(t.freq, now + idx * 0.04);
        g.gain.setValueAtTime(0.0001, now + idx * 0.04);
        g.gain.linearRampToValueAtTime(t.vol, now + idx * 0.04 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.04 + t.dur);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now + idx * 0.04);
        osc.stop(now + idx * 0.04 + t.dur + 0.05);
      });
    } else {
      // Gentle downward cinematic settle into trailer / main menu
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(329.63, now);
      osc.frequency.exponentialRampToValueAtTime(146.83, now + 0.45);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.52);
    }
  }

  public speakDialogue(
    speakerId: string,
    text: string,
    voiceLang: VoiceLanguage,
    bnText?: string,
    enText?: string,
    hiText?: string,
  ): void {
    if (this.muted) return;
    if (speakerId === 'koda') {
      this.playDogSound('happy');
      return;
    }
    bengaliVoice.speak({
      id: `dlg_${speakerId}_${Date.now()}`,
      priority: 'normal',
      speakerId,
      bnText: bnText ?? (voiceLang === 'bn' ? text : undefined),
      enText: enText ?? (voiceLang === 'en' ? text : undefined),
      hiText: hiText ?? (voiceLang === 'hi' ? text : undefined),
    });
  }

  public stopSpeech(): void {
    bengaliVoice.stopAll();
    this.clearVoiceDucking();
  }

  /**
   * Smoothly muffles global game audio via a low-pass filter when the player dives underwater.
   * depth01 = 0 (above surface -> 20kHz open), depth01 = 1 (deeply submerged -> 380Hz muffled).
   */
  public setUnderwaterMuffle(depth01: number): void {
    if (!this.ctx || !this.masterFilter) return;
    const clamped = Math.max(0, Math.min(1, depth01));
    const targetFreq = 20000 * Math.pow(380 / 20000, clamped);
    const now = this.ctx.currentTime;
    this.masterFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this.masterFilter.Q.setTargetAtTime(0.7 + clamped * 1.4, now, 0.08);
  }

  /**
   * Spatialized helicopter turbine hum + rhythmic low-frequency rotor blade-slap LFO
   * using Web Audio PannerNode (when supported) scaled by player distance and current rotor RPM.
   * Never touches BengaliVoiceEngine audio routing.
   */
  public setHelicopterSpatialAudio(
    proximity01: number,
    rpmNorm: number,
    heliPos?: { x: number; y: number; z: number },
    listenerPos?: { x: number; y: number; z: number },
    listenerForward?: { x: number; y: number; z: number },
  ): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const p = Math.max(0, Math.min(1, proximity01));
    const rpm = Math.max(0, Math.min(1, rpmNorm));
    const now = this.ctx.currentTime;

    if (p < 0.02 || rpm < 0.06) {
      if (this.heliGain) {
        this.heliGain.gain.setTargetAtTime(0.0001, now, 0.14);
      }
      return;
    }

    if (!this.heliGain) {
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      const rotorOsc = this.ctx.createOscillator();
      rotorOsc.type = 'sawtooth';
      rotorOsc.frequency.value = 38;

      const rotorFilter = this.ctx.createBiquadFilter();
      rotorFilter.type = 'lowpass';
      rotorFilter.frequency.value = 185;

      const turbineOsc = this.ctx.createOscillator();
      turbineOsc.type = 'triangle';
      turbineOsc.frequency.value = 240;

      const turbineGain = this.ctx.createGain();
      turbineGain.gain.value = 0.16;

      // Rhythmic blade-slap AM modulation
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 11;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 0.04;

      rotorOsc.connect(rotorFilter);
      rotorFilter.connect(gain);
      turbineOsc.connect(turbineGain);
      turbineGain.connect(gain);
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);

      if (typeof this.ctx.createPanner === 'function') {
        try {
          const panner = this.ctx.createPanner();
          panner.panningModel = 'equalpower';
          panner.distanceModel = 'inverse';
          panner.refDistance = 8;
          panner.maxDistance = 85;
          panner.rolloffFactor = 1.1;
          gain.connect(panner);
          panner.connect(this.sfxGain);
          this.heliPanner = panner;
        } catch {
          gain.connect(this.sfxGain);
        }
      } else {
        gain.connect(this.sfxGain);
      }

      rotorOsc.start(now);
      turbineOsc.start(now);
      lfo.start(now);

      this.heliRotorOsc = rotorOsc;
      this.heliTurbineOsc = turbineOsc;
      this.heliRotorLfo = lfo;
      this.heliRotorLfoGain = lfoGain;
      this.heliGain = gain;
    }

    if (this.heliPanner && heliPos) {
      if (this.heliPanner.positionX) {
        this.heliPanner.positionX.setTargetAtTime(heliPos.x, now, 0.05);
        this.heliPanner.positionY.setTargetAtTime(heliPos.y, now, 0.05);
        this.heliPanner.positionZ.setTargetAtTime(heliPos.z, now, 0.05);
      } else {
        this.heliPanner.setPosition(heliPos.x, heliPos.y, heliPos.z);
      }
    }
    if (listenerPos && this.ctx.listener) {
      const l = this.ctx.listener;
      if (l.positionX) {
        l.positionX.setTargetAtTime(listenerPos.x, now, 0.05);
        l.positionY.setTargetAtTime(listenerPos.y, now, 0.05);
        l.positionZ.setTargetAtTime(listenerPos.z, now, 0.05);
      }
      if (listenerForward && l.forwardX) {
        l.forwardX.setTargetAtTime(listenerForward.x, now, 0.05);
        l.forwardY.setTargetAtTime(listenerForward.y, now, 0.05);
        l.forwardZ.setTargetAtTime(listenerForward.z, now, 0.05);
      }
    }

    const level = Math.min(0.18, p * p * (0.045 + rpm * 0.145));
    this.heliGain.gain.setTargetAtTime(level, now, 0.12);
    this.heliRotorOsc?.frequency.setTargetAtTime(26 + rpm * 34, now, 0.12);
    this.heliTurbineOsc?.frequency.setTargetAtTime(160 + rpm * 290, now, 0.12);
    this.heliRotorLfo?.frequency.setTargetAtTime(4.5 + rpm * 12.5, now, 0.12);
    this.heliRotorLfoGain?.gain.setTargetAtTime(level * 0.42, now, 0.12);
  }

  public dispose(): void {
    if (this.lifecycleBound) {
      this.lifecycleBound = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.boundVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', this.boundAppBackgrounded);
        window.removeEventListener('toi-app-backgrounded', this.boundAppBackgrounded);
        window.removeEventListener('toi-app-resumed', this.boundAppResumed);
      }
    }
    this.stopSpeech();
    this.clearVoiceDucking();
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.rainNode?.stop();
      this.engineOsc?.stop();
      this.heliRotorOsc?.stop();
      this.heliTurbineOsc?.stop();
      this.heliRotorLfo?.stop();
      this.heliPanner?.disconnect();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.masterFilter = null;
    this.heliGain = null;
    this.heliPanner = null;
    this.heliRotorOsc = null;
    this.heliTurbineOsc = null;
    this.heliRotorLfo = null;
    this.heliRotorLfoGain = null;
  }
}
