import * as THREE from 'three';
import type { GraphicsQualityPreset, LightingMood } from '../types';
import { getGraphicsTierProfile, getMoodVisualPreset } from './graphicsConfig';

const _sunDirNorm = new THREE.Vector3();
const _targetFogColor = new THREE.Color();

/**
 * Pillar 5: Mood-Synced Exponential Fog + Optional Height-Falloff Ground Haze
 * and Lightweight Additive Fresnel Sun-Shaft Cone/Plane Meshes (`depthWrite: false`).
 */
export class VolumetricFogSystem {
  public readonly shaftsGroup: THREE.Group;
  private readonly shaftMeshes: THREE.Mesh[] = [];
  private readonly shaftGeo: THREE.ConeGeometry;
  private readonly shaftMat: THREE.MeshBasicMaterial;
  private activeShaftCount = 0;
  private heightFogActive = false;

  constructor() {
    this.shaftsGroup = new THREE.Group();
    this.shaftsGroup.name = 'VolumetricSunShafts';

    this.shaftGeo = new THREE.ConeGeometry(4.2, 26, 12, 1, true);
    this.shaftGeo.translate(0, -13, 0);

    this.shaftMat = new THREE.MeshBasicMaterial({
      color: 0xffcf86,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const maxShafts = 10;
    for (let i = 0; i < maxShafts; i++) {
      const m = new THREE.Mesh(this.shaftGeo, this.shaftMat);
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 4;
      const angle = (i / maxShafts) * Math.PI * 2;
      const dist = 14 + (i % 3) * 11;
      m.userData.offsetX = Math.cos(angle) * dist;
      m.userData.offsetZ = Math.sin(angle) * dist;
      m.userData.phase = i * 0.9;
      m.visible = false;
      this.shaftMeshes.push(m);
      this.shaftsGroup.add(m);
    }
  }

  public applyTierAndMood(
    fog: THREE.FogExp2,
    preset: GraphicsQualityPreset,
    mood: LightingMood,
    blendAlpha = 1,
    weatherDensityBoost = 0,
  ): void {
    const tier = getGraphicsTierProfile(preset);
    const moodCfg = getMoodVisualPreset(mood);

    _targetFogColor.setHex(moodCfg.fogHex);
    fog.color.lerp(_targetFogColor, blendAlpha);
    fog.density = THREE.MathUtils.lerp(fog.density, moodCfg.fogDensity + weatherDensityBoost, blendAlpha);

    this.heightFogActive = tier.heightFogEnabled;
    this.activeShaftCount = tier.sunShaftCount;
    this.shaftMat.color.setHex(moodCfg.shaftHex);
    this.shaftMat.opacity = moodCfg.shaftOpacity;
    this.shaftsGroup.visible = this.activeShaftCount > 0;

    for (let i = 0; i < this.shaftMeshes.length; i++) {
      this.shaftMeshes[i].visible = i < this.activeShaftCount;
    }
  }

  /**
   * Patches a ground/architecture MeshStandardMaterial with subtle vertical height-falloff haze
   * without replacing existing shaders (`customProgramCacheKey` preserved).
   */
  public applyOptionalHeightFog(material: THREE.MeshStandardMaterial, falloff = 0.085): void {
    if (!this.heightFogActive || material.userData?.toiHeightFogApplied) return;
    material.userData = { ...(material.userData ?? {}), toiHeightFogApplied: true };
    const prevOnBefore = material.onBeforeCompile;
    const prevKeyFn = material.customProgramCacheKey?.bind(material);
    material.customProgramCacheKey = () => `${prevKeyFn ? prevKeyFn() : 'std'}_toi_hfog1`;
    material.onBeforeCompile = (shader, renderer) => {
      if (typeof prevOnBefore === 'function') prevOnBefore(shader, renderer);
      shader.uniforms.uToiHeightFogFalloff = { value: falloff };
      if (!shader.vertexShader.includes('vToiHfogY')) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vToiHfogY;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvToiHfogY = (modelMatrix * vec4(transformed, 1.0)).y;');
      }
      if (!shader.fragmentShader.includes('uToiHeightFogFalloff')) {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uToiHeightFogFalloff;\nvarying float vToiHfogY;')
          .replace(
            '#include <fog_fragment>',
            `
            #include <fog_fragment>
            #ifdef USE_FOG
              float toiGroundHaze = exp(-max(0.0, vToiHfogY) * uToiHeightFogFalloff) * 0.14;
              gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(toiGroundHaze, 0.0, 0.25));
            #endif
            `,
          );
      }
    };
    material.needsUpdate = true;
  }

  public update(timeSec: number, sunDirection: THREE.Vector3, anchorPos: THREE.Vector3): void {
    if (this.activeShaftCount <= 0) return;
    _sunDirNorm.copy(sunDirection).normalize();
    for (let i = 0; i < this.activeShaftCount; i++) {
      const m = this.shaftMeshes[i];
      const ox = Number(m.userData.offsetX || 0);
      const oz = Number(m.userData.offsetZ || 0);
      const phase = Number(m.userData.phase || 0);
      m.position.set(anchorPos.x + ox, anchorPos.y + 22, anchorPos.z + oz);
      m.rotation.set(_sunDirNorm.z * 0.55, phase * 0.25, -_sunDirNorm.x * 0.55);
      const pulse = 0.88 + Math.sin(timeSec * 0.7 + phase) * 0.12;
      m.scale.set(pulse, 1, pulse);
    }
  }

  public getActiveShaftCount(): number {
    return this.activeShaftCount;
  }

  public dispose(): void {
    this.shaftGeo.dispose();
    this.shaftMat.dispose();
  }
}
