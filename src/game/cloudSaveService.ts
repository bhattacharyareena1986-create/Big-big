import { validateSaveSlot } from './rules';
import type { SaveSlotData } from './types';

export const CLOUD_SAVE_SCHEMA_VERSION = 2;
export const CLOUD_SAVE_MIGRATION_VERSION = 1;

const DEVICE_ID_STORAGE_KEY = 'throne_of_immortals_device_id_v1';
const OUTBOX_STORAGE_KEY = 'throne_of_immortals_sync_outbox_v1';
const SAVE_META_STORAGE_KEY = 'throne_of_immortals_save_meta_v1';

export interface SaveEnvelopeMetadata {
  schemaVersion: number;
  saveSlotId: string;
  revision: number;
  updatedAt: string;
  deviceId: string;
  contentHash: string;
  migrationVersion: number;
}

export interface VersionedSaveEnvelope {
  meta: SaveEnvelopeMetadata;
  data: SaveSlotData;
}

export interface PendingSyncOutboxItem {
  slotId: string;
  revision: number;
  contentHash: string;
  queuedAt: string;
  envelope: VersionedSaveEnvelope;
}

export interface DetailedSaveConflictState {
  status: 'in_sync' | 'local_newer' | 'cloud_newer' | 'conflict' | 'local_only' | 'cloud_only';
  localEnvelope: VersionedSaveEnvelope | null;
  cloudEnvelope: VersionedSaveEnvelope | null;
  summary: string;
}

/**
 * Deterministic 32-bit FNV-1a hex content hash over canonical save fields for integrity
 * and duplicate-upload detection across offline/online sessions.
 */
export function computeSaveContentHash(save: SaveSlotData): string {
  const canonical = JSON.stringify({
    slotId: save.slotId,
    missionId: save.missionId,
    checkpointName: save.checkpointName,
    credits: save.credits,
    score: save.score,
    kills: save.kills,
    hp: save.hp,
    lives: save.lives,
    completedMissions: [...(save.completedMissions ?? [])].sort(),
    storyFlags: [...(save.storyFlags ?? [])].sort(),
    intelIds: [...(save.intelIds ?? [])].sort(),
    unlockedEndings: [...(save.unlockedEndings ?? [])].sort(),
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function getOrCreateDeviceId(): string {
  if (typeof localStorage === 'undefined') return 'device-headless';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-z0-9_-]{8,48}$/i.test(existing)) return existing;
    const generated = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'device-ephemeral';
  }
}

export function wrapSaveWithMetadata(
  save: SaveSlotData,
  prevRevision = 0,
  deviceId = getOrCreateDeviceId(),
): VersionedSaveEnvelope {
  const contentHash = computeSaveContentHash(save);
  return {
    meta: {
      schemaVersion: CLOUD_SAVE_SCHEMA_VERSION,
      saveSlotId: save.slotId,
      revision: Math.max(1, prevRevision + 1),
      updatedAt: save.savedAt || new Date().toISOString(),
      deviceId,
      contentHash,
      migrationVersion: CLOUD_SAVE_MIGRATION_VERSION,
    },
    data: save,
  };
}

/**
 * Validates an incoming remote/cloud save envelope before allowing the game to load it.
 * Rejects incompatible schemas, invalid save payloads, or tampered content hashes.
 */
export function validateCloudSaveEnvelope(raw: unknown): VersionedSaveEnvelope | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<VersionedSaveEnvelope>;
  if (!obj.meta || !obj.data) return null;
  if (
    typeof obj.meta.schemaVersion !== 'number' ||
    obj.meta.schemaVersion > CLOUD_SAVE_SCHEMA_VERSION ||
    typeof obj.meta.revision !== 'number' ||
    obj.meta.revision < 1 ||
    typeof obj.meta.contentHash !== 'string' ||
    typeof obj.meta.saveSlotId !== 'string'
  ) {
    return null;
  }
  const validatedData = validateSaveSlot(obj.data);
  if (!validatedData) return null;
  const expectedHash = computeSaveContentHash(validatedData);
  if (obj.meta.contentHash !== expectedHash) return null;
  return {
    meta: {
      schemaVersion: obj.meta.schemaVersion,
      saveSlotId: validatedData.slotId,
      revision: Math.floor(obj.meta.revision),
      updatedAt: typeof obj.meta.updatedAt === 'string' ? obj.meta.updatedAt : validatedData.savedAt,
      deviceId: typeof obj.meta.deviceId === 'string' ? obj.meta.deviceId.slice(0, 48) : 'remote',
      contentHash: expectedHash,
      migrationVersion:
        typeof obj.meta.migrationVersion === 'number'
          ? obj.meta.migrationVersion
          : CLOUD_SAVE_MIGRATION_VERSION,
    },
    data: validatedData,
  };
}

/**
 * Compares versioned local and cloud envelopes using revision + contentHash + timestamp
 * so diverged saves ALWAYS surface explicit conflict choices (never silent overwrite).
 */
