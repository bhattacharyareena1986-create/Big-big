/**
 * Manifest-Driven Optional DLC & High-Resolution Asset Pack Service.
 * Enforces strict security guarantees:
 * - HTTPS-only allowlisted download origins (rejects HTTP, data:, file:, arbitrary hosts).
 * - Rejects executable/script file types (.js, .mjs, .cjs, .html, .sh, .exe, .apk).
 * - Verifies expected byte sizes & cryptographic SHA-256 checksums via Web Crypto API.
 * - Reports honest pack status (`installed`, `available`, `downloading`, `offline`, `failed`, `incompatible`, `not_configured`).
 * - Never fakes a download or mutates local core assets on failure.
 */

export const GAME_COMPATIBLE_VERSION = '9.0.0';

export const ALLOWED_DLC_HOSTNAMES: readonly string[] = [
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
];

const FORBIDDEN_EXTENSIONS = /\.(?:js|mjs|cjs|jsx|ts|tsx|html|htm|svg|sh|bat|cmd|exe|dll|so|apk|dex)$/i;
const ALLOWED_ASSET_EXTENSIONS = /\.(?:glb|gltf|png|jpg|jpeg|webp|ktx2|ogg|mp3|wav|json|bin)$/i;

export type DlcPackStatus =
  | 'installed'
  | 'available'
  | 'downloading'
  | 'update_available'
  | 'failed'
  | 'offline'
  | 'incompatible'
  | 'not_configured';

export interface DlcManifestEntry {
  packId: string;
  version: string;
  displayName: string;
  description: string;
  category: 'textures' | 'models' | 'audio' | 'map';
  files: string[];
  expectedBytes: number;
  sha256: string;
  supportedPlatforms: Array<'web' | 'android'>;
  compatibleGameVersion: string;
  downloadUrl: string | null;
  dependencies: string[];
  bundledOffline: boolean;
  status: DlcPackStatus;
  statusDetail: string;
}

export interface DlcValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates a DLC manifest entry before any network request or cache write is permitted.
 */
export function validateDlcManifestEntry(
  entry: Pick<
    DlcManifestEntry,
    | 'packId'
    | 'version'
    | 'files'
    | 'expectedBytes'
    | 'sha256'
    | 'compatibleGameVersion'
    | 'downloadUrl'
    | 'bundledOffline'
  >,
  currentGameVersion = GAME_COMPATIBLE_VERSION,
  allowlistedHosts: readonly string[] = ALLOWED_DLC_HOSTNAMES,
): DlcValidationResult {
  if (!entry.packId || !/^[a-z0-9_-]{3,48}$/i.test(entry.packId)) {
    return { valid: false, reason: 'Invalid asset pack identifier.' };
  }
  if (!entry.version || !/^\d+\.\d+\.\d+$/.test(entry.version)) {
    return { valid: false, reason: 'Invalid semantic pack version.' };
  }
  const majorCurrent = currentGameVersion.split('.')[0];
  const majorPack = entry.compatibleGameVersion.split('.')[0];
  if (majorCurrent !== majorPack) {
    return {
      valid: false,
      reason: `Pack targets game v${entry.compatibleGameVersion}, incompatible with v${currentGameVersion}.`,
    };
  }
  if (!Array.isArray(entry.files) || entry.files.length === 0) {
    return { valid: false, reason: 'Manifest must declare at least one asset file.' };
  }
  for (const file of entry.files) {
    if (
      typeof file !== 'string' ||
      file.includes('..') ||
      file.startsWith('/') ||
      FORBIDDEN_EXTENSIONS.test(file) ||
      !ALLOWED_ASSET_EXTENSIONS.test(file)
    ) {
      return { valid: false, reason: `Rejected unsafe or unsupported file entry: ${file}` };
    }
  }
  if (!Number.isFinite(entry.expectedBytes) || entry.expectedBytes <= 0 || entry.expectedBytes > 512 * 1024 * 1024) {
    return { valid: false, reason: 'Expected asset size is out of permitted bounds (1B..512MB).' };
  }
  if (!entry.bundledOffline) {
    if (!entry.downloadUrl) {
      return { valid: false, reason: 'No verified remote HTTPS download URL configured for this optional pack.' };
    }
    let parsed: URL;
    try {
      parsed = new URL(entry.downloadUrl);
    } catch {
      return { valid: false, reason: 'Malformed download URL.' };
    }
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Only HTTPS download origins are permitted.' };
    }
    if (!allowlistedHosts.includes(parsed.hostname.toLowerCase())) {
      return { valid: false, reason: `Download host "${parsed.hostname}" is not in the trusted allowlist.` };
    }
    if (!/^[a-f0-9]{64}$/i.test(entry.sha256)) {
      return { valid: false, reason: 'Missing valid 64-character SHA-256 integrity digest.' };
    }
  }
  return { valid: true };
}

