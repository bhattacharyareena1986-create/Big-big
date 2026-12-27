import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { GraphicsTierProfile } from './graphicsConfig';

/**
 * Pillar 8: Half-Resolution Selective Bloom (`UnrealBloomPass`).
 * Uses strict `threshold = 1.05` so only true HDR emissives (muzzle flashes,
 * sun highlights, energy cores, tracers) bloom—zero milky fog/UI blowout—and caps
 * render resolution to `Math.floor(width / 2) x Math.floor(height / 2)` for mobile thermals.
 */
export function createSelectiveBloomPass(
  width: number,
  height: number,
  profile: GraphicsTierProfile,
): UnrealBloomPass {
  const halfW = Math.max(1, Math.floor(width / 2));
  const halfH = Math.max(1, Math.floor(height / 2));
  const pass = new UnrealBloomPass(
    new THREE.Vector2(halfW, halfH),
    profile.bloomStrength,
    profile.bloomRadius,
    profile.bloomThreshold,
  );
  pass.enabled = profile.bloomEnabled;
  return pass;
}

export function syncSelectiveBloomPass(
  pass: UnrealBloomPass | null | undefined,
  width: number,
  height: number,
  profile: GraphicsTierProfile,
  enabled: boolean,
  thermalScaleFactor = 1.0,
): void {
  if (!pass) return;
  const safeScale = THREE.MathUtils.clamp(thermalScaleFactor, 0.35, 1.0);
  const halfW = Math.max(1, Math.floor(width / 2));
  const halfH = Math.max(1, Math.floor(height / 2));
  pass.enabled = Boolean(enabled && profile.bloomEnabled && profile.bloomStrength > 0);
  pass.strength = profile.bloomStrength;
  pass.radius = profile.bloomRadius;
  pass.threshold = profile.bloomThreshold;
  pass.resolution.set(
    Math.max(1, Math.floor(halfW * safeScale)),
    Math.max(1, Math.floor(halfH * safeScale)),
  );
}
