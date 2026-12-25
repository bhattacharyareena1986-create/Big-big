import * as THREE from 'three';

/**
 * Cool 60-FPS Pooled GPU-InstancedMesh VFX Suite for Throne of Immortals.
 *
 * Uses:
 * - Pre-allocated InstancedMesh pools (zero per-frame geometry/Vector3 GC allocations)
 * - `mediump` GLSL shaders for mobile Adreno/Mali thermal stability
 * - Terrain-aware footstep & Koda paw dust tints
 * - Energy weapon slash ribbon trail with Fresnel dissolve
 * - Radial shockwaves, reactive water ripples, Fast Travel portal vortex, Medkit pulse
 * - Ambient floating embers/fireflies & lightweight additive sun-shaft billboards
 * - Micro hit-stop controller (clamped 35-55ms at timeScale = 0.08)
 * - Complete `dispose()` cleaning all geometries, materials, and instanced meshes
 */

export type TerrainSurfaceKind = 'sand' | 'grass' | 'stone' | 'road' | 'water';

export interface FloatingFeedbackEvent {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
}

export interface VfxQualityBudget {
  isMobile: boolean;
  isSoftwareGl: boolean;
  enableEmbers: boolean;
  enableSunShafts: boolean;
}

export const HIT_STOP_MIN_MS = 35;
export const HIT_STOP_MAX_MS = 55;
export const HIT_STOP_TIME_SCALE = 0.08;

const MAX_SPARKS = 96;
const MAX_DUST = 64;
const MAX_RINGS = 16;
const MAX_EMBERS = 72;
const MAX_PORTAL_ORBS = 24;
const MAX_FEEDBACK_EVENTS = 12;

interface PooledParticle {
  active: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
  gravity: number;
  color: number;
}

interface PooledRing {
  active: boolean;
  px: number;
  py: number;
  pz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  color: number;
}

interface EmberState {
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  radius: number;
  scale: number;
}

const TERRAIN_DUST_COLORS: Record<TerrainSurfaceKind, number> = {
  sand: 0xd6ba8b,
  grass: 0x8ea378,
  stone: 0x9aa2ad,
  road: 0xb8a487,
  water: 0xbde8ff,
};

// Pre-allocated scratch math helpers (zero GC inside update loop)
const _scratchPos = new THREE.Vector3();
const _scratchScale = new THREE.Vector3();
const _scratchQuat = new THREE.Quaternion();
const _scratchEuler = new THREE.Euler();
const _scratchMat = new THREE.Matrix4();
const _scratchColor = new THREE.Color();

export class VfxSystem {
  public readonly root: THREE.Group;

  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly dustMesh: THREE.InstancedMesh;
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly emberMesh: THREE.InstancedMesh;
  private readonly portalGroup: THREE.Group;
  private readonly portalMesh: THREE.InstancedMesh;
  private readonly slashRibbon: THREE.Mesh;
  private readonly slashUniforms: {
    uTime: { value: number };
    uOpacity: { value: number };
    uColor: { value: THREE.Color };
  };
  private readonly sunShaftGroup: THREE.Group;
  private readonly sunShaftMaterials: THREE.ShaderMaterial[] = [];
  private readonly auraRing: THREE.Mesh;
  private readonly auraUniforms: {
    uTime: { value: number };
    uOpacity: { value: number };
    uColorA: { value: THREE.Color };
    uColorB: { value: THREE.Color };
  };

  private readonly sparks: PooledParticle[] = [];
  private readonly dust: PooledParticle[] = [];
  private readonly rings: PooledRing[] = [];
  private readonly embers: EmberState[] = [];
  private readonly feedbackEvents: FloatingFeedbackEvent[] = [];