export function compareVersionedSaveEnvelopes(
  localEnv: VersionedSaveEnvelope | null,
  cloudEnv: VersionedSaveEnvelope | null,
): DetailedSaveConflictState {
  if (!localEnv && !cloudEnv) {
    return {
      status: 'in_sync',
      localEnvelope: null,
      cloudEnvelope: null,
      summary: 'No local or cloud saves recorded yet.',
    };
  }
  if (localEnv && !cloudEnv) {
    return {
      status: 'local_only',
      localEnvelope: localEnv,
      cloudEnvelope: null,
      summary: 'Local save stored on device (ready for cloud upload once Firebase is configured).',
    };
  }
  if (!localEnv && cloudEnv) {
    return {
      status: 'cloud_only',
      localEnvelope: null,
      cloudEnvelope: cloudEnv,
      summary: 'Cloud backup available to download onto this device.',
    };
  }
  if (localEnv!.meta.contentHash === cloudEnv!.meta.contentHash) {
    return {
      status: 'in_sync',
      localEnvelope: localEnv,
      cloudEnvelope: cloudEnv,
      summary: `Local Rev.${localEnv!.meta.revision} and Cloud Rev.${cloudEnv!.meta.revision} match identically.`,
    };
  }

  const localTs = Date.parse(localEnv!.meta.updatedAt) || 0;
  const cloudTs = Date.parse(cloudEnv!.meta.updatedAt) || 0;
  const differentDevice = localEnv!.meta.deviceId !== cloudEnv!.meta.deviceId;
  const sameRevisionDiverged = localEnv!.meta.revision === cloudEnv!.meta.revision;
  const missionDiverged = localEnv!.data.missionId !== cloudEnv!.data.missionId;

  if (differentDevice || sameRevisionDiverged || missionDiverged || Math.abs(localTs - cloudTs) > 60_000) {
    return {
      status: 'conflict',
      localEnvelope: localEnv,
      cloudEnvelope: cloudEnv,
      summary:
        'Divergent local and cloud saves detected. Choose Use Local Save, Use Cloud Save, or Keep Both (Backup).',
    };
  }

  if (localEnv!.meta.revision > cloudEnv!.meta.revision || localTs >= cloudTs) {
    return {
      status: 'local_newer',
      localEnvelope: localEnv,
      cloudEnvelope: cloudEnv,
      summary: `Local save (Rev.${localEnv!.meta.revision}) is ahead of Cloud (Rev.${cloudEnv!.meta.revision}).`,
    };
  }
  return {
    status: 'cloud_newer',
    localEnvelope: localEnv,
    cloudEnvelope: cloudEnv,
    summary: `Cloud save (Rev.${cloudEnv!.meta.revision}) is ahead of Local (Rev.${localEnv!.meta.revision}).`,
  };
}

/**
 * Creates a safe backup copy of a SaveSlotData into an available slot ('slot3' -> 'slot2' -> 'slot1')
 * so "Keep Both / Create Backup" never loses player campaign data.
 */
export function buildBackupSaveCopy(
  source: SaveSlotData,
  existingSlots: Record<string, SaveSlotData | null>,
): SaveSlotData {
  const candidates: Array<SaveSlotData['slotId']> = ['slot3', 'slot2', 'slot1'];
  const freeSlot = candidates.find((id) => !existingSlots[id]) ?? 'slot3';
  return {
    ...source,
    slotId: freeSlot,
    checkpointName: `${source.checkpointName} (Backup)`,
    savedAt: new Date().toISOString(),
  };
}

export function loadSyncOutbox(): PendingSyncOutboxItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingSyncOutboxItem[]) : [];
  } catch {
    return [];
  }
}

function saveSyncOutbox(items: PendingSyncOutboxItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

export function getSavedRevisionMap(): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SAVE_META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/**
 * Records a local save into the persistent offline outbox, deduplicating identical hashes
 * so offline edits survive app restarts without duplicate uploads.
 */
export function enqueueLocalSaveToOutbox(save: SaveSlotData): VersionedSaveEnvelope {
  const revMap = getSavedRevisionMap();
  const prevRev = revMap[save.slotId] ?? 0;
  const outbox = loadSyncOutbox();
  const existing = outbox.find((item) => item.slotId === save.slotId);
  const hash = computeSaveContentHash(save);

  if (existing && existing.contentHash === hash) {
    return existing.envelope;
  }

  const envelope = wrapSaveWithMetadata(save, prevRev);
  revMap[save.slotId] = envelope.meta.revision;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SAVE_META_STORAGE_KEY, JSON.stringify(revMap));
    } catch {
      // ignore
    }
  }

  const nextOutbox = outbox.filter((item) => item.slotId !== save.slotId);
  nextOutbox.unshift({
    slotId: save.slotId,
    revision: envelope.meta.revision,
    contentHash: envelope.meta.contentHash,
    queuedAt: new Date().toISOString(),
    envelope,
  });
  saveSyncOutbox(nextOutbox);
  return envelope;
}

export function clearOutboxSlot(slotId: string): void {
  const next = loadSyncOutbox().filter((item) => item.slotId !== slotId);
  saveSyncOutbox(next);
}
