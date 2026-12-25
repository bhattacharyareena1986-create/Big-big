import { Capacitor } from '@capacitor/core';
import type {
  VoiceEngineErrorCode,
  VoiceEngineStatus,
  VoiceGender,
  VoiceLanguage,
  VoiceLiveStatusLabel,
  VoiceLocale,
  VoiceNarrationStyle,
  VoicePriority,
  VoiceProfileId,
  VoiceProviderId,
  VoiceRuntimeEngineStatus,
} from './types';

export const VOICE_SETTINGS_STORAGE_KEY = 'toi_voice_settings_v1';
export const NEURAL_VOICE_CONFIG_STORAGE_KEY = 'toi_neural_voice_config_v1';
export const NEURAL_VOICE_CACHE_DB_NAME = 'toi_neural_voice_cache_v1';
export const NEURAL_VOICE_CACHE_VERSION = 2;
export const VOICE_STYLE_BLUEPRINT_VERSION = 'v10.3-neural-38-flash';

export const MALE_CALIBRATED_PITCH = 0.98;
export const FEMALE_CALIBRATED_PITCH = 1.0;
export const LOCKED_SPEECH_RATE = 1.0;
export const MIN_SPEECH_RATE = 0.85;
export const MAX_SPEECH_RATE = 1.15;

// Unified original Bengali calibration sentence for side-by-side Male vs Female studio comparison
export const VOICE_PREVIEW_CALIBRATION_BN =
  'স্বাগতম। আমি তোমার সহায়ক কণ্ঠ-নির্দেশক। প্রয়োজনীয় তথ্য তোমাকে পরিষ্কারভাবে জানাব।';
export const VOICE_PREVIEW_CALIBRATION_EN =
  'Welcome. I am your tactical voice guide. I will deliver essential mission information clearly.';
export const VOICE_PREVIEW_CALIBRATION_HI =
  'स्वागत है। मैं आपका सहायक वॉइस गाइड हूँ। आवश्यक मिशन जानकारी आपको स्पष्ट रूप से दूँगा।';

// Live Settings tactical test sentence (100% original Throne of Immortals Bengali + English tactical dialogue)
export const VOICE_TACTICAL_TEST_LINE_BN =
  'কমান্ডার, KAVACH Tactical System সক্রিয়। রেড জোনের পরিস্থিতি পর্যবেক্ষণ করা হচ্ছে। তোমার পরবর্তী Mission Objective-এর জন্য প্রস্তুত হও।';
export const VOICE_TACTICAL_TEST_LINE_EN =
  'Commander, KAVACH Tactical System is active. Monitoring Red Zone conditions. Prepare for your next Mission Objective.';
export const VOICE_TACTICAL_TEST_LINE_HI =
  'कमांडर, KAVACH Tactical System सक्रिय है। रेड ज़ोन की स्थिति पर नज़र रखी जा रही है। अपने अगले Mission Objective के लिए तैयार रहो।';

// Legacy tactical system test line (retained for backward compatibility with existing unit tests)
export const VOICE_TEST_LINE_BN =
  'কমান্ডার, কভচ ট্যাকটিক্যাল সিস্টেম অনলাইন। মিশনের জন্য প্রস্তুত হোন!';
export const VOICE_TEST_LINE_EN =
  'Commander, KAVACH tactical system is online. Prepare for mission deployment!';
export const VOICE_TEST_LINE_HI =
  'कमांडर, कवच टैक्टिकल सिस्टम ऑनलाइन है। मिशन के लिए तैयार हो जाइए!';

export const AUDIO_SETTINGS_TEST_LINE_BN =
  'কমান্ডার, বাংলা ভয়েস সিস্টেম একদম ঠিকঠাক কাজ করছে।';

export interface CharacterVoiceProfile {
  speakerId:
    | 'narrator'
    | 'hero'
    | 'kaelen'
    | 'mira'
    | 'female'
    | 'viper'
    | 'viktor'
    | 'kavach'
    | 'kavach_ai'
    | 'koda'
    | 'koda_radio'
    | 'radio';
  rate: number;
  pitch: number;
  gender: VoiceGender;
}

export const CHARACTER_VOICE_PROFILES: Readonly<Record<string, CharacterVoiceProfile>> = {
  narrator: { speakerId: 'narrator', rate: 0.93, pitch: 0.94, gender: 'male' },
  hero: { speakerId: 'hero', rate: 0.96, pitch: 0.92, gender: 'male' },
  kaelen: { speakerId: 'kaelen', rate: 0.96, pitch: 0.92, gender: 'male' },
  mira: { speakerId: 'mira', rate: 0.96, pitch: 1.06, gender: 'female' },
  female: { speakerId: 'female', rate: 0.96, pitch: 1.06, gender: 'female' },
  viper: { speakerId: 'viper', rate: 1.02, pitch: 0.98, gender: 'male' },
  viktor: { speakerId: 'viktor', rate: 0.94, pitch: 0.86, gender: 'male' },
  kavach: { speakerId: 'kavach', rate: 1.0, pitch: 1.04, gender: 'male' },
  kavach_ai: { speakerId: 'kavach_ai', rate: 0.97, pitch: 1.0, gender: 'male' },
  koda: { speakerId: 'koda', rate: 1.0, pitch: 1.04, gender: 'male' },
  koda_radio: { speakerId: 'koda_radio', rate: 1.0, pitch: 1.03, gender: 'male' },
  radio: { speakerId: 'radio', rate: 1.0, pitch: 1.04, gender: 'male' },
};

export function resolveCharacterVoiceProfile(speakerId?: string): CharacterVoiceProfile | null {
  if (!speakerId) return null;
  const key = speakerId.trim().toLowerCase();
  return CHARACTER_VOICE_PROFILES[key] ?? null;
}

/**
 * Adds subtle natural clause micro-pause spacing around Bengali dari (`।`), em-dashes (`—`),
 * and commas so Android/Web TTS breathes naturally without rushing sentences together.
 */
export function formatTextWithNaturalClausePauses(text: string): string {
  return String(text ?? '')
    .replace(/\s*।\s*/g, '। ')
    .replace(/\s*—\s*/g, ', ')
    .replace(/,\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatActiveVoiceTierBadge(provider: VoiceProviderId): 'NATIVE ANDROID TTS' | 'WEB SPEECH' | 'SUBTITLE FALLBACK' {
  if (provider === 'android_native_tts') return 'NATIVE ANDROID TTS';
  if (provider === 'web_speech' || provider === 'gemini_neural_tts' || provider === 'cached_studio_audio') {
    return 'WEB SPEECH';
  }
  return 'SUBTITLE FALLBACK';
}

export interface VoiceProfile {
  id: VoiceProfileId;
  label: string;
  labelBn: string;
  gender: VoiceGender;
  neuralVoiceName: 'Charon' | 'Kore';
  fallbackVoiceName: 'Achird' | 'Aoede';
  calibratedPitch: number;
  lockedRate: number;
  registerDescription: string;
  deliverySummary: string;
}

export const VOICE_PROFILES: Readonly<Record<VoiceProfileId, VoiceProfile>> = {
  ref_male_bn: {
    id: 'ref_male_bn',
    label: 'Reference-Matched Male',
    labelBn: 'রেফারেন্স-ম্যাচড পুরুষ',
    gender: 'male',
    neuralVoiceName: 'Charon',
    fallbackVoiceName: 'Achird',
    calibratedPitch: MALE_CALIBRATED_PITCH,
    lockedRate: LOCKED_SPEECH_RATE,
    registerDescription: 'Natural steady mid-low male register (~144–153 Hz reference center), calm authority without artificial bass boom.',
    deliverySummary: 'Warm studio clarity · Measured phrase rhythm · Natural Bengali cadence · 100% loudness parity',
  },
  ref_female_bn: {
    id: 'ref_female_bn',
    label: 'Reference-Matched Female',
    labelBn: 'রেফারেন্স-ম্যাচড মহিলা',
    gender: 'female',
    neuralVoiceName: 'Kore',
    fallbackVoiceName: 'Aoede',
    calibratedPitch: FEMALE_CALIBRATED_PITCH,
    lockedRate: LOCKED_SPEECH_RATE,
    registerDescription: 'Natural steady mid-register female voice sharing the exact same rhythm, warmth, and articulation signature.',
    deliverySummary: 'Warm studio clarity · Measured phrase rhythm · Natural Bengali cadence · 100% loudness parity',
  },
};

export const REFERENCE_VOICE_STYLE_BLUEPRINT = {
  version: VOICE_STYLE_BLUEPRINT_VERSION,
  referenceTarget: {
    sourceFormat: 'Mono AAC 48 kHz (preliminary reference metadata)',
    referenceLoudnessLufs: -26,
    referenceLoudnessRangeLu: 3.9,
    referenceTruePeakDbfs: -5.1,
    referenceMedianPitchHz: '144–153 Hz (preliminary sampled sections)',
    deliveryStyle: 'Calm, confident, warm, articulate storytelling narrator with steady phrase pacing and restrained emotion.',
  },
  enhancementProfile: {
    targetOutputLoudnessLufs: -16,
    targetLoudnessRangeLu: 3.8,
    truePeakCeilingDbfs: -1.0,
    dspChainForDecodedPcm: [
      '80 Hz high-pass filter (sub-rumble cleanup)',
      '+1.5 dB peaking @ 180 Hz (natural vocal body & warmth)',
      '+2.5 dB peaking @ 3000 Hz, Q=1.2 (crisp Bengali consonant intelligibility)',
      '-1.5 dB high-shelf @ 6500 Hz (gentle sibilance control)',
      '3.2:1 gentle dynamics compressor @ -18 dB threshold (controlled ~3.8 LU consistency)',
      '20:1 transparent peak limiter @ -1.0 dB ceiling (zero clipping)',
    ],
    bgmDuckingDb: -10,
    bgmRestoreFadeMs: 300,
  },
  sharedDeliverySignature: {
    speechRate: LOCKED_SPEECH_RATE,
    cinematicPausesMs: { comma: 110, period: 240, dramatic: 280 },
    fastTacticalPausesMs: { comma: 60, period: 120, dramatic: 140 },
    styleLockDefault: true,
    supportedLocales: ['bn-IN', 'bn-BD', 'en-US', 'hi-IN'] as readonly VoiceLocale[],
  },
} as const;

export function resolveProfileForGender(gender: VoiceGender): VoiceProfile {
  return gender === 'female' ? VOICE_PROFILES.ref_female_bn : VOICE_PROFILES.ref_male_bn;
}

export function resolveLocaleForLanguage(
  language: VoiceLanguage,
  preferredLocale?: VoiceLocale,
): VoiceLocale {
  if (language === 'bn') {
    return preferredLocale === 'bn-BD' ? 'bn-BD' : 'bn-IN';
  }
  if (language === 'hi') return 'hi-IN';
  return 'en-US';
}

export function formatVoiceProviderLabel(provider: VoiceProviderId): string {
  switch (provider) {
    case 'gemini_neural_tts':
      return 'Gemini Neural Studio (gemini-3.8-flash-tts)';
    case 'cached_studio_audio':
      return 'Neural Studio (Cached Offline · IndexedDB)';
    case 'android_native_tts':
      return 'AndroidNativeTTS (Offline Fallback)';
    case 'web_speech':
      return 'Web Speech Synthesis (Offline Fallback)';
    default:
      return 'Subtitle Only (Black Bengali Comms Box)';
  }
}

export interface PersistedVoiceSettings {
  enabled: boolean;
  gender: VoiceGender;
  profileId: VoiceProfileId;
  locale: VoiceLocale;
  styleLock: boolean;
  volume: number; // 0.0 to 1.5 (0% to 150%, default 0.95)
  rate: number; // 0.85 to 1.15 (default 1.0)
  useNeuralEngine: boolean;
  narrationStyle: VoiceNarrationStyle;
  autoDuck: boolean;
  subtitlesEnabled: boolean;
  language: VoiceLanguage;
  preferredVoiceURI?: string;
}

export const DEFAULT_PERSISTED_VOICE_SETTINGS: PersistedVoiceSettings = {
  enabled: true,
  gender: 'male',
  profileId: 'ref_male_bn',
  locale: 'bn-IN',
  styleLock: true,
  volume: 0.95,
  rate: 1.0,
  useNeuralEngine: true,
  narrationStyle: 'cinematic_enhanced',
  autoDuck: true,
  subtitlesEnabled: true,
  language: 'bn',
};

export interface VoiceDescriptor {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default?: boolean;
  gender?: VoiceGender | 'neutral';
}

export interface VoiceSpeakRequest {
  id: string;
  ruleId?: string;
  priority: VoicePriority;
  bnText?: string;
  enText?: string;
  hiText?: string;
  speakerId?: string;
  clipId?: string;
  gender?: VoiceGender;
  rate?: number;
  pitch?: number;
  expiresAt?: number;
}

export interface VoiceClauseChunk {
  text: string;
  delimiter: string;
  pauseAfterMs: number;
}

export interface VoiceParityParameters {
  gender: VoiceGender;
  profileId: VoiceProfileId;
  rate: number;
  pitch: number;
  utteranceVolume: number;
  gainMultiplier: number;
  pauseScale: number;
}

export interface StudioVocalMasteringChain {
  input: BiquadFilterNode;
  highpass80Hz: BiquadFilterNode;
  warmth180Hz: BiquadFilterNode;
  presence3000Hz: BiquadFilterNode;
  deEssShelf6500Hz: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  limiter: DynamicsCompressorNode;
  outputGain: GainNode;
}

export interface VoiceClipCacheEntry {
  key: string;
  narrationId: string;
  profileId: VoiceProfileId;
  locale: VoiceLocale;
  styleVersion: string;
  textHash: string;
  encoding: string;
  provider: VoiceProviderId;
  voiceName: string;
  wavBytes: ArrayBuffer;
  byteLength: number;
  cachedAt: number;
}

export interface VoiceProviderStatus {
  neuralConfigured: boolean;
  model: string;
  reason: string;
  checkedAt: number;
}

export type VoiceDetailedStatus =
  | 'READY'
  | 'INITIALIZING'
  | 'SPEAKING'
  | 'NEURAL_TTS_READY'
  | 'BENGALI_VOICE_AVAILABLE'
  | 'BENGALI_VOICE_MISSING'
  | 'NATIVE_TTS_UNAVAILABLE'
  | 'WEB_TTS_FALLBACK'
  | 'SUBTITLE_ONLY'
  | 'ERROR'
  | 'MUTED';

export interface VoiceAvailabilitySnapshot {
  supported: boolean;
  status: VoiceEngineStatus;
  detailedStatus: VoiceDetailedStatus;
  liveStatusLabel: VoiceLiveStatusLabel;
  lastErrorCode: VoiceEngineErrorCode;
  statusMessageBn: string;
  language: VoiceLanguage;
  locale: VoiceLocale;
  gender: VoiceGender;
  profileId: VoiceProfileId;
  profileLabel: string;
  activeVoiceId: string;
  styleLock: boolean;
  styleVersion: string;
  activeProvider: VoiceProviderId;
  activeProviderLabel: string;
  lastEngineStatus: VoiceRuntimeEngineStatus;
  useNeuralEngine: boolean;
  neuralBackendConfigured: boolean;
  neuralBackendModel: string;
  neuralBackendReason: string;
  cachedClipCount: number;
  indexedDbClipCount: number;
  indexedDbTotalBytes: number;
  indexedDbAvailable: boolean;
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
  lastCacheResult: 'idle' | 'cached' | 'quota-exceeded' | 'unavailable';
  hasLastPreview: boolean;
  narrationStyle: VoiceNarrationStyle;
  autoDuck: boolean;
  volume: number;
  rate: number;
  enabled: boolean;
  muted: boolean;
  selectedVoice: VoiceDescriptor | null;
  matchingVoices: VoiceDescriptor[];
  allVoicesCount: number;
  bengaliVoiceAvailable: boolean;
  bengaliVoiceDataMissing: boolean;
  maleAvailable: boolean;
  femaleAvailable: boolean;
  effectiveVolumeCapPct: 100 | 150;
  discoveredAndroidVoiceCount: number;
  activeClauseText: string | null;
}

export interface VoiceTestResult {
  started: boolean;
  reason: string;
  voiceName: string | null;
  lang: string | null;
  gender: VoiceGender;
  profileId: VoiceProfileId;
  provider: VoiceProviderId;
  engineStatus?: VoiceRuntimeEngineStatus;
  errorCode?: VoiceEngineErrorCode;
  cached?: boolean;
  durationSec?: number;
  estimatedLoudnessDb?: number;
  rate: number;
  pitch: number;
  volume: number;
}

export interface DiscoveredAndroidVoice {
  name: string;
  locale: string;
  quality: number;
  latency: number;
  networkRequired: boolean;
  installed: boolean;
  gender: VoiceGender | 'unclassified';
  features: string[];
}

export interface AndroidNativeTTSBridge {
  isAvailable(): boolean;
  hasBengaliVoice(): boolean;
  getEngineInfo?(): string;
  getVoices?(): string;
  getSelectedVoice?(): string;
  selectVoice?(voiceId: string): boolean;
  getVoiceStatus?(): string;
  speak(text: string, genderOrLang: string, rate: number, pitch: number, volume?: number): boolean;
  speakQueued?(
    text: string,
    gender: string,
    language: string,
    rate: number,
    pitch: number,
    volume: number,
  ): boolean;
  speakWithQueue?(
    text: string,
    gender: string,
    language: string,
    rate: number,
    pitch: number,
    volume: number,
    flush: boolean,
  ): boolean;
  setPreferredGender?(gender: string): boolean;
  stop(): void;
}

export type AndroidNativeTtsEventType =
  | 'native-tts-ready'
  | 'native-tts-unavailable'
  | 'native-tts-start'
  | 'native-tts-done'
  | 'native-tts-error'
  | 'native-tts-stopped'
  | 'native-tts-language-unavailable';

export interface AndroidNativeTtsEvent {
  type: AndroidNativeTtsEventType;
  utteranceId?: string;
  status?: string;
  langTag?: string;
  gender?: string;
  available?: boolean;
  hasBengaliVoice?: boolean;
  errorCode?: number;
  interrupted?: boolean;
}

export const ANDROID_NATIVE_TTS_EVENT = 'android-native-tts';

declare global {
  interface Window {
    AndroidNativeTTS?: AndroidNativeTTSBridge;
  }
}

/**
 * Deterministic 32-bit FNV-1a hash for voice clip cache integrity & invalidation.
 */
export function hashVoiceText(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildVoiceCacheKey(params: {
  narrationId: string;
  profileId: VoiceProfileId;
  locale: VoiceLocale;
  narrationStyle: VoiceNarrationStyle;
  text: string;
  styleVersion?: string;
}): string {
  const ver = params.styleVersion || VOICE_STYLE_BLUEPRINT_VERSION;
  const textHash = hashVoiceText(params.text.trim());
  return `${ver}|${params.profileId}|${params.locale}|${params.narrationStyle}|${params.narrationId}|${textHash}`;
}

export interface WavHeaderInfo {
  valid: boolean;
  sampleRate: number;
  channels: number;
  bitDepth: number;
  audioFormat: number;
  dataOffset: number;
  dataByteLength: number;
}

/**
 * Safely parses a RIFF/WAVE header by walking sub-chunks (`fmt `, `LIST`, `JUNK`, `bext`, `data`, etc.),
 * so WAV files with extra metadata chunks beyond 44 bytes are parsed accurately and never misread as raw PCM.
 */
export function parseWavHeaderInfo(buf: ArrayBuffer): WavHeaderInfo {
  const invalid: WavHeaderInfo = {
    valid: false,
    sampleRate: 0,
    channels: 0,
    bitDepth: 0,
    audioFormat: 0,
    dataOffset: 0,
    dataByteLength: 0,
  };
  if (!buf || buf.byteLength < 44) return invalid;
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // RIFF....WAVE
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x41 ||
    bytes[10] !== 0x56 ||
    bytes[11] !== 0x45
  ) {
    return invalid;
  }

  let offset = 12;
  let fmtFound = false;
  let dataFound = false;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataOffset = 0;
  let dataByteLength = 0;

  while (offset + 8 <= buf.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;
    if (bodyStart > buf.byteLength) break;

    if (chunkId === 'fmt ' && bodyStart + 16 <= buf.byteLength) {
      audioFormat = view.getUint16(bodyStart, true);
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitDepth = view.getUint16(bodyStart + 14, true);
      fmtFound = sampleRate > 0 && channels > 0 && bitDepth > 0;
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataByteLength = Math.min(chunkSize, Math.max(0, buf.byteLength - bodyStart));
      dataFound = dataByteLength > 0;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    const nextOffset = bodyStart + paddedSize;
    if (nextOffset <= offset) break;
    offset = nextOffset;
    if (fmtFound && dataFound) break;
  }

  if (!fmtFound || !dataFound) return invalid;
  return {
    valid: true,
    sampleRate,
    channels,
    bitDepth,
    audioFormat,
    dataOffset,
    dataByteLength,
  };
}

export function isValidWavBuffer(buf: ArrayBuffer): boolean {
  if (!buf || buf.byteLength < 44) return false;
  const view = new Uint8Array(buf, 0, 12);
  // RIFF....WAVE header validation
  return (
    view[0] === 0x52 &&
    view[1] === 0x49 &&
    view[2] === 0x46 &&
    view[3] === 0x46 &&
    view[8] === 0x57 &&
    view[9] === 0x41 &&
    view[10] === 0x56 &&
    view[11] === 0x45
  );
}

/**
 * Detects whether an audio buffer has an encapsulated WAV (RIFF/WAVE) or MP3 (ID3 / MPEG sync) header
 * versus raw 24 kHz LINEAR16 PCM16 samples returned directly by Gemini TTS.
 */
export function hasWavOrMp3Header(buf: ArrayBuffer): boolean {
  if (!buf || buf.byteLength < 4) return false;
  if (isValidWavBuffer(buf)) return true;
  const view = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  // ID3 tag header ("ID3")
  if (view[0] === 0x49 && view[1] === 0x44 && view[2] === 0x33) return true;
  // MPEG audio frame sync (0xFF 0xE0 mask)
  if (view[0] === 0xff && (view[1] & 0xe0) === 0xe0) return true;
  // OggS container
  if (view[0] === 0x4f && view[1] === 0x67 && view[2] === 0x67 && view[3] === 0x53) return true;
  return false;
}

/**
 * Converts raw signed 16-bit Little-Endian PCM bytes (LINEAR16 24kHz mono) into normalized Float32 [-1.0, 1.0].
 */
export function pcm16LittleEndianToFloat32(buf: ArrayBuffer): Float32Array<ArrayBuffer> {
  if (buf.byteLength % 2 !== 0) {
    throw new Error(`Invalid PCM16 byte length (${buf.byteLength}): expected an even byte count.`);
  }
  const sampleCount = buf.byteLength / 2;
  const floatSamples = new Float32Array(new ArrayBuffer(sampleCount * 4));
  const dataView = new DataView(buf);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = dataView.getInt16(i * 2, true);
    floatSamples[i] = int16 / 32768.0;
  }
  return floatSamples;
}

const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Strict, validated raw PCM16 base64 -> Web Audio `AudioBuffer` converter (24 kHz mono signed 16-bit LE).
 * Rejects empty input, malformed base64, odd byte lengths, and invalid sample rates explicitly.
 */
export function pcm16Base64ToAudioBuffer(
  audioContext: Pick<BaseAudioContext, 'createBuffer'>,
  base64: string,
  sampleRate = 24000,
): AudioBuffer {
  if (typeof base64 !== 'string') {
    throw new Error('PCM16 base64 payload must be a string.');
  }
  const compact = base64.replace(/\s+/g, '');
  if (!compact) {
    throw new Error('PCM16 base64 payload is empty.');
  }
  if (compact.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(compact)) {
    throw new Error('Malformed base64 payload for PCM16 audio.');
  }
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new Error(`Unsupported PCM16 sample rate: ${sampleRate}`);
  }

  const rawBuf = base64ToArrayBuffer(compact);
  if (!rawBuf || rawBuf.byteLength === 0) {
    throw new Error('Failed to decode PCM16 base64 payload.');
  }
  if (rawBuf.byteLength % 2 !== 0) {
    throw new Error(`PCM16 buffer has odd byte length (${rawBuf.byteLength}); cannot decode signed 16-bit samples.`);
  }

  const float32 = pcm16LittleEndianToFloat32(rawBuf);
  if (float32.length === 0) {
    throw new Error('Raw PCM16 buffer contained zero samples.');
  }

  const audioBuffer = audioContext.createBuffer(1, float32.length, sampleRate);
  if (typeof audioBuffer.copyToChannel === 'function') {
    audioBuffer.copyToChannel(float32, 0);
  } else {
    audioBuffer.getChannelData(0).set(float32);
  }
  return audioBuffer;
}

export interface EstimatedLoudnessReport {
  rmsDbfs: number;
  peakDbfs: number;
  estimatedLoudnessDb: number;
  recommendedGain: number;
  targetLoudnessDb: number;
  truePeakCeilingDbfs: number;
  durationSec: number;
  isEstimated: true;
}

/**
 * Computes sample-level RMS dBFS and peak dBFS on a decoded `AudioBuffer`, returning a bounded
 * pre-playback loudness normalization gain toward `-16 dB` estimated loudness while respecting
 * a `-1.0 dBFS` sample-peak ceiling. Honestly labeled `isEstimated: true` (RMS approximation,
 * not K-weighted ITU-R BS.1770 / EBU R128 LUFS).
 */
export function analyzeAudioBufferLoudness(
  buffer: Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'>,
  targetLoudnessDb = -16,
  truePeakCeilingDbfs = -1.0,
): EstimatedLoudnessReport {
  const channels = Math.max(1, buffer.numberOfChannels);
  const length = Math.max(0, buffer.length);
  const durationSec = buffer.sampleRate > 0 ? length / buffer.sampleRate : 0;

  let sumSq = 0;
  let activeSamples = 0;
  let peak = 0;
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const s = data[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      // Active speech gate (~ -55 dBFS) avoids diluting RMS with leading/trailing silence
      if (abs >= 0.0018) {
        sumSq += s * s;
        activeSamples++;
      }
    }
  }

  const totalCount = activeSamples > 0 ? activeSamples : Math.max(1, length * channels);
  const rms = Math.sqrt(sumSq / totalCount);
  const rmsDbfs = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
  const peakDbfs = peak > 1e-6 ? 20 * Math.log10(peak) : -96;

  // Compute bounded gain to reach targetLoudnessDb without exceeding truePeakCeilingDbfs
  let gainDb = 0;
  if (rmsDbfs > -60 && peakDbfs > -60) {
    const desiredGainDb = targetLoudnessDb - rmsDbfs;
    const maxSafeGainDb = truePeakCeilingDbfs - peakDbfs;
    gainDb = Math.max(-9, Math.min(9, Math.min(desiredGainDb, maxSafeGainDb)));
  }
  const recommendedGain = Math.pow(10, gainDb / 20);

  return {
    rmsDbfs: Number(rmsDbfs.toFixed(2)),
    peakDbfs: Number(peakDbfs.toFixed(2)),
    estimatedLoudnessDb: Number(rmsDbfs.toFixed(2)),
    recommendedGain: Number(recommendedGain.toFixed(4)),
    targetLoudnessDb,
    truePeakCeilingDbfs,
    durationSec: Number(durationSec.toFixed(3)),
    isEstimated: true,
  };
}

