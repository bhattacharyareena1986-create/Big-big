import * as THREE from 'three';
import { WATER_LEVEL, groundHeightAt } from './rules';
import type { ProceduralTextureSet } from './textures';
import { getCachedCanvasTexture } from './textureCache';
import {
  attachRealGlbAndPurgePrimitives,
  invalidateGlbGenerationToken,
  isGlbGenerationCurrent,
  loadGLTFAsset,
  stampGlbGenerationToken,
} from './assetPipeline';
import {
  bakeLimbSubtreeToSingleMesh,
  getSharedSculptedShaftGeometry,
  type VehicleRig,
} from './models';

export type HelicopterFlightState =
  | 'PARKED'
  | 'STARTING'
  | 'SPOOLING'
  | 'TAKEOFF'
  | 'HOVERING'
  | 'PATROL'
  | 'ARRIVAL'
  | 'LANDING'
  | 'EXTRACTION'
  | 'LEAVING'
  | 'DISABLED';

export type HelicopterScriptedRoute = 'valley_patrol' | 'river_pass' | 'extraction_arrival' | 'departure';

export interface TacticalHelicopterExtras {
  flightState: HelicopterFlightState;
  activeRoute: HelicopterScriptedRoute | null;
  routeProgress: number;
  homePos: THREE.Vector3;
  homeHeading: number;
  rotorDisc: THREE.Mesh;
  rotorDiscMat: THREE.MeshBasicMaterial;
  tailDisc: THREE.Mesh;
  tailDiscMat: THREE.MeshBasicMaterial;
  cargoDoorLeft: THREE.Mesh;
  cargoDoorRight: THREE.Mesh;
  navRedMat: THREE.MeshStandardMaterial;
  navGreenMat: THREE.MeshStandardMaterial;
  tailBeaconMat: THREE.MeshStandardMaterial;
  searchlightPivot: THREE.Group;
  searchlightSpot: THREE.SpotLight;
  searchlightTarget: THREE.Object3D;
  searchlightCone: THREE.Mesh;
  searchlightConeMat: THREE.MeshBasicMaterial;
  downwashRing: THREE.Mesh;
  downwashMat: THREE.MeshBasicMaterial;
  downwashParticles: THREE.Points;
  downwashParticleMat: THREE.PointsMaterial;
  downwashParticleAngles: Float32Array;
  downwashParticleRadii: Float32Array;
  fuselageBody: THREE.Group;
  rpmNorm: number;
  cargoDoorsOpen: boolean;
  doorSlideBlend: number;
  pitchRad: number;
  rollRad: number;
  suspensionOffset: number;
  patrolMode: boolean;
  patrolPhase: number;
  tier1Applied: boolean;
}

export interface TacticalHelicopterRig extends VehicleRig {
  heli: TacticalHelicopterExtras;
}

const VALID_FLIGHT_TRANSITIONS: Record<HelicopterFlightState, ReadonlyArray<HelicopterFlightState>> = {
  PARKED: ['STARTING', 'SPOOLING', 'DISABLED'],
  STARTING: ['SPOOLING', 'PARKED', 'DISABLED'],
  SPOOLING: ['TAKEOFF', 'HOVERING', 'PARKED', 'DISABLED'],
  TAKEOFF: ['HOVERING', 'PATROL', 'LEAVING', 'LANDING', 'DISABLED'],
  HOVERING: ['PATROL', 'LANDING', 'EXTRACTION', 'LEAVING', 'DISABLED'],
  PATROL: ['ARRIVAL', 'HOVERING', 'LANDING', 'EXTRACTION', 'DISABLED'],
  ARRIVAL: ['HOVERING', 'LANDING', 'EXTRACTION', 'DISABLED'],
  LANDING: ['PARKED', 'HOVERING', 'EXTRACTION', 'DISABLED'],
  EXTRACTION: ['SPOOLING', 'TAKEOFF', 'LEAVING', 'PARKED', 'DISABLED'],
  LEAVING: ['PATROL', 'ARRIVAL', 'DISABLED'],
  DISABLED: ['PARKED'],
};

/**
 * Pure deterministic cubic Bezier flight-route evaluator ensuring mountain/terrain clearance.
 */
