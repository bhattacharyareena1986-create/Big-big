import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { GraphicsQualityPreset } from '../types';
import { getGraphicsTierProfile } from './graphicsConfig';

export interface PlanarReflectionOptions {
  width?: number;
  depth?: number;
  waterLevelY?: number;
  tintColorHex?: number;
}

/**
 * Pillar 4: Tiered Mobile-Safe Planar Reflection Surface (`Reflector`).
 * - `performance` / `balanced`: disabled (`visible = false`, falls back to envMap specular)
 * - `high`: 0.35x resolution scale, < 65m distance + frustum check, half-rate update
 * - `ultra` / `ultra_legend`: 0.5x capped <= 512px, < 90m distance, half-rate update
 * - Enforces proper `dispose()` and clean resize handling
 */
export class PlanarReflectionSurface {
  public readonly group: THREE.Group;
  private reflector: Reflector | null = null;
  private readonly planeSize: { width: number; depth: number };
  private readonly waterLevelY: number;
  private readonly tintColorHex: number;
  private currentWidth = 0;
  private currentHeight = 0;
  private maxDistMeters = 0;
  private halfRate = true;
  private frameCounter = 0;
  private paused = false;
  private enabledForTier = false;
  private readonly boundsBox: THREE.Box3;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();

  constructor(options: PlanarReflectionOptions = {}) {
    this.planeSize = {
      width: options.width ?? 140,
      depth: options.depth ?? 180,
    };
    this.waterLevelY = options.waterLevelY ?? 0.02;
    this.tintColorHex = options.tintColorHex ?? 0x4c6876;
    this.group = new THREE.Group();
    this.group.name = 'PlanarReflectionSurface';
    this.boundsBox = new THREE.Box3(
      new THREE.Vector3(-this.planeSize.width * 0.5, this.waterLevelY - 2, -this.planeSize.depth * 0.5),
      new THREE.Vector3(this.planeSize.width * 0.5, this.waterLevelY + 2, this.planeSize.depth * 0.5),
    );
  }

  public configure(
    preset: GraphicsQualityPreset,
    viewportW: number,
    viewportH: number,
    isMobile: boolean,
    isSoftwareGl: boolean,
  ): void {
    const profile = getGraphicsTierProfile(preset);
    // Keep dual-pass off on software GL and low/balanced mobile tiers
    const allowPlanar = !isSoftwareGl && profile.planarReflectionEnabled && !(isMobile && preset === 'high');
    this.enabledForTier = allowPlanar;
    this.maxDistMeters = profile.planarReflectionMaxDistMeters;
    this.halfRate = profile.planarReflectionHalfRate;

    if (!allowPlanar) {
      if (this.reflector) {
        this.reflector.visible = false;
      }
      return;
    }

    const scale = profile.planarReflectionScale;
    const maxRes = profile.planarReflectionMaxRes;
    const texW = Math.min(maxRes, Math.max(128, Math.floor(viewportW * scale)));
    const texH = Math.min(maxRes, Math.max(128, Math.floor(viewportH * scale)));

    if (!this.reflector || Math.abs(texW - this.currentWidth) > 32 || Math.abs(texH - this.currentHeight) > 32) {
      this.rebuildReflector(texW, texH);
    }
    if (this.reflector) {
      this.reflector.visible = true;
    }
  }

  private rebuildReflector(texW: number, texH: number): void {
    this.disposeReflectorOnly();
    try {
      const geo = new THREE.PlaneGeometry(this.planeSize.width, this.planeSize.depth);
      const reflector = new Reflector(geo, {
        clipBias: 0.003,
        textureWidth: texW,
        textureHeight: texH,
        color: this.tintColorHex,
      });
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.y = this.waterLevelY;
      reflector.name = 'PlanarReflectorMesh';

      const baseOnBeforeRender = reflector.onBeforeRender;
      reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
        if (!this.enabledForTier || this.paused) return;
        this.frameCounter = (this.frameCounter + 1) & 0x3fffffff;
        if (this.halfRate && this.frameCounter % 2 !== 0) return;

        const dist = camera.position.distanceTo(reflector.position);
        if (this.maxDistMeters > 0 && dist > this.maxDistMeters + 50) return;

        this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.frustum.setFromProjectionMatrix(this.projScreen);
        if (!this.frustum.intersectsBox(this.boundsBox)) return;

        baseOnBeforeRender.call(reflector, renderer, scene, camera, geometry, material, group);
      };

      this.reflector = reflector;
      this.currentWidth = texW;
      this.currentHeight = texH;
      this.group.add(reflector);
    } catch {
      this.reflector = null;
      this.enabledForTier = false;
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public isActive(): boolean {
    return this.enabledForTier && Boolean(this.reflector?.visible);
  }

  public getResolution(): { width: number; height: number } {
    return { width: this.currentWidth, height: this.currentHeight };
  }

  private disposeReflectorOnly(): void {
    if (!this.reflector) return;
    this.group.remove(this.reflector);
    try {
      this.reflector.geometry.dispose();
      const mat = this.reflector.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
      this.reflector.dispose();
    } catch {
      // Safe GPU cleanup
    }
    this.reflector = null;
    this.currentWidth = 0;
    this.currentHeight = 0;
  }

  public dispose(): void {
    this.disposeReflectorOnly();
  }
}