/**
 * Hybrid Web Audio decoder:
 * - Decodes WAV (including extra-chunk RIFF/WAVE) / MP3 / OGG buffers with `ctx.decodeAudioData`.
 * - Decodes raw 24 kHz mono signed 16-bit LE PCM buffers directly into an `AudioBuffer`.
 */
export async function decodeNeuralAudioBuffer(
  ctx: AudioContext,
  buf: ArrayBuffer,
  pcmSampleRate = 24000,
): Promise<AudioBuffer> {
  if (!buf || buf.byteLength < 16) {
    throw new Error('Neural audio buffer is too small to decode');
  }
  if (hasWavOrMp3Header(buf)) {
    const wavInfo = isValidWavBuffer(buf) ? parseWavHeaderInfo(buf) : null;
    try {
      return await ctx.decodeAudioData(buf.slice(0));
    } catch (decodeErr) {
      // Fallback for valid PCM16 WAV buffers if a headless WebView decoder rejects a custom chunk
      if (wavInfo && wavInfo.valid && wavInfo.audioFormat === 1 && wavInfo.bitDepth === 16 && wavInfo.channels === 1) {
        const pcmSlice = buf.slice(wavInfo.dataOffset, wavInfo.dataOffset + wavInfo.dataByteLength);
        const float32 = pcm16LittleEndianToFloat32(pcmSlice);
        const audioBuffer = ctx.createBuffer(1, float32.length, wavInfo.sampleRate);
        audioBuffer.copyToChannel(float32, 0);
        return audioBuffer;
      }
      throw decodeErr;
    }
  }
  const float32 = pcm16LittleEndianToFloat32(buf);
  if (float32.length === 0) {
    throw new Error('Raw PCM16 buffer contained zero samples');
  }
  const audioBuffer = ctx.createBuffer(1, float32.length, pcmSampleRate);
  audioBuffer.copyToChannel(float32, 0);
  return audioBuffer;
}

const INLINE_PROSODY_TAG_REGEX = /<(?:short pause|long pause|breath|sigh|laugh|gasp)>/gi;

/**
 * Strips any internal TTS prosody tags so visible Bengali/English subtitles remain 100% clean.
 */
export function stripVoiceProsodyTags(text: string): string {
  return (text || '')
    .replace(INLINE_PROSODY_TAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formats Bengali script for Gemini Neural TTS by inserting clean `<short pause>` prosody cues
 * after Bengali danda (`।`) and dramatic em-dashes (`—`) without altering any words.
 */
export function formatBengaliNeuralText(text: string): string {
  const cleaned = stripVoiceProsodyTags(text);
  if (!cleaned) return '';
  return cleaned
    .replace(/।(?!\s*<short pause>)/g, '। <short pause> ')
    .replace(/—(?!\s*<short pause>)/g, ' — <short pause> ')
    .replace(/\s+/g, ' ')
    .replace(/\s*<short pause>\s*$/g, '')
    .trim();
}

export interface PreparedNarrationText {
  cleanSubtitleText: string;
  synthesisText: string;
  styleDirective: string;
  language: VoiceLocale;
  pacingMode: VoiceNarrationStyle;
  estimatedPhraseBoundaries: VoiceClauseChunk[];
}

export function describeSpeechRateForStyle(rate: number): string {
  if (rate <= 0.9) return 'at a deliberately slower, calm storytelling pace';
  if (rate <= 0.96) return 'at a slightly slower, measured speaking pace';
  if (rate >= 1.1) return 'at a crisp, energetic brisk tactical pace';
  if (rate >= 1.04) return 'at a slightly brisker, focused pace';
  return 'at a natural, steady measured speaking pace';
}

/**
 * Deterministic punctuation-aware narration preparer:
 * - `cleanSubtitleText` NEVER contains `<short pause>`, `<long pause>`, `<breath>`, or `<sigh>` tags.
 * - `synthesisText` adds controlled `<short pause>` cues after Bengali `।` and `—` for Gemini Neural TTS.
 * - `styleDirective` encodes locale, gender register parity, narration style, and pace (`0.85`–`1.15`).
 */
export function prepareNarrationText(
  rawText: string,
  options?: {
    gender?: VoiceGender;
    locale?: VoiceLocale;
    pacingMode?: VoiceNarrationStyle;
    rate?: number;
  },
): PreparedNarrationText {
  const gender: VoiceGender = options?.gender === 'female' ? 'female' : 'male';
  const locale: VoiceLocale = options?.locale ?? 'bn-IN';
  const pacingMode: VoiceNarrationStyle =
    options?.pacingMode === 'fast_tactical' ? 'fast_tactical' : 'cinematic_enhanced';
  const rate =
    typeof options?.rate === 'number' && Number.isFinite(options.rate)
      ? Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, options.rate))
      : LOCKED_SPEECH_RATE;

  const cleanSubtitleText = stripVoiceProsodyTags((rawText || '').replace(/[*“”]/g, ''));
  const synthesisText = formatBengaliNeuralText(cleanSubtitleText);
  const profile = resolveProfileForGender(gender);
  const paceClause = describeSpeechRateForStyle(rate);
  const langClause =
    locale === 'bn-BD'
      ? 'Natural Standard Bangladeshi Bengali (bn-BD)'
      : locale === 'en-US'
        ? 'Clear tactical English (en-US)'
        : locale === 'hi-IN'
          ? 'Natural Standard Hindi (hi-IN)'
          : 'Natural West Bengal Standard Bengali (bn-IN)';

  const styleDirective = `${langClause} ${paceClause}, warm studio broadcast clarity, seamless Bengali-English code-switching, ${profile.registerDescription}`;
  const estimatedPhraseBoundaries = chunkBengaliScriptIntoClauses(cleanSubtitleText, pacingMode);

  return {
    cleanSubtitleText,
    synthesisText,
    styleDirective,
    language: locale,
    pacingMode,
    estimatedPhraseBoundaries,
  };
}

export interface NeuralCacheKeyInput {
  gender: VoiceGender;
  voiceId: string;
  language: VoiceLocale;
  normalizedText: string;
  stylePreset: VoiceNarrationStyle;
  rate: number;
  modelId?: string;
  styleVersion?: string;
  outputFormat?: string;
  sampleRate?: number;
  cacheVersion?: number;
}

/**
 * Async deterministic SHA-256 cache key builder over all vocal & synthesis parameters,
 * with explicit `fnv1a-v1:` fallback identifier when `crypto.subtle` is unavailable.
 */
export async function computeNeuralCacheKey(input: NeuralCacheKeyInput): Promise<string> {
  const canonical = [
    input.gender,
    input.voiceId,
    input.language,
    stripVoiceProsodyTags(input.normalizedText),
    input.stylePreset,
    input.rate.toFixed(2),
    input.modelId ?? 'gemini-3.8-flash-tts',
    input.styleVersion ?? VOICE_STYLE_BLUEPRINT_VERSION,
    input.outputFormat ?? 'audio/wav',
    String(input.sampleRate ?? 24000),
    String(input.cacheVersion ?? NEURAL_VOICE_CACHE_VERSION),
  ].join('|');

  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const encoded = new TextEncoder().encode(canonical);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `sha256-v1:${hex}`;
    }
  } catch {
    // Fallback to deterministic FNV-1a below
  }
  return `fnv1a-v1:${hashVoiceText(canonical)}:${hashVoiceText(canonical.split('').reverse().join(''))}`;
}

export function buildNeuralIndexedDbKey(
  gender: VoiceGender,
  voiceName: string,
  text: string,
  styleVersion = VOICE_STYLE_BLUEPRINT_VERSION,
  rate = LOCKED_SPEECH_RATE,
  locale: VoiceLocale = 'bn-IN',
  stylePreset: VoiceNarrationStyle = 'cinematic_enhanced',
): string {
  const textHash = hashVoiceText(stripVoiceProsodyTags(text));
  return `${styleVersion}:${gender}:${voiceName}:${locale}:${stylePreset}:${rate.toFixed(2)}:${textHash}`;
}

export interface NeuralIndexedDbClipEntry {
  key: string;
  lineId?: string;
  gender: VoiceGender;
  voiceName: string;
  language?: VoiceLocale;
  modelId?: string;
  stylePreset?: VoiceNarrationStyle;
  rate?: number;
  textHash: string;
  styleVersion: string;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  audioBuffer: ArrayBuffer;
  byteLength: number;
  duration?: number;
  estimatedOrMeasuredLufs?: number;
  cachedAt: number;
  lastAccessedAt?: number;
  cacheVersion?: number;
}

export interface NeuralVoiceCacheStats {
  count: number;
  totalBytes: number;
  storage: 'indexeddb' | 'memory';
  indexedDbAvailable: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  lastCacheResult: 'idle' | 'cached' | 'quota-exceeded' | 'unavailable';
}

const MAX_IDB_CACHE_ENTRIES = 64;
const MAX_IDB_CACHE_BYTES = 25 * 1024 * 1024; // 25 MB soft LRU cap

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name || '';
  const code = (err as { code?: number }).code;
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  );
}

/**
 * Persistent browser-local IndexedDB audio cache (`toi_neural_voice_cache_v1`).
 * Persists across reloads within browser/WebView storage quota limits (eviction under OS/browser
 * storage pressure is possible and handled gracefully via LRU pruning + QuotaExceededError catch).
 */
export class NeuralVoiceIndexedDbCache {
  private readonly dbName: string;
  private readonly storeName = 'clips';
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private lastCacheResult: 'idle' | 'cached' | 'quota-exceeded' | 'unavailable' = 'idle';

  constructor(dbName = NEURAL_VOICE_CACHE_DB_NAME) {
    this.dbName = dbName;
  }

  public getLastCacheResult(): 'idle' | 'cached' | 'quota-exceeded' | 'unavailable' {
    return this.lastCacheResult;
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      this.lastCacheResult = 'unavailable';
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }
    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(this.dbName, NEURAL_VOICE_CACHE_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: 'key' });
          }
        };
        req.onblocked = () => {
          this.lastCacheResult = 'unavailable';
          resolve(null);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // ignore
            }
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          this.lastCacheResult = 'unavailable';
          resolve(null);
        };
      } catch {
        this.lastCacheResult = 'unavailable';
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  public async get(key: string): Promise<NeuralIndexedDbClipEntry | null> {
    const db = await this.openDb();
    if (!db) return null;
    return new Promise<NeuralIndexedDbClipEntry | null>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.get(key);
        req.onsuccess = () => {
          const entry = req.result as NeuralIndexedDbClipEntry | undefined;
          if (!entry || entry.styleVersion !== VOICE_STYLE_BLUEPRINT_VERSION || !entry.audioBuffer) {
            resolve(null);
            return;
          }
          // Touch lastAccessedAt for LRU eviction tracking
          try {
            store.put({
              ...entry,
              lastAccessedAt: Date.now(),
            });
          } catch {
            // Non-fatal touch failure
          }
          resolve(entry);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async evictLruEntries(db: IDBDatabase, targetRemoveCount: number): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = ((req.result as NeuralIndexedDbClipEntry[] | undefined) ?? []).filter(Boolean);
          all.sort((a, b) => (a.lastAccessedAt ?? a.cachedAt ?? 0) - (b.lastAccessedAt ?? b.cachedAt ?? 0));
          const toDelete = all.slice(0, Math.max(1, targetRemoveCount));
          for (const item of toDelete) {
            store.delete(item.key);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async putOnce(
    db: IDBDatabase,
    entry: NeuralIndexedDbClipEntry,
  ): Promise<{ ok: boolean; quotaExceeded: boolean }> {
    return new Promise<{ ok: boolean; quotaExceeded: boolean }>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        store.put({
          ...entry,
          lastAccessedAt: entry.lastAccessedAt ?? Date.now(),
          cacheVersion: entry.cacheVersion ?? NEURAL_VOICE_CACHE_VERSION,
          audioBuffer: entry.audioBuffer.slice(0),
        });
        tx.oncomplete = () => resolve({ ok: true, quotaExceeded: false });
        tx.onabort = () => resolve({ ok: false, quotaExceeded: isQuotaExceededError(tx.error) });
        tx.onerror = () => resolve({ ok: false, quotaExceeded: isQuotaExceededError(tx.error) });
      } catch (err) {
        resolve({ ok: false, quotaExceeded: isQuotaExceededError(err) });
      }
    });
  }

  public async put(entry: NeuralIndexedDbClipEntry): Promise<boolean> {
    if (!entry.audioBuffer || entry.audioBuffer.byteLength < 32) return false;
    const db = await this.openDb();
    if (!db) {
      this.lastCacheResult = 'unavailable';
      return false;
    }

    // Enforce bounded entry/byte limits before writing
    const currentStats = await this.getStats();
    if (
      currentStats.count >= MAX_IDB_CACHE_ENTRIES ||
      currentStats.totalBytes + entry.byteLength > MAX_IDB_CACHE_BYTES
    ) {
      await this.evictLruEntries(db, Math.max(4, Math.ceil(currentStats.count * 0.2)));
    }

    const firstAttempt = await this.putOnce(db, entry);
    if (firstAttempt.ok) {
      this.lastCacheResult = 'cached';
      return true;
    }

    if (firstAttempt.quotaExceeded) {
      await this.evictLruEntries(db, Math.max(6, Math.ceil(currentStats.count * 0.4)));
      const retry = await this.putOnce(db, entry);
      if (retry.ok) {
        this.lastCacheResult = 'cached';
        return true;
      }
      this.lastCacheResult = 'quota-exceeded';
      return false;
    }

    this.lastCacheResult = 'unavailable';
    return false;
  }

  public async getStats(): Promise<NeuralVoiceCacheStats> {
    let quotaBytes: number | null = null;
    let usageBytes: number | null = null;
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (typeof est.quota === 'number') quotaBytes = est.quota;
        if (typeof est.usage === 'number') usageBytes = est.usage;
      }
    } catch {
      // ignore estimate failures
    }

    const db = await this.openDb();
    if (!db) {
      return {
        count: 0,
        totalBytes: 0,
        storage: 'memory',
        indexedDbAvailable: false,
        quotaBytes,
        usageBytes,
        lastCacheResult: this.lastCacheResult,
      };
    }
    return new Promise<NeuralVoiceCacheStats>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = (req.result as NeuralIndexedDbClipEntry[] | undefined) ?? [];
          let count = 0;
          let totalBytes = 0;
          for (const item of all) {
            if (item && item.styleVersion === VOICE_STYLE_BLUEPRINT_VERSION) {
              count++;
              totalBytes += item.byteLength || item.audioBuffer?.byteLength || 0;
            }
          }
          resolve({
            count,
            totalBytes,
            storage: 'indexeddb',
            indexedDbAvailable: true,
            quotaBytes,
            usageBytes,
            lastCacheResult: this.lastCacheResult,
          });
        };
        req.onerror = () =>
          resolve({
            count: 0,
            totalBytes: 0,
            storage: 'indexeddb',
            indexedDbAvailable: true,
            quotaBytes,
            usageBytes,
            lastCacheResult: this.lastCacheResult,
          });
      } catch {
        resolve({
          count: 0,
          totalBytes: 0,
          storage: 'memory',
          indexedDbAvailable: false,
          quotaBytes,
          usageBytes,
          lastCacheResult: this.lastCacheResult,
        });
      }
    });
  }

  public async clear(): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        tx.objectStore(this.storeName).clear();
        tx.oncomplete = () => {
          this.lastCacheResult = 'idle';
          resolve(true);
        };
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
}

