import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GraphicsQualityPreset, LightingMood } from '../types';
import { getGraphicsTierProfile, getMoodVisualPreset } from './graphicsConfig';

/**
 * Pillar 3: HDRI IBL Manager with PMREMGenerator & offline procedural fallback.
 * - Supports external `.hdr` equirectangular assets or instant procedural RoomEnvironment/Sky bake
 * - Caches PMREM render targets per mood for zero-hitch switching
 * - Strict GPU disposal of `PMREMGenerator`, `RenderTarget`, and scene helpers
 */
export class HdriLightingManager {
  private readonly moodRenderTargets = new Map<LightingMood, THREE.WebGLRenderTarget>();
  private externalHdriTarget: THREE.WebGLRenderTarget | null = null;
  private externalEnvTexture: THREE.Texture | null = null;
  private disposed = false;

  public applyMoodEnvironment(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    preset: GraphicsQualityPreset,
    mood: LightingMood,
    isSoftwareGl: boolean,
  ): THREE.Texture | null {
    if (this.disposed) return null;
    const tierProfile = getGraphicsTierProfile(preset);
    const moodProfile = getMoodVisualPreset(mood);

    if (isSoftwareGl || !tierProfile.hdriEnabled) {
      scene.environment = null;
      scene.environmentIntensity = 0;
      return null;
    }

    if (this.externalEnvTexture) {
      scene.environment = this.externalEnvTexture;
      scene.environmentIntensity =
        Math.round(tierProfile.envMapIntensity * moodProfile.envIntensityMultiplier * 100) / 100;
      return this.externalEnvTexture;
    }

    let rt: THREE.WebGLRenderTarget | null | undefined = this.moodRenderTargets.get(mood);
    if (!rt) {
      rt = this.bakeOfflineMoodEnvironment(renderer, mood);
      if (rt) {
        this.moodRenderTargets.set(mood, rt);
      }
    }

    const envTex = rt?.texture ?? null;
    scene.environment = envTex;
    scene.environmentIntensity = envTex
      ? Math.round(tierProfile.envMapIntensity * moodProfile.envIntensityMultiplier * 100) / 100
      : 0;
    return envTex;
  }

  public setExternalHdriTexture(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    equirectTexture: THREE.Texture,
    preset: GraphicsQualityPreset,
    mood: LightingMood,
  ): THREE.Texture | null {
    if (this.disposed) return null;
    let pmrem: THREE.PMREMGenerator | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      equirectTexture.mapping = THREE.EquirectangularReflectionMapping;
      equirectTexture.colorSpace = THREE.LinearSRGBColorSpace;
      const nextRt = pmrem.fromEquirectangular(equirectTexture);
      this.externalHdriTarget?.dispose();
      this.externalHdriTarget = nextRt;
      this.externalEnvTexture = nextRt.texture;
      return this.applyMoodEnvironment(renderer, scene, preset, mood, false);
    } catch {
      return null;
    } finally {
      pmrem?.dispose();
      equirectTexture.dispose();
    }
  }

  private bakeOfflineMoodEnvironment(
    renderer: THREE.WebGLRenderer,
    mood: LightingMood,
  ): THREE.WebGLRenderTarget | null {
    const moodProfile = getMoodVisualPreset(mood);
    let pmrem: THREE.PMREMGenerator | null = null;
    let envScene: THREE.Scene | null = null;
    let skyGeo: THREE.BufferGeometry | null = null;
    let skyMat: THREE.ShaderMaterial | null = null;
    let roomEnv: RoomEnvironment | null = null;

    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();

      envScene = new THREE.Scene();
      const zenith = new THREE.Color(moodProfile.zenithHex);
      const horizon = new THREE.Color(moodProfile.horizonHex);
      const sunGlow = new THREE.Color(moodProfile.sunGlowHex);

      skyGeo = new THREE.SphereGeometry(18, 20, 14);
      skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uSunGlow;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
            vec3 ground = uHorizon * 0.24;
            vec3 col = h < 0.5
              ? mix(ground, uHorizon, smoothstep(0.18, 0.5, h))
              : mix(uHorizon, uZenith, smoothstep(0.5, 0.94, h));
            vec3 sunDir = normalize(vec3(0.55, 0.36, 0.72));
            float sun = pow(max(dot(vDir, sunDir), 0.0), 36.0);
            col += uSunGlow * (sun * 2.2);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
        uniforms: {
          uZenith: { value: zenith },
          uHorizon: { value: horizon },
          uSunGlow: { value: sunGlow },
        },
      });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));

      const rt = pmrem.fromScene(envScene, 0.04);
      return rt;
    } catch {
      try {
        if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
        roomEnv = new RoomEnvironment();
        return pmrem.fromScene(roomEnv, 0.04);
      } catch {
        return null;
      }
    } finally {
      skyGeo?.dispose();
      skyMat?.dispose();
      roomEnv?.dispose();
      pmrem?.dispose();
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const rt of this.moodRenderTargets.values()) {
      try {
        rt.dispose();
      } catch {
        // Safe cleanup on WebGL context loss
      }
    }
    this.moodRenderTargets.clear();
    try {
      this.externalHdriTarget?.dispose();
    } catch {
      // Safe cleanup on WebGL context loss
    }
    this.externalHdriTarget = null;
    this.externalEnvTexture = null;
  }
}
