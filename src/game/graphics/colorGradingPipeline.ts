import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ColorblindMode, GraphicsQualityPreset, LightingMood } from '../types';
import { COLORBLIND_MODE_INDEX } from '../shaders';
import { getGraphicsTierProfile, getMoodVisualPreset } from './graphicsConfig';

/**
 * Pillar 7: Single-Pass Filmic Color Grading Shader + Mood Exposure + AgX Tone Mapping.
 * Combines Lift / Gamma / Gain, Vibrance, subtle S-Curve contrast, Vignette, and Colorblind
 * Daltonization in a single post-processing pass, followed by mandatory OutputPass on High+.
 */
export const ColorGradingShader = {
  name: 'ThroneColorGradingShader',
  uniforms: {
    tDiffuse: { value: null },
    uEnabled: { value: 1.0 },
    uLift: { value: new THREE.Color(0x0b0d12) },
    uGain: { value: new THREE.Color(0xfff5e8) },
    uGamma: { value: 1.0 },
    uVibrance: { value: 0.14 },
    uVignette: { value: 0.16 },
    uColorblindMode: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision mediump float;
    uniform sampler2D tDiffuse;
    uniform float uEnabled;
    uniform vec3 uLift;
    uniform vec3 uGain;
    uniform float uGamma;
    uniform float uVibrance;
    uniform float uVignette;
    uniform int uColorblindMode;
    varying vec2 vUv;

    vec3 applyDaltonization(vec3 linRgb, int mode) {
      mat3 rgb2lms = mat3(
        0.31399022, 0.15537241, 0.01775239,
        0.63951294, 0.75789446, 0.10944209,
        0.04649755, 0.08670142, 0.87256922
      );
      mat3 lms2rgb = mat3(
         5.47221206, -1.12524190,  0.02980165,
        -4.64196010,  2.29317094, -0.19318073,
         0.16963708, -0.16789520,  1.16364789
      );
      vec3 lms = rgb2lms * linRgb;
      vec3 simLms = lms;
      if (mode == 1) simLms.x = 1.05118294 * lms.y - 0.05116099 * lms.z;
      else if (mode == 2) simLms.y = 0.95130920 * lms.x + 0.04866992 * lms.z;
      else if (mode == 3) simLms.z = -0.86744736 * lms.x + 1.86727089 * lms.y;
      vec3 err = linRgb - clamp(lms2rgb * simLms, 0.0, 1.0);
      vec3 shift = mode == 1
        ? vec3(0.0, 0.7 * err.r + err.g, 0.7 * err.r + err.b)
        : mode == 2
          ? vec3(0.65 * err.g + 0.95 * err.r, 0.0, 0.75 * err.g + err.b)
          : vec3(err.r + 0.72 * err.b, 0.68 * err.b + err.g, 0.0);
      return clamp(linRgb + shift * 0.82, 0.0, 1.0);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = clamp(texel.rgb, 0.0, 1.0);

      if (uEnabled > 0.5) {
        // 1. Lift / Gain / Gamma
        col = col * uGain + uLift * (1.0 - col) * 0.35;
        col = pow(max(col, vec3(0.0)), vec3(1.0 / max(0.75, uGamma)));

        // 2. Subtle natural vibrance (protects skin & already saturated accents)
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = maxC - minC;
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(luma), col, 1.0 + uVibrance * (1.0 - sat));

        // 3. Gentle filmic S-curve without crushing dark shadows
        vec3 sCurve = col * col * (3.0 - 2.0 * col);
        col = mix(col, sCurve, 0.09);

        // 4. Optical edge vignette
        vec2 c = vUv - 0.5;
        float vig = 1.0 - smoothstep(0.32, 1.25, dot(c, c) * 2.0) * uVignette;
        col *= vig;
      }

      if (uColorblindMode >= 1 && uColorblindMode <= 3) {
        col = applyDaltonization(col, uColorblindMode);
      } else if (uColorblindMode == 4) {
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(lum), clamp((col - 0.5) * 1.08 + 0.5, 0.0, 1.0), 1.06);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

export function configureRendererColorManagement(
  renderer: THREE.WebGLRenderer,
  mood: LightingMood,
): void {
  THREE.ColorManagement.enabled = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  const moodCfg = getMoodVisualPreset(mood);
  renderer.toneMappingExposure = THREE.MathUtils.clamp(moodCfg.exposure, 0.92, 1.08);
}

export function createColorGradingPasses(): {
  outputPass: OutputPass;
  gradingPass: ShaderPass;
} {
  return {
    outputPass: new OutputPass(),
    gradingPass: new ShaderPass(ColorGradingShader),
  };
}

export function syncColorGradingPass(
  gradingPass: ShaderPass | null | undefined,
  preset: GraphicsQualityPreset,
  mood: LightingMood,
  cinematicEffects: boolean,
  colorblindMode: ColorblindMode,
): void {
  if (!gradingPass) return;
  const tier = getGraphicsTierProfile(preset);
  const moodCfg = getMoodVisualPreset(mood);
  gradingPass.uniforms.uEnabled.value = tier.colorGradingEnabled && cinematicEffects ? 1.0 : 0.0;
  gradingPass.uniforms.uLift.value.setHex(moodCfg.liftHex);
  gradingPass.uniforms.uGain.value.setHex(moodCfg.gainHex);
  gradingPass.uniforms.uGamma.value = moodCfg.gamma;
  gradingPass.uniforms.uVibrance.value = moodCfg.vibrance;
  gradingPass.uniforms.uVignette.value = moodCfg.vignette;
  gradingPass.uniforms.uColorblindMode.value = COLORBLIND_MODE_INDEX[colorblindMode] ?? 0;
}