/**
 * Bounded in-memory LRU audio clip cache (never writes large binary audio into localStorage).
 */
export class VoiceClipCache {
  private readonly maxEntries: number;
  private readonly store = new Map<string, VoiceClipCacheEntry>();

  constructor(maxEntries = 32) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  public get(key: string): VoiceClipCacheEntry | null {
    const found = this.store.get(key);
    if (!found) return null;
    if (found.styleVersion !== VOICE_STYLE_BLUEPRINT_VERSION) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, found);
    return found;
  }

  public set(entry: VoiceClipCacheEntry): void {
    if (entry.wavBytes.byteLength < 32) return;
    if (this.store.has(entry.key)) {
      this.store.delete(entry.key);
    }
    this.store.set(entry.key, entry);
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) break;
      this.store.delete(oldestKey);
    }
  }

  public evictObsolete(activeStyleVersion = VOICE_STYLE_BLUEPRINT_VERSION): number {
    let removed = 0;
    for (const [k, v] of this.store.entries()) {
      if (v.styleVersion !== activeStyleVersion) {
        this.store.delete(k);
        removed++;
      }
    }
    return removed;
  }

  public size(): number {
    return this.store.size;
  }

  public clear(): void {
    this.store.clear();
  }
}

function getLocalStorage(): Storage | null {
  if (typeof localStorage !== 'undefined' && localStorage) {
    return localStorage;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

/**
 * Safely loads persisted voice settings from `localStorage` under `toi_neural_voice_config_v1`
 * (with automatic fallback to legacy `toi_voice_settings_v1`).
 */
export function loadPersistedVoiceSettings(): PersistedVoiceSettings {
  const storage = getLocalStorage();
  if (!storage) {
    return { ...DEFAULT_PERSISTED_VOICE_SETTINGS };
  }
  try {
    const raw =
      storage.getItem(NEURAL_VOICE_CONFIG_STORAGE_KEY) ??
      storage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as (Partial<PersistedVoiceSettings> & {
      voiceGender?: VoiceGender;
      voiceLanguage?: VoiceLocale | VoiceLanguage;
      voiceId?: string;
      voiceVolume?: number;
      pacingMode?: VoiceNarrationStyle;
      autoDuckAudio?: boolean;
      subtitleSync?: boolean;
    }) | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_PERSISTED_VOICE_SETTINGS };
    }
    const rawGender = parsed.gender ?? parsed.voiceGender;
    const gender: VoiceGender =
      rawGender === 'female' || parsed.profileId === 'ref_female_bn' ? 'female' : 'male';
    const profileId: VoiceProfileId = gender === 'female' ? 'ref_female_bn' : 'ref_male_bn';
    const rawStyle = parsed.narrationStyle ?? parsed.pacingMode;
    const narrationStyle: VoiceNarrationStyle =
      rawStyle === 'fast_tactical' ? 'fast_tactical' : 'cinematic_enhanced';
    const rawLangOrLocale = parsed.locale ?? parsed.voiceLanguage;
    const language: VoiceLanguage =
      parsed.language === 'en' || parsed.language === 'hi' || parsed.language === 'bn'
        ? parsed.language
        : rawLangOrLocale === 'en-US' || rawLangOrLocale === 'en'
          ? 'en'
          : rawLangOrLocale === 'hi-IN' || rawLangOrLocale === 'hi'
            ? 'hi'
            : 'bn';
    const locale: VoiceLocale =
      rawLangOrLocale === 'bn-BD' ||
      rawLangOrLocale === 'bn-IN' ||
      rawLangOrLocale === 'en-US' ||
      rawLangOrLocale === 'hi-IN'
        ? resolveLocaleForLanguage(language, rawLangOrLocale)
        : resolveLocaleForLanguage(language);
    const rawVol =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? parsed.volume
        : typeof parsed.voiceVolume === 'number' && Number.isFinite(parsed.voiceVolume)
          ? parsed.voiceVolume > 1.5
            ? parsed.voiceVolume / 100
            : parsed.voiceVolume
          : DEFAULT_PERSISTED_VOICE_SETTINGS.volume;
    const volume = Math.max(0, Math.min(1.5, rawVol));
    const rate =
      typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
        ? Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, parsed.rate))
        : DEFAULT_PERSISTED_VOICE_SETTINGS.rate;
    const rawVoiceUri = parsed.preferredVoiceURI ?? parsed.voiceId;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      gender,
      profileId,
      locale,
      styleLock: typeof parsed.styleLock === 'boolean' ? parsed.styleLock : true,
      volume,
      rate,
      useNeuralEngine:
        typeof parsed.useNeuralEngine === 'boolean' ? parsed.useNeuralEngine : true,
      narrationStyle,
      autoDuck:
        typeof parsed.autoDuck === 'boolean'
          ? parsed.autoDuck
          : typeof parsed.autoDuckAudio === 'boolean'
            ? parsed.autoDuckAudio
            : true,
      subtitlesEnabled:
        typeof parsed.subtitlesEnabled === 'boolean'
          ? parsed.subtitlesEnabled
          : typeof parsed.subtitleSync === 'boolean'
            ? parsed.subtitleSync
            : true,
      language,
      preferredVoiceURI:
        typeof rawVoiceUri === 'string' && rawVoiceUri.trim() ? rawVoiceUri.trim() : undefined,
    };
  } catch {
    return { ...DEFAULT_PERSISTED_VOICE_SETTINGS };
  }
}

/**
 * Safely saves voice settings to `localStorage` under `toi_neural_voice_config_v1`
 * and `toi_voice_settings_v1` (with canonical V9.5 schema aliases included).
 * Only stores compact preference flags (zero API keys, tokens, or binary audio).
 */
export function savePersistedVoiceSettings(
  partial: Partial<PersistedVoiceSettings>,
): PersistedVoiceSettings {
  const current = loadPersistedVoiceSettings();
  const nextGender: VoiceGender =
    (partial.gender ?? (partial.profileId === 'ref_female_bn' ? 'female' : partial.profileId === 'ref_male_bn' ? 'male' : current.gender)) ===
    'female'
      ? 'female'
      : 'male';
  const nextLang: VoiceLanguage =
    partial.language === 'en' || partial.language === 'hi' || partial.language === 'bn'
      ? partial.language
      : current.language;
  const nextLocale: VoiceLocale = resolveLocaleForLanguage(
    nextLang,
    partial.locale ?? current.locale,
  );
  const rawRate = partial.rate ?? current.rate;
  const clampedRate =
    typeof rawRate === 'number' && Number.isFinite(rawRate)
      ? Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, rawRate))
      : LOCKED_SPEECH_RATE;
  const next: PersistedVoiceSettings = {
    ...current,
    ...partial,
    gender: nextGender,
    profileId: nextGender === 'female' ? 'ref_female_bn' : 'ref_male_bn',
    language: nextLang,
    locale: nextLocale,
    styleLock: typeof partial.styleLock === 'boolean' ? partial.styleLock : current.styleLock,
    useNeuralEngine:
      typeof partial.useNeuralEngine === 'boolean'
        ? partial.useNeuralEngine
        : current.useNeuralEngine,
    rate: clampedRate,
    narrationStyle:
      (partial.narrationStyle ?? current.narrationStyle) === 'fast_tactical'
        ? 'fast_tactical'
        : 'cinematic_enhanced',
    volume:
      typeof (partial.volume ?? current.volume) === 'number' &&
      Number.isFinite(partial.volume ?? current.volume)
        ? Math.max(0, Math.min(1.5, Number(partial.volume ?? current.volume)))
        : DEFAULT_PERSISTED_VOICE_SETTINGS.volume,
  };
  const storage = getLocalStorage();
  if (storage) {
    try {
      // Preserve any optional programmatic runtime apiKey stored in toi_neural_voice_config_v1 without logging or copying to IndexedDB
      let preservedApiKey: string | undefined;
      try {
        const existingRaw = storage.getItem(NEURAL_VOICE_CONFIG_STORAGE_KEY);
        if (existingRaw) {
          const existingParsed = JSON.parse(existingRaw) as { apiKey?: unknown } | null;
          if (typeof existingParsed?.apiKey === 'string' && existingParsed.apiKey.trim().length >= 20) {
            preservedApiKey = existingParsed.apiKey.trim();
          }
        }
      } catch {
        // ignore parse errors
      }
      const payload: Record<string, unknown> = {
        ...next,
        // V9.5 canonical schema fields (zero binary buffers)
        voiceGender: next.gender,
        voiceLanguage: next.locale,
        voiceProvider: next.useNeuralEngine ? 'auto' : 'offline',
        voiceId: next.preferredVoiceURI ?? '',
        voiceVolume: Math.round(next.volume * 100),
        pacingMode: next.narrationStyle,
        autoDuckAudio: next.autoDuck,
        subtitleSync: next.subtitlesEnabled,
      };
      if (preservedApiKey) {
        payload.apiKey = preservedApiKey;
      }
      const serialized = JSON.stringify(payload);
      storage.setItem(NEURAL_VOICE_CONFIG_STORAGE_KEY, serialized);
      // Never mirror optional apiKey to legacy key
      const legacyPayload = { ...payload };
      delete legacyPayload.apiKey;
      storage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(legacyPayload));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

export const GEMINI_TTS_KEY_STORAGE_KEY = 'toi_gemini_tts_key_v1';

/**
 * Reads an optional runtime Gemini API key from localStorage (`toi_gemini_tts_key_v1` or `toi_neural_voice_config_v1.apiKey`)
 * for standalone APK builds where no `/api/tts` server proxy is available.
 * Never logs the key, never reads `import.meta.env`, and never persists to IndexedDB.
 */
export function readOptionalRuntimeNeuralApiKey(): string | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    const directKey = storage.getItem(GEMINI_TTS_KEY_STORAGE_KEY);
    if (typeof directKey === 'string') {
      const trimmedDirect = directKey.trim().replace(/^["']|["']$/g, '');
      if (trimmedDirect.length >= 20 && !/\s/.test(trimmedDirect)) {
        return trimmedDirect;
      }
    }
    const raw = storage.getItem(NEURAL_VOICE_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { apiKey?: unknown } | null;
    if (!parsed || typeof parsed.apiKey !== 'string') return null;
    const trimmed = parsed.apiKey.trim();
    if (trimmed.length < 20 || /\s/.test(trimmed)) return null;
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Splits a long speech string into safe chunks <= maxChars (default 180) on sentence/clause
 * punctuation (`।`, `.`, `!`, `?`, `—`, `,`) or whitespace so Chrome / Android WebView
 * `speechSynthesis` never stalls mid-sentence.
 */
export function splitUtteranceIntoSafeChunks(text: string, maxChars = 180): string[] {
  const cleaned = (text || '').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const result: string[] = [];
  let remaining = cleaned;
  while (remaining.length > maxChars) {
    const windowSlice = remaining.slice(0, maxChars);
    let splitIdx = -1;
    for (const sep of ['। ', '. ', '! ', '? ', ' — ', '।', ', ', ' ']) {
      const idx = windowSlice.lastIndexOf(sep);
      if (idx >= Math.floor(maxChars * 0.35)) {
        splitIdx = idx + sep.length;
        break;
      }
    }
    if (splitIdx <= 0) {
      splitIdx = maxChars;
    }
    const chunk = remaining.slice(0, splitIdx).trim();
    if (chunk) result.push(chunk);
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) result.push(remaining);
  return result;
}

/**
 * Extracts base64 audio bytes and mimeType from either our `/api/tts` proxy response
 * or a direct `POST https://generativelanguage.googleapis.com/v1beta/interactions` response.
 */
export function extractAudioBase64FromInteractionsPayload(payload: unknown): {
  base64Audio: string | null;
  mimeType: string | null;
} {
  if (!payload || typeof payload !== 'object') {
    return { base64Audio: null, mimeType: null };
  }
  const rec = payload as Record<string, unknown>;
  if (typeof rec.audioBase64 === 'string' && rec.audioBase64.length >= 32) {
    return {
      base64Audio: rec.audioBase64,
      mimeType: typeof rec.mimeType === 'string' ? rec.mimeType : null,
    };
  }
  const outputAudio = rec.output_audio as { data?: unknown; mime_type?: unknown; mimeType?: unknown } | undefined;
  if (outputAudio && typeof outputAudio.data === 'string' && outputAudio.data.length >= 32) {
    return {
      base64Audio: outputAudio.data,
      mimeType:
        typeof outputAudio.mime_type === 'string'
          ? outputAudio.mime_type
          : typeof outputAudio.mimeType === 'string'
            ? outputAudio.mimeType
            : null,
    };
  }

  // Gemini Interactions API (`gemini-3.8-flash-tts`) outputs[] / steps[] audio content blocks
  const collectContentBlocks = (blocks: unknown): { base64Audio: string; mimeType: string | null } | null => {
    if (!Array.isArray(blocks)) return null;
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      const typeStr = typeof b.type === 'string' ? b.type.toLowerCase() : '';
      const mimeStr =
        typeof b.mime_type === 'string'
          ? b.mime_type
          : typeof b.mimeType === 'string'
            ? b.mimeType
            : null;
      if (
        (typeStr === 'audio' || (mimeStr && mimeStr.toLowerCase().startsWith('audio/'))) &&
        typeof b.data === 'string' &&
        b.data.length >= 32
      ) {
        return { base64Audio: b.data, mimeType: mimeStr };
      }
      const nested = b.inlineData as { data?: unknown; mimeType?: unknown } | undefined;
      if (nested && typeof nested.data === 'string' && nested.data.length >= 32) {
        return {
          base64Audio: nested.data,
          mimeType: typeof nested.mimeType === 'string' ? nested.mimeType : null,
        };
      }
    }
    return null;
  };

  const fromOutputs = collectContentBlocks(rec.outputs);
  if (fromOutputs) return fromOutputs;

  if (Array.isArray(rec.steps)) {
    for (const step of rec.steps) {
      if (!step || typeof step !== 'object') continue;
      const s = step as Record<string, unknown>;
      const found = collectContentBlocks(s.content) ?? collectContentBlocks(s.outputs);
      if (found) return found;
    }
  }

  if (Array.isArray(rec.candidates)) {
    for (const cand of rec.candidates) {
      if (!cand || typeof cand !== 'object') continue;
      const content = (cand as { content?: { parts?: unknown } }).content;
      const found = collectContentBlocks(content?.parts);
      if (found) return found;
    }
  }

  return { base64Audio: null, mimeType: null };
}

/**
 * Strict Male/Female Parity Lock:
 * Switching between Male and Female keeps the EXACT same speaking rhythm, speech rate,
 * punctuation pause timing (pauseScale = 1.0), and perceived broadcast loudness.
 * Uses calibrated natural pitch (`Male: 0.98`, `Female: 1.00`) without cartoonish pitch distortion.
 */
export function computeVoiceParityParams(
  gender: VoiceGender,
  volume = 1.0,
  masterVolume = 1.0,
  userRate = LOCKED_SPEECH_RATE,
): VoiceParityParameters {
  const safeGender: VoiceGender = gender === 'female' ? 'female' : 'male';
  const profile = resolveProfileForGender(safeGender);
  const clampedVol = Math.max(0, Math.min(1.5, Number.isFinite(volume) ? volume : 1.0));
  const clampedMaster = Math.max(0, Math.min(1, Number.isFinite(masterVolume) ? masterVolume : 1.0));
  const clampedRate =
    typeof userRate === 'number' && Number.isFinite(userRate)
      ? Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, userRate))
      : profile.lockedRate;
  const gainMultiplier = clampedVol * clampedMaster;
  return {
    gender: safeGender,
    profileId: profile.id,
    rate: clampedRate,
    pitch: profile.calibratedPitch,
    utteranceVolume: Math.max(0, Math.min(1, gainMultiplier)),
    gainMultiplier,
    pauseScale: 1.0,
  };
}

export interface TacticalPronunciationEntry {
  term: string;
  neuralForm: string;
  systemTtsForm: string;
}

/**
 * Shared Bengali-English tactical terminology pronunciation dictionary.
 * Applied strictly to speech preparation without ever mutating visible Bengali subtitles.
 */
export const TACTICAL_PRONUNCIATION_DICTIONARY: readonly TacticalPronunciationEntry[] = [
  { term: 'KAVACH', neuralForm: 'KAVACH', systemTtsForm: 'কভচ' },
  { term: 'Sniper', neuralForm: 'Sniper', systemTtsForm: 'Sniper' },
  { term: 'Checkpoint', neuralForm: 'Checkpoint', systemTtsForm: 'Checkpoint' },
  { term: 'Stealth', neuralForm: 'Stealth', systemTtsForm: 'Stealth' },
  { term: 'Helicopter', neuralForm: 'Helicopter', systemTtsForm: 'Helicopter' },
  { term: 'Mission', neuralForm: 'Mission', systemTtsForm: 'Mission' },
  { term: 'Objective', neuralForm: 'Objective', systemTtsForm: 'Objective' },
  { term: 'Tactical', neuralForm: 'Tactical', systemTtsForm: 'Tactical' },
  { term: 'Operation', neuralForm: 'Operation', systemTtsForm: 'Operation' },
  { term: 'Extraction', neuralForm: 'Extraction', systemTtsForm: 'Extraction' },
  { term: 'Reload', neuralForm: 'Reload', systemTtsForm: 'Reload' },
  { term: 'Mission Control', neuralForm: 'Mission Control', systemTtsForm: 'Mission Control' },
];

/**
 * Prepares Bengali-English tactical text for the target TTS engine tier without
 * altering visible Bengali subtitle text.
 */
export function prepareTacticalPronunciation(
  text: string,
  targetTier: 'neural' | 'system_tts' = 'system_tts',
): string {
  if (!text) return '';
  if (targetTier === 'neural') {
    return text.replace(/\s*—\s*/g, ' — ').replace(/\s+/g, ' ').trim();
  }
  return normalizeBengaliTacticalCodeSwitching(text);
}

/**
 * Normalizes common English tactical acronyms embedded in Bengali game text so pronunciation
 * sounds crisp, natural, and studio-polished without forced code-switching.
 */
export function normalizeBengaliTacticalCodeSwitching(text: string): string {
  if (!text) return '';
  return text
    .replace(/\bKAVACH\b/g, 'কভচ')
    .replace(/\bHUD\b/g, 'এইচ ইউ ডি')
    .replace(/\bGPS\b/g, 'জি পি এস')
    .replace(/\bEMP\b/g, 'ই এম পি')
    .replace(/\bUAV\b/g, 'ইউ এ ভি')
    .replace(/\s*—\s*/g, ' — ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits multi-sentence Bengali scripts at natural punctuation boundaries (`।`, `?`, `!`, `,`, `—`)
 * and assigns calibrated micro-pauses (`110ms` for `,`, `240ms` for `।`/`!`, `280ms` for `?`/`—` in
 * `cinematic_enhanced` mode) so the narrator breathes naturally with identical timing across Male & Female.
 */
export function chunkBengaliScriptIntoClauses(
  rawText: string,
  style: VoiceNarrationStyle = 'cinematic_enhanced',
): VoiceClauseChunk[] {
  const cleaned = (rawText || '').replace(/[*“”]/g, '').trim();
  if (!cleaned) return [];

  const pauseMap =
    style === 'fast_tactical'
      ? { comma: 60, period: 120, dramatic: 140 }
      : { comma: 110, period: 240, dramatic: 280 };

  const chunks: VoiceClauseChunk[] = [];
  const regex = /([^।?!,—]+)([।?!,—]+)?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    const body = (match[1] || '').trim();
    const delim = (match[2] || '').trim();
    if (!body) continue;
    const firstDelim = delim.charAt(0);
    let pauseAfterMs = 0;
    if (firstDelim === ',') {
      pauseAfterMs = pauseMap.comma;
    } else if (firstDelim === '।' || firstDelim === '!' || firstDelim === '.') {
      pauseAfterMs = pauseMap.period;
    } else if (firstDelim === '?' || firstDelim === '—') {
      pauseAfterMs = pauseMap.dramatic;
    }
    chunks.push({
      text: delim ? `${body}${delim}` : body,
      delimiter: firstDelim,
      pauseAfterMs,
    });
  }

  if (chunks.length > 0) {
    chunks[chunks.length - 1].pauseAfterMs = 0;
    return chunks;
  }
  return [{ text: cleaned, delimiter: '', pauseAfterMs: 0 }];
}

/**
 * Builds the Web Audio Studio Vocal Mastering Chain ONLY for genuinely decoded PCM / WAV buffers
 * (Neural TTS clips and cached studio audio — never falsely applied to SpeechSynthesis or AndroidNativeTTS):
 * - Highpass 80Hz (sub-rumble cleanup)
 * - Peaking +1.5dB @ 180Hz (warmth & vocal body)
 * - Peaking +2.5dB @ 3000Hz, Q=1.2 (crisp Bengali consonant presence)
 * - High-shelf -1.5dB @ 6500Hz (gentle sibilance smoothing)
 * - Gentle DynamicsCompressor (-18dB, 3.2:1, attack 6ms, release 160ms)
 * - Peak Limiter (-1.0dB, 20:1, attack 1ms, release 60ms)
 * - GainNode tied to Settings Voice Volume slider (0% to 150%)
 */
export function createStudioVocalMasteringChain(
  ctx: BaseAudioContext,
  gainValue = 1.0,
): StudioVocalMasteringChain {
  const highpass80Hz = ctx.createBiquadFilter();
  highpass80Hz.type = 'highpass';
  highpass80Hz.frequency.value = 85;

  const warmth180Hz = ctx.createBiquadFilter();
  warmth180Hz.type = 'lowshelf';
  warmth180Hz.frequency.value = 200;
  warmth180Hz.gain.value = 1.5;

  const presence3000Hz = ctx.createBiquadFilter();
  presence3000Hz.type = 'peaking';
  presence3000Hz.frequency.value = 3200;
  presence3000Hz.Q.value = 1.1;
  presence3000Hz.gain.value = 2.0;

  const deEssShelf6500Hz = ctx.createBiquadFilter();
  deEssShelf6500Hz.type = 'highshelf';
  deEssShelf6500Hz.frequency.value = 6500;
  deEssShelf6500Hz.gain.value = -1.2;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 12;
  compressor.ratio.value = 3.5;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.0;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.06;

  const outputGain = ctx.createGain();
  outputGain.gain.value = Math.max(0, Math.min(1.5, gainValue));

  highpass80Hz.connect(warmth180Hz);
  warmth180Hz.connect(presence3000Hz);
  presence3000Hz.connect(deEssShelf6500Hz);
  deEssShelf6500Hz.connect(compressor);
  compressor.connect(limiter);
  limiter.connect(outputGain);
  outputGain.connect(ctx.destination);

  return {
    input: highpass80Hz,
    highpass80Hz,
    warmth180Hz,
    presence3000Hz,
    deEssShelf6500Hz,
    compressor,
    limiter,
    outputGain,
  };
}

export function isCapacitorAndroidPlatform(): boolean {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return true;
    }
  } catch {
    // Fall through to global Capacitor check
  }
  try {
    if (typeof window !== 'undefined') {
      const cap = (window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
      }).Capacitor;
      if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
        return typeof cap.getPlatform === 'function' && cap.getPlatform() === 'android';
      }
    }
  } catch {
    // Ignore
  }
  return false;
}