export function computeHelicopterScriptedPose(
  route: HelicopterScriptedRoute,
  tRaw: number,
  homeX = 48,
  homeZ = -64,
): { x: number; y: number; z: number; yaw: number; pitch: number; roll: number } {
  const t = THREE.MathUtils.clamp(tRaw, 0, 1);
  const s = t * t * (3 - 2 * t);
  const inv = 1 - s;

  let p0: [number, number, number];
  let p1: [number, number, number];
  let p2: [number, number, number];
  let p3: [number, number, number];
  const padY = groundHeightAt(homeX, homeZ);

  if (route === 'river_pass') {
    p0 = [homeX, padY + 12, homeZ];
    p1 = [34, 18, -46];
    p2 = [22, 14, -22];
    p3 = [homeX, padY + 12, homeZ];
  } else if (route === 'extraction_arrival') {
    p0 = [10, 26, -18];
    p1 = [28, 20, -38];
    p2 = [42, padY + 11, -56];
    p3 = [homeX, padY + 0.05, homeZ];
  } else if (route === 'departure') {
    p0 = [homeX, padY + 0.05, homeZ];
    p1 = [44, padY + 12, -58];
    p2 = [26, 22, -34];
    p3 = [-12, 34, -8];
  } else {
    // valley_patrol: smooth scenic loop over Mistfall River & Ridge Helipad
    p0 = [homeX, padY + 13, homeZ];
    p1 = [24, 19, -42];
    p2 = [8, 20, -14];
    p3 = [homeX, padY + 13, homeZ];
  }

  const evalAxis = (idx: 0 | 1 | 2, u: number): number => {
    const iu = 1 - u;
    return (
      iu * iu * iu * p0[idx] +
      3 * iu * iu * u * p1[idx] +
      3 * iu * u * u * p2[idx] +
      u * u * u * p3[idx]
    );
  };

  const x = evalAxis(0, s);
  const z = evalAxis(2, s);
  const rawY = evalAxis(1, s);
  const minClearance = route === 'extraction_arrival' && s > 0.85 ? 0 : 7.5;
  const floorY = Math.max(WATER_LEVEL, groundHeightAt(x, z)) + minClearance;
  const y = Math.max(floorY, rawY);

  const sNext = Math.min(1, s + 0.02);
  const nx = evalAxis(0, sNext);
  const nz = evalAxis(2, sNext);
  const dx = nx - x;
  const dz = nz - z;
  const yaw = Math.hypot(dx, dz) > 0.001 ? Math.atan2(-dx, -dz) : -2.2;
  const pitch = route === 'extraction_arrival' && s > 0.78 ? 0.08 : -0.11;
  const roll = Math.sin(s * Math.PI * 2) * 0.16;

  return { x, y, z, yaw, pitch, roll };
}

/**
 * Pure helicopter rotor RPM & motion-blur disc cross-fade calculator (unit-testable).
 */
export function computeHelicopterRotorDynamics(
  currentRpm: number,
  targetRpm: number,
  dt: number,
): { nextRpm: number; bladeOpacity: number; blurDiscOpacity: number; downwashStrength: number } {
  const safeDt = Math.max(0.001, Math.min(0.1, dt));
  const rate = targetRpm > currentRpm ? 0.55 : 0.35;
  const nextRpm = THREE.MathUtils.clamp(
    currentRpm + (targetRpm - currentRpm) * (1 - Math.exp(-rate * 3.5 * safeDt)),
    0,
    1,
  );
  const blurDiscOpacity = nextRpm > 0.45 ? Math.min(0.46, ((nextRpm - 0.45) / 0.55) * 0.46) : 0;
  const bladeOpacity = nextRpm > 0.6 ? Math.max(0.28, 1 - ((nextRpm - 0.6) / 0.4) * 0.72) : 1.0;
  const downwashStrength = nextRpm > 0.35 ? Math.min(1, (nextRpm - 0.35) / 0.65) : 0;
  return { nextRpm, bladeOpacity, blurDiscOpacity, downwashStrength };
}

export function setHelicopterFlightState(
  rig: TacticalHelicopterRig,
  next: HelicopterFlightState,
  route?: HelicopterScriptedRoute,
): boolean {
  const cur = rig.heli.flightState;
  if (cur === next) return true;
  const allowed = VALID_FLIGHT_TRANSITIONS[cur];
  if (!allowed || !allowed.includes(next)) {
    return false;
  }
  rig.heli.flightState = next;
  if (route) {
    rig.heli.activeRoute = route;
    rig.heli.routeProgress = 0;
  } else if (next === 'PARKED' || next === 'DISABLED') {
    rig.heli.activeRoute = null;
  }
  rig.heli.patrolMode = next === 'PATROL' || next === 'ARRIVAL' || next === 'LEAVING';
  return true;
}

