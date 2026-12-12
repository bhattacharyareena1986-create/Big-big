/**
 * Throne of Immortals — V9 Server-Side Firebase Cloud Functions (Reference Backend).
 *
 * Deployment prerequisites:
 *   1. Configure a Firebase project (`firebase use <project-id>`).
 *   2. Store the Gemini API key in Secret Manager: `firebase functions:secrets:set GEMINI_API_KEY`.
 *   3. Install backend dependencies inside `functions/` (`firebase-admin`, `firebase-functions`, `@google/genai`).
 *   4. Deploy rules and functions: `firebase deploy --only firestore,storage,functions`.
 *
 * Security guarantees:
 *   - GEMINI_API_KEY is accessed strictly via Firebase Secret Manager (never exposed to client bundles).
 *   - Every callable enforces Firebase Auth (`request.auth.uid`), bounded payload schemas, and per-user rate limits.
 *   - Leaderboard & challenge rewards are written exclusively via server Admin SDK after validation.
 *   - KAVACH AI outputs structured text guidance ONLY and cannot mutate missions, saves, credits, or endings.
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI, Type } from '@google/genai';

initializeApp();
const db = getFirestore();
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK !== 'false';

const ALLOWED_MISSION_IDS = new Set([
  'm1_ashes',
  'm2_depot',
  'm3_bastion',
  'm4_throne',
  'side_river_convoy',
  'side_koda_rescue',
]);

const ALLOWED_DIFFICULTIES = new Set(['recruit', 'normal', 'veteran', 'immortal']);

async function enforcePerUserRateLimit(uid: string, actionKey: string, maxPerMinute: number): Promise<void> {
  const bucket = Math.floor(Date.now() / 60_000);
  const ref = db.doc(`_rateLimits/${uid}_${actionKey}_${bucket}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = snap.exists ? Number(snap.get('count') || 0) : 0;
    if (count >= maxPerMinute) {
      throw new HttpsError('resource-exhausted', 'Rate limit exceeded. Please wait before retrying.');
    }
    tx.set(ref, { count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

/**
 * Authoritative server-validated Leaderboard submission.
 * Clients cannot write directly to `publicLeaderboard/{seasonId}/entries/{uid}`.
 */
export const submitLeaderboardScore = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required to submit a leaderboard score.');
  }
  const uid = request.auth.uid;
  await enforcePerUserRateLimit(uid, 'leaderboard', 6);

  const body = (request.data ?? {}) as Record<string, unknown>;
  const callsign = String(body.callsign ?? '')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .slice(0, 20)
    .toUpperCase();
  const score = Math.floor(Number(body.score));
  const kills = Math.floor(Number(body.kills));
  const headshots = Math.floor(Number(body.headshots));
  const missionId = String(body.missionId ?? '');
  const difficulty = String(body.difficulty ?? '');
  const seasonId = 'season_2026_v9';

  if (callsign.length < 2) {
    throw new HttpsError('invalid-argument', 'Callsign must be 2-20 valid characters.');
  }
  if (!ALLOWED_MISSION_IDS.has(missionId) || !ALLOWED_DIFFICULTIES.has(difficulty)) {
    throw new HttpsError('invalid-argument', 'Unknown mission or difficulty identifier.');
  }
  if (!Number.isFinite(score) || score <= 0 || score > 500_000) {
    throw new HttpsError('invalid-argument', 'Score out of valid operational bounds.');
  }
  if (!Number.isFinite(kills) || kills <= 0 || kills > 5000) {
    throw new HttpsError('invalid-argument', 'Elimination count out of bounds.');
  }
  if (!Number.isFinite(headshots) || headshots < 0 || headshots > kills) {
    throw new HttpsError('invalid-argument', 'Critical hit count cannot exceed eliminations.');
  }

  const entryRef = db.doc(`publicLeaderboard/${seasonId}/entries/${uid}`);
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(entryRef);
    const prevBest = existing.exists ? Number(existing.get('score') || 0) : 0;
    if (score >= prevBest) {
      tx.set(entryRef, {
        uid,
        callsign,
        score,
        kills,
        headshots,
        missionId,
        difficulty,
        verified: true,
        submittedAt: FieldValue.serverTimestamp(),
      });
    }
  });

  return { accepted: true, seasonId, verified: true };
});

/**
 * Authenticated, bounded Gemini-enhanced KAVACH tactical guidance callable.
 * Strictly returns validated text metadata — NEVER mutates player saves, missions, or endings.
 */
export const requestKavachGuidance = onCall(
  { secrets: [GEMINI_API_KEY], enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required for cloud KAVACH guidance.');
    }
    const uid = request.auth.uid;
    await enforcePerUserRateLimit(uid, 'kavach_ai', 12);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const missionId = String(body.missionId ?? 'm1_ashes');
    if (!ALLOWED_MISSION_IDS.has(missionId)) {
      throw new HttpsError('invalid-argument', 'Invalid mission context.');
    }
    const language = body.language === 'en' ? 'en' : 'bn';
    const objectiveText = String(body.objectiveText ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
    const hp = Math.max(0, Math.min(100, Math.round(Number(body.hp) || 100)));

    const apiKey = GEMINI_API_KEY.value();
    if (!apiKey) {
      throw new HttpsError('failed-precondition', 'Server GEMINI_API_KEY secret is not configured.');
    }

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `MissionId: ${missionId}. Objective: ${objectiveText}. HP: ${hp}%. Language: ${language}.`,
      config: {
        systemInstruction:
          'You are KAVACH, a fictional single-player game tactical guide in THRONE OF IMMORTALS. Return one short immersive game tip under 24 words. Never invent gameplay commands or real-world instructions.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            messageText: { type: Type.STRING },
            displayPriority: { type: Type.STRING },
          },
          required: ['messageText', 'displayPriority'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      messageText?: string;
      displayPriority?: string;
    };
    const safeText = String(parsed.messageText ?? '').trim().slice(0, 220);
    if (!safeText) {
      throw new HttpsError('internal', 'Model returned empty guidance text.');
    }

    return {
      messageId: `kavach_${Date.now()}`,
      language,
      messageText: safeText,
      speakerId: 'kavach',
      contextId: missionId,
      expiry: Date.now() + 9000,
      displayPriority: parsed.displayPriority === 'high' ? 'high' : 'normal',
    };
  },
);