export function getAndroidNativeTtsBridge(): AndroidNativeTTSBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.AndroidNativeTTS;
  if (
    !bridge ||
    typeof bridge.isAvailable !== 'function' ||
    typeof bridge.hasBengaliVoice !== 'function' ||
    typeof bridge.speak !== 'function' ||
    typeof bridge.stop !== 'function'
  ) {
    return null;
  }
  return bridge;
}

export interface StudioVoiceClipEntry {
  lineId: string;
  gender: VoiceGender;
  lang: VoiceLanguage;
  src: string;
}

export const BUNDLED_VOICE_CLIPS: Readonly<
  Record<string, { lang: VoiceLanguage; src: string; maleSrc?: string; femaleSrc?: string }>
> = {};

const runtimeStudioClips = new Map<string, StudioVoiceClipEntry>();

export function registerStudioVoiceClip(entry: StudioVoiceClipEntry): void {
  const key = `${entry.lineId}:${entry.gender}:${entry.lang}`;
  runtimeStudioClips.set(key, entry);
}

export function resolveStudioVoiceClip(
  clipId: string | undefined,
  gender: VoiceGender,
  lang: VoiceLanguage,
): string | null {
  if (!clipId) return null;
  const runtimeMatch = runtimeStudioClips.get(`${clipId}:${gender}:${lang}`);
  if (runtimeMatch) return runtimeMatch.src;
  const bundled = BUNDLED_VOICE_CLIPS[clipId];
  if (!bundled || bundled.lang !== lang) return null;
  if (gender === 'female' && bundled.femaleSrc) return bundled.femaleSrc;
  if (gender === 'male' && bundled.maleSrc) return bundled.maleSrc;
  return bundled.src;
}

const SAFE_CLIP_ID_REGEX = /^[a-zA-Z0-9._-]{1,80}$/;

/**
 * Resolves optional same-origin bundled studio voice clip paths (`public/assets/voice/<lineId>.<gender>.ogg|mp3`).
 * Rejects path traversal, empty IDs, and remote URLs.
 */
export function resolveOptionalStudioClipCandidates(
  lineId: string | undefined,
  gender: VoiceGender,
): string[] {
  if (!lineId || !SAFE_CLIP_ID_REGEX.test(lineId) || lineId.includes('..')) {
    return [];
  }
  const safeGender: VoiceGender = gender === 'female' ? 'female' : 'male';
  return [
    `./assets/voice/${lineId}.${safeGender}.ogg`,
    `./assets/voice/${lineId}.${safeGender}.mp3`,
  ];
}

/**
 * Safely parses JSON returned by `window.AndroidNativeTTS.getVoices()`.
 * Preserves `"unclassified"` without guessing gender, and filters out uninstalled
 * or network-required voices when offline.
 */
export function parseAndroidNativeVoicesJson(
  rawJson: string | null | undefined,
  isOnline = true,
): DiscoveredAndroidVoice[] {
  if (!rawJson || typeof rawJson !== 'string') return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const out: DiscoveredAndroidVoice[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const locale = typeof rec.locale === 'string' ? rec.locale.trim() : '';
      if (!name || !locale) continue;
      const installed = rec.installed !== false;
      const networkRequired = Boolean(rec.networkRequired);
      if (!installed) continue;
      if (networkRequired && !isOnline) continue;
      const rawGender = typeof rec.gender === 'string' ? rec.gender.toLowerCase() : 'unclassified';
      const gender: VoiceGender | 'unclassified' =
        rawGender === 'male' ? 'male' : rawGender === 'female' ? 'female' : 'unclassified';
      out.push({
        name,
        locale,
        quality: typeof rec.quality === 'number' && Number.isFinite(rec.quality) ? rec.quality : 0,
        latency: typeof rec.latency === 'number' && Number.isFinite(rec.latency) ? rec.latency : 0,
        networkRequired,
        installed,
        gender,
        features: Array.isArray(rec.features) ? rec.features.map((f) => String(f)) : [],
      });
    }
    return out;
  } catch {
    return [];
  }
}

const NATURAL_NAME_REGEX = /(google|natural|neural|wavenet|studio|enhanced|premium|chirp)/i;
const MALE_VOICE_REGEX =
  /(bn-in-x-bnm|bn-in-x-bnd|bn-bd-x-ban|-bnm-|-bnd-|\bmale\b|pradeep|bashkar|hemant|tanmoy|subir|arjun|rishi|charon|david|guy|পুরুষ)/i;
const FEMALE_VOICE_REGEX =
  /(bn-in-x-bnf|bn-in-x-bnc|bn-bd-x-baf|-bnf-|-bnc-|\bfemale\b|tanishaa|moumita|nabanita|kalpana|heera|priya|ananya|kore|zira|aria|মহিলা)/i;

/**
 * Classifies a TTS voice descriptor into `'male'`, `'female'`, or `'neutral'`
 * based on Google TTS voice IDs (`bn-in-x-bnm-*` vs `bn-in-x-bnf-*`) and standard voice names.
 */
export function classifyVoiceGender(
  voiceOrUri: Pick<VoiceDescriptor, 'name' | 'voiceURI'> | string,
  optionalName?: string,
): VoiceGender | 'neutral' {
  const combined =
    typeof voiceOrUri === 'string'
      ? `${voiceOrUri} ${optionalName || ''}`
      : `${voiceOrUri.voiceURI || ''} ${voiceOrUri.name || ''}`;
  if (FEMALE_VOICE_REGEX.test(combined)) return 'female';
  if (MALE_VOICE_REGEX.test(combined)) return 'male';
  return 'neutral';
}

export function normalizeLangTag(lang: string): string {
  return (lang || '').trim().toLowerCase().replace(/_/g, '-');
}

export function voiceMatchesLanguage(voiceLang: string, target: VoiceLanguage): boolean {
  const norm = normalizeLangTag(voiceLang);
  if (target === 'bn') return norm === 'bn' || norm.startsWith('bn-');
  if (target === 'hi') return norm === 'hi' || norm.startsWith('hi-');
  return norm === 'en' || norm.startsWith('en-');
}

/**
 * Deterministic voice ranking for Bengali (`bn-IN` / `bn-BD`), English, and Hindi,
 * with genuine Male vs Female voice selection and regional locale preference (`bn-IN` vs `bn-BD`).
 */
export function rankVoicesForLanguage<T extends VoiceDescriptor>(
  voices: readonly T[],
  language: VoiceLanguage,
  preferredVoiceURI?: string,
  preferredGender?: VoiceGender,
  preferredLocale?: VoiceLocale,
): { selected: T | null; ranked: T[] } {
  const matching = voices.filter((v) => voiceMatchesLanguage(v.lang, language));
  if (matching.length === 0) {
    return { selected: null, ranked: [] };
  }

  const preferBd = preferredLocale === 'bn-BD';

  const scoreVoice = (v: T): number => {
    const norm = normalizeLangTag(v.lang);
    let score = 0;

    if (preferredVoiceURI && v.voiceURI === preferredVoiceURI) {
      score += 1000;
    }

    if (language === 'bn') {
      if (preferBd) {
        if (norm === 'bn-bd') score += 300;
        else if (norm === 'bn-in') score += 200;
        else score += 100;
      } else {
        if (norm === 'bn-in') score += 300;
        else if (norm === 'bn-bd') score += 200;
        else score += 100;
      }
    } else if (language === 'hi') {
      if (norm === 'hi-in') score += 300;
      else score += 150;
    } else {
      if (norm === 'en-in') score += 260;
      else if (norm === 'en-us' || norm === 'en-gb') score += 240;
      else score += 150;
    }

    if (preferredGender) {
      const detectedGender = classifyVoiceGender(v);
      if (detectedGender === preferredGender) {
        score += 180;
      } else if (detectedGender !== 'neutral') {
        score -= 140;
      }
    }

    if (NATURAL_NAME_REGEX.test(v.name)) score += 60;
    if (!v.localService) score += 25;
    if (v.default) score += 5;

    return score;
  };

  const ranked = [...matching].sort((a, b) => {
    const diff = scoreVoice(b) - scoreVoice(a);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });

  return { selected: ranked[0] ?? null, ranked };
}

export interface VoiceFallbackSelection<T extends VoiceDescriptor> {
  selected: T | null;
  ranked: T[];
  isExactLanguageMatch: boolean;
  fallbackNotice: string | null;
}

/**
 * Graceful locale fallback ladder for Web Speech playback so browsers without a Bengali
 * voice pack still fall back cleanly (`bn-IN -> bn-BD -> bn -> hi-IN -> en-IN -> default`)
 * with an honest pronunciation disclosure instead of failing silently when voices exist.
 */
export function selectVoiceWithFallback<T extends VoiceDescriptor>(
  voices: readonly T[],
  language: VoiceLanguage,
  preferredVoiceURI?: string,
  preferredGender?: VoiceGender,
  preferredLocale?: VoiceLocale,
): VoiceFallbackSelection<T> {
  const exact = rankVoicesForLanguage(
    voices,
    language,
    preferredVoiceURI,
    preferredGender,
    preferredLocale,
  );
  if (exact.selected) {
    return {
      selected: exact.selected,
      ranked: exact.ranked,
      isExactLanguageMatch: true,
      fallbackNotice: null,
    };
  }
  if (voices.length === 0) {
    return {
      selected: null,
      ranked: [],
      isExactLanguageMatch: false,
      fallbackNotice: 'No speech synthesis voices are installed on this device.',
    };
  }

  if (language === 'bn') {
    const hiRanked = rankVoicesForLanguage(voices, 'hi', undefined, preferredGender, 'hi-IN');
    if (hiRanked.selected) {
      return {
        selected: hiRanked.selected,
        ranked: hiRanked.ranked,
        isExactLanguageMatch: false,
        fallbackNotice: `Bengali voice unavailable; using fallback voice ${hiRanked.selected.name} (${hiRanked.selected.lang}) — pronunciation may vary.`,
      };
    }
    const enInVoices = voices.filter((v) => normalizeLangTag(v.lang) === 'en-in');
    if (enInVoices.length > 0) {
      const enInRanked = rankVoicesForLanguage(enInVoices, 'en', undefined, preferredGender, 'en-US');
      if (enInRanked.selected) {
        return {
          selected: enInRanked.selected,
          ranked: enInRanked.ranked,
          isExactLanguageMatch: false,
          fallbackNotice: `Bengali voice unavailable; using fallback voice ${enInRanked.selected.name} (${enInRanked.selected.lang}) — pronunciation may vary.`,
        };
      }
    }
  }

  const defaultVoice = voices.find((v) => v.default) ?? voices[0] ?? null;
  return {
    selected: defaultVoice,
    ranked: defaultVoice ? [defaultVoice] : [],
    isExactLanguageMatch: false,
    fallbackNotice: defaultVoice
      ? `Target ${language.toUpperCase()} voice unavailable; using system default voice ${defaultVoice.name} (${defaultVoice.lang}) — pronunciation may vary.`
      : 'No speech synthesis voices are available.',
  };
}

export function selectTextForVoiceLanguage(
  req: Pick<VoiceSpeakRequest, 'bnText' | 'enText' | 'hiText'>,
  language: VoiceLanguage,
): string | null {
  const clean = (s?: string) => (s ? stripVoiceProsodyTags(s.replace(/[*“”]/g, '')) : '');
  if (language === 'bn') {
    const bn = clean(req.bnText);
    return bn.length > 0 ? bn : null;
  }
  if (language === 'hi') {
    const hi = clean(req.hiText);
    return hi.length > 0 ? hi : null;
  }
  const en = clean(req.enText);
  return en.length > 0 ? en : null;
}

const MAX_QUEUE_LEN = 6;
const NEURAL_TTS_REQUEST_TIMEOUT_MS = 2800;

function base64ToArrayBuffer(b64: string): ArrayBuffer | null {
  try {
    if (typeof atob === 'function') {
      const binary = atob(b64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes.buffer;
    }
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }
    return null;
  } catch {
    return null;
  }
}

function canUseHttpApiOrigin(): boolean {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  if (isCapacitorAndroidPlatform()) return false;
  const proto = window.location?.protocol;
  return proto === 'http:' || proto === 'https:';
}

export class BengaliVoiceManager {
  private initialized = false;
  private voices: SpeechSynthesisVoice[] = [];
  private status: VoiceEngineStatus = 'idle';
  private enabled = true;
  private muted = false;
  private language: VoiceLanguage = 'bn';
  private locale: VoiceLocale = 'bn-IN';
  private gender: VoiceGender = 'male';
  private profileId: VoiceProfileId = 'ref_male_bn';
  private styleLock = true;
  private narrationStyle: VoiceNarrationStyle = 'cinematic_enhanced';
  private autoDuck = true;
  private subtitlesEnabled = true;
  private volume = 0.95; // 0.0 to 1.5 (0% to 150%)
  private rate = 1.0; // 0.85 to 1.15
  private useNeuralEngine = true;
  private masterVolume = 0.75;
  private preferredVoiceURI: string | undefined;

  private clipCache = new VoiceClipCache(32);
  private idbCache = new NeuralVoiceIndexedDbCache();
  private cachedIdbCount = 0;
  private cachedIdbBytes = 0;
  private cachedIdbAvailable = typeof indexedDB !== 'undefined';
  private storageQuotaBytes: number | null = null;
  private storageUsageBytes: number | null = null;
  private lastCacheResult: 'idle' | 'cached' | 'quota-exceeded' | 'unavailable' = 'idle';
  private lastErrorCode: VoiceEngineErrorCode = 'none';
  private lastLoudnessReport: EstimatedLoudnessReport | null = null;
  private inFlightNeuralRequests = new Map<
    string,
    Promise<{
      audioBytes: ArrayBuffer;
      mimeType: string;
      voiceName: string;
      modelId: string;
      sampleRate: number;
    }>
  >();
  private externalAudioCtx: AudioContext | null = null;
  private neuralBackendConfigured = false;
  private neuralBackendModel = 'gemini-3.8-flash-tts';
  private neuralBackendReason = 'Neural TTS backend not probed yet.';
  private neuralProbeStarted = false;
  private neuralProbePromise: Promise<VoiceProviderStatus> | null = null;
  private lastActiveProvider: VoiceProviderId = 'subtitle_only';
  private lastEngineStatus: VoiceRuntimeEngineStatus = 'idle';
  private lastPreviewReq: VoiceSpeakRequest | null = null;

  private queue: VoiceSpeakRequest[] = [];
  private currentReq: VoiceSpeakRequest | null = null;
  private activeClauseText: string | null = null;
  private clauseTimers: number[] = [];
  private activeAudioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private masteringChain: StudioVocalMasteringChain | null = null;
  private activeBufferSource: AudioBufferSourceNode | null = null;
  private activeFetchController: AbortController | null = null;
  private nativeEndTimer: number | null = null;
  private activeNativeGen: number | null = null;
  private generation = 0;
  private recentNarrationIds = new Map<string, number>();
  private unlockListenersBound = false;

  private duckCallback: ((token: string, active: boolean) => void) | null = null;
  private voiceActivityListeners = new Set<(isSpeaking: boolean) => void>();
  private singleVoiceActivityCb: ((isSpeaking: boolean) => void) | null = null;
  private lastVoiceActivityState = false;
  private statusListeners = new Set<(snap: VoiceAvailabilitySnapshot) => void>();

  constructor() {
    const persisted = loadPersistedVoiceSettings();
    this.enabled = persisted.enabled;
    this.gender = persisted.gender;
    this.profileId = persisted.profileId;
    this.language = persisted.language;
    this.locale = resolveLocaleForLanguage(persisted.language, persisted.locale);
    this.styleLock = persisted.styleLock;
    this.volume = persisted.volume;
    this.rate = persisted.rate;
    this.useNeuralEngine = persisted.useNeuralEngine;
    this.narrationStyle = persisted.narrationStyle;
    this.autoDuck = persisted.autoDuck;
    this.subtitlesEnabled = persisted.subtitlesEnabled;
    this.preferredVoiceURI = persisted.preferredVoiceURI;
  }

  private boundVoicesChanged = () => {
    this.refreshAvailableVoices();
  };

