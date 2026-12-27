import * as THREE from 'three';
import type { GraphicsQualityPreset, LightingMood } from '../types';
import { getGraphicsTierProfile, getMoodVisualPreset } from './graphicsConfig';

export interface CombatBurstSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
  color: number;
}

const _dummyMat = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyScale = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyColor = new THREE.Color();

/**
 * Pillar 6: Zero-Allocation GPU Particle Pool (`THREE.Points` + `InstancedMesh` bursts).
 * Total particle budget strictly follows GraphicsTierProfile:
 * 120 (performance) -> 280 (balanced) -> 550 (high) -> 900 (ultra) -> 1400 (ultra_legend).
 * Automatically halts updates when paused via `setPaused(true)`.
 */
export class AtmosphereParticleSystem {
  public readonly root: THREE.Group;
  private readonly points: THREE.Points;
  private readonly pointsGeo: THREE.BufferGeometry;
  private readonly pointsMat: THREE.ShaderMaterial;
  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstGeo: THREE.OctahedronGeometry;
  private readonly burstMat: THREE.MeshBasicMaterial;
  private readonly burstSlots: CombatBurstSlot[] = [];
  private readonly maxAmbientPoints = 1280;
  private readonly maxBurstPool = 120;
  private burstCursor = 0;
  private activeBudget = 550;
  private paused = false;
  private elapsedSec = 0;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'AtmosphereParticleSystem';

    // 1. Pooled Ambient Dust / Embers / Mist GPU Points
    const positions = new Float32Array(this.maxAmbientPoints * 3);
    const phases = new Float32Array(this.maxAmbientPoints);
    const sizes = new Float32Array(this.maxAmbientPoints);
    for (let i = 0; i < this.maxAmbientPoints; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 44;
      positions[i * 3 + 1] = 0.3 + Math.random() * 10.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 44;
      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = 0.65 + Math.random() * 0.9;
    }

    this.pointsGeo = new THREE.BufferGeometry();
    this.pointsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.pointsGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.pointsGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.pointsMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xffdfa8) },
        uOpacity: { value: 0.42 },
      },
      vertexShader: /* glsl */ `
        precision mediump float;
        uniform float uTime;
        attribute float aPhase;
        attribute float aSize;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.55 + aPhase) * 0.6;
          p.y = 0.3 + mod(max(0.0, p.y - 0.3) + uTime * 0.22, 10.5);
          p.z += cos(uTime * 0.48 + aPhase * 1.3) * 0.6;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((24.0 * aSize) / max(1.5, -mv.z), 1.5, 10.0);
          vAlpha = 0.45 + 0.55 * sin(uTime * 1.4 + aPhase);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r2 = dot(c, c);
          if (r2 > 0.25) discard;
          float soft = smoothstep(0.25, 0.02, r2);
          gl_FragColor = vec4(uColor, soft * uOpacity * vAlpha);
        }
      `,
    });

    this.points = new THREE.Points(this.pointsGeo, this.pointsMat);
    this.points.frustumCulled = false;
    this.root.add(this.points);

    // 2. Pooled Ring-Buffer Impact/Sparks InstancedMesh
    this.burstGeo = new THREE.OctahedronGeometry(0.06, 0);
    this.burstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.burstMesh = new THREE.InstancedMesh(this.burstGeo, this.burstMat, this.maxBurstPool);
    this.burstMesh.frustumCulled = false;
    this.burstMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxBurstPool; i++) {
      this.burstSlots.push({
        active: false,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.35,
        scale: 0,
        color: 0xffd166,
      });
      _dummyPos.set(0, -500, 0);
      _dummyScale.setScalar(0.0001);
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.burstMesh.setMatrixAt(i, _dummyMat);
    }
    this.root.add(this.burstMesh);
  }

  public applyTierAndMood(preset: GraphicsQualityPreset, mood: LightingMood): void {
    const tier = getGraphicsTierProfile(preset);
    const moodCfg = getMoodVisualPreset(mood);
    this.activeBudget = tier.maxParticles;

    const ambientCount = Math.min(this.maxAmbientPoints, Math.max(64, tier.maxParticles - this.maxBurstPool));
    this.pointsGeo.setDrawRange(0, ambientCount);
    this.pointsMat.uniforms.uColor.value.setHex(moodCfg.shaftHex);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public spawnBurst(x: number, y: number, z: number, colorHex = 0xffd166, count = 8): void {
    for (let n = 0; n < count; n++) {
      const slot = this.burstSlots[this.burstCursor];
      this.burstCursor = (this.burstCursor + 1) % this.maxBurstPool;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = (Math.random() - 0.5) * 7.2;
      slot.vy = 1.6 + Math.random() * 4.5;
      slot.vz = (Math.random() - 0.5) * 7.2;
      slot.age = 0;
      slot.maxAge = 0.28 + Math.random() * 0.24;
      slot.scale = 0.65 + Math.random() * 0.75;
      slot.color = colorHex;
    }
  }

  public update(dt: number, anchorPos: THREE.Vector3): void {
    if (this.paused || dt <= 0) return;
    this.elapsedSec += dt;
    this.points.position.set(anchorPos.x, Math.max(0, anchorPos.y - 1.5), anchorPos.z);
    this.pointsMat.uniforms.uTime.value = this.elapsedSec;

    let anyDirty = false;
    for (let i = 0; i < this.maxBurstPool; i++) {
      const s = this.burstSlots[i];
      if (!s.active) continue;
      anyDirty = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        _dummyPos.set(0, -500, 0);
        _dummyScale.setScalar(0.0001);
        _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
        this.burstMesh.setMatrixAt(i, _dummyMat);
        continue;
      }
      s.vy -= 9.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const lifeRatio = Math.max(0, 1 - s.age / s.maxAge);
      _dummyPos.set(s.x, s.y, s.z);
      _dummyScale.setScalar(s.scale * lifeRatio);
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.burstMesh.setMatrixAt(i, _dummyMat);
      _dummyColor.setHex(s.color);
      this.burstMesh.setColorAt(i, _dummyColor);
    }
    if (anyDirty) {
      this.burstMesh.instanceMatrix.needsUpdate = true;
      if (this.burstMesh.instanceColor) this.burstMesh.instanceColor.needsUpdate = true;
    }
  }

  public getMaxParticlesBudget(): number {
    return this.activeBudget;
  }

  public dispose(): void {
    this.pointsGeo.dispose();
    this.pointsMat.dispose();
    this.burstGeo.dispose();
    this.burstMat.dispose();
  }
}
