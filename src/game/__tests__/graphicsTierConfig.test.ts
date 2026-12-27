import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

import {
  AtmosphereParticleSystem,
  ColorGradingShader,
  ContactShadowPool,
  DynamicSkyDome,
  GRAPHICS_TIER_PROFILES,
  PlanarReflectionSurface,
  ShadowSystemController,
  VolumetricFogSystem,
  computeMicroAoOpacity,
  computeTierDpr,
  computeTierShadowMapSize,
  createColorGradingPasses,
  createSelectiveBloomPass,
  getGraphicsTierProfile,
  syncColorGradingPass,
  syncSelectiveBloomPass,
} from '../graphics';
import type { ColorblindMode, GraphicsQualityPreset, LightingMood } from '../types';

const PRESETS: GraphicsQualityPreset[] = [
  'performance',
  'balanced',
  'high',
  'ultra',
  'ultra_legend',
];

const MOODS: LightingMood[] = ['golden_hour', 'vibrant_day', 'neon_dusk', 'tactical_fog'];

describe('graphicsTierConfig & 10-Pillar Mobile-Safe AAA Architecture', () => {
  it('defines deterministic DPR, shadow, bloom, particle, and reflection caps for all 5 presets', () => {
    for (const preset of PRESETS) {
      const p = getGraphicsTierProfile(preset);
      assert.equal(p.tier, preset);
      assert.equal(p.shadowBias, -0.0004);
      assert.equal(p.shadowNormalBias, 0.035);
      assert.equal(p.bloomThreshold, 1.05);
      assert.equal(p.bloomHalfRes, true);
      assert.ok(computeTierShadowMapSize(preset, true, 4096) <= 1024, `${preset} mobile shadow map cap <= 1024`);
      assert.equal(computeTierDpr(preset, 3.0, true, true), 1.0, 'Software GL locked at 1.0 DPR');
    }

    assert.equal(GRAPHICS_TIER_PROFILES.performance.postProcessingEnabled, false);
    assert.equal(GRAPHICS_TIER_PROFILES.balanced.postProcessingEnabled, false);
    assert.equal(GRAPHICS_TIER_PROFILES.high.postProcessingEnabled, true);
    assert.equal(GRAPHICS_TIER_PROFILES.ultra.postProcessingEnabled, true);
    assert.equal(GRAPHICS_TIER_PROFILES.ultra_legend.postProcessingEnabled, true);

    assert.equal(GRAPHICS_TIER_PROFILES.performance.maxParticles, 120);
    assert.equal(GRAPHICS_TIER_PROFILES.balanced.maxParticles, 280);
    assert.equal(GRAPHICS_TIER_PROFILES.high.maxParticles, 550);
    assert.equal(GRAPHICS_TIER_PROFILES.ultra.maxParticles, 900);
    assert.equal(GRAPHICS_TIER_PROFILES.ultra_legend.maxParticles, 1400);

    assert.equal(computeTierDpr('performance', 3.0, true, false), 1.0);
    assert.equal(computeTierDpr('balanced', 3.0, true, false), 1.15);
    assert.equal(computeTierDpr('high', 3.0, true, false), 1.25);
    assert.equal(computeTierDpr('ultra', 3.0, true, false), 1.5);
    assert.equal(computeTierDpr('ultra_legend', 3.0, true, false), 1.75);
  });

  it('snaps shadow frustum cleanly to texel grid and enforces mobile PCFShadowMap', () => {
    const mobileCtrl = new ShadowSystemController(true);
    const desktopCtrl = new ShadowSystemController(false);
    const fakeRenderer = {
      shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false, type: THREE.PCFShadowMap },
    } as unknown as THREE.WebGLRenderer;
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);

    const mobState = mobileCtrl.applyTier(fakeRenderer, sun, 'high', false, 4096);
    assert.equal(mobState.shadowMapSize, 1024);
    assert.equal(mobState.shadowMapType, THREE.PCFShadowMap);
    assert.equal(fakeRenderer.shadowMap.type, THREE.PCFShadowMap);

    const deskState = desktopCtrl.applyTier(fakeRenderer, sun, 'ultra', false, 4096);
    assert.equal(deskState.shadowMapSize, 2048);
    assert.equal(deskState.shadowMapType, THREE.PCFSoftShadowMap);

    const moved = mobileCtrl.snapShadowFrustumToPlayer(sun, 12.3456, 1.23, -8.7654);
    assert.equal(moved, true);
    const worldSpan = mobState.radiusMeters * 2;
    const texelStep = worldSpan / mobState.shadowMapSize;
    const remX = Math.abs(sun.target.position.x / texelStep - Math.round(sun.target.position.x / texelStep));
    assert.ok(remX < 1e-6, 'Shadow target must snap cleanly to world texel grid');

    // Moving sub-texel distance should not dirty shadow map unnecessarily
    const jittered = mobileCtrl.snapShadowFrustumToPlayer(
      sun,
      sun.target.position.x + texelStep * 0.1,
      sun.target.position.y,
      sun.target.position.z,
    );
    assert.equal(jittered, false);

    mobileCtrl.dispose(sun);
    desktopCtrl.dispose(sun);
  });

  it('configures half-resolution selective bloom and single-pass color grading + OutputPass', () => {
    const highProfile = getGraphicsTierProfile('high');
    const bloom = createSelectiveBloomPass(1280, 720, highProfile);
    assert.equal(bloom.threshold, 1.05);
    assert.equal(bloom.strength, 0.28);
    assert.equal(bloom.resolution.x, 640);
    assert.equal(bloom.resolution.y, 360);

    syncSelectiveBloomPass(bloom, 1280, 720, getGraphicsTierProfile('ultra_legend'), true, 1.0);
    assert.equal(bloom.enabled, true);
    assert.equal(bloom.strength, 0.45);
    assert.equal(bloom.resolution.x, 640);

    syncSelectiveBloomPass(bloom, 1280, 720, getGraphicsTierProfile('balanced'), true, 1.0);
    assert.equal(bloom.enabled, false);
    bloom.dispose();

    const { outputPass, gradingPass } = createColorGradingPasses();
    assert.ok(outputPass);
    assert.ok('uLift' in ColorGradingShader.uniforms);
    assert.ok('uGain' in ColorGradingShader.uniforms);
    assert.ok('uGamma' in ColorGradingShader.uniforms);
    assert.ok('uVibrance' in ColorGradingShader.uniforms);
    assert.ok('uVignette' in ColorGradingShader.uniforms);
    assert.ok('uColorblindMode' in ColorGradingShader.uniforms);

    const cbModes: ColorblindMode[] = ['none', 'protanopia', 'deuteranopia', 'tritanopia', 'high_contrast'];
    cbModes.forEach((mode, idx) => {
      syncColorGradingPass(gradingPass, 'ultra', 'neon_dusk', true, mode);
      assert.equal(gradingPass.uniforms.uEnabled.value, 1.0);
      assert.equal(gradingPass.uniforms.uColorblindMode.value, idx);
    });
    syncColorGradingPass(gradingPass, 'performance', 'golden_hour', true, 'none');
    assert.equal(gradingPass.uniforms.uEnabled.value, 0.0);

    outputPass.dispose();
    gradingPass.dispose();
  });

  it('keeps GTAOPass/SSAOPass absent and validates ContactShadowPool, Fog, Particles, SkyDome & PlanarReflection', () => {
    const root = process.cwd();
    const engineSrc = fs.readFileSync(path.join(root, 'src/game/engine.ts'), 'utf8');
    assert.equal(engineSrc.includes('GTAOPass'), false, 'engine.ts must never include GTAOPass');
    assert.equal(engineSrc.includes('SSAOPass'), false, 'engine.ts must never include SSAOPass');

    const contactPool = new ContactShadowPool(16);
    assert.equal(computeMicroAoOpacity(0), 0.56);
    assert.equal(computeMicroAoOpacity(4), 0);
    contactPool.beginFrame();
    assert.equal(contactPool.pushActorShadow(0, 0, 0.1, 0, 1.3, 1.3), true);
    assert.equal(contactPool.pushActorShadow(2, 0, 5.0, 2, 1.3, 1.3), false);
    contactPool.commitFrame();
    assert.equal(contactPool.getActiveCount(), 1);
    contactPool.dispose();

    const fog = new THREE.FogExp2(0x000000, 0.001);
    const fogSys = new VolumetricFogSystem();
    fogSys.applyTierAndMood(fog, 'ultra_legend', 'tactical_fog', 1.0, 0.001);
    assert.equal(fogSys.getActiveShaftCount(), 10);
    fogSys.applyTierAndMood(fog, 'performance', 'golden_hour', 1.0, 0);
    assert.equal(fogSys.getActiveShaftCount(), 0);
    fogSys.dispose();

    const particles = new AtmosphereParticleSystem();
    particles.applyTierAndMood('ultra', 'vibrant_day');
    assert.equal(particles.getMaxParticlesBudget(), 900);
    particles.setPaused(true);
    particles.update(0.5, new THREE.Vector3(0, 0, 0));
    particles.dispose();

    const sky = new DynamicSkyDome(460);
    for (const mood of MOODS) {
      sky.update(1.5, new THREE.Vector3(0.4, 0.5, 0.7), new THREE.Vector3(1, 2, 3), mood, 1.0);
    }
    sky.dispose();

    const planar = new PlanarReflectionSurface();
    planar.configure('balanced', 1280, 720, false, false);
    assert.equal(planar.isActive(), false);
    planar.configure('high', 1280, 720, true, false);
    assert.equal(planar.isActive(), false);
    planar.dispose();
  });
});