  private boundVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.stopAll();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // Safe cancel on backgrounding
      }
    }
  };

  private boundPageHide = () => {
    this.stopAll();
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Safe cancel on pagehide
    }
  };

  private boundGestureUnlock = () => {
    this.unlockAudioContext();
  };

  private boundNativeTtsEvent = (ev: Event) => {
    const customEv = ev as CustomEvent<AndroidNativeTtsEvent | undefined>;
    if (!customEv || !customEv.detail || typeof customEv.detail.type !== 'string') return;
    this.handleNativeEvent(customEv.detail);
  };

  private hasNeuralSynthesisPath(): boolean {
    if (!this.useNeuralEngine) return false;
    if (this.neuralBackendConfigured && canUseHttpApiOrigin()) return true;
    return readOptionalRuntimeNeuralApiKey() !== null;
  }

  public attachAudioContext(ctx: AudioContext): void {
    if (!ctx) return;
    if (this.externalAudioCtx === ctx) return;
    this.externalAudioCtx = ctx;
    if (this.audioCtx && this.audioCtx !== ctx) {
      try {
        this.audioCtx.close().catch(() => {});
      } catch {
        // ignore
      }
      this.audioCtx = null;
      this.masteringChain = null;
    }
  }

  /**
   * Unlocks / resumes the shared Web Audio API context on the first user touch, click, or keypress
   * so Chrome and Android WebView autoplay policies never block Neural Studio Bengali playback.
   */
  public unlockAudioContext(): void {
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  public getLastEngineStatus(): VoiceRuntimeEngineStatus {
    return this.lastEngineStatus;
  }

  public getLastErrorCode(): VoiceEngineErrorCode {
    return this.lastErrorCode;
  }

  public getPlaybackState(): {
    status: VoiceEngineStatus;
    liveStatusLabel: VoiceLiveStatusLabel;
    engineStatus: VoiceRuntimeEngineStatus;
    provider: VoiceProviderId;
    errorCode: VoiceEngineErrorCode;
    queueLength: number;
    currentRequestId: string | null;
    generation: number;
    isSpeaking: boolean;
  } {
    const snap = this.getSnapshot();
    return {
      status: snap.status,
      liveStatusLabel: snap.liveStatusLabel,
      engineStatus: snap.lastEngineStatus,
      provider: snap.activeProvider,
      errorCode: snap.lastErrorCode,
      queueLength: this.queue.length,
      currentRequestId: this.currentReq?.id ?? null,
      generation: this.generation,
      isSpeaking: snap.status === 'speaking',
    };
  }

  public isSpeaking(): boolean {
    return this.status === 'speaking' || this.status === 'loading' || this.currentReq !== null;
  }

  /**
   * Speaks a request and resolves strictly AFTER the active utterance finishes
   * (or when interrupted / watchdog expires), preventing mic-vs-TTS overlap during
   * 1-on-1 Hold-to-Talk Voice Companion handoffs.
   */
  public speakAndWait(req: VoiceSpeakRequest, maxWaitMs = 9500): Promise<boolean> {
    const started = this.speak(req);
    if (!started) {
      return Promise.resolve(false);
    }
    const targetGen = this.generation;
    const reqId = req.id;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      let postQuietTimer: ReturnType<typeof setTimeout> | null = null;
      let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
      let unsub: (() => void) | null = null;

      const finish = (completedNaturally: boolean) => {
        if (settled) return;
        settled = true;
        if (postQuietTimer !== null) {
          clearTimeout(postQuietTimer);
          postQuietTimer = null;
        }
        if (watchdogTimer !== null) {
          clearTimeout(watchdogTimer);
          watchdogTimer = null;
        }
        if (unsub) {
          unsub();
          unsub = null;
        }
        resolve(completedNaturally);
      };

      const checkDone = () => {
        if (settled) return;
        if (this.generation !== targetGen) {
          finish(false);
          return;
        }
        if (!this.isSpeaking() && this.currentReq?.id !== reqId) {
          if (postQuietTimer === null) {
            postQuietTimer = setTimeout(() => finish(true), 220);
          }
        }
      };

      unsub = this.subscribe(() => {
        checkDone();
      });

      watchdogTimer = setTimeout(() => {
        if (settled) return;
        if (this.generation === targetGen && this.currentReq?.id === reqId) {
          this.currentReq = null;
          this.clearNativeEndTimer();
          this.clearClauseTimers();
          this.triggerDuck(false);
          if (this.status !== 'unavailable') {
            this.status = 'idle';
          }
          this.notifyListeners();
        }
        finish(true);
      }, Math.max(1200, maxWaitMs));

      checkDone();
    });
  }

  public enqueue(req: VoiceSpeakRequest): boolean {
    return this.speak({
      ...req,
      priority: req.priority === 'critical' ? 'normal' : req.priority,
    });
  }

  public cancelCurrent(): void {
    this.cancelCurrentOnly();
    this.pumpQueue();
  }

  public cancelPending(): void {
    this.queue = [];
    this.notifyListeners();
  }

  public onVoiceActivityChange(cb: (isSpeaking: boolean) => void): () => void {
    this.voiceActivityListeners.add(cb);
    return () => {
      this.voiceActivityListeners.delete(cb);
    };
  }

  public setOnVoiceActivityChange(cb: ((isSpeaking: boolean) => void) | null): void {
    if (this.singleVoiceActivityCb) {
      this.voiceActivityListeners.delete(this.singleVoiceActivityCb);
      this.singleVoiceActivityCb = null;
    }
    if (cb) {
      this.singleVoiceActivityCb = cb;
      this.voiceActivityListeners.add(cb);
    }
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (this.externalAudioCtx) return this.externalAudioCtx;
    if (this.audioCtx) return this.audioCtx;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    this.audioCtx = new AudioCtx();
    return this.audioCtx;
  }

  private ensureMasteringChain(ctx: AudioContext, gainMultiplier: number): StudioVocalMasteringChain {
    if (!this.masteringChain || this.masteringChain.outputGain.context !== ctx) {
      this.masteringChain = createStudioVocalMasteringChain(ctx, gainMultiplier);
    } else {
      this.masteringChain.outputGain.gain.value = gainMultiplier;
    }
    return this.masteringChain;
  }

  private resolveEffectiveGender(req?: Pick<VoiceSpeakRequest, 'gender'>): VoiceGender {
    if (this.styleLock) return this.gender;
    return req?.gender ?? this.gender;
  }

  private triggerDuck(active: boolean): void {
    if (this.lastVoiceActivityState !== active) {
      this.lastVoiceActivityState = active;
      this.voiceActivityListeners.forEach((cb) => {
        try {
          cb(active);
        } catch {
          // ignore listener errors
        }
      });
    }
    if (!this.duckCallback) return;
    if (!this.autoDuck) {
      this.duckCallback('bengali_voice', false);
      return;
    }
    this.duckCallback('bengali_voice', active);
  }

  private clearClauseTimers(): void {
    for (const t of this.clauseTimers) {
      globalThis.clearTimeout(t);
    }
    this.clauseTimers = [];
    this.activeClauseText = null;
  }

  private scheduleClauseSubtitleProgression(fullText: string, gen: number): void {
    this.clearClauseTimers();
    const clauses = chunkBengaliScriptIntoClauses(fullText, this.narrationStyle);
    if (clauses.length === 0) return;
    this.activeClauseText = clauses[0].text;
    if (clauses.length <= 1) return;

    let elapsedMs = 0;
    for (let i = 0; i < clauses.length - 1; i++) {
      const clause = clauses[i];
      const readingDurationMs = Math.max(450, clause.text.length * 68);
      elapsedMs += readingDurationMs + clause.pauseAfterMs;
      const nextClauseText = clauses[i + 1].text;
      const timerId = Number(
        globalThis.setTimeout(() => {
          if (gen !== this.generation) return;
          this.activeClauseText = nextClauseText;
          this.notifyListeners();
        }, elapsedMs),
      );
      this.clauseTimers.push(timerId);
    }
  }

  private hasNativeBridgeObject(): boolean {
    return getAndroidNativeTtsBridge() !== null;
  }

  private isNativeBridgeReady(): boolean {
    const bridge = getAndroidNativeTtsBridge();
    if (!bridge) return false;
    try {
      return Boolean(bridge.isAvailable());
    } catch {
      return false;
    }
  }

  private hasNativeBridgeBengali(): boolean {
    const bridge = getAndroidNativeTtsBridge();
    if (!bridge) return false;
    try {
      return Boolean(bridge.isAvailable() && bridge.hasBengaliVoice());
    } catch {
      return false;
    }
  }

  private clearNativeEndTimer(): void {
    if (this.nativeEndTimer !== null) {
      globalThis.clearTimeout(this.nativeEndTimer);
      this.nativeEndTimer = null;
    }
  }

  private staticHostApiUnavailable = false;

  public async probeNeuralBackendStatus(): Promise<VoiceProviderStatus> {
    if (!canUseHttpApiOrigin() || this.staticHostApiUnavailable) {
      this.neuralBackendConfigured = false;
      this.neuralBackendReason = this.staticHostApiUnavailable
        ? 'Static host detected (/api/tts unavailable); using local/browser voice fallback.'
        : isCapacitorAndroidPlatform()
          ? 'Offline Android build — AndroidNativeTTS is primary provider.'
          : 'Neural TTS server endpoint unavailable in this runtime.';
      this.notifyListeners();
      return {
        neuralConfigured: false,
        model: this.neuralBackendModel,
        reason: this.neuralBackendReason,
        checkedAt: Date.now(),
      };
    }

    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller
        ? globalThis.setTimeout(() => controller.abort(), 3500)
        : null;
      const resp = await fetch('/api/tts/status', {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (timer !== null) globalThis.clearTimeout(timer);
      if (!resp.ok) {
        if (resp.status === 404) {
          this.staticHostApiUnavailable = true;
        }
        this.neuralBackendConfigured = false;
        this.neuralBackendReason =
          resp.status === 404
            ? 'Static host detected (/api/tts unavailable); using local/browser voice fallback.'
            : `Neural TTS status endpoint returned HTTP ${resp.status}.`;
      } else {
        const data = (await resp.json()) as {
          neuralConfigured?: boolean;
          configured?: boolean;
          model?: string;
          reason?: string;
        };
        this.neuralBackendConfigured = Boolean(data?.neuralConfigured ?? data?.configured);
        if (typeof data?.model === 'string' && data.model.length > 0) {
          this.neuralBackendModel = data.model;
        }
        this.neuralBackendReason =
          typeof data?.reason === 'string' && data.reason.length > 0
            ? data.reason
            : this.neuralBackendConfigured
              ? 'Server-side Gemini Neural TTS ready.'
              : 'GEMINI_API_KEY is not configured on the server; using device/browser fallback.';
        if (this.neuralBackendConfigured && this.status === 'unavailable') {
          this.status = 'idle';
        }
      }
    } catch {
      this.neuralBackendConfigured = false;
      this.neuralBackendReason = 'Neural TTS backend unreachable (offline or static host); using local fallback.';
    }

    this.notifyListeners();
    return {
      neuralConfigured: this.neuralBackendConfigured,
      model: this.neuralBackendModel,
      reason: this.neuralBackendReason,
      checkedAt: Date.now(),
    };
  }

  public getClipCacheStats(): { count: number; maxEntries: number } {
    return { count: Math.max(this.clipCache.size(), this.cachedIdbCount), maxEntries: 32 };
  }

  public async getCacheStats(): Promise<NeuralVoiceCacheStats> {
    const stats = await this.idbCache.getStats();
    this.cachedIdbCount = stats.count;
    this.cachedIdbBytes = stats.totalBytes;
    this.cachedIdbAvailable = stats.indexedDbAvailable;
    this.storageQuotaBytes = stats.quotaBytes;
    this.storageUsageBytes = stats.usageBytes;
    this.lastCacheResult = stats.lastCacheResult;
    return stats;
  }

  private async refreshIdbStats(): Promise<void> {
    try {
      const stats = await this.idbCache.getStats();
      this.cachedIdbCount = stats.count;
      this.cachedIdbBytes = stats.totalBytes;
      this.cachedIdbAvailable = stats.indexedDbAvailable;
      this.storageQuotaBytes = stats.quotaBytes;
      this.storageUsageBytes = stats.usageBytes;
      this.lastCacheResult = stats.lastCacheResult;
      this.notifyListeners();
    } catch {
      // ignore
    }
  }

  public async clearCache(): Promise<void> {
    this.clipCache.clear();
    await this.idbCache.clear();
    this.cachedIdbCount = 0;
    this.cachedIdbBytes = 0;
    this.lastCacheResult = 'idle';
    await this.refreshIdbStats();
  }

  public clearClipCache(): void {
    this.clipCache.clear();
    void this.idbCache.clear().then(() => {
      this.cachedIdbCount = 0;
      this.cachedIdbBytes = 0;
      this.lastCacheResult = 'idle';
      this.notifyListeners();
    });
    this.notifyListeners();
  }

  public handleNativeEvent(detail: AndroidNativeTtsEvent): void {
    if (!detail || typeof detail.type !== 'string') return;

    switch (detail.type) {
      case 'native-tts-ready': {
        if (this.status === 'unavailable' || this.status === 'loading') {
          this.status = 'idle';
        }
        this.notifyListeners();
        return;
      }
      case 'native-tts-unavailable': {
        this.clearNativeEndTimer();
        this.clearClauseTimers();
        this.activeNativeGen = null;
        this.currentReq = null;
        this.status = 'unavailable';
        this.triggerDuck(false);
        this.notifyListeners();
        return;
      }
      case 'native-tts-language-unavailable': {
        if (this.activeNativeGen === this.generation) {
          this.clearNativeEndTimer();
          this.clearClauseTimers();
          this.activeNativeGen = null;
          this.currentReq = null;
          this.triggerDuck(false);
        }
        this.status = 'unavailable';
        this.notifyListeners();
        return;
      }
      case 'native-tts-start': {
        if (this.activeNativeGen !== this.generation) return;
        this.lastActiveProvider = 'android_native_tts';
        this.lastEngineStatus = 'android-offline';
        this.status = 'speaking';
        this.triggerDuck(true);
        this.notifyListeners();
        return;
      }
      case 'native-tts-done': {
        if (this.activeNativeGen !== this.generation) return;
        this.clearNativeEndTimer();
        this.clearClauseTimers();
        this.activeNativeGen = null;
        this.currentReq = null;
        this.triggerDuck(false);
        this.pumpQueue();
        return;
      }
      case 'native-tts-error': {
        if (this.activeNativeGen !== this.generation) return;
        this.clearNativeEndTimer();
        this.clearClauseTimers();
        this.activeNativeGen = null;
        this.currentReq = null;
        this.status = 'error';
        this.triggerDuck(false);
        this.pumpQueue();
        return;
      }
      case 'native-tts-stopped': {
        if (this.activeNativeGen !== this.generation) return;
        this.clearNativeEndTimer();
        this.clearClauseTimers();
        this.activeNativeGen = null;
        this.currentReq = null;
        this.triggerDuck(false);
        if (this.status !== 'unavailable') {
          this.status = 'idle';
        }
        this.pumpQueue();
        return;
      }
    }
  }

  public initialize(): void {
    if (this.initialized) return;
    this.initialized = true;

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener(ANDROID_NATIVE_TTS_EVENT, this.boundNativeTtsEvent);
    }

    if (this.hasNativeBridgeObject()) {
      this.status = this.isNativeBridgeReady() ? 'idle' : 'loading';
    } else if (isCapacitorAndroidPlatform()) {
      this.status = 'unavailable';
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshAvailableVoices();
      try {
        if (typeof window.speechSynthesis.addEventListener === 'function') {
          window.speechSynthesis.addEventListener('voiceschanged', this.boundVoicesChanged);
        } else {
          window.speechSynthesis.onvoiceschanged = this.boundVoicesChanged;
        }
      } catch {
        // Some Android WebView builds do not expose addEventListener on speechSynthesis
      }
    } else {
      this.status = 'unavailable';
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', this.boundPageHide);
      window.addEventListener('toi-app-backgrounded', this.boundPageHide);
    }

    // Deduplicated global gesture unlock so Web Audio playback is never silently blocked
    if (!this.unlockListenersBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.unlockListenersBound = true;
      window.addEventListener('pointerdown', this.boundGestureUnlock, { passive: true });
      window.addEventListener('touchstart', this.boundGestureUnlock, { passive: true });
      window.addEventListener('click', this.boundGestureUnlock, { passive: true });
    }

    if (!this.neuralProbeStarted && canUseHttpApiOrigin()) {
      this.neuralProbeStarted = true;
      this.neuralProbePromise = this.probeNeuralBackendStatus();
    }

    void this.refreshIdbStats();
    this.notifyListeners();
  }

  public setDuckCallback(cb: ((token: string, active: boolean) => void) | null): void {
    this.duckCallback = cb;
  }

  public discoverAvailableVoices(): VoiceDescriptor[] {
    return this.refreshAvailableVoices();
  }

  public getAvailableVoiceProfiles(): VoiceProfile[] {
    return [VOICE_PROFILES.ref_male_bn, VOICE_PROFILES.ref_female_bn];
  }

  public getSettings(): PersistedVoiceSettings {
    return {
      enabled: this.enabled,
      gender: this.gender,
      profileId: this.profileId,
      locale: this.locale,
      styleLock: this.styleLock,
      volume: this.volume,
      rate: this.rate,
      useNeuralEngine: this.useNeuralEngine,
      narrationStyle: this.narrationStyle,
      autoDuck: this.autoDuck,
      subtitlesEnabled: this.subtitlesEnabled,
      language: this.language,
      preferredVoiceURI: this.preferredVoiceURI,
    };
  }

  public loadSettings(): PersistedVoiceSettings {
    const loaded = loadPersistedVoiceSettings();
    this.configure(loaded);
    return loaded;
  }

  public saveSettings(partial?: Partial<PersistedVoiceSettings>): PersistedVoiceSettings {
    const saved = savePersistedVoiceSettings(partial ?? this.getSettings());
    this.configure(saved);
    return saved;
  }

  public selectVoiceGender(gender: VoiceGender): void {
    const safeGender: VoiceGender = gender === 'female' ? 'female' : 'male';
    this.configure({
      gender: safeGender,
      profileId: safeGender === 'female' ? 'ref_female_bn' : 'ref_male_bn',
      preferredVoiceURI: '',
    });
  }

  public selectVoice(voiceId: string): boolean {
    const trimmed = (voiceId || '').trim();
    this.configure({ preferredVoiceURI: trimmed });
    const bridge = getAndroidNativeTtsBridge();
    if (bridge && typeof bridge.selectVoice === 'function') {
      try {
        return Boolean(bridge.selectVoice(trimmed));
      } catch {
        return false;
      }
    }
    return true;
  }

  public setPacingMode(mode: VoiceNarrationStyle): void {
    this.configure({
      narrationStyle: mode === 'fast_tactical' ? 'fast_tactical' : 'cinematic_enhanced',
    });
  }

  public setVoiceVolume(volumeValue: number): void {
    if (!Number.isFinite(volumeValue)) return;
    const normalized = volumeValue > 1.5 ? volumeValue / 100 : volumeValue;
    this.configure({ volume: Math.max(0, Math.min(1.5, normalized)) });
  }

  public getDiscoveredAndroidVoices(): DiscoveredAndroidVoice[] {
    const bridge = getAndroidNativeTtsBridge();
    if (!bridge || typeof bridge.getVoices !== 'function') return [];
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    try {
      return parseAndroidNativeVoicesJson(bridge.getVoices(), online);
    } catch {
      return [];
    }
  }

  public refreshAvailableVoices(): VoiceDescriptor[] {
    if (this.hasNativeBridgeObject()) {
      if (this.isNativeBridgeReady() && this.status === 'loading') {
        this.status = 'idle';
      }
      this.notifyListeners();
      return this.getSnapshot().matchingVoices;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.voices = [];
      if (!this.neuralBackendConfigured) {
        this.status = 'unavailable';
      }
      this.notifyListeners();
      return [];
    }
    try {
      this.voices = window.speechSynthesis.getVoices() || [];
    } catch {
      this.voices = [];
    }
    if (this.status === 'unavailable' && (this.voices.length > 0 || this.neuralBackendConfigured)) {
      this.status = 'idle';
    }
    this.notifyListeners();
    return this.getAvailableVoices();
  }

  public getAvailableVoices(lang?: VoiceLanguage): VoiceDescriptor[] {
    const target = lang ?? this.language;
    const preferredLocale = target === this.language ? this.locale : resolveLocaleForLanguage(target);
    const { ranked } = rankVoicesForLanguage(
      this.voices,
      target,
      this.preferredVoiceURI,
      this.gender,
      preferredLocale,
    );
    return ranked.map((v) => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      localService: v.localService,
      default: v.default,
      gender: classifyVoiceGender(v),
    }));
  }

  public getSelectedVoice(lang?: VoiceLanguage, genderOverride?: VoiceGender): SpeechSynthesisVoice | null {
    const target = lang ?? this.language;
    const preferredLocale = target === this.language ? this.locale : resolveLocaleForLanguage(target);
    return rankVoicesForLanguage(
      this.voices,
      target,
      this.preferredVoiceURI,
      genderOverride ?? this.gender,
      preferredLocale,
    ).selected;
  }

  public getSnapshot(): VoiceAvailabilitySnapshot {
    const isMutedOrOff = this.muted || !this.enabled;
    const MSG_BN_MISSING = 'এই ফোনে বাংলা ভয়েস ডেটা পাওয়া যায়নি। বাংলা সাবটাইটেল চালু থাকবে।';
    const MSG_INITIALIZING = 'বাংলা ভয়েস প্রস্তুত হচ্ছে।';
    const MSG_UNSUPPORTED = 'এই ডিভাইসে ভয়েস সাপোর্ট পাওয়া যাচ্ছে না।';
    const profile = resolveProfileForGender(this.gender);
    const genderLabelBn = this.gender === 'female' ? 'মহিলা' : 'পুরুষ';
    const genderLabelEn = this.gender === 'female' ? 'Female' : 'Male';

    const computeLiveStatusLabel = (): VoiceLiveStatusLabel => {
      if (this.status === 'loading') return 'SYNTHESIZING...';
      if (this.status === 'speaking') {
        if (this.lastEngineStatus === 'neural-cached') return 'PLAYING (CACHED)';
        if (this.lastEngineStatus === 'neural-live') return 'PLAYING (NEURAL)';
        return 'PLAYING (OFFLINE FALLBACK)';
      }
      if (this.lastErrorCode === 'quota-exceeded') return 'QUOTA EXCEEDED';
      if (this.lastErrorCode === 'network-unavailable') return 'NETWORK ERROR';
      if (this.lastErrorCode === 'decoding-failed' || this.lastErrorCode === 'playback-failed') {
        return 'PLAYBACK ERROR';
      }
      if (this.status === 'unavailable' || this.lastErrorCode === 'bengali-voice-unavailable') {
        return 'VOICE UNAVAILABLE';
      }
      if (this.status === 'error') return 'PLAYBACK ERROR';
      return 'IDLE';
    };

    const commonMeta = {
      locale: this.locale,
      profileId: this.profileId,
      profileLabel: profile.label,
      activeVoiceId: profile.neuralVoiceName,
      liveStatusLabel: computeLiveStatusLabel(),
      lastErrorCode: this.lastErrorCode,
      styleLock: this.styleLock,
      styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
      lastEngineStatus: this.lastEngineStatus,
      useNeuralEngine: this.useNeuralEngine,
      neuralBackendConfigured: this.neuralBackendConfigured,
      neuralBackendModel: this.neuralBackendModel,
      neuralBackendReason: this.neuralBackendReason,
      cachedClipCount: Math.max(this.clipCache.size(), this.cachedIdbCount),
      indexedDbClipCount: this.cachedIdbCount,
      indexedDbTotalBytes: this.cachedIdbBytes,
      indexedDbAvailable: this.cachedIdbAvailable,
      storageQuotaBytes: this.storageQuotaBytes,
      storageUsageBytes: this.storageUsageBytes,
      lastCacheResult: this.lastCacheResult,
      rate: this.rate,
      hasLastPreview: this.lastPreviewReq !== null,
    };

    const androidVoices = this.getDiscoveredAndroidVoices();
    const androidMatchingLangVoices = androidVoices.filter((v) => voiceMatchesLanguage(v.locale, this.language));
    const androidMaleAvailable = androidMatchingLangVoices.some((v) => v.gender === 'male');
    const androidFemaleAvailable = androidMatchingLangVoices.some((v) => v.gender === 'female');
    const neuralReadyForGender = this.useNeuralEngine && this.neuralBackendConfigured;

    if (this.hasNativeBridgeObject()) {
      const ready = this.isNativeBridgeReady();
      if (!ready) {
        const failed = this.status === 'unavailable';
        const activeProvider: VoiceProviderId = 'subtitle_only';
        return {
          ...commonMeta,
          activeProvider,
          activeProviderLabel: formatVoiceProviderLabel(activeProvider),
          supported: true,
          status: failed ? 'unavailable' : 'loading',
          detailedStatus: isMutedOrOff
            ? 'MUTED'
            : failed
              ? 'NATIVE_TTS_UNAVAILABLE'
              : 'INITIALIZING',
          statusMessageBn: failed ? MSG_UNSUPPORTED : MSG_INITIALIZING,
          language: this.language,
          gender: this.gender,
          narrationStyle: this.narrationStyle,
          autoDuck: this.autoDuck,
          volume: this.volume,
          enabled: this.enabled,
          muted: this.muted,
          selectedVoice: null,
          matchingVoices: [],
          allVoicesCount: 0,
          bengaliVoiceAvailable: false,
          bengaliVoiceDataMissing: failed && !neuralReadyForGender,
          maleAvailable: neuralReadyForGender,
          femaleAvailable: neuralReadyForGender,
          effectiveVolumeCapPct: 100,
          discoveredAndroidVoiceCount: androidVoices.length,
          activeClauseText: this.activeClauseText,
        };
      }

      const nativeBn = this.hasNativeBridgeBengali();
      if (this.language === 'bn' && !nativeBn) {
        const activeProvider: VoiceProviderId = 'subtitle_only';
        return {
          ...commonMeta,
          activeProvider,
          activeProviderLabel: formatVoiceProviderLabel(activeProvider),
          supported: true,
          status: 'unavailable',
          detailedStatus: isMutedOrOff ? 'MUTED' : 'BENGALI_VOICE_MISSING',
          statusMessageBn: MSG_BN_MISSING,
          language: this.language,
          gender: this.gender,
          narrationStyle: this.narrationStyle,
          autoDuck: this.autoDuck,
          volume: this.volume,
          enabled: this.enabled,
          muted: this.muted,
          selectedVoice: null,
          matchingVoices: [],
          allVoicesCount: Math.max(1, androidVoices.length),
          bengaliVoiceAvailable: false,
          bengaliVoiceDataMissing: !neuralReadyForGender,
          maleAvailable: neuralReadyForGender,
          femaleAvailable: neuralReadyForGender,
          effectiveVolumeCapPct: 100,
          discoveredAndroidVoiceCount: androidVoices.length,
          activeClauseText: this.activeClauseText,
        };
      }

      if (this.language === 'bn' && nativeBn) {
        const mappedAndroidDescriptors: VoiceDescriptor[] =
          androidMatchingLangVoices.length > 0
            ? androidMatchingLangVoices.map((v) => ({
                voiceURI: v.name,
                name: v.name,
                lang: v.locale,
                localService: !v.networkRequired,
                default: false,
                gender: v.gender === 'unclassified' ? 'neutral' : v.gender,
              }))
            : [
                {
                  voiceURI: `android-native-tts-bn-${this.gender}`,
                  name: `Android Native Bengali TTS (${genderLabelEn})`,
                  lang: this.locale,
                  localService: true,
                  default: true,
                  gender: this.gender,
                },
              ];
        const bnDesc: VoiceDescriptor = mappedAndroidDescriptors[0];
        const st = this.status === 'unavailable' ? 'idle' : this.status;
        const detailed: VoiceDetailedStatus = isMutedOrOff
          ? 'MUTED'
          : st === 'speaking'
            ? 'SPEAKING'
            : st === 'error'
              ? 'ERROR'
              : st === 'loading'
                ? 'INITIALIZING'
                : 'BENGALI_VOICE_AVAILABLE';
        const activeProvider: VoiceProviderId =
          st === 'speaking' && this.lastActiveProvider === 'cached_studio_audio'
            ? 'cached_studio_audio'
            : 'android_native_tts';
        return {
          ...commonMeta,
          activeProvider,
          activeProviderLabel: formatVoiceProviderLabel(activeProvider),
          supported: true,
          status: st,
          detailedStatus: detailed,
          statusMessageBn:
            detailed === 'SPEAKING'
              ? `বাংলা ভয়েস (${genderLabelBn}) চালু আছে।`
              : detailed === 'INITIALIZING'
                ? MSG_INITIALIZING
                : `Android Native বাংলা ভয়েস (${genderLabelBn}) প্রস্তুত।`,
          language: this.language,
          gender: this.gender,
          narrationStyle: this.narrationStyle,
          autoDuck: this.autoDuck,
          volume: this.volume,
          enabled: this.enabled,
          muted: this.muted,
          selectedVoice: bnDesc,
          matchingVoices: mappedAndroidDescriptors,
          allVoicesCount: Math.max(2, androidVoices.length),
          bengaliVoiceAvailable: true,
          bengaliVoiceDataMissing: false,
          maleAvailable:
            neuralReadyForGender ||
            (androidMatchingLangVoices.length > 0 ? androidMaleAvailable : nativeBn),
          femaleAvailable:
            neuralReadyForGender ||
            (androidMatchingLangVoices.length > 0 ? androidFemaleAvailable : nativeBn),
          effectiveVolumeCapPct: activeProvider === 'cached_studio_audio' ? 150 : 100,
          discoveredAndroidVoiceCount: androidVoices.length,
          activeClauseText: this.activeClauseText,
        };
      }

      if (this.language === 'en') {
        const enDesc: VoiceDescriptor = {
          voiceURI: `android-native-tts-en-${this.gender}`,
          name: `Android Native English TTS (${genderLabelEn})`,
          lang: 'en-US',
          localService: true,
          default: true,
          gender: this.gender,
        };
        const st = this.status === 'unavailable' ? 'idle' : this.status;
        const detailed: VoiceDetailedStatus = isMutedOrOff
          ? 'MUTED'
          : st === 'speaking'
            ? 'SPEAKING'
            : st === 'error'
              ? 'ERROR'
              : st === 'loading'
                ? 'INITIALIZING'
                : 'READY';
        const activeProvider: VoiceProviderId = 'android_native_tts';
        return {
          ...commonMeta,
          activeProvider,
          activeProviderLabel: formatVoiceProviderLabel(activeProvider),
          supported: true,
          status: st,
          detailedStatus: detailed,
          statusMessageBn:
            detailed === 'SPEAKING' ? 'ইংরেজি ভয়েস চালু আছে।' : 'Android Native ইংরেজি ভয়েস প্রস্তুত।',
          language: this.language,
          gender: this.gender,
          narrationStyle: this.narrationStyle,
          autoDuck: this.autoDuck,
          volume: this.volume,
          enabled: this.enabled,
          muted: this.muted,
          selectedVoice: enDesc,
          matchingVoices: [enDesc],
          allVoicesCount: Math.max(nativeBn ? 2 : 1, androidVoices.length),
          bengaliVoiceAvailable: nativeBn,
          bengaliVoiceDataMissing: !nativeBn && !neuralReadyForGender,
          maleAvailable: true,
          femaleAvailable: true,
          effectiveVolumeCapPct: 100,
          discoveredAndroidVoiceCount: androidVoices.length,
          activeClauseText: this.activeClauseText,
        };
      }

      const fallbackProvider: VoiceProviderId = 'subtitle_only';
      return {
        ...commonMeta,
        activeProvider: fallbackProvider,
        activeProviderLabel: formatVoiceProviderLabel(fallbackProvider),
        supported: true,
        status: 'unavailable',
        detailedStatus: isMutedOrOff ? 'MUTED' : 'SUBTITLE_ONLY',
        statusMessageBn: MSG_BN_MISSING,
        language: this.language,
        gender: this.gender,
        narrationStyle: this.narrationStyle,
        autoDuck: this.autoDuck,
        volume: this.volume,
        enabled: this.enabled,
        muted: this.muted,
        selectedVoice: null,
        matchingVoices: [],
        allVoicesCount: Math.max(nativeBn ? 2 : 1, androidVoices.length),
        bengaliVoiceAvailable: nativeBn,
        bengaliVoiceDataMissing: !nativeBn && !neuralReadyForGender,
        maleAvailable: neuralReadyForGender,
        femaleAvailable: neuralReadyForGender,
        effectiveVolumeCapPct: 100,
        discoveredAndroidVoiceCount: androidVoices.length,
        activeClauseText: this.activeClauseText,
      };
    }

    const webSpeechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    const supported = webSpeechSupported || this.neuralBackendConfigured;
    const { selected, ranked } = rankVoicesForLanguage(
      this.voices,
      this.language,
      this.preferredVoiceURI,
      this.gender,
      this.locale,
    );
    const bnAvail =
      this.neuralBackendConfigured ||
      rankVoicesForLanguage(this.voices, 'bn', undefined, this.gender, this.locale).selected !== null;
    const webMaleAvailable = ranked.some((v) => classifyVoiceGender(v) === 'male');
    const webFemaleAvailable = ranked.some((v) => classifyVoiceGender(v) === 'female');

    const effectiveStatus: VoiceEngineStatus = !supported
      ? 'unavailable'
      : !selected && !this.neuralBackendConfigured && this.voices.length > 0 && this.status === 'idle'
        ? 'unavailable'
        : this.status === 'unavailable' && this.neuralBackendConfigured
          ? 'idle'
          : this.status;

    const activeProvider: VoiceProviderId =
      effectiveStatus === 'speaking' && this.lastActiveProvider !== 'subtitle_only'
        ? this.lastActiveProvider
        : this.neuralBackendConfigured
          ? 'gemini_neural_tts'
          : selected
            ? 'web_speech'
            : 'subtitle_only';

    const detailedStatus: VoiceDetailedStatus = isMutedOrOff
      ? 'MUTED'
      : !supported
        ? isCapacitorAndroidPlatform()
          ? 'NATIVE_TTS_UNAVAILABLE'
          : 'SUBTITLE_ONLY'
        : effectiveStatus === 'speaking'
          ? 'SPEAKING'
          : effectiveStatus === 'error'
            ? 'ERROR'
            : this.neuralBackendConfigured
              ? 'NEURAL_TTS_READY'
              : this.language === 'bn' && !selected
                ? this.voices.length === 0
                  ? 'INITIALIZING'
                  : 'BENGALI_VOICE_MISSING'
                : selected
                  ? 'WEB_TTS_FALLBACK'
                  : 'SUBTITLE_ONLY';

    const statusMessageBn = !supported
      ? MSG_UNSUPPORTED
      : detailedStatus === 'INITIALIZING'
        ? MSG_INITIALIZING
        : detailedStatus === 'BENGALI_VOICE_MISSING'
          ? MSG_BN_MISSING
          : detailedStatus === 'SPEAKING'
            ? `বাংলা ভয়েস (${genderLabelBn}) চালু আছে।`
            : detailedStatus === 'NEURAL_TTS_READY'
              ? `নিউরাল স্টুডিও ভয়েস (${profile.labelBn}) প্রস্তুত।`
              : selected
                ? `ওয়েব ভয়েস ফলব্যাক (${genderLabelBn}) প্রস্তুত।`
                : MSG_BN_MISSING;

    const effectiveVolumeCapPct: 100 | 150 =
      activeProvider === 'gemini_neural_tts' || activeProvider === 'cached_studio_audio'
        ? 150
        : 100;

    return {
      ...commonMeta,
      activeProvider,
      activeProviderLabel: formatVoiceProviderLabel(activeProvider),
      supported,
      status: effectiveStatus,
      detailedStatus,
      statusMessageBn,
      language: this.language,
      gender: this.gender,
      narrationStyle: this.narrationStyle,
      autoDuck: this.autoDuck,
      volume: this.volume,
      enabled: this.enabled,
      muted: this.muted,
      selectedVoice: selected
        ? {
            voiceURI: selected.voiceURI,
            name: selected.name,
            lang: selected.lang,
            localService: selected.localService,
            default: selected.default,
            gender: classifyVoiceGender(selected),
          }
        : this.neuralBackendConfigured
          ? {
              voiceURI: `gemini-neural-${this.profileId}`,
              name: `Gemini Neural (${profile.neuralVoiceName} · ${profile.label})`,
              lang: this.locale,
              localService: false,
              default: true,
              gender: this.gender,
            }
          : null,
      matchingVoices: ranked.map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang,
        localService: v.localService,
        default: v.default,
        gender: classifyVoiceGender(v),
      })),
      allVoicesCount: this.voices.length,
      bengaliVoiceAvailable: bnAvail,
      bengaliVoiceDataMissing:
        !bnAvail &&
        !neuralReadyForGender &&
        (isCapacitorAndroidPlatform() || detailedStatus === 'BENGALI_VOICE_MISSING' || (!supported && this.language === 'bn')),
      maleAvailable: neuralReadyForGender || webMaleAvailable,
      femaleAvailable: neuralReadyForGender || webFemaleAvailable,
      effectiveVolumeCapPct,
      discoveredAndroidVoiceCount: androidVoices.length,
      activeClauseText: this.activeClauseText,
    };
  }

  public subscribe(listener: (snap: VoiceAvailabilitySnapshot) => void): () => void {
    this.initialize();
    this.statusListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const snap = this.getSnapshot();
    this.statusListeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    });
  }

  public configure(opts: {
    enabled?: boolean;
    muted?: boolean;
    language?: VoiceLanguage;
    locale?: VoiceLocale;
    gender?: VoiceGender;
    profileId?: VoiceProfileId;
    styleLock?: boolean;
    narrationStyle?: VoiceNarrationStyle;
    autoDuck?: boolean;
    subtitlesEnabled?: boolean;
    volume?: number;
    rate?: number;
    useNeuralEngine?: boolean;
    masterVolume?: number;
    preferredVoiceURI?: string;
  }): void {
    this.initialize();
    const prevLang = this.language;
    const prevLocale = this.locale;
    const wasEnabled = this.enabled && !this.muted;

    if (typeof opts.enabled === 'boolean') this.enabled = opts.enabled;
    if (typeof opts.muted === 'boolean') this.muted = opts.muted;

    if (opts.locale === 'bn-IN' || opts.locale === 'bn-BD') {
      this.language = 'bn';
      this.locale = opts.locale;
    } else if (opts.locale === 'en-US') {
      this.language = 'en';
      this.locale = 'en-US';
    } else if (opts.locale === 'hi-IN') {
      this.language = 'hi';
      this.locale = 'hi-IN';
    } else if (opts.language === 'bn' || opts.language === 'en' || opts.language === 'hi') {
      this.language = opts.language;
      this.locale = resolveLocaleForLanguage(opts.language, this.locale);
    }

    if (opts.profileId === 'ref_male_bn' || opts.profileId === 'ref_female_bn') {
      this.profileId = opts.profileId;
      this.gender = opts.profileId === 'ref_female_bn' ? 'female' : 'male';
    } else if (opts.gender === 'male' || opts.gender === 'female') {
      this.gender = opts.gender;
      this.profileId = opts.gender === 'female' ? 'ref_female_bn' : 'ref_male_bn';
    }

    if (opts.gender === 'male' || opts.gender === 'female' || opts.profileId) {
      const bridge = getAndroidNativeTtsBridge();
      if (bridge && typeof bridge.setPreferredGender === 'function') {
        try {
          bridge.setPreferredGender(this.gender);
        } catch {
          // ignore
        }
      }
    }

    if (typeof opts.styleLock === 'boolean') {
      this.styleLock = opts.styleLock;
    }

    if (
      opts.narrationStyle === 'cinematic_enhanced' ||
      opts.narrationStyle === 'fast_tactical'
    ) {
      this.narrationStyle = opts.narrationStyle;
    }
    if (typeof opts.autoDuck === 'boolean') {
      this.autoDuck = opts.autoDuck;
      if (!this.autoDuck) {
        this.duckCallback?.('bengali_voice', false);
      }
    }
    if (typeof opts.subtitlesEnabled === 'boolean') {
      this.subtitlesEnabled = opts.subtitlesEnabled;
    }
    if (typeof opts.volume === 'number' && Number.isFinite(opts.volume)) {
      this.volume = Math.max(0, Math.min(1.5, opts.volume));
    }
    if (typeof opts.rate === 'number' && Number.isFinite(opts.rate)) {
      this.rate = Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, opts.rate));
    }
    if (typeof opts.useNeuralEngine === 'boolean') {
      this.useNeuralEngine = opts.useNeuralEngine;
    }
    if (typeof opts.masterVolume === 'number' && Number.isFinite(opts.masterVolume)) {
      this.masterVolume = Math.max(0, Math.min(1, opts.masterVolume));
    }
    if (opts.preferredVoiceURI !== undefined) {
      this.preferredVoiceURI = opts.preferredVoiceURI || undefined;
    }

    if (this.masteringChain) {
      const parity = computeVoiceParityParams(
        this.gender,
        this.volume,
        this.masterVolume,
        this.rate,
      );
      this.masteringChain.outputGain.gain.value = parity.gainMultiplier;
    }

    savePersistedVoiceSettings({
      enabled: this.enabled,
      gender: this.gender,
      profileId: this.profileId,
      locale: this.locale,
      styleLock: this.styleLock,
      volume: this.volume,
      rate: this.rate,
      useNeuralEngine: this.useNeuralEngine,
      narrationStyle: this.narrationStyle,
      autoDuck: this.autoDuck,
      subtitlesEnabled: this.subtitlesEnabled,
      language: this.language,
      preferredVoiceURI: this.preferredVoiceURI,
    });

    const nowEnabled = this.enabled && !this.muted;
    if ((wasEnabled && !nowEnabled) || prevLang !== this.language || prevLocale !== this.locale) {
      this.stopAll();
    } else {
      this.notifyListeners();
    }
  }

  public speak(req: VoiceSpeakRequest): boolean {
    this.initialize();
    if (!this.enabled || this.muted) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;

    const now = Date.now();
    if (req.expiresAt && req.expiresAt <= now) return false;

    const targetGender = this.resolveEffectiveGender(req);
    const hasBundledClip = Boolean(
      resolveStudioVoiceClip(req.clipId, targetGender, this.language),
    );
    if (!hasBundledClip && !this.neuralBackendConfigured && this.hasNativeBridgeObject()) {
      if (!this.isNativeBridgeReady()) {
        if (this.status !== 'unavailable') {
          this.status = 'loading';
        }
        this.notifyListeners();
        return false;
      }
      if (this.language === 'bn' && !this.hasNativeBridgeBengali()) {
        this.status = 'unavailable';
        this.notifyListeners();
        return false;
      }
    }

    const text = selectTextForVoiceLanguage(req, this.language);
    if (!text) return false;

    if (
      this.currentReq &&
      (this.currentReq.id === req.id || (req.ruleId && this.currentReq.ruleId === req.ruleId))
    ) {
      return false;
    }
    if (this.queue.some((q) => q.id === req.id || (req.ruleId && q.ruleId === req.ruleId))) {
      return false;
    }
    // Short-window narration ID deduplication prevents React re-render re-triggers from duplicating/canceling speech
    const lastFiredAt = this.recentNarrationIds.get(req.id);
    if (lastFiredAt !== undefined && now - lastFiredAt < 1200) {
      return false;
    }
    this.recentNarrationIds.set(req.id, now);
    if (this.recentNarrationIds.size > 40) {
      for (const [k, ts] of this.recentNarrationIds.entries()) {
        if (now - ts > 5000) this.recentNarrationIds.delete(k);
      }
    }

    if (req.priority === 'ambient') {
      if (this.currentReq || this.queue.length > 0) return false;
      this.queue.push(req);
      this.pumpQueue();
      return true;
    }

    if (req.priority === 'critical') {
      if (this.currentReq && this.currentReq.priority !== 'critical') {
        this.cancelCurrentOnly();
      }
      this.queue = this.queue.filter((q) => q.priority !== 'ambient');
      this.queue.unshift(req);
      if (this.queue.length > MAX_QUEUE_LEN) {
        this.queue.length = MAX_QUEUE_LEN;
      }
      this.pumpQueue();
      return true;
    }

    if (this.queue.length >= MAX_QUEUE_LEN) {
      const dropIdx = this.queue.findIndex((q) => q.priority === 'ambient');
      if (dropIdx >= 0) this.queue.splice(dropIdx, 1);
      else this.queue.shift();
    }
    this.queue.push(req);
    this.pumpQueue();
    return true;
  }

  /**
   * Synchronous voice test retained for backward compatibility with unit tests and native bridge triggers.
   */
  public testVoice(genderOverride?: VoiceGender): VoiceTestResult {
    this.initialize();
    if (genderOverride === 'male' || genderOverride === 'female') {
      this.configure({ gender: genderOverride });
    }
    this.refreshAvailableVoices();

    const parity = computeVoiceParityParams(this.gender, this.volume, this.masterVolume);
    const genderLabel = this.gender === 'female' ? 'Female (মহিলা)' : 'Male (পুরুষ)';

    if (this.hasNativeBridgeObject()) {
      if (!this.isNativeBridgeReady()) {
        return {
          started: false,
          reason: 'Android Native Text-to-Speech engine is initializing or unavailable on this device.',
          voiceName: null,
          lang: null,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'subtitle_only',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
      const hasBn = this.hasNativeBridgeBengali();
      if (this.language === 'bn' && !hasBn) {
        return {
          started: false,
          reason:
            'No Bengali (bn-IN / bn-BD) voice is installed in Android Text-to-Speech settings. Bengali subtitles remain active.',
          voiceName: null,
          lang: null,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'subtitle_only',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
      if (this.language === 'hi') {
        return {
          started: false,
          reason: 'Native Android TTS bridge supports Bengali (bn-IN / bn-BD) and English (en-US).',
          voiceName: null,
          lang: null,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'subtitle_only',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }

      this.stopAll();
      const testReq: VoiceSpeakRequest = {
        id: `test_voice_${Date.now()}`,
        priority: 'critical',
        gender: this.gender,
        bnText: VOICE_TEST_LINE_BN,
        enText: VOICE_TEST_LINE_EN,
        hiText: VOICE_TEST_LINE_HI,
      };
      this.lastPreviewReq = testReq;
      const ok = this.playUtteranceDirectly(testReq, true);
      const langTag = this.language === 'bn' ? this.locale : 'en-US';
      const voiceName =
        this.language === 'bn'
          ? `Android Native Bengali TTS · ${genderLabel}`
          : `Android Native English TTS · ${genderLabel}`;
      return {
        started: ok,
        reason: ok
          ? `Requested preview with ${voiceName} (${langTag}) · Rate ${parity.rate.toFixed(2)} · Pitch ${parity.pitch.toFixed(2)}`
          : `Android Native TTS could not start ${langTag} playback.`,
        voiceName: ok ? voiceName : null,
        lang: ok ? langTag : null,
        gender: this.gender,
        profileId: this.profileId,
        provider: ok ? 'android_native_tts' : 'subtitle_only',
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return {
        started: false,
        reason: 'Web Speech Synthesis API is not supported in this browser/WebView.',
        voiceName: null,
        lang: null,
        gender: this.gender,
        profileId: this.profileId,
        provider: 'subtitle_only',
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }

    const selected = this.getSelectedVoice(this.language, this.gender);
    if (!selected) {
      return {
        started: false,
        reason:
          this.language === 'bn'
            ? 'No Bengali (bn-IN / bn-BD) voice is installed on this device. Bengali subtitles remain active.'
            : `No matching ${this.language.toUpperCase()} voice is installed on this device.`,
        voiceName: null,
        lang: null,
        gender: this.gender,
        profileId: this.profileId,
        provider: 'subtitle_only',
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }

    this.stopAll();
    const testReq: VoiceSpeakRequest = {
      id: `test_voice_${Date.now()}`,
      priority: 'critical',
      gender: this.gender,
      bnText: VOICE_TEST_LINE_BN,
      enText: VOICE_TEST_LINE_EN,
      hiText: VOICE_TEST_LINE_HI,
    };
    this.lastPreviewReq = testReq;
    const ok = this.playUtteranceDirectly(testReq, true);

    return {
      started: ok,
      reason: ok
        ? `Playing preview with ${selected.name} (${selected.lang}) · ${genderLabel} · Rate ${parity.rate.toFixed(2)} · Pitch ${parity.pitch.toFixed(2)}`
        : 'Playback blocked or failed.',
      voiceName: selected.name,
      lang: selected.lang,
      gender: this.gender,
      profileId: this.profileId,
      provider: ok ? 'web_speech' : 'subtitle_only',
      rate: parity.rate,
      pitch: parity.pitch,
      volume: parity.utteranceVolume,
    };
  }

  /**
   * Async Voice Studio preview using either the unified calibration sentence (default)
   * or a custom Throne of Immortals Bengali tactical test sentence across all provider tiers:
   * 1) In-memory LRU / Permanent IndexedDB Offline Cache -> Web Audio Studio Mastering Chain
   * 2) Secure Server-Side Gemini 3.8 Flash Neural TTS -> Saved permanently to IndexedDB
   * 3) AndroidNativeTTS Bridge
   * 4) Web Speech Synthesis Fallback
   * 5) Subtitle-Only Fallback
   */
  public async previewVoice(opts?: {
    gender?: VoiceGender;
    replay?: boolean;
    bnText?: string;
    enText?: string;
    hiText?: string;
  }): Promise<VoiceTestResult> {
    this.initialize();
    this.unlockAudioContext();
    if (opts?.gender === 'male' || opts?.gender === 'female') {
      this.configure({ gender: opts.gender });
    }
    this.refreshAvailableVoices();

    if (this.useNeuralEngine && !this.neuralBackendConfigured && this.neuralProbePromise) {
      await this.neuralProbePromise.catch(() => {});
    }

    const profile = resolveProfileForGender(this.gender);
    const parity = computeVoiceParityParams(this.gender, this.volume, this.masterVolume, this.rate);
    const req: VoiceSpeakRequest =
      opts?.replay && this.lastPreviewReq
        ? { ...this.lastPreviewReq, id: `preview_replay_${Date.now()}`, gender: this.gender }
        : {
            id: `voice_studio_preview_${Date.now()}`,
            priority: 'critical',
            gender: this.gender,
            bnText: opts?.bnText ?? VOICE_PREVIEW_CALIBRATION_BN,
            enText: opts?.enText ?? VOICE_PREVIEW_CALIBRATION_EN,
            hiText: opts?.hiText ?? VOICE_PREVIEW_CALIBRATION_HI,
          };
    this.lastPreviewReq = req;

    const text = selectTextForVoiceLanguage(req, this.language);
    if (!text) {
      return {
        started: false,
        reason: 'No preview text available for selected language.',
        voiceName: null,
        lang: null,
        gender: this.gender,
        profileId: this.profileId,
        provider: 'subtitle_only',
        engineStatus: 'idle',
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }

    this.stopAll();
    const gen = ++this.generation;
    this.currentReq = req;
    this.scheduleClauseSubtitleProgression(text, gen);

    // Tier 1a: In-Memory Bounded Cache -> Web Audio Studio Mastering Chain
    const cacheKey = buildVoiceCacheKey({
      narrationId: `voice_studio_preview_${this.rate.toFixed(2)}`,
      profileId: this.profileId,
      locale: this.locale,
      narrationStyle: this.narrationStyle,
      text,
    });
    const cachedEntry = this.clipCache.get(cacheKey);
    if (cachedEntry && cachedEntry.wavBytes.byteLength >= 32) {
      const ok = await this.playDecodedWavBuffer(
        cachedEntry.wavBytes,
        req,
        gen,
        'cached_studio_audio',
      );
      if (ok) {
        return {
          started: true,
          cached: true,
          engineStatus: 'neural-cached',
          errorCode: 'none',
          durationSec: this.lastLoudnessReport?.durationSec,
          estimatedLoudnessDb: this.lastLoudnessReport?.estimatedLoudnessDb,
          reason: `Neural Studio (Cached Offline) · Playing ${profile.label} (${cachedEntry.voiceName} · ${this.locale}) through Web Audio Mastering Chain.`,
          voiceName: cachedEntry.voiceName,
          lang: this.locale,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'cached_studio_audio',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
    }

    // Tier 1b: Persistent IndexedDB Offline Cache -> Web Audio Studio Mastering Chain
    const idbKey = await computeNeuralCacheKey({
      gender: this.gender,
      voiceId: profile.neuralVoiceName,
      language: this.locale,
      normalizedText: text,
      stylePreset: this.narrationStyle,
      rate: this.rate,
      modelId: this.neuralBackendModel,
      styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
      outputFormat: 'audio/wav',
      sampleRate: 24000,
    });
    const idbEntry = await this.idbCache.get(idbKey);
    if (gen !== this.generation) {
      return {
        started: false,
        errorCode: 'aborted',
        reason: 'Voice preview was superseded by a newer request.',
        voiceName: null,
        lang: null,
        gender: this.gender,
        profileId: this.profileId,
        provider: 'subtitle_only',
        engineStatus: this.lastEngineStatus,
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }
    if (idbEntry && idbEntry.audioBuffer.byteLength >= 32) {
      this.clipCache.set({
        key: cacheKey,
        narrationId: req.id,
        profileId: this.profileId,
        locale: this.locale,
        styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
        textHash: idbEntry.textHash,
        encoding: idbEntry.mimeType,
        provider: 'cached_studio_audio',
        voiceName: idbEntry.voiceName,
        wavBytes: idbEntry.audioBuffer,
        byteLength: idbEntry.byteLength,
        cachedAt: idbEntry.cachedAt,
      });
      const ok = await this.playDecodedWavBuffer(
        idbEntry.audioBuffer,
        req,
        gen,
        'cached_studio_audio',
      );
      if (ok) {
        return {
          started: true,
          cached: true,
          engineStatus: 'neural-cached',
          errorCode: 'none',
          durationSec: this.lastLoudnessReport?.durationSec,
          estimatedLoudnessDb: this.lastLoudnessReport?.estimatedLoudnessDb,
          reason: `Neural Studio (Cached Offline · IndexedDB) · Zero-latency ${profile.label} (${idbEntry.voiceName} · ${this.locale}).`,
          voiceName: idbEntry.voiceName,
          lang: this.locale,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'cached_studio_audio',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
    }

    // Tier 2: Gemini 3.8 Flash Neural TTS (Server proxy `/api/tts` OR optional local runtime key for standalone APK)
    if (this.hasNeuralSynthesisPath()) {
      const neuralOk = await this.speakViaNeuralBackend(req, gen, false);
      if (neuralOk) {
        const wasCached = this.lastEngineStatus === 'neural-cached';
        return {
          started: true,
          cached: wasCached,
          engineStatus: this.lastEngineStatus,
          errorCode: 'none',
          durationSec: this.lastLoudnessReport?.durationSec,
          estimatedLoudnessDb: this.lastLoudnessReport?.estimatedLoudnessDb,
          reason: wasCached
            ? `Neural Studio (Cached Offline) · Playing ${profile.label} (${profile.neuralVoiceName} · ${this.locale}).`
            : `Neural Studio (Live · ${this.neuralBackendModel}) · Playing ${profile.label} (${profile.neuralVoiceName} · ${this.locale}) + cached in IndexedDB.`,
          voiceName: `Gemini Neural (${profile.neuralVoiceName})`,
          lang: this.locale,
          gender: this.gender,
          profileId: this.profileId,
          provider: wasCached ? 'cached_studio_audio' : 'gemini_neural_tts',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
    }

    // Tier 3: AndroidNativeTTS Bridge
    if (this.hasNativeBridgeObject()) {
      if (!this.isNativeBridgeReady()) {
        this.currentReq = null;
        this.clearClauseTimers();
        return {
          started: false,
          reason: 'Android Native Text-to-Speech engine is initializing or unavailable on this device.',
          voiceName: null,
          lang: null,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'subtitle_only',
          engineStatus: 'idle',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
      if (this.language === 'bn' && !this.hasNativeBridgeBengali()) {
        this.currentReq = null;
        this.clearClauseTimers();
        return {
          started: false,
          reason:
            'No Bengali (bn-IN / bn-BD) voice is installed in Android Text-to-Speech settings. Bengali subtitles remain active.',
          voiceName: null,
          lang: null,
          gender: this.gender,
          profileId: this.profileId,
          provider: 'subtitle_only',
          engineStatus: 'idle',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
      const ok = this.speakViaAndroidNative(req, gen);
      return {
        started: ok,
        engineStatus: ok ? 'android-offline' : 'idle',
        reason: ok
          ? `Offline Fallback (AndroidNativeTTS) · Playing ${profile.label} (${this.locale}) · Rate ${parity.rate.toFixed(2)}× · Pitch ${parity.pitch.toFixed(2)}.`
          : `AndroidNativeTTS could not start ${this.locale} playback.`,
        voiceName: ok ? `AndroidNativeTTS (${profile.label})` : null,
        lang: ok ? this.locale : null,
        gender: this.gender,
        profileId: this.profileId,
        provider: ok ? 'android_native_tts' : 'subtitle_only',
        rate: parity.rate,
        pitch: parity.pitch,
        volume: parity.utteranceVolume,
      };
    }

    // Tier 4: Web Speech Synthesis fallback (with graceful bn-IN -> bn-BD -> bn -> hi-IN -> en-IN -> default ladder)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const voiceSelection = selectVoiceWithFallback(
        this.voices,
        this.language,
        this.preferredVoiceURI,
        this.gender,
        this.locale,
      );
      if (voiceSelection.selected) {
        const ok = this.speakViaWebSpeech(req, gen);
        const fallbackNote = voiceSelection.fallbackNotice ? ` ${voiceSelection.fallbackNotice}` : '';
        return {
          started: ok,
          engineStatus: ok ? 'web-offline' : 'idle',
          reason: ok
            ? `Offline Fallback (Web Speech) · Playing ${profile.label} (${voiceSelection.selected.name} · ${voiceSelection.selected.lang}) · Rate ${parity.rate.toFixed(2)}×.${fallbackNote}`
            : 'Web Speech playback was blocked by browser autoplay policy or failed.',
          voiceName: ok ? voiceSelection.selected.name : null,
          lang: ok ? voiceSelection.selected.lang : null,
          gender: this.gender,
          profileId: this.profileId,
          provider: ok ? 'web_speech' : 'subtitle_only',
          rate: parity.rate,
          pitch: parity.pitch,
          volume: parity.utteranceVolume,
        };
      }
    }

    // Tier 5: Honest Subtitle-Only fallback (never claim audio started)
    this.currentReq = null;
    this.clearClauseTimers();
    this.lastActiveProvider = 'subtitle_only';
    this.lastEngineStatus = 'idle';
    this.notifyListeners();
    const neuralHint = !this.useNeuralEngine
      ? ' Neural Studio Engine is toggled OFF.'
      : !this.neuralBackendConfigured
        ? ` Neural TTS backend: ${this.neuralBackendReason}`
        : this.lastErrorCode !== 'none'
          ? ` Neural TTS fallback reason: ${this.lastErrorCode}.`
          : '';
    return {
      started: false,
      engineStatus: 'idle',
      errorCode: this.lastErrorCode !== 'none' ? this.lastErrorCode : 'audio-unavailable',
      reason:
        this.language === 'bn'
          ? `No Bengali (${this.locale}) device voice is installed and Neural TTS audio did not play.${neuralHint} Black Bengali subtitle box remains active.`
          : `No ${this.locale} voice is available on this browser.${neuralHint}`,
      voiceName: null,
      lang: null,
      gender: this.gender,
      profileId: this.profileId,
      provider: 'subtitle_only',
      rate: parity.rate,
      pitch: parity.pitch,
      volume: parity.utteranceVolume,
    };
  }

  public async replayLastPreview(): Promise<VoiceTestResult> {
    return this.previewVoice({ replay: true });
  }

  public stop(): void {
    this.stopAll();
  }

  private abortPendingFetch(): void {
    if (this.activeFetchController) {
      try {
        this.activeFetchController.abort();
      } catch {
        // ignore abort failures
      }
      this.activeFetchController = null;
    }
  }

  public stopAll(): void {
    this.generation++;
    this.queue = [];
    this.currentReq = null;
    this.activeNativeGen = null;
    this.abortPendingFetch();
    this.clearNativeEndTimer();
    this.clearClauseTimers();
    this.stopActiveAudioEl();
    const nativeBridge = getAndroidNativeTtsBridge();
    if (nativeBridge) {
      try {
        nativeBridge.stop();
      } catch {
        // ignore native stop failures
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.triggerDuck(false);
    if (this.status !== 'unavailable') {
      this.status = 'idle';
    }
    this.notifyListeners();
  }

  private cancelCurrentOnly(): void {
    this.generation++;
    this.currentReq = null;
    this.activeNativeGen = null;
    this.abortPendingFetch();
    this.clearNativeEndTimer();
    this.clearClauseTimers();
    this.stopActiveAudioEl();
    const nativeBridge = getAndroidNativeTtsBridge();
    if (nativeBridge) {
      try {
        nativeBridge.stop();
      } catch {
        // ignore native stop failures
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.triggerDuck(false);
  }

  private stopActiveAudioEl(): void {
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch {
        // ignore
      }
      this.activeBufferSource = null;
    }
    if (!this.activeAudioEl) return;
    try {
      this.activeAudioEl.pause();
      this.activeAudioEl.currentTime = 0;
      this.activeAudioEl.onended = null;
      this.activeAudioEl.onerror = null;
    } catch {
      // ignore
    }
    this.activeAudioEl = null;
  }

  private pumpQueue(): void {
    if (this.currentReq) return;
    const now = Date.now();
    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next.expiresAt && next.expiresAt <= now) continue;
      const started = this.playUtteranceDirectly(next, false);
      if (started) return;
    }
    this.triggerDuck(false);
    if (this.status !== 'unavailable' && this.status !== 'error') {
      this.status = 'idle';
    }
    this.notifyListeners();
  }

  private async playDecodedWavBuffer(
    audioBytes: ArrayBuffer,
    req: VoiceSpeakRequest,
    gen: number,
    provider: VoiceProviderId,
  ): Promise<boolean> {
    if (!audioBytes || audioBytes.byteLength < 32) {
      this.lastErrorCode = 'decoding-failed';
      return false;
    }
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) {
      this.lastErrorCode = 'playback-failed';
      return false;
    }

    const activeGender = this.resolveEffectiveGender(req);
    const parity = computeVoiceParityParams(
      activeGender,
      this.volume,
      this.masterVolume,
      this.rate,
    );

    try {
      const decoded = await decodeNeuralAudioBuffer(ctx, audioBytes, 24000);
      if (gen !== this.generation) {
        this.lastErrorCode = 'aborted';
        return false;
      }

      const loudness = analyzeAudioBufferLoudness(decoded, -16, -1.0);
      this.lastLoudnessReport = loudness;
      const normalizedGain = Math.max(0, Math.min(2.2, parity.gainMultiplier * loudness.recommendedGain));
      const chain = this.ensureMasteringChain(ctx, normalizedGain);

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (gen !== this.generation) {
        this.lastErrorCode = 'aborted';
        return false;
      }

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      // Preserve natural vocal pitch by keeping Web Audio playbackRate at 1.0 (pace is directed in Gemini style prompt)
      source.playbackRate.value = 1.0;
      source.connect(chain.input);
      this.activeBufferSource = source;
      this.lastActiveProvider = provider;
      this.lastEngineStatus =
        provider === 'cached_studio_audio' ? 'neural-cached' : 'neural-live';
      this.lastErrorCode = 'none';

      this.status = 'speaking';
      this.triggerDuck(true);
      this.notifyListeners();

      source.onended = () => {
        if (gen !== this.generation) return;
        this.activeBufferSource = null;
        this.currentReq = null;
        this.clearClauseTimers();
        this.triggerDuck(false);
        this.pumpQueue();
      };
      source.start();
      return true;
    } catch {
      this.lastErrorCode = 'decoding-failed';
      return false;
    }
  }

  private async speakViaNeuralBackend(
    req: VoiceSpeakRequest,
    gen: number,
    fallbackOnFailure = true,
  ): Promise<boolean> {
    const rawText = selectTextForVoiceLanguage(req, this.language);
    if (!rawText) return false;

    const activeGender = this.resolveEffectiveGender(req);
    const activeProfile = resolveProfileForGender(activeGender);
    const cacheKey = buildVoiceCacheKey({
      narrationId: `${req.clipId ?? req.ruleId ?? 'narration'}_${this.rate.toFixed(2)}`,
      profileId: activeProfile.id,
      locale: this.locale,
      narrationStyle: this.narrationStyle,
      text: rawText,
    });

    // 1) In-memory cache hit
    const cached = this.clipCache.get(cacheKey);
    if (cached && cached.wavBytes.byteLength >= 32) {
      const played = await this.playDecodedWavBuffer(
        cached.wavBytes,
        req,
        gen,
        'cached_studio_audio',
      );
      if (played) return true;
    }

    // 2) Persistent IndexedDB offline cache hit (SHA-256 keyed across gender, voice, locale, style, rate)
    const idbKey = await computeNeuralCacheKey({
      gender: activeGender,
      voiceId: activeProfile.neuralVoiceName,
      language: this.locale,
      normalizedText: rawText,
      stylePreset: this.narrationStyle,
      rate: this.rate,
      modelId: this.neuralBackendModel,
      styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
      outputFormat: 'audio/wav',
      sampleRate: 24000,
    });
    if (gen !== this.generation) return false;

    const idbEntry = await this.idbCache.get(idbKey);
    if (gen !== this.generation) return false;
    if (idbEntry && idbEntry.audioBuffer.byteLength >= 32) {
      this.clipCache.set({
        key: cacheKey,
        narrationId: req.id,
        profileId: activeProfile.id,
        locale: this.locale,
        styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
        textHash: idbEntry.textHash,
        encoding: idbEntry.mimeType,
        provider: 'cached_studio_audio',
        voiceName: idbEntry.voiceName,
        wavBytes: idbEntry.audioBuffer,
        byteLength: idbEntry.byteLength,
        cachedAt: idbEntry.cachedAt,
      });
      const played = await this.playDecodedWavBuffer(
        idbEntry.audioBuffer,
        req,
        gen,
        'cached_studio_audio',
      );
      if (played) return true;
    }

    const useServerProxy =
      !this.staticHostApiUnavailable &&
      this.useNeuralEngine &&
      this.neuralBackendConfigured &&
      canUseHttpApiOrigin();
    const directRuntimeApiKey =
      !useServerProxy && this.useNeuralEngine ? readOptionalRuntimeNeuralApiKey() : null;

    if (!useServerProxy && !directRuntimeApiKey) {
      if (!this.neuralBackendConfigured) {
        this.lastErrorCode = 'missing-api-key';
      }
      if (fallbackOnFailure && gen === this.generation) {
        if (this.hasNativeBridgeObject() && this.speakViaAndroidNative(req, gen)) {
          return true;
        }
        return this.speakViaWebSpeech(req, gen);
      }
      return false;
    }

    this.status = 'loading';
    this.notifyListeners();

    try {
      // Deduplicate simultaneous uncached requests for the exact same cache key
      let inFlight = this.inFlightNeuralRequests.get(idbKey);
      if (!inFlight) {
        this.abortPendingFetch();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        this.activeFetchController = controller;
        const timeoutId = controller
          ? globalThis.setTimeout(() => controller.abort(), NEURAL_TTS_REQUEST_TIMEOUT_MS)
          : null;

        inFlight = (async () => {
          try {
            let resp: Response;
            if (useServerProxy) {
              resp = await fetch('/api/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller?.signal,
                body: JSON.stringify({
                  text: rawText,
                  gender: activeGender,
                  profileId: activeProfile.id,
                  locale: this.locale,
                  narrationStyle: this.narrationStyle,
                  rate: this.rate,
                  styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
                }),
              });
            } else {
              // Direct Gemini 3.8 Flash TTS Interactions REST call for standalone APK builds with optional runtime key
              const styleInstruction =
                this.narrationStyle === 'fast_tactical'
                  ? `Speak in natural, clear ${this.locale} ${activeGender} tactical narrator voice at ${this.rate.toFixed(2)}x pace with crisp diction and brief pauses.`
                  : `Speak in warm, studio-quality ${this.locale} ${activeGender} cinematic storytelling voice at ${this.rate.toFixed(2)}x pace with expressive punctuation pauses and seamless English callsign pronunciation.`;
              const preparedNeuralText = prepareTacticalPronunciation(rawText, 'neural');
              resp = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': directRuntimeApiKey!,
                },
                signal: controller?.signal,
                body: JSON.stringify({
                  model: this.neuralBackendModel,
                  input: [
                    {
                      type: 'user_input',
                      content: [
                        {
                          type: 'text',
                          text: preparedNeuralText,
                          annotations: [
                            {
                              type: 'speech_metadata',
                              style: styleInstruction,
                            },
                          ],
                        },
                      ],
                    },
                  ],
                  response_format: { type: 'audio' },
                  generation_config: {
                    speech_config: [
                      {
                        voice: activeProfile.neuralVoiceName,
                      },
                    ],
                  },
                }),
              });
            }

            if (!resp.ok) {
              let errBody: { errorCode?: VoiceEngineErrorCode; error?: string } | null = null;
              try {
                errBody = (await resp.json()) as { errorCode?: VoiceEngineErrorCode; error?: string };
              } catch {
                // ignore JSON parse failure
              }
              if (useServerProxy && resp.status === 404) {
                this.staticHostApiUnavailable = true;
                this.neuralBackendConfigured = false;
                this.neuralBackendReason =
                  'Static host detected (/api/tts unavailable); using local/browser voice fallback.';
              }
              if (useServerProxy && resp.status === 503 && errBody?.errorCode === 'missing-api-key') {
                this.neuralBackendConfigured = false;
                this.neuralBackendReason = 'Neural TTS API key is not configured on the server.';
              }
              const mappedCode: VoiceEngineErrorCode =
                errBody?.errorCode ??
                (resp.status === 429
                  ? 'quota-exceeded'
                  : resp.status === 401 || resp.status === 403
                    ? 'invalid-api-key'
                    : resp.status === 503
                      ? 'missing-api-key'
                      : resp.status === 504
                        ? 'network-unavailable'
                        : 'audio-unavailable');
              const err = new Error(errBody?.error || `HTTP ${resp.status}`) as Error & {
                voiceErrorCode?: VoiceEngineErrorCode;
              };
              err.voiceErrorCode = mappedCode;
              throw err;
            }

            const payload = (await resp.json()) as Record<string, unknown>;
            const extracted = extractAudioBase64FromInteractionsPayload(payload);
            const base64Audio = extracted.base64Audio;

            if (!base64Audio || base64Audio.length < 32) {
              const err = new Error('Neural TTS returned empty audio payload') as Error & {
                voiceErrorCode?: VoiceEngineErrorCode;
              };
              err.voiceErrorCode = 'audio-unavailable';
              throw err;
            }

            const audioBytes = base64ToArrayBuffer(base64Audio);
            if (!audioBytes || audioBytes.byteLength < 32) {
              const err = new Error('Neural TTS returned invalid audio buffer') as Error & {
                voiceErrorCode?: VoiceEngineErrorCode;
              };
              err.voiceErrorCode = 'decoding-failed';
              throw err;
            }

            return {
              audioBytes,
              mimeType:
                extracted.mimeType ??
                (isValidWavBuffer(audioBytes) ? 'audio/wav' : 'audio/l16;rate=24000'),
              voiceName:
                typeof payload.voiceName === 'string'
                  ? payload.voiceName
                  : activeProfile.neuralVoiceName,
              modelId:
                typeof payload.model === 'string' ? payload.model : this.neuralBackendModel,
              sampleRate: typeof payload.sampleRate === 'number' ? payload.sampleRate : 24000,
            };
          } finally {
            if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
            if (this.activeFetchController === controller) {
              this.activeFetchController = null;
            }
            this.inFlightNeuralRequests.delete(idbKey);
          }
        })();

        this.inFlightNeuralRequests.set(idbKey, inFlight);
      }

      const synthResult = await inFlight;
      if (gen !== this.generation) {
        this.lastErrorCode = 'aborted';
        return false;
      }

      const textHash = hashVoiceText(rawText);
      const now = Date.now();

      this.clipCache.set({
        key: cacheKey,
        narrationId: req.id,
        profileId: activeProfile.id,
        locale: this.locale,
        styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
        textHash,
        encoding: synthResult.mimeType,
        provider: 'gemini_neural_tts',
        voiceName: synthResult.voiceName,
        wavBytes: synthResult.audioBytes,
        byteLength: synthResult.audioBytes.byteLength,
        cachedAt: now,
      });

      const played = await this.playDecodedWavBuffer(
        synthResult.audioBytes,
        req,
        gen,
        'gemini_neural_tts',
      );

      // Persist asynchronously to IndexedDB (quota failure is safely caught and never blocks playback)
      void this.idbCache
        .put({
          key: idbKey,
          lineId: req.clipId ?? req.ruleId ?? req.id,
          gender: activeGender,
          voiceName: synthResult.voiceName,
          language: this.locale,
          modelId: synthResult.modelId,
          stylePreset: this.narrationStyle,
          rate: this.rate,
          textHash,
          styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
          mimeType: synthResult.mimeType,
          sampleRate: synthResult.sampleRate,
          channels: 1,
          bitDepth: 16,
          audioBuffer: synthResult.audioBytes,
          byteLength: synthResult.audioBytes.byteLength,
          duration: this.lastLoudnessReport?.durationSec,
          estimatedOrMeasuredLufs: this.lastLoudnessReport?.estimatedLoudnessDb,
          cachedAt: now,
          lastAccessedAt: now,
          cacheVersion: NEURAL_VOICE_CACHE_VERSION,
        })
        .then(() => this.refreshIdbStats());

      if (played) return true;
      const err = new Error('Web Audio decoding failed') as Error & {
        voiceErrorCode?: VoiceEngineErrorCode;
      };
      err.voiceErrorCode = 'decoding-failed';
      throw err;
    } catch (caught) {
      if (gen !== this.generation) {
        this.lastErrorCode = 'aborted';
        return false;
      }
      const typedCode = (caught as { voiceErrorCode?: VoiceEngineErrorCode } | null)?.voiceErrorCode;
      const isAbort = caught instanceof Error && caught.name === 'AbortError';
      this.lastErrorCode =
        typedCode ?? (isAbort ? 'network-unavailable' : 'network-unavailable');
      this.notifyListeners();

      if (fallbackOnFailure) {
        if (this.hasNativeBridgeObject() && this.speakViaAndroidNative(req, gen)) {
          return true;
        }
        return this.speakViaWebSpeech(req, gen);
      }
      return false;
    }
  }

  private playStudioClipThroughMasteringChain(
    clipSrc: string,
    req: VoiceSpeakRequest,
    gen: number,
  ): boolean {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return false;

    const activeGender = this.resolveEffectiveGender(req);
    const parity = computeVoiceParityParams(
      activeGender,
      this.volume,
      this.masterVolume,
      this.rate,
    );

    try {
      const chain = this.ensureMasteringChain(ctx, parity.gainMultiplier);

      this.status = 'loading';
      this.notifyListeners();

      fetch(clipSrc, { cache: 'force-cache' })
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP error'))))
        .then((buf) => decodeNeuralAudioBuffer(ctx, buf, 24000))
        .then((decoded) => {
          if (gen !== this.generation) return;
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          const source = ctx.createBufferSource();
          source.buffer = decoded;
          source.playbackRate.value = parity.rate;
          source.connect(chain.input);
          this.activeBufferSource = source;
          this.lastActiveProvider = 'cached_studio_audio';
          this.lastEngineStatus = 'neural-cached';

          this.status = 'speaking';
          this.triggerDuck(true);
          this.notifyListeners();

          source.onended = () => {
            if (gen !== this.generation) return;
            this.activeBufferSource = null;
            this.currentReq = null;
            this.clearClauseTimers();
            this.triggerDuck(false);
            this.pumpQueue();
          };
          source.start();
        })
        .catch(() => {
          if (gen !== this.generation) return;
          this.activeBufferSource = null;
          if (!this.speakViaAndroidNative(req, gen)) {
            this.speakViaWebSpeech(req, gen);
          }
        });

      return true;
    } catch {
      return false;
    }
  }

  private playUtteranceDirectly(req: VoiceSpeakRequest, ignoreEnabledFlag: boolean): boolean {
    if (!ignoreEnabledFlag && (!this.enabled || this.muted)) return false;

    const gen = ++this.generation;
    this.currentReq = req;
    const rawText = selectTextForVoiceLanguage(req, this.language);
    if (rawText) {
      this.scheduleClauseSubtitleProgression(rawText, gen);
    }

    const activeGender = this.resolveEffectiveGender(req);
    const activeProfile = resolveProfileForGender(activeGender);

    // Tier 1a: In-Memory Bounded Cache -> Web Audio Studio Mastering Chain
    if (rawText) {
      const cacheKey = buildVoiceCacheKey({
        narrationId: `${req.clipId ?? req.ruleId ?? 'narration'}_${this.rate.toFixed(2)}`,
        profileId: activeProfile.id,
        locale: this.locale,
        narrationStyle: this.narrationStyle,
        text: rawText,
      });
      const cached = this.clipCache.get(cacheKey);
      if (cached && cached.wavBytes.byteLength >= 32) {
        void this.playDecodedWavBuffer(cached.wavBytes, req, gen, 'cached_studio_audio').then(
          (ok) => {
            if (!ok && gen === this.generation) {
              if (!this.speakViaAndroidNative(req, gen)) {
                this.speakViaWebSpeech(req, gen);
              }
            }
          },
        );
        return true;
      }
    }

    // Tier 1b: Optional pre-rendered studio audio clip routed through Web Audio Vocal Mastering Chain
    const studioClipSrc = resolveStudioVoiceClip(req.clipId, activeGender, this.language);
    if (studioClipSrc && this.playStudioClipThroughMasteringChain(studioClipSrc, req, gen)) {
      return true;
    }

    // Tier 2: IndexedDB Offline Cache + Gemini 3.8 Flash Neural TTS (Server proxy or standalone APK direct key)
    if (this.hasNeuralSynthesisPath() || this.cachedIdbCount > 0) {
      void this.speakViaNeuralBackend(req, gen, true);
      return true;
    }

    // Tier 3: Capacitor Android Native TextToSpeech Bridge (native-first provider on Android)
    if (this.hasNativeBridgeObject()) {
      if (this.speakViaAndroidNative(req, gen)) {
        return true;
      }
    }

    // Tier 4: Enhanced Web Speech API fallback for desktop & mobile web browsers
    return this.speakViaWebSpeech(req, gen);
  }

  private speakViaAndroidNative(req: VoiceSpeakRequest, gen: number): boolean {
    const bridge = getAndroidNativeTtsBridge();
    if (!bridge || !this.isNativeBridgeReady()) {
      this.currentReq = null;
      this.activeNativeGen = null;
      this.clearClauseTimers();
      this.triggerDuck(false);
      return false;
    }

    const langTag =
      this.language === 'bn' ? this.locale : this.language === 'hi' ? 'hi-IN' : 'en-US';
    const text = selectTextForVoiceLanguage(req, this.language);
    if (!text) {
      this.currentReq = null;
      this.activeNativeGen = null;
      this.clearClauseTimers();
      return false;
    }

    const activeGender = this.resolveEffectiveGender(req);
    const charProfile = resolveCharacterVoiceProfile(req.speakerId);
    const parity = computeVoiceParityParams(
      activeGender,
      this.volume,
      this.masterVolume,
      this.rate,
    );
    const baseRate = charProfile ? charProfile.rate : parity.rate;
    const basePitch = charProfile ? charProfile.pitch : parity.pitch;
    const safeRate = this.styleLock
      ? baseRate
      : Math.max(0.75, Math.min(1.25, req.rate ?? baseRate));
    const safePitch = this.styleLock
      ? basePitch
      : Math.max(0.75, Math.min(1.25, req.pitch ?? basePitch));
    const safeVolume = parity.utteranceVolume;
    const spokenText = formatTextWithNaturalClausePauses(text);
    const shouldFlush = req.priority === 'critical';

    try {
      if (typeof bridge.setPreferredGender === 'function') {
        bridge.setPreferredGender(activeGender);
      }
      this.activeNativeGen = gen;
      let accepted = false;
      if (typeof bridge.speakWithQueue === 'function') {
        accepted = Boolean(
          bridge.speakWithQueue(
            spokenText,
            activeGender,
            langTag,
            safeRate,
            safePitch,
            safeVolume,
            shouldFlush,
          ),
        );
      } else if (!shouldFlush && typeof bridge.speakQueued === 'function') {
        accepted = Boolean(
          bridge.speakQueued(spokenText, activeGender, langTag, safeRate, safePitch, safeVolume),
        );
      } else {
        // Support both 5-arg speak(text, gender, rate, pitch, volume) and legacy 4-arg speak(text, langTag, rate, pitch)
        const secondArg =
          bridge.speak.length >= 5 && this.language === 'bn' ? activeGender : langTag;
        accepted = Boolean(
          bridge.speak(spokenText, secondArg, safeRate, safePitch, safeVolume),
        );
      }
      if (!accepted) {
        if (this.activeNativeGen === gen) {
          this.activeNativeGen = null;
          this.currentReq = null;
          this.clearClauseTimers();
          this.triggerDuck(false);
        }
        return false;
      }
      if (gen !== this.generation) return true;

      this.lastActiveProvider = 'android_native_tts';
      this.lastEngineStatus = 'android-offline';
      this.status = 'loading';
      this.notifyListeners();

      this.clearNativeEndTimer();
      const estimatedMs = Math.min(
        24000,
        Math.max(5000, Math.round((text.length * 95) / safeRate) + 4000),
      );
      this.nativeEndTimer = Number(
        globalThis.setTimeout(() => {
          this.nativeEndTimer = null;
          if (gen !== this.generation || this.activeNativeGen !== gen) return;
          this.activeNativeGen = null;
          this.currentReq = null;
          this.clearClauseTimers();
          this.triggerDuck(false);
          this.pumpQueue();
        }, estimatedMs),
      );
      return true;
    } catch {
      if (this.activeNativeGen === gen) {
        this.activeNativeGen = null;
        this.currentReq = null;
        this.clearClauseTimers();
        this.triggerDuck(false);
      }
      return false;
    }
  }

  private speakViaWebSpeech(req: VoiceSpeakRequest, gen: number): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.currentReq = null;
      this.clearClauseTimers();
      this.status = 'unavailable';
      this.lastActiveProvider = 'subtitle_only';
      this.triggerDuck(false);
      this.notifyListeners();
      return false;
    }

    const rawText = selectTextForVoiceLanguage(req, this.language);
    if (!rawText) {
      this.currentReq = null;
      this.clearClauseTimers();
      return false;
    }

    const spokenText =
      this.language === 'bn' ? normalizeBengaliTacticalCodeSwitching(rawText) : rawText;

    if (this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }

    const activeGender = this.resolveEffectiveGender(req);
    const voiceSelection = selectVoiceWithFallback(
      this.voices,
      this.language,
      this.preferredVoiceURI,
      activeGender,
      this.locale,
    );
    const selected = voiceSelection.selected;

    try {
      const chunks = splitUtteranceIntoSafeChunks(spokenText, 155);
      if (chunks.length === 0) {
        this.currentReq = null;
        this.clearClauseTimers();
        return false;
      }

      // Apply distinct character voice profile when speakerId is specified; otherwise keep Male/Female Style Lock parity
      const charProfile = resolveCharacterVoiceProfile(req.speakerId);
      const parity = computeVoiceParityParams(
        charProfile ? charProfile.gender : activeGender,
        this.volume,
        this.masterVolume,
        this.rate,
      );
      const rate = charProfile
        ? charProfile.rate * this.rate
        : this.styleLock
          ? parity.rate
          : (req.rate ?? parity.rate);
      const pitch = charProfile
        ? charProfile.pitch
        : this.styleLock
          ? parity.pitch
          : (req.pitch ?? parity.pitch);
      const safeRate = Math.max(0.65, Math.min(1.35, rate));
      const safePitch = Math.max(0.65, Math.min(1.4, pitch));

      this.lastActiveProvider = 'web_speech';
      this.lastEngineStatus = 'web-offline';
      this.status = this.queue.length > 0 ? 'queued' : 'loading';
      this.notifyListeners();

      const speakChunkAt = (chunkIdx: number) => {
        if (gen !== this.generation) return;
        const utter = new SpeechSynthesisUtterance(chunks[chunkIdx]);
        if (selected) {
          utter.voice = selected;
          utter.lang = selected.lang || this.locale;
        } else {
          utter.lang =
            this.language === 'bn' ? this.locale : this.language === 'hi' ? 'hi-IN' : 'en-US';
        }
        utter.rate = safeRate;
        utter.pitch = safePitch;
        utter.volume = parity.utteranceVolume;

        if (chunkIdx === 0) {
          utter.onstart = () => {
            if (gen !== this.generation) return;
            this.lastActiveProvider = 'web_speech';
            this.lastEngineStatus = 'web-offline';
            this.status = 'speaking';
            this.triggerDuck(true);
            this.notifyListeners();
          };
        }

        utter.onend = () => {
          if (gen !== this.generation) return;
          if (chunkIdx + 1 < chunks.length) {
            speakChunkAt(chunkIdx + 1);
            return;
          }
          this.currentReq = null;
          this.clearClauseTimers();
          this.triggerDuck(false);
          this.pumpQueue();
        };

        utter.onerror = (ev) => {
          if (gen !== this.generation) return;
          this.currentReq = null;
          this.clearClauseTimers();
          this.triggerDuck(false);
          const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error;
          if (errCode !== 'canceled' && errCode !== 'interrupted') {
            this.status = 'error';
          }
          this.pumpQueue();
        };

        window.speechSynthesis.speak(utter);
      };

      speakChunkAt(0);
      return true;
    } catch {
      this.currentReq = null;
      this.clearClauseTimers();
      this.status = 'error';
      this.triggerDuck(false);
      this.notifyListeners();
      return false;
    }
  }

  public dispose(): void {
    this.stopAll();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener(ANDROID_NATIVE_TTS_EVENT, this.boundNativeTtsEvent);
      if (this.unlockListenersBound) {
        this.unlockListenersBound = false;
        window.removeEventListener('pointerdown', this.boundGestureUnlock);
        window.removeEventListener('touchstart', this.boundGestureUnlock);
        window.removeEventListener('click', this.boundGestureUnlock);
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (typeof window.speechSynthesis.removeEventListener === 'function') {
          window.speechSynthesis.removeEventListener('voiceschanged', this.boundVoicesChanged);
        } else if (window.speechSynthesis.onvoiceschanged === this.boundVoicesChanged) {
          window.speechSynthesis.onvoiceschanged = null;
        }
      } catch {
        // ignore
      }
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', this.boundPageHide);
      window.removeEventListener('toi-app-backgrounded', this.boundPageHide);
    }
    if (this.audioCtx && this.audioCtx !== this.externalAudioCtx) {
      try {
        this.audioCtx.close().catch(() => {});
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
    this.masteringChain = null;
    this.externalAudioCtx = null;
    this.clipCache.clear();
    this.statusListeners.clear();
    this.voiceActivityListeners.clear();
    this.duckCallback = null;
    this.initialized = false;
  }
}

export const bengaliVoice = new BengaliVoiceManager();
