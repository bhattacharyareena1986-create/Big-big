import * as THREE from 'three';
import type { LightingMood } from '../types';
import { getMoodVisualPreset } from './graphicsConfig';

const _sunNorm = new THREE.Vector3(0.45, 0.38, 0.8);
const _targetZenith = new THREE.Color();
const _targetHorizon = new THREE.Color();
const _targetSunGlow = new THREE.Color();

/**
 * Pillar 9: Procedural Rayleigh + Mie Atmospheric Scattering Sky Dome
 * with crisp solar disk + corona and 2-octave FBM drifting wispy clouds
 * synced to `MOOD_VISUAL_PRESETS` (zero external skybox textures required).
 */
export class DynamicSkyDome {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.SphereGeometry;
  public readonly material: THREE.ShaderMaterial;

  constructor(radius = 480) {
    this.geometry = new THREE.SphereGeometry(radius, 28, 18);
    const moodCfg = getMoodVisualPreset('golden_hour');

    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.45, 0.38, 0.8).normalize() },
        uZenithColor: { value: new THREE.Color(moodCfg.zenithHex) },
        uHorizonColor: { value: new THREE.Color(moodCfg.horizonHex) },
        uSunGlowColor: { value: new THREE.Color(moodCfg.sunGlowHex) },
        uCloudCover: { value: 0.42 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform float uCloudCover;
        varying vec3 vWorldDir;

        float skyHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float skyNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x),
            mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        float fbm2(vec2 p) {
          return skyNoise(p) * 0.65 + skyNoise(p * 2.13 + vec2(3.7, 1.9)) * 0.35;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, -0.25, 1.0);

          // Rayleigh vertical scattering gradient
          float horizonBand = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.2);
          vec3 sky = mix(uHorizonColor, uZenithColor, smoothstep(0.0, 0.72, max(0.0, h)));
          sky = mix(sky, uHorizonColor * 1.08, horizonBand * 0.55);

          // Mie forward-scattering solar corona + sun disk
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float mieHalo = pow(sunDot, 12.0) * 0.45 + pow(sunDot, 96.0) * 0.75;
          float sunDisk = smoothstep(0.9991, 0.9997, sunDot) * 1.9;
          sky += uSunGlowColor * (mieHalo + sunDisk);

          // 2-octave procedural wispy clouds above horizon
          if (dir.y > 0.03) {
            vec2 uv = (dir.xz / (dir.y + 0.24)) * 1.15 + vec2(uTime * 0.008, uTime * 0.004);
            float n = fbm2(uv);
            float cloudMask = smoothstep(0.56 - uCloudCover * 0.25, 0.88, n) * smoothstep(0.03, 0.26, dir.y);
            vec3 cloudCol = mix(uHorizonColor * 0.92, uSunGlowColor * 1.12, 0.35 + 0.65 * pow(sunDot, 4.0));
            sky = mix(sky, cloudCol, cloudMask * 0.42);
          }

          // Smooth ground nadir blend below horizon
          if (dir.y < 0.0) {
            sky = mix(uHorizonColor * 0.55, sky, smoothstep(-0.25, 0.0, dir.y));
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Pillar9DynamicSkyDome';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  public update(
    timeSec: number,
    sunDirection: THREE.Vector3,
    cameraPos: THREE.Vector3,
    mood: LightingMood,
    blendAlpha = 1.0,
    cloudCover = 0.42,
  ): void {
    const moodCfg = getMoodVisualPreset(mood);
    this.mesh.position.copy(cameraPos);
    this.material.uniforms.uTime.value = timeSec;
    _sunNorm.copy(sunDirection).normalize();
    this.material.uniforms.uSunDir.value.copy(_sunNorm);
    _targetZenith.setHex(moodCfg.zenithHex);
    _targetHorizon.setHex(moodCfg.horizonHex);
    _targetSunGlow.setHex(moodCfg.sunGlowHex);
    this.material.uniforms.uZenithColor.value.lerp(_targetZenith, blendAlpha);
    this.material.uniforms.uHorizonColor.value.lerp(_targetHorizon, blendAlpha);
    this.material.uniforms.uSunGlowColor.value.lerp(_targetSunGlow, blendAlpha);
    this.material.uniforms.uCloudCover.value = cloudCover;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
