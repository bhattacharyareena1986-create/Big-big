import * as THREE from 'three';
import type { GraphicsQualityPreset } from '../types';
import { computeTierShadowMapSize, getGraphicsTierProfile } from './graphicsConfig';

export interface ShadowSystemState {
  shadowMapSize: 512 | 1024 | 2048;
  radiusMeters: number;
  bias: number;
  normalBias: number;
  shadowMapType: THREE.ShadowMapType;
}

const _lightSpaceTarget = new THREE.Vector3();

/**
 * Pillar 2: Player-Centered Texel-Snapped Soft Shadow Controller.
 * Keeps `THREE.PCFShadowMap` strictly on mobile GPUs (Mali/Adreno safety)
 * and `THREE.PCFSoftShadowMap` on desktop, eliminating shadow edge swimming
 * during locomotion via world-to-texel quantization.
 */
export class ShadowSystemController {
  private currentSize: 512 | 1024 | 2048 = 1024;
  private radiusMeters = 30;
  private readonly isMobile: boolean;

  constructor(isMobile: boolean) {
    this.isMobile = isMobile;
  }

  public applyTier(
    renderer: THREE.WebGLRenderer,
    sunLight: THREE.DirectionalLight,
    preset: GraphicsQualityPreset,
    isSoftwareGl: boolean,
    maxTextureSize = 4096,
  ): ShadowSystemState {
    const profile = getGraphicsTierProfile(preset);
    const mapSize = computeTierShadowMapSize(preset, this.isMobile, maxTextureSize);
    const shadowMapType: THREE.ShadowMapType = this.isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.radiusMeters = profile.shadowRadiusMeters;

    renderer.shadowMap.enabled = !isSoftwareGl && profile.shadowEnabled;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = shadowMapType;

    sunLight.castShadow = !isSoftwareGl && profile.shadowEnabled;
    sunLight.shadow.bias = profile.shadowBias;
    sunLight.shadow.normalBias = profile.shadowNormalBias;

    const cam = sunLight.shadow.camera;
    cam.left = -this.radiusMeters;
    cam.right = this.radiusMeters;
    cam.top = this.radiusMeters;
    cam.bottom = -this.radiusMeters;
    cam.near = 5;
    cam.far = 195;
    cam.updateProjectionMatrix();

    if (this.currentSize !== mapSize) {
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
      sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.currentSize = mapSize;
    }
    renderer.shadowMap.needsUpdate = !isSoftwareGl && profile.shadowEnabled;

    return {
      shadowMapSize: mapSize,
      radiusMeters: this.radiusMeters,
      bias: profile.shadowBias,
      normalBias: profile.shadowNormalBias,
      shadowMapType,
    };
  }

  /**
   * Quantizes the sun shadow target onto shadow-map texel grid increments in world space
   * so shadow silhouettes stay rock-steady with zero pixel shimmering as the player runs.
   */
  public snapShadowFrustumToPlayer(
    sunLight: THREE.DirectionalLight,
    playerX: number,
    playerY: number,
    playerZ: number,
  ): boolean {
    const worldSpan = this.radiusMeters * 2;
    const texelWorldSize = worldSpan / Math.max(256, this.currentSize);
    _lightSpaceTarget.set(
      Math.round(playerX / texelWorldSize) * texelWorldSize,
      Math.round(playerY / texelWorldSize) * texelWorldSize,
      Math.round(playerZ / texelWorldSize) * texelWorldSize,
    );

    if (
      Math.abs(sunLight.target.position.x - _lightSpaceTarget.x) > 1e-4 ||
      Math.abs(sunLight.target.position.y - _lightSpaceTarget.y) > 1e-4 ||
      Math.abs(sunLight.target.position.z - _lightSpaceTarget.z) > 1e-4
    ) {
      sunLight.target.position.copy(_lightSpaceTarget);
      sunLight.target.updateMatrixWorld();
      return true;
    }
    return false;
  }

  public getShadowMapSize(): 512 | 1024 | 2048 {
    return this.currentSize;
  }

  public dispose(sunLight?: THREE.DirectionalLight): void {
    sunLight?.shadow.map?.dispose();
    if (sunLight?.shadow) {
      sunLight.shadow.map = null;
    }
  }
}