function createRotorBlurDiscTexture(): THREE.Texture {
  return getCachedCanvasTexture('heli:rotor_blur', () => {
    if (typeof document === 'undefined') {
      const dt = new THREE.DataTexture(new Uint8Array([30, 36, 44, 0]), 1, 1);
      dt.needsUpdate = true;
      return dt as unknown as THREE.CanvasTexture;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 256);
      const cx = 128;
      const cy = 128;
      const base = ctx.createRadialGradient(cx, cy, 14, cx, cy, 124);
      base.addColorStop(0, 'rgba(30, 36, 44, 0.52)');
      base.addColorStop(0.55, 'rgba(42, 48, 56, 0.24)');
      base.addColorStop(0.88, 'rgba(54, 62, 70, 0.16)');
      base.addColorStop(0.94, 'rgba(236, 184, 58, 0.44)');
      base.addColorStop(1, 'rgba(236, 184, 58, 0)');
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.arc(cx, cy, 124, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 4; i++) {
        const a0 = (i * Math.PI) / 2;
        ctx.fillStyle = 'rgba(24, 28, 34, 0.24)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 122, a0, a0 + 0.36);
        ctx.closePath();
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function createDownwashDustTexture(): THREE.Texture {
  return getCachedCanvasTexture('heli:downwash_dust', () => {
    if (typeof document === 'undefined') {
      const dt = new THREE.DataTexture(new Uint8Array([210, 200, 184, 0]), 1, 1);
      dt.needsUpdate = true;
      return dt as unknown as THREE.CanvasTexture;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 256);
      const grad = ctx.createRadialGradient(128, 128, 42, 128, 128, 124);
      grad.addColorStop(0, 'rgba(210, 200, 184, 0)');
      grad.addColorStop(0.45, 'rgba(218, 208, 192, 0.42)');
      grad.addColorStop(0.75, 'rgba(224, 218, 206, 0.28)');
      grad.addColorStop(1, 'rgba(224, 218, 206, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

/**
 * Builds the centerpiece AAA Tactical Transport Helicopter stationed at Ridge Helipad (48, -64):
 * - Multi-part matte-slate fuselage, cockpit interior console, dual pilot silhouettes, reflective canopy glass
 * - Twin turbine nacelles, side equipment fairings, openable sliding cargo doors, reinforced landing skids
 * - Articulated 4-blade main rotor + 4-blade tail rotor with high-RPM radial motion-blur discs
 * - Red/green navigation strobes, white anti-collision tail beacon, real SpotLight + volumetric sweeping cone
 * - Pooled downwash dust/spray particles & water-surface downwash ripple integration
 */
export function buildTacticalHelicopterModel(
  textures: ProceduralTextureSet,
  id: string,
  x: number,
  z: number,
  heading = -2.2,
): TacticalHelicopterRig {
  const root = new THREE.Group();
  root.name = 'aaa_tactical_helicopter';
  const y = groundHeightAt(x, z);
  root.position.set(x, y, z);
  root.rotation.y = heading;

  const fuselageBody = new THREE.Group();
  fuselageBody.name = 'helicopter_fuselage_body';
  root.add(fuselageBody);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x323b46,
    normalMap: textures.camoNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: textures.metalRoughness,
    roughness: 0.32,
    metalness: 0.72,
    envMapIntensity: 1.18,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x161b21,
    roughnessMap: textures.metalRoughness,
    roughness: 0.38,
    metalness: 0.74,
    envMapIntensity: 1.12,
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x3b3532,
    roughnessMap: textures.metalRoughness,
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.24,
  });
  const accentGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    roughness: 0.36,
    metalness: 0.45,
    envMapIntensity: 1.25,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b2234,
    roughness: 0.05,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.62,
    envMapIntensity: 2.35,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    roughness: 0.85,
    metalness: 0.2,
  });
  const consoleGlowMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const consoleAmberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
    roughness: 0.25,
  });

  // 1. Primary fuselage cabin + tapered aerodynamic nose + belly armor
  const mainCab = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.56, 4.95), hullMat);
  mainCab.position.set(0, 1.62, 0.25);
  mainCab.castShadow = true;
  mainCab.receiveShadow = true;
  fuselageBody.add(mainCab);

  const bellyArmor = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.32, 4.7), darkTrimMat);
  bellyArmor.position.set(0, 0.82, 0.15);
  fuselageBody.add(bellyArmor);

  const noseLower = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.68, 1.18, 2.15, 10, false, 0, Math.PI * 2, 1.06),
    hullMat,
  );
  noseLower.rotation.x = Math.PI / 2;
  noseLower.scale.set(1.0, 1.0, 0.66);
  noseLower.position.set(0, 1.24, -2.72);
  noseLower.castShadow = true;
  fuselageBody.add(noseLower);

  const noseRadarRadome = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), darkTrimMat);
  noseRadarRadome.scale.set(1.02, 0.65, 1.35);
  noseRadarRadome.position.set(0, 1.18, -3.72);
  fuselageBody.add(noseRadarRadome);

  for (const sx of [-1.14, 1.14]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 4.4), accentGoldMat);
    stripe.position.set(sx, 1.42, 0.35);
    fuselageBody.add(stripe);
  }

  // 2. Cockpit Interior: Illuminated Instrument Console, Seats & Dual Pilot Silhouettes
  const cockpitDeck = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 1.6), interiorMat);
  cockpitDeck.position.set(0, 1.28, -2.05);
  fuselageBody.add(cockpitDeck);

  const mfdPanel = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.28, 0.18), interiorMat);
  mfdPanel.position.set(0, 1.64, -2.65);
  mfdPanel.rotation.x = -0.35;
  fuselageBody.add(mfdPanel);

  for (const gx of [-0.42, 0, 0.42]) {
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.17),
      gx === 0 ? consoleAmberMat : consoleGlowMat,
    );
    screen.position.set(gx, 1.66, -2.55);
    screen.rotation.x = -0.35;
    fuselageBody.add(screen);
  }

  const pilotSuitMat = new THREE.MeshStandardMaterial({ color: 0x20272e, roughness: 0.78 });
  const visorPilotMat = new THREE.MeshStandardMaterial({ color: 0x09131d, roughness: 0.15, metalness: 0.8 });
  for (const px of [-0.44, 0.44]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.64, 0.12), interiorMat);
    seat.position.set(px, 1.68, -1.66);
    fuselageBody.add(seat);
    const pTorso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.3), pilotSuitMat);
    pTorso.position.set(px, 1.66, -1.85);
    fuselageBody.add(pTorso);
    const pHelmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), darkTrimMat);
    pHelmet.position.set(px, 2.02, -1.86);
    fuselageBody.add(pHelmet);
    const pVisor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.14), visorPilotMat);
    pVisor.position.set(px, 2.03, -1.96);
    fuselageBody.add(pVisor);
  }

  // Tinted Reflective Cockpit Canopy Glass + Structural Mullion Struts
  const canopyMain = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.92, 1.95), canopyMat);
  canopyMain.position.set(0, 1.88, -2.28);
  canopyMain.rotation.x = 0.24;
  fuselageBody.add(canopyMain);

  for (const sx of [-0.94, 0, 0.94]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.98, 0.08), darkTrimMat);
    strut.position.set(sx, 1.92, -3.14);
    strut.rotation.x = 0.42;
    fuselageBody.add(strut);
  }

  // 3. Openable Sliding Side Cargo Doors
  const doorGeo = new THREE.BoxGeometry(0.11, 1.18, 1.75);
  const cargoDoorLeft = new THREE.Mesh(doorGeo, hullMat);
  cargoDoorLeft.position.set(-1.16, 1.56, 0.22);
  cargoDoorLeft.castShadow = true;
  fuselageBody.add(cargoDoorLeft);

  const cargoDoorRight = new THREE.Mesh(doorGeo, hullMat);
  cargoDoorRight.position.set(1.16, 1.56, 0.22);
  cargoDoorRight.castShadow = true;
  fuselageBody.add(cargoDoorRight);

  // 4. Twin Turbine Engine Nacelles & Exhaust Nozzles
  const cowling = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.62, 3.25), hullMat);
  cowling.position.set(0, 2.66, 0.35);
  cowling.castShadow = true;
  fuselageBody.add(cowling);

  for (const tx of [-0.62, 0.62]) {
    const nacelle = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.32, 0.36, 2.55, 10, false, 0, Math.PI * 2, 1.04),
      darkTrimMat,
    );
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(tx, 2.62, 0.55);
    fuselageBody.add(nacelle);
    const exhaust = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.24, 0.28, 0.55, 10, false, 0, Math.PI * 2, 1.02),
      exhaustMat,
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(tx, 2.62, 1.95);
    fuselageBody.add(exhaust);
  }

  // 5. Stub Wings, Exterior Equipment Fairings & Navigation Strobes
  const navRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xff2020,
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });
  const navGreenMat = new THREE.MeshStandardMaterial({
    color: 0x22ff66,
    emissive: 0x18e055,
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });

  const navLamps: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const stubWing = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.18, 0.96), hullMat);
    stubWing.position.set(side * 1.85, 1.62, 0.2);
    stubWing.rotation.z = side * -0.1;
    stubWing.castShadow = true;
    fuselageBody.add(stubWing);

    const equipFairing = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.26, 0.26, 1.48, 12, false, 0, Math.PI * 2, 1.04),
      darkTrimMat,
    );
    equipFairing.rotation.x = Math.PI / 2;
    equipFairing.position.set(side * 2.15, 1.32, -0.05);
    fuselageBody.add(equipFairing);
    const fairingCap = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.23, 0.23, 0.08, 10, false, 0, Math.PI * 2, 1.02),
      accentGoldMat,
    );
    fairingCap.rotation.x = Math.PI / 2;
    fairingCap.position.set(side * 2.15, 1.32, -0.8);
    fuselageBody.add(fairingCap);

    const navLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 8, 8),
      side < 0 ? navRedMat : navGreenMat,
    );
    navLamp.position.set(side * 2.68, 1.54, 0.05);
    fuselageBody.add(navLamp);
    navLamps.push(navLamp);
  }

  // 6. Tail Boom, Stabilizers, Vertical Fin & Anti-Collision Tail Beacon
  const tailBoom = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.26, 0.56, 5.4, 10, false, 0, Math.PI * 2, 1.01),
    hullMat,
  );
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 2.02, 5.15);
  tailBoom.castShadow = true;
  fuselageBody.add(tailBoom);

  const horizStab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.1, 0.62), darkTrimMat);
  horizStab.position.set(0, 2.05, 6.75);
  fuselageBody.add(horizStab);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.05, 1.05), hullMat);
  tailFin.position.set(0, 2.75, 7.65);
  tailFin.rotation.x = -0.22;
  tailFin.castShadow = true;
  fuselageBody.add(tailFin);

  const tailBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 3.5,
    roughness: 0.15,
  });
  const tailBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), tailBeaconMat);
  tailBeacon.position.set(0, 3.8, 7.95);
  fuselageBody.add(tailBeacon);

  // 7. Articulated 4-Blade Main Rotor + Radial Motion-Blur Disc
  const mainRotor = new THREE.Group();
  mainRotor.name = 'helicopter_main_rotor';
  mainRotor.position.set(0, 3.22, 0.2);
  const rotorMast = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.22, 0.28, 0.55, 10, false, 0, Math.PI * 2, 1.02),
    darkTrimMat,
  );
  rotorMast.position.y = -0.16;
  mainRotor.add(rotorMast);
  const rotorHub = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.38, 0.34, 0.24, 12, false, 0, Math.PI * 2, 1.05),
    darkTrimMat,
  );
  mainRotor.add(rotorHub);

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    roughness: 0.44,
    metalness: 0.55,
  });
  for (let i = 0; i < 4; i++) {
    const bladePivot = new THREE.Group();
    bladePivot.rotation.y = (i * Math.PI) / 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 5.65), bladeMat);
    blade.position.z = 2.92;
    blade.castShadow = true;
    bladePivot.add(blade);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.048, 0.42), accentGoldMat);
    tip.position.z = 5.55;
    bladePivot.add(tip);
    mainRotor.add(bladePivot);
  }
  const rotorDiscTex = createRotorBlurDiscTexture();
  const rotorDiscMat = new THREE.MeshBasicMaterial({
    map: rotorDiscTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rotorDisc = new THREE.Mesh(new THREE.CircleGeometry(5.8, 32), rotorDiscMat);
  rotorDisc.rotation.x = -Math.PI / 2;
  rotorDisc.position.y = 0.04;
  mainRotor.add(rotorDisc);
  fuselageBody.add(mainRotor);

  // 8. 4-Blade Tail Rotor + Tail Blur Disc
  const tailRotorGroup = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.16), bladeMat);
  tailRotorGroup.name = 'helicopter_tail_rotor';
  tailRotorGroup.position.set(0.26, 2.96, 7.72);
  const tailBladeCross = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 1.85), bladeMat);
  tailRotorGroup.add(tailBladeCross);
  fuselageBody.add(tailRotorGroup);

  const tailDiscMat = new THREE.MeshBasicMaterial({
    map: rotorDiscTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const tailDisc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 20), tailDiscMat);
  tailDisc.rotation.y = Math.PI / 2;
  tailDisc.position.set(0.29, 2.96, 7.72);
  fuselageBody.add(tailDisc);

  // 9. Nose-Mounted Gimballed Searchlight (real SpotLight + lightweight volumetric cone)
  const searchlightPivot = new THREE.Group();
  searchlightPivot.position.set(0, 0.78, -3.12);
  const lampHousing = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.18, 0.16, 0.34, 10, false, 0, Math.PI * 2, 1.04),
    darkTrimMat,
  );
  lampHousing.rotation.x = Math.PI / 2;
  searchlightPivot.add(lampHousing);
  const lampLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.16, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff6dc }),
  );
  lampLens.position.z = -0.18;
  lampLens.rotation.y = Math.PI;
  searchlightPivot.add(lampLens);

  const searchlightTarget = new THREE.Object3D();
  searchlightTarget.position.set(0, -6.5, -18);
  searchlightPivot.add(searchlightTarget);

  const searchlightSpot = new THREE.SpotLight(0xffe9bf, 2.4, 34, Math.PI / 7, 0.62, 1.6);
  searchlightSpot.position.set(0, 0, -0.2);
  searchlightSpot.target = searchlightTarget;
  searchlightSpot.castShadow = false; // Zero mobile shadow-map overhead
  searchlightPivot.add(searchlightSpot);

  const searchlightConeMat = new THREE.MeshBasicMaterial({
    color: 0xffecc4,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const coneGeo = new THREE.ConeGeometry(4.0, 21, 18, 1, true);
  coneGeo.translate(0, -10.5, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const searchlightCone = new THREE.Mesh(coneGeo, searchlightConeMat);
  searchlightCone.position.z = -0.2;
  searchlightCone.rotation.x = -0.34;
  searchlightCone.renderOrder = 3;
  searchlightPivot.add(searchlightCone);
  fuselageBody.add(searchlightPivot);

  // 10. Reinforced Tactical Landing Skids
  for (const sx of [-1.22, 1.22]) {
    const skid = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.085, 0.085, 4.7, 8, false, 0, Math.PI * 2, 1.01),
      darkTrimMat,
    );
    skid.rotation.x = Math.PI / 2;
    skid.position.set(sx, 0.14, -0.1);
    root.add(skid);
    const skidTip = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.08, 0.085, 0.65, 8, false, 0, Math.PI * 2, 1.02),
      darkTrimMat,
    );
    skidTip.rotation.x = Math.PI / 2 - 0.55;
    skidTip.position.set(sx, 0.28, -2.62);
    root.add(skidTip);
    for (const sz of [-1.25, 1.05]) {
      const leg = new THREE.Mesh(
        getSharedSculptedShaftGeometry(0.06, 0.065, 0.92, 6, false, 0, Math.PI * 2, 1.01),
        darkTrimMat,
      );
      leg.position.set(sx * 0.86, 0.55, sz);
      leg.rotation.z = sx > 0 ? 0.32 : -0.32;
      root.add(leg);
    }
  }

  // 11. Dynamic Rotor Downwash Ring + Pooled Dust/Spray Particle System (48 pooled points)
  const downwashTex = createDownwashDustTexture();
  const downwashMat = new THREE.MeshBasicMaterial({
    map: downwashTex,
    color: 0xd9cbb8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const downwashRing = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 13.5), downwashMat);
  downwashRing.rotation.x = -Math.PI / 2;
  downwashRing.position.y = 0.09;
  downwashRing.renderOrder = 2;
  root.add(downwashRing);

  const downwashCount = 48;
  const dwPositions = new Float32Array(downwashCount * 3);
  const downwashParticleAngles = new Float32Array(downwashCount);
  const downwashParticleRadii = new Float32Array(downwashCount);
  for (let i = 0; i < downwashCount; i++) {
    const ang = (i / downwashCount) * Math.PI * 2;
    const rad = 2.2 + ((i * 7) % 10) * 0.48;
    downwashParticleAngles[i] = ang;
    downwashParticleRadii[i] = rad;
    dwPositions[i * 3] = Math.cos(ang) * rad;
    dwPositions[i * 3 + 1] = 0.25 + (i % 4) * 0.14;
    dwPositions[i * 3 + 2] = Math.sin(ang) * rad;
  }
  const dwGeo = new THREE.BufferGeometry();
  dwGeo.setAttribute('position', new THREE.BufferAttribute(dwPositions, 3));
  const downwashParticleMat = new THREE.PointsMaterial({
    color: 0xd8cab6,
    size: 0.38,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const downwashParticles = new THREE.Points(dwGeo, downwashParticleMat);
  downwashParticles.visible = false;
  downwashParticles.frustumCulled = false;
  root.add(downwashParticles);

  // Batch static helicopter fuselage, main-rotor blades/hub, and landing skids (cuts ~58 draw calls -> ~10 total)
  const fuselageSkip = new Set<THREE.Object3D>([
    mainRotor,
    tailRotorGroup,
    tailDisc,
    cargoDoorLeft,
    cargoDoorRight,
    searchlightPivot,
    tailBeacon,
    ...navLamps,
  ]);
  bakeLimbSubtreeToSingleMesh(fuselageBody, fuselageSkip, {
    castShadow: true,
    name: 'helicopter_fuselage_baked',
    metallic: true,
  });
  bakeLimbSubtreeToSingleMesh(mainRotor, new Set<THREE.Object3D>([rotorDisc]), {
    castShadow: true,
    name: 'helicopter_main_rotor_baked',
    metallic: true,
  });
  bakeLimbSubtreeToSingleMesh(
    root,
    new Set<THREE.Object3D>([fuselageBody, downwashRing, downwashParticles]),
    { castShadow: false, name: 'helicopter_skids_baked', metallic: true },
  );

  return {
    id,
    type: 'helicopter',
    name: 'Valkyrie-9 Tactical Helicopter',
    root,
    wheels: [],
    mainRotor,
    tailRotor: tailRotorGroup,
    seatOffset: new THREE.Vector3(0, 1.55, -1.65),
    kodaOffset: new THREE.Vector3(0.55, 1.35, 0.4),
    hp: 340,
    maxHp: 340,
    speed: 0,
    heading,
    altitude: 0,
    heli: {
      flightState: 'PARKED',
      activeRoute: null,
      routeProgress: 0,
      homePos: new THREE.Vector3(x, y, z),
      homeHeading: heading,
      rotorDisc,
      rotorDiscMat,
      tailDisc,
      tailDiscMat,
      cargoDoorLeft,
      cargoDoorRight,
      navRedMat,
      navGreenMat,
      tailBeaconMat,
      searchlightPivot,
      searchlightSpot,
      searchlightTarget,
      searchlightCone,
      searchlightConeMat,
      downwashRing,
      downwashMat,
      downwashParticles,
      downwashParticleMat,
      downwashParticleAngles,
      downwashParticleRadii,
      fuselageBody,
      rpmNorm: 0.35,
      cargoDoorsOpen: false,
      doorSlideBlend: 0,
      pitchRad: 0,
      rollRad: 0,
      suspensionOffset: 0,
      patrolMode: false,
      patrolPhase: 0,
      tier1Applied: false,
    },
  };
}

/**
 * Attempts to upgrade the Ridge Helipad helicopter with an optional cached Tier-1 GLB
 * via the Phase 1 shared assetPipeline without breaking rotor/lighting/fallback integrity.
 */
export async function tryApplyHelicopterGltfOverride(rig: TacticalHelicopterRig): Promise<boolean> {
  if (rig.heli.tier1Applied) return true;
  const genToken = stampGlbGenerationToken(rig.heli.fuselageBody);
  let gltf = await loadGLTFAsset('ridge_helicopter', { requireSkinned: false, allowNetwork: true });
  if (!gltf?.scene) {
    gltf = await loadGLTFAsset('env_helicopter', { requireSkinned: false, allowNetwork: true });
  }
  if (!gltf?.scene || !isGlbGenerationCurrent(rig.heli.fuselageBody, genToken)) return false;
  try {
    attachRealGlbAndPurgePrimitives(rig.heli.fuselageBody, gltf.scene, 3.60, {
      isSkinned: false,
      name: 'tier1_ridge_helicopter_mesh',
      castShadow: true,
      receiveShadow: true,
      preserveObjects: [
        rig.mainRotor,
        rig.tailRotor,
        rig.heli.rotorDisc,
        rig.heli.tailDisc,
        rig.heli.searchlightPivot,
        rig.heli.searchlightSpot,
        rig.heli.searchlightTarget,
        rig.heli.searchlightCone,
      ],
      preserveNamePatterns: [/rotor|searchlight|downwash|beacon/i],
    });
    rig.heli.downwashRing.userData.preserveOnGlbSwap = true;
    rig.heli.downwashParticles.userData.preserveOnGlbSwap = true;
    // Also hide & purge procedural skids directly attached under rig.root while keeping downwash VFX
    for (const child of rig.root.children) {
      if (
        child !== rig.heli.fuselageBody &&
        child !== rig.heli.downwashRing &&
        child !== rig.heli.downwashParticles
      ) {
        child.visible = false;
        child.traverse((node) => {
          const m = node as THREE.Mesh;
          if (!m.isMesh) return;
          m.visible = false;
          if (m.geometry && !m.geometry.userData?.sharedCached) {
            m.geometry.dispose();
          }
        });
      }
    }
    rig.heli.tier1Applied = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Updates the tactical helicopter's flight state machine, optional Bezier scripted flight path,
 * rotors + motion-blur disc cross-fade, strobes, SpotLight + sweeping searchlight cone,
 * cargo doors, pooled downwash particles, and water downwash interaction every frame.
 */
export function updateTacticalHelicopter(
  rig: TacticalHelicopterRig,
  dt: number,
  elapsed: number,
  isActivePilot: boolean,
  turnInput: number,
  forwardInput: number,
  playerDist: number,
  options?: {
    enableSpotlight?: boolean;
    onDownwash?: (worldX: number, worldZ: number, strength: number) => void;
  },
): void {
  const h = rig.heli;

  // Automatic state transitions when not explicitly scripted
  if (isActivePilot) {
    h.flightState = rig.altitude > 0.35 ? 'HOVERING' : 'SPOOLING';
  } else if (h.activeRoute && h.flightState !== 'PARKED' && h.flightState !== 'DISABLED') {
    h.routeProgress = Math.min(1, h.routeProgress + dt * 0.065);
    const pose = computeHelicopterScriptedPose(h.activeRoute, h.routeProgress, h.homePos.x, h.homePos.z);
    rig.root.position.set(pose.x, pose.y, pose.z);
    rig.root.rotation.y = pose.yaw;
    rig.heading = pose.yaw;
    rig.altitude = Math.max(0, pose.y - groundHeightAt(pose.x, pose.z));
    if (h.routeProgress >= 1) {
      if (h.activeRoute === 'valley_patrol' || h.activeRoute === 'river_pass') {
        h.routeProgress = 0;
      } else {
        h.activeRoute = null;
        h.flightState = 'PARKED';
        rig.altitude = 0;
      }
    }
  } else if (h.flightState !== 'DISABLED') {
    h.flightState = playerDist < 38 ? 'SPOOLING' : 'PARKED';
  }

  const targetRpm =
    h.flightState === 'DISABLED'
      ? 0
      : isActivePilot ||
          rig.altitude > 0.35 ||
          h.flightState === 'TAKEOFF' ||
          h.flightState === 'HOVERING' ||
          h.flightState === 'PATROL' ||
          h.flightState === 'ARRIVAL' ||
          h.flightState === 'EXTRACTION' ||
          h.flightState === 'LEAVING'
        ? 1.0
        : h.flightState === 'SPOOLING' || h.flightState === 'STARTING'
          ? 0.58
          : 0.32;

  const dyn = computeHelicopterRotorDynamics(h.rpmNorm, targetRpm, dt);
  h.rpmNorm = dyn.nextRpm;

  // Spin articulated 4-blade main & tail rotors + radial motion-blur disc cross-fade
  const mainSpin = (4.5 + h.rpmNorm * 22.0) * dt;
  if (rig.mainRotor) {
    rig.mainRotor.rotation.y += mainSpin;
    rig.mainRotor.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m !== h.rotorDisc && m.material instanceof THREE.MeshStandardMaterial && m.material.transparent) {
        m.material.opacity = dyn.bladeOpacity;
      }
    });
  }
  if (rig.tailRotor) {
    rig.tailRotor.rotation.x += mainSpin * 1.85;
  }
  h.rotorDiscMat.opacity = dyn.blurDiscOpacity;
  h.tailDiscMat.opacity = dyn.blurDiscOpacity * 0.9;

  // Navigation strobes & flashing white anti-collision tail beacon
  const strobePulse = elapsed % 1.25 < 0.14 ? 4.8 : 1.1;
  h.tailBeaconMat.emissiveIntensity = h.flightState === 'DISABLED' ? 0.1 : strobePulse;
  const navPulse = h.flightState === 'DISABLED' ? 0.1 : 1.8 + Math.sin(elapsed * 4.2) * 0.9;
  h.navRedMat.emissiveIntensity = navPulse;
  h.navGreenMat.emissiveIntensity = navPulse;

  // Sweeping nose searchlight SpotLight + lightweight cone
  h.searchlightPivot.rotation.y = Math.sin(elapsed * 0.85) * 0.48;
  const spotEnabled = options?.enableSpotlight !== false && h.flightState !== 'DISABLED' && playerDist < 85;
  h.searchlightSpot.visible = spotEnabled;
  h.searchlightSpot.intensity = spotEnabled ? (isActivePilot ? 3.2 : 2.1) : 0;
  h.searchlightConeMat.opacity =
    h.flightState === 'DISABLED'
      ? 0
      : (isActivePilot || playerDist < 85 ? 0.13 : 0.07) * (0.85 + Math.sin(elapsed * 7) * 0.15);

  // Openable sliding side cargo doors
  h.cargoDoorsOpen = !isActivePilot && rig.altitude < 0.25 && playerDist < 12;
  h.doorSlideBlend = THREE.MathUtils.damp(h.doorSlideBlend, h.cargoDoorsOpen ? 1 : 0, 5.5, dt);
  h.cargoDoorLeft.position.z = 0.22 + h.doorSlideBlend * 1.48;
  h.cargoDoorRight.position.z = 0.22 + h.doorSlideBlend * 1.48;
  h.cargoDoorLeft.position.x = -1.16 - h.doorSlideBlend * 0.14;
  h.cargoDoorRight.position.x = 1.16 + h.doorSlideBlend * 0.14;

  // Flight physics tilt & hover suspension
  const airborne = rig.altitude > 0.2;
  const targetPitch = airborne ? -forwardInput * 0.19 - Math.max(-0.12, Math.min(0.18, rig.speed * 0.008)) : 0;
  const targetRoll = airborne ? turnInput * 0.28 : 0;
  h.pitchRad = THREE.MathUtils.damp(h.pitchRad, targetPitch, 5.5, dt);
  h.rollRad = THREE.MathUtils.damp(h.rollRad, targetRoll, 5.5, dt);

  const hoverTurbY = airborne ? Math.sin(elapsed * 3.8) * 0.08 + Math.cos(elapsed * 6.2) * 0.035 : 0;
  const targetSusp = airborne ? 0.08 : -0.05 * (1 - h.rpmNorm * 0.6);
  h.suspensionOffset = THREE.MathUtils.damp(h.suspensionOffset, targetSusp, 7, dt);

  h.fuselageBody.rotation.x = h.pitchRad + (airborne ? Math.sin(elapsed * 2.7) * 0.015 : 0);
  h.fuselageBody.rotation.z = h.rollRad + (airborne ? Math.cos(elapsed * 3.1) * 0.015 : 0);
  h.fuselageBody.position.y = h.suspensionOffset + hoverTurbY;

  // Dynamic rotor downwash dust/snow/water spray ring + pooled radial particles
  const groundY = groundHeightAt(rig.root.position.x, rig.root.position.z);
  const surfaceY = Math.max(groundY, WATER_LEVEL);
  const agl = Math.max(0, rig.root.position.y - surfaceY);
  const overWater = groundY < WATER_LEVEL - 0.1;
  const downwashFade = Math.max(0, 1 - agl / 15) * dyn.downwashStrength;

  if (downwashFade > 0.05 && options?.onDownwash) {
    options.onDownwash(rig.root.position.x, rig.root.position.z, downwashFade);
  }

  h.downwashRing.visible = downwashFade > 0.03;
  if (h.downwashRing.visible) {
    h.downwashRing.position.y = surfaceY - rig.root.position.y + 0.12;
    h.downwashRing.rotation.z = elapsed * 2.6;
    const pulseScale = 0.86 + Math.sin(elapsed * 7.5) * 0.12 + (1 - Math.min(1, agl / 12)) * 0.25;
    h.downwashRing.scale.setScalar(pulseScale);
    h.downwashMat.color.setHex(overWater ? 0xc8f0ff : groundY > 8.5 ? 0xeef5fc : 0xd6c7b2);
    h.downwashMat.opacity = downwashFade * (overWater ? 0.5 : 0.4);
  }

  h.downwashParticles.visible = downwashFade > 0.08 && playerDist < 70;
  if (h.downwashParticles.visible) {
    const posAttr = h.downwashParticles.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const baseLocalY = surfaceY - rig.root.position.y + 0.16;
    for (let i = 0; i < h.downwashParticleAngles.length; i++) {
      h.downwashParticleAngles[i] += dt * (1.8 + (i % 3) * 0.55);
      h.downwashParticleRadii[i] += dt * (2.6 + downwashFade * 3.8);
      if (h.downwashParticleRadii[i] > 7.4) {
        h.downwashParticleRadii[i] = 1.6 + (i % 5) * 0.35;
      }
      const r = h.downwashParticleRadii[i];
      const a = h.downwashParticleAngles[i];
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = baseLocalY + Math.sin((r / 7.4) * Math.PI) * (0.6 + downwashFade * 0.7);
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    posAttr.needsUpdate = true;
    h.downwashParticleMat.color.setHex(overWater ? 0xd0f3ff : groundY > 8.5 ? 0xf2f7fc : 0xd8cbb6);
    h.downwashParticleMat.opacity = downwashFade * 0.45;
  }
}

/**
 * Cleanly disposes all helicopter-owned geometries, materials, textures, and particle buffers.
 * Never disposes shared scene PBR textures passed via ProceduralTextureSet.
 */
export function disposeHelicopter(rig: TacticalHelicopterRig | null | undefined, scene?: THREE.Scene): void {
  if (!rig) return;
  invalidateGlbGenerationToken(rig.heli.fuselageBody);
  invalidateGlbGenerationToken(rig.root);
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  rig.heli.rotorDiscMat.map?.dispose();
  rig.heli.downwashMat.map?.dispose();

  rig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && !disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    }
  });

  if (scene) {
    scene.remove(rig.root);
  }
}