/**
 * Computes an authentic SHA-256 hex digest using Web Crypto SubtleCrypto.
 */
export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto unavailable for SHA-256 verification.');
  }
  const digest = await subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function verifyDownloadedPayloadIntegrity(
  buffer: ArrayBuffer,
  expectedBytes: number,
  expectedSha256: string,
): Promise<DlcValidationResult> {
  if (buffer.byteLength !== expectedBytes) {
    return {
      valid: false,
      reason: `Byte size mismatch (received ${buffer.byteLength}B, expected ${expectedBytes}B).`,
    };
  }
  const actualHash = await computeSha256Hex(buffer);
  if (actualHash.toLowerCase() !== expectedSha256.toLowerCase()) {
    return {
      valid: false,
      reason: 'SHA-256 integrity checksum mismatch — download rejected and discarded.',
    };
  }
  return { valid: true };
}

/**
 * Returns the truthful local manifest list.
 * Base PBR textures are bundled offline; optional remote packs honestly report `not_configured`
 * unless a real allowlisted HTTPS asset endpoint is deployed.
 */
export function buildDefaultDlcManifest(isOnline: boolean): DlcManifestEntry[] {
  return [
    {
      packId: 'pack_pbr_hd_core',
      version: '9.0.0',
      displayName: 'Kravna Basin High-Res PBR Texture Pack',
      description: 'Bundled uncompressed alpine soil, concrete, timber, normal, roughness & AO maps.',
      category: 'textures',
      files: ['assets/forest_ground.jpg', 'assets/bunker_concrete.jpg', 'assets/cabin_timber.jpg'],
      expectedBytes: 2_450_000,
      sha256: 'bundled-offline-core',
      supportedPlatforms: ['web', 'android'],
      compatibleGameVersion: GAME_COMPATIBLE_VERSION,
      downloadUrl: null,
      dependencies: [],
      bundledOffline: true,
      status: 'installed',
      statusDetail: 'Bundled in app build — active offline.',
    },
    {
      packId: 'pack_glb_operators_opt',
      version: '9.0.0',
      displayName: 'Optional External Tactical GLB Rig Pack',
      description: 'Place verified local .glb assets in public/models/ or host on Firebase Storage HTTPS to override procedural rigs.',
      category: 'models',
      files: ['models/operator_kaelen.glb', 'models/koda_k9.glb'],
      expectedBytes: 42_000_000,
      sha256: '',
      supportedPlatforms: ['web', 'android'],
      compatibleGameVersion: GAME_COMPATIBLE_VERSION,
      downloadUrl: null,
      dependencies: ['pack_pbr_hd_core'],
      bundledOffline: false,
      status: isOnline ? 'not_configured' : 'offline',
      statusDetail: isOnline
        ? 'No remote Firebase Storage DLC URL configured — procedural high-detail rigs active.'
        : 'Offline — procedural high-detail rigs active locally.',
    },
    {
      packId: 'pack_audio_studio_opt',
      version: '9.0.0',
      displayName: 'Optional Studio Combat Audio Bank (.ogg)',
      description: 'Place verified .ogg clips in public/audio/ or configure Firebase Storage HTTPS for studio SFX overrides.',
      category: 'audio',
      files: ['audio/gunshot.ogg', 'audio/reload.ogg', 'audio/helicopter.ogg', 'audio/koda_bark.ogg', 'audio/ambience.ogg'],
      expectedBytes: 16_000_000,
      sha256: '',
      supportedPlatforms: ['web', 'android'],
      compatibleGameVersion: GAME_COMPATIBLE_VERSION,
      downloadUrl: null,
      dependencies: [],
      bundledOffline: false,
      status: isOnline ? 'not_configured' : 'offline',
      statusDetail: isOnline
        ? 'No remote Firebase Storage audio URL configured — procedural Web Audio synth active.'
        : 'Offline — procedural Web Audio synth active locally.',
    },
  ];
}
