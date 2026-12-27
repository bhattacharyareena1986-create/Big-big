import * as THREE from 'three';
import type { GraphicsQualityPreset } from '../types';
import { getGraphicsTierProfile } from './graphicsConfig';
import { isProtectedOrganicMaterial } from '../characterVisualEnhancer';

export type WorldSurfaceKind = 'metal' | 'glass_visor' | 'dielectric' | 'foliage';

export interface PbrCalibrationReport {
  calibratedMaterials: number;
  texturesConfigured: number;
  skippedProtectedOrganic: number;
}

export function classifyWorldSurfaceKind(materialName: string, isTransparent = false): WorldSurfaceKind {
  const lower = (materialName || '').toLowerCase();
  if (/visor|glass|window|optic|lens|crystal/i.test(lower) || (isTransparent && /water|glass|ice/i.test(lower))) {
    return 'glass_visor';
  }
  if (/metal|steel|iron|gunmetal|chrome|aluminum|brass|gold|titanium|weapon|barrel|armor/i.test(lower)) {
    return 'metal';
  }
  if (/leaf|leaves|foliage|grass|shrub|pine|bark|moss/i.test(lower)) {
    return 'foliage';
  }
  return 'dielectric';
}

export function configurePbrMapSampling(
  texture: THREE.Texture | null | undefined,
  isColorMap: boolean,
  maxAnisotropy: number,
): boolean {
  if (!texture) return false;
  texture.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.max(1, Math.min(16, Math.floor(maxAnisotropy || 1)));
  texture.needsUpdate = true;
  return true;
}

/**
 * Calibrates PBR materials across world/prop subtrees while skipping organic skin/face/hair/eye/map
 * materials handled by `characterVisualEnhancer` so character complexions are never darkened or glazed.
 */
export function calibrateScenePbrMaterials(
  root: THREE.Object3D,
  preset: GraphicsQualityPreset,
  hardwareMaxAnisotropy = 8,
): PbrCalibrationReport {
  const profile = getGraphicsTierProfile(preset);
  const aniso = Math.max(1, Math.min(profile.anisotropyMax, Math.floor(hardwareMaxAnisotropy || 1)));
  const report: PbrCalibrationReport = {
    calibratedMaterials: 0,
    texturesConfigured: 0,
    skippedProtectedOrganic: 0,
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const hasVertexColors = Boolean(mesh.geometry?.attributes?.color);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const rawMat of mats) {
      if (!rawMat) continue;
      const mat = rawMat as THREE.MeshStandardMaterial;
      if (!mat.isMeshStandardMaterial) continue;

      if (isProtectedOrganicMaterial(mat.name || '', Boolean(mat.map), hasVertexColors)) {
        report.skippedProtectedOrganic += 1;
        continue;
      }

      if (configurePbrMapSampling(mat.map, true, aniso)) report.texturesConfigured += 1;
      if (configurePbrMapSampling(mat.emissiveMap, true, aniso)) report.texturesConfigured += 1;
      if (configurePbrMapSampling(mat.normalMap, false, aniso)) report.texturesConfigured += 1;
      if (configurePbrMapSampling(mat.roughnessMap, false, aniso)) report.texturesConfigured += 1;
      if (configurePbrMapSampling(mat.metalnessMap, false, aniso)) report.texturesConfigured += 1;
      if (configurePbrMapSampling(mat.aoMap, false, aniso)) report.texturesConfigured += 1;

      const kind = classifyWorldSurfaceKind(mat.name || '', mat.transparent);
      if (kind === 'glass_visor') {
        mat.roughness = THREE.MathUtils.clamp(mat.roughness, 0.08, 0.22);
        mat.metalness = THREE.MathUtils.clamp(mat.metalness, 0.05, 0.25);
        mat.envMapIntensity = Math.max(profile.envMapIntensity, 0.85);
      } else if (kind === 'metal') {
        mat.metalness = THREE.MathUtils.clamp(Math.max(mat.metalness, 0.72), 0.72, 0.92);
        mat.roughness = THREE.MathUtils.clamp(mat.roughness, 0.18, 0.48);
        mat.envMapIntensity = profile.envMapIntensity;
      } else if (kind === 'foliage') {
        mat.metalness = 0;
        mat.roughness = THREE.MathUtils.clamp(mat.roughness, 0.72, 0.95);
        mat.envMapIntensity = Math.min(0.55, profile.envMapIntensity);
      } else {
        mat.metalness = THREE.MathUtils.clamp(mat.metalness, 0, 0.25);
        mat.roughness = THREE.MathUtils.clamp(mat.roughness, 0.48, 0.92);
        mat.envMapIntensity = profile.envMapIntensity;
      }

      mat.needsUpdate = true;
      report.calibratedMaterials += 1;
    }
  });

  return report;
}
