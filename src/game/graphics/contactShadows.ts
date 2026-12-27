import * as THREE from 'three';

const _csDummy = new THREE.Object3D();

/**
 * Computes physically grounded micro-AO / contact shadow opacity from jump/hover height.
 * Zero `GTAOPass` or `SSAOPass` passes are ever constructed on mobile or desktop.
 */
export function computeMicroAoOpacity(heightAboveGround: number, baseOpacity = 0.56): number {
  if (!Number.isFinite(heightAboveGround) || heightAboveGround <= 0) {
    return baseOpacity;
  }
  if (heightAboveGround >= 3.2) return 0;
  return Math.max(0, Math.round(baseOpacity * (1 - heightAboveGround / 3.2) * 1000) / 1000);
}

export function createRadialContactShadowTexture(size = 64): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = size * 0.5;
      const grad = ctx.createRadialGradient(half, half, 1, half, half, half - 1);
      grad.addColorStop(0, 'rgba(6, 8, 12, 0.92)');
      grad.addColorStop(0.55, 'rgba(8, 10, 14, 0.45)');
      grad.addColorStop(1, 'rgba(8, 10, 14, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
  }

  // Headless Node test / fallback procedural DataTexture
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.max(0, Math.round(255 * Math.pow(1 - r, 2.1)));
      const idx = (y * size + x) * 4;
      data[idx] = 8;
      data[idx + 1] = 10;
      data[idx + 2] = 14;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pillar 10: Single-Draw-Call Instanced Soft Radial Ground Contact Shadows + Micro-AO Pool.
 * Grounds hero, companion Koda, squadmates, enemies, and vehicles cleanly without `GTAOPass`.
 */
export class ContactShadowPool {
  public readonly mesh: THREE.InstancedMesh;
  public readonly geometry: THREE.PlaneGeometry;
  public readonly material: THREE.MeshBasicMaterial;
  private readonly texture: THREE.Texture;
  private readonly ownsTexture: boolean;
  private readonly maxInstances: number;
  private cursor = 0;
  private lastCount = -1;

  constructor(maxInstances = 32, externalTexture?: THREE.Texture) {
    this.maxInstances = Math.max(1, Math.min(64, maxInstances));
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.geometry.rotateX(-Math.PI / 2);

    this.ownsTexture = !externalTexture;
    this.texture = externalTexture ?? createRadialContactShadowTexture(64);

    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.maxInstances);
    this.mesh.name = 'Pillar10ContactShadowPool';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 1;
  }

  public beginFrame(): void {
    this.cursor = 0;
  }

  public pushActorShadow(
    x: number,
    groundY: number,
    actorY: number,
    z: number,
    radiusX = 1.35,
    radiusZ = 1.35,
  ): boolean {
    if (this.cursor >= this.maxInstances) return false;
    const heightGap = Math.max(0, actorY - groundY);
    if (heightGap > 3.2) return false;

    const shrink = Math.max(0.42, 1 - heightGap * 0.16);
    _csDummy.position.set(x, groundY + 0.025, z);
    _csDummy.rotation.set(0, 0, 0);
    _csDummy.scale.set(radiusX * shrink, 1, radiusZ * shrink);
    _csDummy.updateMatrix();
    this.mesh.setMatrixAt(this.cursor, _csDummy.matrix);
    this.cursor += 1;
    return true;
  }

  public commitFrame(): void {
    if (this.cursor !== this.lastCount) {
      this.lastCount = this.cursor;
      this.mesh.count = this.cursor;
    }
    if (this.cursor > 0 || this.lastCount !== 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public getActiveCount(): number {
    return this.mesh.count;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    if (this.ownsTexture) {
      this.texture.dispose();
    }
  }
}