  private nextFeedbackId = 1;
  private elapsedSec = 0;
  private hitStopRemainingSec = 0;
  private slashLifeSec = 0;
  private slashMaxSec = 0.24;
  private portalLifeSec = 0;
  private portalMaxSec = 1.6;
  private auraEnabled = false;
  private disposed = false;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(budget: VfxQualityBudget = { isMobile: false, isSoftwareGl: false, enableEmbers: true, enableSunShafts: true }) {
    this.root = new THREE.Group();
    this.root.name = 'ApexVfxSystemRoot';

    // 1. Pooled Impact Sparks (InstancedMesh)
    const sparkGeo = new THREE.OctahedronGeometry(0.065, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.disposables.push(sparkGeo, sparkMat);
    this.root.add(this.sparkMesh);

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        px: 0,
        py: -999,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.35,
        scale: 0,
        gravity: 9.8,
        color: 0xffd166,
      });
      this.setInstanceHidden(this.sparkMesh, i);
    }

    // 2. Pooled Terrain-Aware Footstep & Koda Paw Dust
    const dustGeo = new THREE.IcosahedronGeometry(0.14, 0);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, MAX_DUST);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.disposables.push(dustGeo, dustMat);
    this.root.add(this.dustMesh);

    for (let i = 0; i < MAX_DUST; i++) {
      this.dust.push({
        active: false,
        px: 0,
        py: -999,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.55,
        scale: 0,
        gravity: -0.6,
        color: TERRAIN_DUST_COLORS.road,
      });
      this.setInstanceHidden(this.dustMesh, i);
    }

    // 3. Pooled Shockwave / Water Ripple / Medkit Heal Rings
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.disposables.push(ringGeo, ringMat);
    this.root.add(this.ringMesh);

    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        px: 0,
        py: -999,
        pz: 0,
        age: 0,
        maxAge: 0.55,
        startScale: 0.25,
        endScale: 3.2,
        color: 0x38bdf8,
      });
      this.setInstanceHidden(this.ringMesh, i);
    }

    // 4. Ambient Floating Embers / Fireflies
    const emberGeo = new THREE.SphereGeometry(0.05, 6, 5);
    const emberMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: budget.enableEmbers ? 0.65 : 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberMesh = new THREE.InstancedMesh(emberGeo, emberMat, MAX_EMBERS);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.visible = budget.enableEmbers && !budget.isSoftwareGl;
    this.disposables.push(emberGeo, emberMat);
    this.root.add(this.emberMesh);

    for (let i = 0; i < MAX_EMBERS; i++) {
      const angle = (i / MAX_EMBERS) * Math.PI * 2 * 3.1;
      const dist = 3.5 + ((i * 19) % 24);
      const scale = 0.55 + ((i * 7) % 10) * 0.12;
      this.embers.push({
        baseX: Math.cos(angle) * dist,
        baseY: 0.8 + ((i * 13) % 45) * 0.11,
        baseZ: Math.sin(angle) * dist,
        phase: (i * 1.37) % (Math.PI * 2),
        speed: 0.55 + ((i * 5) % 9) * 0.11,
        radius: 0.35 + ((i * 11) % 7) * 0.12,
        scale,
      });
      _scratchColor.setHex(i % 3 === 0 ? 0x67e8f9 : i % 2 === 0 ? 0xffd166 : 0xff8a3d);
      this.emberMesh.setColorAt(i, _scratchColor);
    }
    if (this.emberMesh.instanceColor) this.emberMesh.instanceColor.needsUpdate = true;

    // 5. Fast Travel Portal Vortex
    this.portalGroup = new THREE.Group();
    this.portalGroup.visible = false;
    const portalGeo = new THREE.TetrahedronGeometry(0.14, 0);
    const portalMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.portalMesh = new THREE.InstancedMesh(portalGeo, portalMat, MAX_PORTAL_ORBS);
    this.portalMesh.frustumCulled = false;
    this.portalGroup.add(this.portalMesh);
    this.disposables.push(portalGeo, portalMat);
    this.root.add(this.portalGroup);

    // 6. Energy Weapon Slash Ribbon (mediump GLSL Fresnel dissolve)
    this.slashUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0x38bdf8) },
    };
    const slashGeo = new THREE.RingGeometry(1.05, 1.85, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
    slashGeo.rotateX(-Math.PI / 2);
    const slashMat = new THREE.ShaderMaterial({
      uniforms: this.slashUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        precision mediump float;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.58, vUv.x);
          float sweep = smoothstep(0.0, 0.4, vUv.y + 0.15 * sin(uTime * 18.0));
          float alpha = uOpacity * edge * sweep;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uColor * (1.15 + 0.35 * sweep), alpha);
        }
      `,
    });
    this.slashRibbon = new THREE.Mesh(slashGeo, slashMat);
    this.slashRibbon.visible = false;
    this.slashRibbon.renderOrder = 12;
    this.disposables.push(slashGeo, slashMat);
    this.root.add(this.slashRibbon);

    // 7. Lightweight Additive Sun-Shaft Billboards (no volumetric ray-marching)
    this.sunShaftGroup = new THREE.Group();
    this.sunShaftGroup.visible = budget.enableSunShafts && !budget.isMobile && !budget.isSoftwareGl;
    const shaftGeo = new THREE.PlaneGeometry(5.5, 22);
    for (let i = 0; i < 3; i++) {
      const shaftMat = new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0.08 + i * 0.02 },
          uColor: { value: new THREE.Color(0xffe4a8) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          precision mediump float;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision mediump float;
          uniform float uOpacity;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
            float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
            float alpha = uOpacity * across * across * vertical;
            if (alpha < 0.005) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
      const plane = new THREE.Mesh(shaftGeo, shaftMat);
      plane.position.set(-14 + i * 14, 11, -18 - i * 9);
      plane.rotation.set(0.18, i * 0.45, -0.22);
      this.sunShaftGroup.add(plane);
      this.sunShaftMaterials.push(shaftMat);
      this.disposables.push(shaftMat);
    }
    this.disposables.push(shaftGeo);
    this.root.add(this.sunShaftGroup);

    // 8. VIP Golden-Violet Rim Aura Ring
    this.auraUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color(0xfacc15) },
      uColorB: { value: new THREE.Color(0xa855f7) },
    };
    const auraGeo = new THREE.RingGeometry(0.65, 1.08, 32);
    auraGeo.rotateX(-Math.PI / 2);
    const auraMat = new THREE.ShaderMaterial({
      uniforms: this.auraUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        precision mediump float;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float angle = atan(vUv.y - 0.5, vUv.x - 0.5);
          float pulse = 0.5 + 0.5 * sin(angle * 3.0 + uTime * 3.4);
          vec3 col = mix(uColorA, uColorB, pulse);
          float radial = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.45, vUv.x);
          gl_FragColor = vec4(col, uOpacity * radial * (0.45 + 0.55 * pulse));
        }
      `,
    });
    this.auraRing = new THREE.Mesh(auraGeo, auraMat);
    this.auraRing.visible = false;
    this.disposables.push(auraGeo, auraMat);
    this.root.add(this.auraRing);
  }

  private setInstanceHidden(mesh: THREE.InstancedMesh, index: number): void {
    _scratchPos.set(0, -9999, 0);
    _scratchScale.set(0.0001, 0.0001, 0.0001);
    _scratchQuat.identity();
    _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
    mesh.setMatrixAt(index, _scratchMat);
  }

  public setVipAuraEnabled(enabled: boolean): void {
    this.auraEnabled = Boolean(enabled);
    this.auraRing.visible = this.auraEnabled;
    if (!this.auraEnabled) {
      this.auraUniforms.uOpacity.value = 0;
    }
  }

  public setSunShaftsEnabled(enabled: boolean): void {
    this.sunShaftGroup.visible = Boolean(enabled);
  }

  /**
   * Triggers micro hit-stop clamped strictly between 35ms and 55ms at timeScale = 0.08.
   */
  public triggerHitStop(durationMs = 45): number {
    const clampedMs = Math.max(HIT_STOP_MIN_MS, Math.min(HIT_STOP_MAX_MS, durationMs));
    this.hitStopRemainingSec = clampedMs / 1000;
    return clampedMs;
  }

  public getTimeScale(): number {
    return this.hitStopRemainingSec > 0 ? HIT_STOP_TIME_SCALE : 1.0;
  }

  public isHitStopActive(): boolean {
    return this.hitStopRemainingSec > 0;
  }

  public spawnImpactSparks(
    x: number,
    y: number,
    z: number,
    color = 0xffd166,
    count = 14,
    withShockwave = true,
  ): void {
    if (this.disposed) return;
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const p = this.sparks[i];
      if (p.active) continue;
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + (i * 0.37);
      const speed = 2.4 + ((i * 13) % 11) * 0.32;
      p.active = true;
      p.px = x;
      p.py = y;
      p.pz = z;
      p.vx = Math.cos(angle) * speed;
      p.vy = 1.6 + ((i * 7) % 9) * 0.35;
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.maxAge = 0.28 + ((i * 5) % 6) * 0.04;
      p.scale = 0.75 + ((i * 3) % 5) * 0.14;
      p.gravity = 9.5;
      p.color = color;
      spawned += 1;
    }
    if (withShockwave) {
      this.spawnRing(x, y, z, color, 0.28, 3.1, 0.42);
    }
  }

  public spawnFootstepDust(
    x: number,
    y: number,
    z: number,
    surface: TerrainSurfaceKind = 'road',
    count = 4,
  ): void {
    if (this.disposed) return;
    const tint = TERRAIN_DUST_COLORS[surface] ?? TERRAIN_DUST_COLORS.road;
    if (surface === 'water') {
      this.spawnWaterRipple(x, y + 0.03, z, 0.24, 2.2);
      return;
    }
    let spawned = 0;
    for (let i = 0; i < this.dust.length && spawned < count; i++) {
      const p = this.dust[i];
      if (p.active) continue;
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + this.elapsedSec * 2.1;
      p.active = true;
      p.px = x + Math.cos(angle) * 0.16;
      p.py = y + 0.08;
      p.pz = z + Math.sin(angle) * 0.16;
      p.vx = Math.cos(angle) * 0.65;
      p.vy = 0.55 + spawned * 0.08;
      p.vz = Math.sin(angle) * 0.65;
      p.age = 0;
      p.maxAge = 0.48;
      p.scale = 0.52 + spawned * 0.08;
      p.gravity = -0.35;
      p.color = tint;
      spawned += 1;
    }
  }

  public spawnWaterRipple(x: number, y: number, z: number, startScale = 0.22, endScale = 2.6): void {
    this.spawnRing(x, y, z, 0xc7eeff, startScale, endScale, 0.78);
  }

  public spawnRing(
    x: number,
    y: number,
    z: number,
    color: number,
    startScale: number,
    endScale: number,
    maxAge: number,
  ): void {
    if (this.disposed) return;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.active) continue;
      r.active = true;
      r.px = x;
      r.py = y;
      r.pz = z;
      r.age = 0;
      r.maxAge = Math.max(0.15, maxAge);
      r.startScale = startScale;
      r.endScale = endScale;
      r.color = color;
      return;
    }
  }

  public triggerSlashRibbon(x: number, y: number, z: number, yawRad: number, color = 0x38bdf8): void {
    if (this.disposed) return;
    this.slashRibbon.position.set(x, y + 1.05, z);
    this.slashRibbon.rotation.set(0, yawRad, 0.22);
    this.slashUniforms.uColor.value.setHex(color);
    this.slashLifeSec = this.slashMaxSec;
    this.slashRibbon.visible = true;
  }

  public triggerFastTravelPortal(x: number, y: number, z: number): void {
    if (this.disposed) return;
    this.portalGroup.position.set(x, y + 0.15, z);
    this.portalLifeSec = this.portalMaxSec;
    this.portalGroup.visible = true;
    this.spawnRing(x, y + 0.08, z, 0x38bdf8, 0.4, 5.2, 0.95);
    this.spawnRing(x, y + 0.12, z, 0xa855f7, 0.25, 3.8, 0.72);
    this.spawnImpactSparks(x, y + 1.1, z, 0x67e8f9, 20, false);
  }

  public triggerMedkitHealPulse(x: number, y: number, z: number, bonusLabel = '+50 CR'): void {
    if (this.disposed) return;
    this.spawnRing(x, y + 0.1, z, 0x10b981, 0.35, 3.6, 0.72);
    this.spawnImpactSparks(x, y + 0.9, z, 0x34d399, 14, false);
    this.pushFeedback(bonusLabel, '#10B981', x, y + 2.0, z, 1.3);
  }

  public pushFeedback(
    text: string,
    color: string,
    x: number,
    y: number,
    z: number,
    maxAge = 1.15,
  ): void {
    if (this.feedbackEvents.length >= MAX_FEEDBACK_EVENTS) {
      this.feedbackEvents.shift();
    }
    this.feedbackEvents.push({
      id: this.nextFeedbackId++,
      text,
      color,
      x,
      y,
      z,
      age: 0,
      maxAge: Math.max(0.3, maxAge),
    });
  }

  public getActiveFeedbackEvents(): ReadonlyArray<FloatingFeedbackEvent> {
    return this.feedbackEvents;
  }

  public update(rawDt: number, anchorX = 0, anchorY = 0, anchorZ = 0): void {
    if (this.disposed) return;
    const dt = Math.max(0, Math.min(rawDt, 0.05));
    this.elapsedSec += dt;

    if (this.hitStopRemainingSec > 0) {
      this.hitStopRemainingSec = Math.max(0, this.hitStopRemainingSec - dt);
    }

    // Update sparks
    let sparksDirty = false;
    let sparkColorDirty = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      sparksDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.setInstanceHidden(this.sparkMesh, i);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;
      const lifeRatio = 1 - p.age / p.maxAge;
      const s = Math.max(0.01, p.scale * lifeRatio);
      _scratchPos.set(p.px, p.py, p.pz);
      _scratchEuler.set(p.age * 11, p.age * 7, 0);
      _scratchQuat.setFromEuler(_scratchEuler);
      _scratchScale.set(s, s * 1.45, s);
      _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
      this.sparkMesh.setMatrixAt(i, _scratchMat);
      _scratchColor.setHex(p.color);
      this.sparkMesh.setColorAt(i, _scratchColor);
      sparkColorDirty = true;
    }
    if (sparksDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkColorDirty && this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // Update dust
    let dustDirty = false;
    let dustColorDirty = false;
    for (let i = 0; i < this.dust.length; i++) {
      const p = this.dust[i];
      if (!p.active) continue;
      dustDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.setInstanceHidden(this.dustMesh, i);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;
      const t = p.age / p.maxAge;
      const s = p.scale * (0.65 + t * 1.35) * (1 - t * 0.45);
      _scratchPos.set(p.px, p.py, p.pz);
      _scratchQuat.identity();
      _scratchScale.set(s, s * 0.72, s);
      _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
      this.dustMesh.setMatrixAt(i, _scratchMat);
      _scratchColor.setHex(p.color);
      this.dustMesh.setColorAt(i, _scratchColor);
      dustColorDirty = true;
    }
    if (dustDirty) this.dustMesh.instanceMatrix.needsUpdate = true;
    if (dustColorDirty && this.dustMesh.instanceColor) {
      this.dustMesh.instanceColor.needsUpdate = true;
    }

    // Update expanding rings
    let ringsDirty = false;
    let ringColorDirty = false;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      ringsDirty = true;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        this.setInstanceHidden(this.ringMesh, i);
        continue;
      }
      const t = r.age / r.maxAge;
      const easeOut = 1 - (1 - t) * (1 - t);
      const scale = r.startScale + (r.endScale - r.startScale) * easeOut;
      _scratchPos.set(r.px, r.py, r.pz);
      _scratchQuat.identity();
      _scratchScale.set(scale, 1, scale);
      _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
      this.ringMesh.setMatrixAt(i, _scratchMat);
      _scratchColor.setHex(r.color);
      this.ringMesh.setColorAt(i, _scratchColor);
      ringColorDirty = true;
    }
    if (ringsDirty) this.ringMesh.instanceMatrix.needsUpdate = true;
    if (ringColorDirty && this.ringMesh.instanceColor) {
      this.ringMesh.instanceColor.needsUpdate = true;
    }

    // Update ambient embers around player anchor
    if (this.emberMesh.visible) {
      for (let i = 0; i < this.embers.length; i++) {
        const e = this.embers[i];
        const wave = this.elapsedSec * e.speed + e.phase;
        _scratchPos.set(
          anchorX + e.baseX + Math.cos(wave) * e.radius,
          anchorY + e.baseY + Math.sin(wave * 1.3) * 0.45,
          anchorZ + e.baseZ + Math.sin(wave * 0.8) * e.radius,
        );
        const pulse = e.scale * (0.65 + 0.35 * Math.sin(wave * 2.1));
        _scratchQuat.identity();
        _scratchScale.set(pulse, pulse, pulse);
        _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
        this.emberMesh.setMatrixAt(i, _scratchMat);
      }
      this.emberMesh.instanceMatrix.needsUpdate = true;
    }

    // Update Fast Travel portal vortex
    if (this.portalLifeSec > 0) {
      this.portalLifeSec = Math.max(0, this.portalLifeSec - dt);
      const lifeRatio = this.portalLifeSec / this.portalMaxSec;
      for (let i = 0; i < MAX_PORTAL_ORBS; i++) {
        const angle = (i / MAX_PORTAL_ORBS) * Math.PI * 2 + this.elapsedSec * 5.2;
        const height = ((i / MAX_PORTAL_ORBS) * 3.4 + this.elapsedSec * 2.2) % 3.4;
        const radius = (0.85 + 0.45 * Math.sin(height * 1.4)) * Math.max(0.15, lifeRatio);
        _scratchPos.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
        _scratchEuler.set(this.elapsedSec * 4, angle, 0);
        _scratchQuat.setFromEuler(_scratchEuler);
        const s = Math.max(0.05, lifeRatio * 1.15);
        _scratchScale.set(s, s, s);
        _scratchMat.compose(_scratchPos, _scratchQuat, _scratchScale);
        this.portalMesh.setMatrixAt(i, _scratchMat);
      }
      this.portalMesh.instanceMatrix.needsUpdate = true;
      if (this.portalLifeSec <= 0) {
        this.portalGroup.visible = false;
      }
    }

    // Update energy weapon slash ribbon
    if (this.slashLifeSec > 0) {
      this.slashLifeSec = Math.max(0, this.slashLifeSec - dt);
      const t = this.slashLifeSec / this.slashMaxSec;
      this.slashUniforms.uTime.value = this.elapsedSec;
      this.slashUniforms.uOpacity.value = t * 0.92;
      this.slashRibbon.rotation.y += dt * 7.5;
      if (this.slashLifeSec <= 0) {
        this.slashRibbon.visible = false;
      }
    }

    // Update VIP aura
    if (this.auraEnabled) {
      this.auraRing.position.set(anchorX, anchorY + 0.08, anchorZ);
      this.auraUniforms.uTime.value = this.elapsedSec;
      this.auraUniforms.uOpacity.value = 0.62;
    }

    // Age floating feedback events
    for (let i = this.feedbackEvents.length - 1; i >= 0; i--) {
      const ev = this.feedbackEvents[i];
      ev.age += dt;
      ev.y += dt * 0.95;
      if (ev.age >= ev.maxAge) {
        this.feedbackEvents.splice(i, 1);
      }
    }
  }

  public getDiagnostics(): {
    activeSparks: number;
    activeDust: number;
    activeRings: number;
    hitStopActive: boolean;
    portalActive: boolean;
    disposed: boolean;
  } {
    let activeSparks = 0;
    for (let i = 0; i < this.sparks.length; i++) if (this.sparks[i].active) activeSparks++;
    let activeDust = 0;
    for (let i = 0; i < this.dust.length; i++) if (this.dust[i].active) activeDust++;
    let activeRings = 0;
    for (let i = 0; i < this.rings.length; i++) if (this.rings[i].active) activeRings++;
    return {
      activeSparks,
      activeDust,
      activeRings,
      hitStopActive: this.isHitStopActive(),
      portalActive: this.portalLifeSec > 0,
      disposed: this.disposed,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hitStopRemainingSec = 0;
    this.feedbackEvents.length = 0;
    for (const item of this.disposables) {
      try {
        item.dispose();
      } catch {
        // Safe cleanup during WebGL teardown
      }
    }
    this.disposables.length = 0;
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
